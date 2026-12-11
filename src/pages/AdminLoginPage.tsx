import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { ApexLogoMark } from '@/components/ApexLogoMark';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export function AdminLoginPage() {
  const { isLiveFirebase, status, errorAr, loginAdmin, sendAdminPasswordReset } = useAdminAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'authorized') {
      navigate('/', { replace: true });
    }
  }, [status, navigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      const ok = await loginAdmin(email, password);
      if (ok && !isLiveFirebase) {
        setNotice(
          'وضع معاينة — أضف VITE_FIREBASE_API_KEY في admin/.env.local لتفعيل الدخول الحقيقي عبر Firebase.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async () => {
    if (!email.trim()) {
      setNotice('أدخل البريد الإلكتروني للمدير أولاً لاستعادة كلمة المرور.');
      return;
    }
    try {
      await sendAdminPasswordReset(email);
      setNotice('تم إرسال رابط استعادة كلمة المرور لبريد الإدارة.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'تعذر إرسال رابط الاستعادة.');
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-apex-obsidian px-4">
      <div className="w-full max-w-md rounded-[24px] border border-white/10 bg-white p-7 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <span className="inline-flex rounded-full bg-apex-obsidian px-3 py-1">
            <ApexLogoMark />
          </span>
          <Lock className="h-4 w-4 text-ink-muted" />
        </div>

        <div>
          <h1 className="text-2xl font-semibold text-ink-primary">دخول لوحة الإدارة</h1>
          <p className="mt-1 text-xs text-ink-secondary">
            مخصص لمديري متجر APEX المعتمدين فقط (محمي عبر Firebase ID Token + Role Check).
          </p>
        </div>

        <form onSubmit={(ev) => void handleSubmit(ev)} className="space-y-4 text-xs sm:text-sm">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">
              البريد الإلكتروني للمدير
            </label>
            <input
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3.5 py-2.5 text-start"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">كلمة المرور</label>
            <input
              type="password"
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3.5 py-2.5 text-start"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-apex-obsidian py-3 text-sm font-semibold text-apex-gold cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'جاري التحقق...' : 'تسجيل الدخول'}
          </button>
        </form>

        {errorAr ? (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
            {errorAr}
          </p>
        ) : null}

        {notice ? (
          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{notice}</p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline pt-3 text-xs">
          <button
            type="button"
            onClick={() => void handleReset()}
            className="text-ink-secondary underline cursor-pointer"
          >
            نسيت كلمة المرور؟
          </button>
          {!isLiveFirebase ? (
            <Link to="/" className="text-ink-secondary underline">
              معاينة هيكل لوحة الإدارة
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
