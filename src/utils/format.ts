import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatEgp(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return '0 ج.م';
  return `${new Intl.NumberFormat('en-US').format(Math.round(amount))} ج.م`;
}
