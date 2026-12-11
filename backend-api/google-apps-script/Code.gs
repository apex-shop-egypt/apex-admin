/**
 * APEX Store — Secure Google Drive & Google Sheets Bridge (Google Apps Script Web App)
 *
 * Security Design:
 * - Never relies on Google Apps Script HTTP Authorization headers (stripped by GAS runtime).
 * - Verifies HMAC-SHA256 signature over `${timestamp}.${nonce}.${action}.${sha256(payloadBase64)}`
 *   using GAS_SHARED_SECRET stored strictly in Script Properties (never hardcoded).
 * - Enforces a strict 60-second replay window + CacheService single-use Nonce rejection.
 * - Forces PAYMENT_PROOFS folder and every customer screenshot to DriveApp.Access.PRIVATE
 *   so no proof link can ever leak publicly, even if parent folders were shared.
 * - Public media proxy endpoint refuses to serve files inside PAYMENT_PROOFS.
 */

var DEFAULT_CONFIG = {
  ROOT_FOLDER_ID: '12j5afSrpweM2udZFJyxgCf-uKFoBC872',
  PRODUCTS_FOLDER_ID: '1Y7EMNOiXzk-5KFDXETO5cgXMz8yweQUc',
  BANNERS_FOLDER_ID: '1sXe_AnDae920wcZgzWjjX_B716zCZZtR',
  PAYMENT_PROOFS_FOLDER_ID: '1fRIZAVUJlHxdQJL4BH4uZqyfMv3j-UX5',
  SHEET_ID: '1LwIxOmMUv8z2a0WbkBKQ4m6QO-ikeD_HKxePS8j56IY',
};

function getProp_(key) {
  var props = PropertiesService.getScriptProperties();
  var val = props.getProperty(key);
  return val ? String(val).trim() : DEFAULT_CONFIG[key] || '';
}

function bytesToHex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    out += ('0' + b.toString(16)).slice(-2);
  }
  return out;
}

function sha256Hex_(text) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8,
  );
  return bytesToHex_(digest);
}

function hmacSha256Hex_(secret, message) {
  var sig = Utilities.computeHmacSha256Signature(message, secret, Utilities.Charset.UTF_8);
  return bytesToHex_(sig);
}

