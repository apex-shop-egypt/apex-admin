# APEX Admin Platform & Backend API — منصة الإدارة والخادم الخلفي

منصة إدارة متجر **APEX** المستقلة بالكامل عن واجهة العملاء، وتشمل في مجلدها الخلفي `backend-api/` خادم **Cloudflare Workers** + جسر **Google Apps Script**.

## النشر السريع للوحة الإدارة على Cloudflare Pages
1. اربط هذا المستودع في Cloudflare Pages.
2. **Build command:** `npm run build`
3. **Build output directory:** `dist`
4. أضف نفس متغيرات Firebase العامة من `.env.example` في Environment Variables + `VITE_API_BASE_URL` و `VITE_STOREFRONT_URL`.

## نشر السيرفر الخلفي (Cloudflare Workers)
من داخل مجلد `backend-api/`:
```bash
npm install
npx wrangler deploy
```
(تُضاف الأسرار عبر `wrangler secret put` أو من لوحة Cloudflare Workers بدون وضع أي أسرار داخل الكود.)
