import { useMemo, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { useAdminData } from '@/contexts/AdminDataContext';
import { adminApi } from '@/services/adminApi';

export function AdminActivityLogsPage() {
  const { snapshot, refreshData } = useAdminData();
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return snapshot.activityLogs;
    return snapshot.activityLogs.filter(
      (log) =>
        log.action.toLowerCase().includes(q) ||
        log.entityType.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q) ||
        log.adminEmail.toLowerCase().includes(q),
    );
  }, [snapshot.activityLogs, query]);

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-2">
        <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
          AUDIT TRAIL
        </p>
        <h2 className="text-2xl font-semibold text-ink-primary">سجل النشاط الإداري</h2>
        <p className="text-xs sm:text-sm text-ink-secondary">
          سجل غير قابل للتعديل لكافة عمليات الإدارة (تأكيد/رفض الطلبات، تعديلات الأسعار، المخزون،
          الكوبونات، والإعدادات).
        </p>
      </section>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="تصفية حسب الإجراء، النوع، أو البريد..."
          className="w-full rounded-full border border-border-hairline bg-white py-2.5 ps-10 pe-4 text-xs"
        />
      </div>

      {notice ? (
        <p
          className={`rounded-xl border p-3 text-xs ${
            notice.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {notice.msg}
        </p>
      ) : null}

      <section className="rounded-[22px] border border-border-hairline bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-ink-muted">
            لا توجد سجلات نشاط مسجلة بعد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-bg-commerce text-ink-secondary">
                <tr>
                  <th className="p-3 text-start">المسؤول</th>
                  <th className="p-3 text-start">الإجراء</th>
                  <th className="p-3 text-start">الكيان</th>
                  <th className="p-3 text-start">القيمة السابقة ← الجديدة</th>
                  <th className="p-3 text-start">التوقيت</th>
                  <th className="p-3 text-start">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {filtered.slice(0, 100).map((log) => (
                  <tr key={log.logId} className="hover:bg-bg-commerce/40">
                    <td className="p-3 text-ink-secondary" dir="ltr">
                      {log.adminEmail}
                    </td>
                    <td className="p-3 font-semibold text-ink-primary" dir="ltr">
                      {log.action}
                    </td>
                    <td className="p-3 text-ink-secondary" dir="ltr">
                      {log.entityType}:{log.entityId}
                    </td>
                    <td className="p-3 text-[11px] text-ink-muted max-w-xs truncate" dir="ltr">
                      {JSON.stringify(log.previousValue)} → {JSON.stringify(log.newValue)}
                    </td>
                    <td className="p-3 text-ink-muted">
                      {new Date(log.timestamp).toLocaleString('ar-EG')}
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        aria-label="حذف السجل"
                        onClick={() => {
                          if (!window.confirm('هل تريد حذف هذا السجل؟')) return;
                          void adminApi
                            .deleteActivityLog(log.logId)
                            .then(() => refreshData())
                            .then(() => setNotice({ ok: true, msg: 'تم حذف السجل بنجاح.' }))
                            .catch((err) =>
                              setNotice({
                                ok: false,
                                msg: err instanceof Error ? err.message : 'تعذر الحذف',
                              }),
                            );
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-red-200 px-2.5 py-1 text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