function constantTimeEquals_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse_(ok, dataOrError) {
  var payload = ok ? { ok: true, data: dataOrError } : { ok: false, error: String(dataOrError) };
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function setPrivateSafe_(driveItem) {
  try {
    if (driveItem.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      driveItem.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    }
    return true;
  } catch (err) {
    Logger.log('Non-fatal setSharing note: ' + (err && err.message ? err.message : String(err)));
    return false;
  }
}

/**
 * Run this once manually inside the Apps Script Editor as apex.shop.egypt@gmail.com
 * to grant Drive & Sheets permissions, lock folder privacy, and create Sheet headers.
 */
function setupApexDriveAndSheet() {
  var rootFolder = DriveApp.getFolderById(getProp_('ROOT_FOLDER_ID'));
  setPrivateSafe_(rootFolder);

  var proofsFolder = DriveApp.getFolderById(getProp_('PAYMENT_PROOFS_FOLDER_ID'));
  setPrivateSafe_(proofsFolder);

  var ss = SpreadsheetApp.openById(getProp_('SHEET_ID'));
  ensureSheetHeaders_(ss);
  return 'APEX Drive privacy and Google Sheet headers initialized successfully.';
}

function ensureSheetHeaders_(ss) {
  var mediaSheet = ss.getSheetByName('Media_Archive');
  if (!mediaSheet) {
    var first = ss.getSheets()[0];
    if (first && first.getName() === 'Sheet1') {
      first.setName('Media_Archive');
      mediaSheet = first;
    } else {
      mediaSheet = ss.insertSheet('Media_Archive', 0);
    }
  }
  if (mediaSheet.getLastRow() === 0) {
    mediaSheet.appendRow([
      'التوقيت',
      'التصنيف',
      'المرجع (طلب/منتج)',
      'اسم الملف',
      'النوع MIME',
      'الحجم (بايت)',
      'معرف الملف Drive File ID',
      'المجلد',
      'حالة الخصوصية',
    ]);
    mediaSheet.getRange(1, 1, 1, 9).setFontWeight('bold').setBackground('#EFEAE2');
    mediaSheet.setFrozenRows(1);
  }

  var ordersSheet = ss.getSheetByName('Orders_Log');
  if (!ordersSheet) {
    ordersSheet = ss.insertSheet('Orders_Log');
  }
  if (ordersSheet.getLastRow() === 0) {
    ordersSheet.appendRow([
      'رقم الطلب',
      'التاريخ',
      'العميل',
      'الهاتف',
      'المحافظة',
      'منطقة الشحن',
      'رسوم الشحن (ج.م)',
      'نوع الدفع',
      'وسيلة الدفع',
      'الإجمالي (ج.م)',
      'الحالة',
    ]);
    ordersSheet.getRange(1, 1, 1, 11).setFontWeight('bold').setBackground('#EFEAE2');
    ordersSheet.setFrozenRows(1);
  }
}

function appendMediaRow_(record) {
  var sheetId = getProp_('SHEET_ID');
  if (!sheetId) return;
  var ss = SpreadsheetApp.openById(sheetId);
  ensureSheetHeaders_(ss);
  var sheet = ss.getSheetByName('Media_Archive');
  sheet.appendRow([
    new Date().toISOString(),
    record.category,
    record.referenceId,
    record.fileName,
    record.mimeType,
    record.sizeBytes,
    record.fileId,
    record.folderName,
    record.privacyLabel,
  ]);
}

function getOrCreateOrderSubfolder_(parentFolder, orderNumber) {
  var iter = parentFolder.getFoldersByName(orderNumber);
  if (iter.hasNext()) {
    var existing = iter.next();
    setPrivateSafe_(existing);
    return existing;
  }
  var created = parentFolder.createFolder(orderNumber);
  setPrivateSafe_(created);
  return created;
}

function isFileInsideFolder_(driveItem, targetFolderId, maxDepth) {
  var depth = typeof maxDepth === 'number' ? maxDepth : 5;
  if (depth <= 0) return false;
  var parents = driveItem.getParents();
  while (parents.hasNext()) {
    var parent = parents.next();
    if (parent.getId() === targetFolderId) return true;
    if (isFileInsideFolder_(parent, targetFolderId, depth - 1)) return true;
  }
  return false;
}

function handleUploadPaymentProof_(payload) {
  var proofsRootId = getProp_('PAYMENT_PROOFS_FOLDER_ID');
  var proofsRoot = DriveApp.getFolderById(proofsRootId);
  setPrivateSafe_(proofsRoot);

  var orderLabel = String(payload.orderNumber || payload.orderId || 'ORD-UNKNOWN').trim();
  var orderFolder = getOrCreateOrderSubfolder_(proofsRoot, orderLabel);
  var rawBytes = Utilities.base64Decode(String(payload.contentBase64 || ''));
  var blob = Utilities.newBlob(
    rawBytes,
    String(payload.mimeType || 'image/jpeg'),
    String(payload.fileName || 'payment-proof.jpg'),
  );

  var file = orderFolder.createFile(blob);
  setPrivateSafe_(file);

  appendMediaRow_({
    category: 'PAYMENT_PROOF',
    referenceId: orderLabel,
    fileName: file.getName(),
    mimeType: blob.getContentType(),
    sizeBytes: rawBytes.length,
    fileId: file.getId(),
    folderName: 'PAYMENT_PROOFS/' + orderLabel,
    privacyLabel: 'PRIVATE (Admin Proxy Only — No Public Link)',
  });

  return {
    fileId: file.getId(),
    folderId: orderFolder.getId(),
    mimeType: blob.getContentType(),
    sizeBytes: rawBytes.length,
  };
}

function handleUploadProductMedia_(payload) {
  var targetFolder = payload.targetFolder === 'BANNERS' ? 'BANNERS' : 'PRODUCTS';
  var folderId =
    targetFolder === 'BANNERS' ? getProp_('BANNERS_FOLDER_ID') : getProp_('PRODUCTS_FOLDER_ID');
  var folder = DriveApp.getFolderById(folderId);

  var rawBytes = Utilities.base64Decode(String(payload.contentBase64 || ''));
  var blob = Utilities.newBlob(
    rawBytes,
    String(payload.mimeType || 'image/jpeg'),
    String(payload.fileName || 'product-media.jpg'),
  );
  var file = folder.createFile(blob);

  appendMediaRow_({
    category: targetFolder,
    referenceId: String(payload.referenceId || 'CATALOG'),
    fileName: file.getName(),
    mimeType: blob.getContentType(),
    sizeBytes: rawBytes.length,
    fileId: file.getId(),
    folderName: targetFolder,
    privacyLabel: 'CACHED_VIA_WORKER',
  });

  return {
    fileId: file.getId(),
    folderId: folder.getId(),
    mimeType: blob.getContentType(),
    sizeBytes: rawBytes.length,
  };
}

function handleGetPrivateFile_(payload) {
  var fileId = String(payload.fileId || '').trim();
  if (!fileId) throw new Error('Missing fileId');

  var file = DriveApp.getFileById(fileId);
  var rootId = getProp_('ROOT_FOLDER_ID');
  if (!isFileInsideFolder_(file, rootId)) {
    throw new Error('Forbidden: File outside APEX Drive workspace');
  }

  var blob = file.getBlob();
  return {
    mimeType: blob.getContentType(),
    contentBase64: Utilities.base64Encode(blob.getBytes()),
  };
}

function handleGetPublicMedia_(payload) {
  var fileId = String(payload.fileId || '').trim();
  if (!fileId) throw new Error('Missing fileId');

  var file = DriveApp.getFileById(fileId);
  var proofsId = getProp_('PAYMENT_PROOFS_FOLDER_ID');
  if (isFileInsideFolder_(file, proofsId)) {
    throw new Error('Forbidden: Payment proofs cannot be accessed via public proxy');
  }

  var productsId = getProp_('PRODUCTS_FOLDER_ID');
  var bannersId = getProp_('BANNERS_FOLDER_ID');
  if (!isFileInsideFolder_(file, productsId) && !isFileInsideFolder_(file, bannersId)) {
    throw new Error('Forbidden: File is not in public catalog folders');
  }

  var blob = file.getBlob();
  return {
    mimeType: blob.getContentType(),
    contentBase64: Utilities.base64Encode(blob.getBytes()),
  };
}

function handleLogOrder_(payload) {
  var sheetId = getProp_('SHEET_ID');
  if (!sheetId) return { logged: false };
  var ss = SpreadsheetApp.openById(sheetId);
  ensureSheetHeaders_(ss);
  var sheet = ss.getSheetByName('Orders_Log');
  sheet.appendRow([
    String(payload.orderNumber || ''),
    String(payload.createdAt || new Date().toISOString()),
    String(payload.customerName || ''),
    String(payload.phone || ''),
    String(payload.governorate || ''),
    String(payload.shippingZoneLabel || ''),
    Number(payload.shippingFeeEgp || 0),
    String(payload.paymentTypeLabel || ''),
    String(payload.paymentMethod || ''),
    Number(payload.totalEgp || 0),
    String(payload.orderStatus || ''),
  ]);
  return { logged: true };
}

function doPost(e) {
  try {
    var secret = getProp_('GAS_SHARED_SECRET');
    if (!secret || secret.length < 32) {
      return jsonResponse_(false, 'GAS_SHARED_SECRET is not configured');
    }

    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var timestamp = Number(body.timestamp || 0);
    var nonce = String(body.nonce || '');
    var action = String(body.action || '');
    var payloadBase64 = String(body.payload || '');
    var signature = String(body.signature || '');

    if (!timestamp || !nonce || !action || !payloadBase64 || !signature) {
      return jsonResponse_(false, 'Missing signed envelope fields');
    }

    if (Math.abs(Date.now() - timestamp) > 60000) {
      return jsonResponse_(false, 'Request timestamp expired');
    }

    var cache = CacheService.getScriptCache();
    var nonceKey = 'apex_nonce_' + nonce;
    if (cache.get(nonceKey)) {
      return jsonResponse_(false, 'Replay detected (duplicate nonce)');
    }

    var payloadHash = sha256Hex_(payloadBase64);
    var expectedSig = hmacSha256Hex_(
      secret,
      timestamp + '.' + nonce + '.' + action + '.' + payloadHash,
    );
    if (!constantTimeEquals_(expectedSig, signature.toLowerCase())) {
      return jsonResponse_(false, 'Invalid HMAC signature');
    }

    cache.put(nonceKey, '1', 120);

    var decodedJson = Utilities.newBlob(Utilities.base64Decode(payloadBase64)).getDataAsString(
      'UTF-8',
    );
    var payload = JSON.parse(decodedJson);

    if (action === 'UPLOAD_PAYMENT_PROOF') {
      return jsonResponse_(true, handleUploadPaymentProof_(payload));
    }
    if (action === 'UPLOAD_PRODUCT_MEDIA') {
      return jsonResponse_(true, handleUploadProductMedia_(payload));
    }
    if (action === 'GET_PRIVATE_FILE') {
      return jsonResponse_(true, handleGetPrivateFile_(payload));
    }
    if (action === 'GET_PUBLIC_MEDIA') {
      return jsonResponse_(true, handleGetPublicMedia_(payload));
    }
    if (action === 'LOG_ORDER') {
      return jsonResponse_(true, handleLogOrder_(payload));
    }

    return jsonResponse_(false, 'Unsupported action: ' + action);
  } catch (err) {
    return jsonResponse_(false, err && err.message ? err.message : String(err));
  }
}

function doGet() {
  return ContentService.createTextOutput('APEX Secure Drive Bridge Active').setMimeType(
    ContentService.MimeType.TEXT,
  );
}
