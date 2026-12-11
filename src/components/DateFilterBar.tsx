import { cn } from '@/utils/format';
import type { DateRangeFilterState, DateRangePreset } from '@/utils/adminMetrics';

const PRESETS: Array<{ key: DateRangePreset; label: string }> = [
  { key: 'all', label: 'الكل' },
  { key: 'today', label: 'اليوم' },
  { key: '7d', label: 'آخر 7 أيام' },
  { key: 'this_month', label: 'هذا الشهر' },
  { key: 'prev_month', label: 'الشهر الماضي' },
  { key: 'custom', label: 'نطاق مخصص' },
];

export function DateFilterBar({
  value,
  onChange,
}: {
  value: DateRangeFilterState;
  onChange: (next: DateRangeFilterState) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {PRESETS.map((p) => (
        <button
          key={p.key}
          type="button"
          onClick={() => onChange({ ...value, preset: p.key })}
          className={cn(
            'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
            value.preset === p.key
              ? 'bg-apex-obsidian text-bg-commerce'
              : 'border border-border-hairline bg-white text-ink-secondary hover:text-ink-primary',
          )}
        >
          {p.label}
        </button>
      ))}
      {value.preset === 'custom' ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            aria-label="من تاريخ"
            value={value.customStart}
            onChange={(e) => onChange({ ...value, customStart: e.target.value })}
            className="rounded-xl border border-border-hairline bg-white px-2.5 py-1.5"
          />
          <span className="text-ink-muted">إلى</span>
          <input
            type="date"
            aria-label="إلى تاريخ"
            value={value.customEnd}
            onChange={(e) => onChange({ ...value, customEnd: e.target.value })}
            className="rounded-xl border border-border-hairline bg-white px-2.5 py-1.5"
          />
        </div>
      ) : null}
    </div>
  );
}
