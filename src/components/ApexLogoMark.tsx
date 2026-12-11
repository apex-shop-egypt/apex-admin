import { cn } from '@/utils/format';

export function ApexLogoMark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-bg-commerce select-none', className)}>
      <svg width="20" height="17" viewBox="0 0 28 24" fill="none" aria-hidden="true">
        <path d="M14 2L26 22H20.4L14 11.2L7.6 22H2L14 2Z" fill="#D4AF37" />
        <path d="M14 14.5L18.2 22H9.8L14 14.5Z" fill="#D4AF37" fillOpacity="0.45" />
      </svg>
      <span className="text-xs font-semibold tracking-[0.22em] uppercase">APEX ADMIN</span>
    </span>
  );
}
