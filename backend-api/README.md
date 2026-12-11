# APEX Cloudflare Workers Backend API

سيرفر الـ API الآمن لمتجر **APEX** (حساب الأسعار، حجز المخزون ذرياً عبر Firestore Transactions، التوثيق عبر Firebase ID Token، وحفظ إثباتات الدفع الخاصة في Google Drive عبر Apps Script).

## النشر على Cloudflare Workers
```bash
npm install
npx wrangler login
npx wrangler secret put FIREBASE_CLIENT_EMAIL
npx wrangler secret put FIREBASE_PRIVATE_KEY
npx wrangler secret put GAS_WEBAPP_URL
npx wrangler secret put GAS_SHARED_SECRET
npx wrangler deploy
```
