import { getServiceAccountAccessToken } from '@/security/serviceAccountAuth';
import type { AtomicWriteOp, Env, FirestoreStore, StoredDoc } from '@/types';
import { ApiError, ConcurrencyConflictError } from '@/utils/errors';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreRawDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

const ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export function encodeFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (typeof val === 'string') {
    if (ISO_TIMESTAMP_REGEX.test(val)) {
      return { timestampValue: val };
    }
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeFirestoreDocument<T>(doc: FirestoreRawDocument): StoredDoc<T> {
  const segments = doc.name.split('/');
  const id = segments[segments.length - 1] ?? '';
  const data = decodeFirestoreValue({ mapValue: { fields: doc.fields ?? {} } }) as T;
  return {
    id,
    data,
    updateTime: doc.updateTime,
  };
}

export class FirestoreRestStore implements FirestoreStore {
  private readonly projectId: string;
  private readonly clientEmail: string;
  private readonly privateKey: string;

  constructor(env: Env) {
    this.projectId = env.FIREBASE_PROJECT_ID;
    this.clientEmail = env.FIREBASE_CLIENT_EMAIL ?? '';
    this.privateKey = env.FIREBASE_PRIVATE_KEY ?? '';
  }

  private get baseDocsUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents`;
  }

  private docResourceName(collection: string, id: string): string {
    return `projects/${this.projectId}/databases/(default)/documents/${collection}/${id}`;
  }

  private async token(): Promise<string> {
    return getServiceAccountAccessToken(this.clientEmail, this.privateKey);
  }

  async getDoc<T>(collection: string, id: string): Promise<StoredDoc<T> | null> {
    const accessToken = await this.token();
    const res = await fetch(
      `${this.baseDocsUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (res.status === 404) return null;
    if (!res.ok) {
      throw new ApiError(502, 'FIRESTORE_READ_ERROR', 'تعذر قراءة البيانات من قاعدة البيانات.');
    }

    const raw = (await res.json()) as FirestoreRawDocument;
    return decodeFirestoreDocument<T>(raw);
  }

  async listDocs<T>(collection: string): Promise<Array<StoredDoc<T>>> {
    const accessToken = await this.token();
    const items: Array<StoredDoc<T>> = [];
    let pageToken = '';

    do {
      const qs = pageToken
        ? `?pageSize=100&pageToken=${encodeURIComponent(pageToken)}`
        : '?pageSize=100';
      const res = await fetch(`${this.baseDocsUrl}/${encodeURIComponent(collection)}${qs}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!res.ok) {
        throw new ApiError(502, 'FIRESTORE_LIST_ERROR', 'تعذر جلب السجلات من قاعدة البيانات.');
      }

      const json = (await res.json()) as {
        documents?: FirestoreRawDocument[];
        nextPageToken?: string;
      };
      for (const d of json.documents ?? []) {
        items.push(decodeFirestoreDocument<T>(d));
      }
      pageToken = json.nextPageToken ?? '';
    } while (pageToken);

    return items;
  }

  async commit(writes: AtomicWriteOp[]): Promise<void> {
    if (writes.length === 0) return;

    const accessToken = await this.token();
    const restWrites = writes.map((op) => {
      const currentDocument =
        op.precondition?.updateTime !== undefined
          ? { updateTime: op.precondition.updateTime }
          : op.precondition?.exists !== undefined
            ? { exists: op.precondition.exists }
            : undefined;

      if (op.type === 'delete') {
        return {
          delete: this.docResourceName(op.collection, op.id),
          ...(currentDocument ? { currentDocument } : {}),
        };
      }

      const encoded = encodeFirestoreValue(op.data);
      const fields = 'mapValue' in encoded ? (encoded.mapValue.fields ?? {}) : {};
      return {
        update: {
          name: this.docResourceName(op.collection, op.id),
          fields,
        },
        ...(currentDocument ? { currentDocument } : {}),
      };
    });

    const res = await fetch(`${this.baseDocsUrl}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes: restWrites }),
    });

    if (res.status === 409) {
      throw new ConcurrencyConflictError();
    }

    if (!res.ok) {
      const bodyText = await res.text();
      if (
        bodyText.includes('FAILED_PRECONDITION') ||
        bodyText.includes('ABORTED') ||
        bodyText.includes('ALREADY_EXISTS')
      ) {
        throw new ConcurrencyConflictError();
      }
      throw new ApiError(502, 'FIRESTORE_COMMIT_ERROR', 'تعذر حفظ العملية ذرياً في قاعدة البيانات.');
    }
  }
}
