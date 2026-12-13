const naira2 = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const naira0 = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const plain = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 2 });

/** ₦1,234.50, always with the naira sign, never "NGN". */
export function naira(value: number | null | undefined): string {
  return naira2.format(value ?? 0).replace('NGN', '₦');
}

/** ₦1,235, whole naira, for headline figures and limits. */
export function nairaFlat(value: number | null | undefined): string {
  return naira0.format(Math.round(value ?? 0)).replace('NGN', '₦');
}

/** ₦1.5M / ₦250k / ₦900, for tight spaces. */
export function nairaShort(value: number | null | undefined): string {
  const v = value ?? 0;
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${sign}₦${trim(a / 1_000_000, a % 1_000_000 === 0 ? 0 : 1)}M`;
  if (a >= 1_000) return `${sign}₦${trim(a / 1_000, a % 1_000 === 0 ? 0 : 1)}k`;
  return `${sign}₦${Math.round(a)}`;
}

function trim(n: number, digits: number): string {
  return n.toFixed(digits).replace(/\.0$/, '');
}

export function plainNumber(value: number): string {
  return plain.format(value);
}

/** "17%", "12.5%", never a rate rounded into something the customer is not charged. */
export function ratePct(pct: number): string {
  const rounded = Math.round(pct * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : String(rounded)}%`;
}

/** A fraction (0.17) as a percentage label ("17%"). */
export function rateOf(fraction: number): string {
  return ratePct(fraction * 100);
}

// ── Amount input ────────────────────────────────────────────────────────────

/** Keeps digits and adds thousands separators as the user types: "1500000" → "1,500,000". */
export function formatAmountInput(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
  return digits ? Number(digits).toLocaleString('en-NG') : '';
}

/**
 * Like formatAmountInput, but a decimal point is allowed: "1234.5" → "1,234.5".
 * A trailing point stays while typing, so "12." can become "12.5".
 */
export function formatNumberInput(raw: string, maxDecimals = 2): string {
  const clean = raw.replace(/[^\d.]/g, '');
  const dot = clean.indexOf('.');
  const whole = formatAmountInput(dot < 0 ? clean : clean.slice(0, dot));
  if (dot < 0 || maxDecimals <= 0) return whole;
  const fraction = clean.slice(dot + 1).replace(/\./g, '').slice(0, maxDecimals);
  return `${whole || '0'}.${fraction}`;
}

/** A number for display with thousands separators: 1500000 → "1,500,000", 12.5 → "12.5". */
export function formatNumber(value: number | null | undefined, maxDecimals = 2): string {
  if (value == null || !Number.isFinite(value)) return '';
  return value.toLocaleString('en-NG', { maximumFractionDigits: maxDecimals });
}

/**
 * Adds thousands separators to naira amounts inside server-written text, so
 * entries saved before the server grouped its figures read the same as new
 * ones: "₦200000.00" → "₦200,000.00", "₦-1500.00" → "-₦1,500.00".
 */
export function groupNairaInText(text: string): string {
  if (!text.includes('₦')) return text;
  return text.replace(/₦(-?)(\d+)(?![\d,])/g, (_, minus: string, whole: string) =>
    `${minus}₦${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`,
  );
}

export function parseAmount(raw: string): number {
  const n = Number(raw.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

// ── Dates ───────────────────────────────────────────────────────────────────

const dayFmt = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-NG', { hour: 'numeric', minute: '2-digit' });
const monthYearFmt = new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric' });

const toDate = (d: string | Date) => (d instanceof Date ? d : new Date(d));

export const asDay = (d?: string | Date | null) => (d ? dayFmt.format(toDate(d)) : '-');
export const asTime = (d?: string | Date | null) => (d ? timeFmt.format(toDate(d)) : '-');
export const asDayTime = (d?: string | Date | null) => (d ? `${asDay(d)}, ${asTime(d)}` : '-');
export const asMonthYear = (d?: string | Date | null) => (d ? monthYearFmt.format(toDate(d)) : '-');

export function relative(d?: string | Date | null): string {
  if (!d) return '-';
  const diff = Date.now() - toDate(d).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'Just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days}d ago`;
  return asDay(d);
}

export const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`;

/** ISO date (yyyy-mm-dd) for a local date. */
export function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ── People ──────────────────────────────────────────────────────────────────

export function initialsOf(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'K9';
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export const firstName = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] ?? '';

/** "••••••• 1234" from the last four digits the server sends. */
/** The server sends BVN/NIN already masked ("*******8901"); show only the last four, our way. */
export const maskLast4 = (last4?: string | null) => (last4 ? `••••••• ${last4.slice(-4)}` : '-');

export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 1) return email;
  const name = email.slice(0, at);
  const shown = name.slice(0, 2);
  return `${shown}${'*'.repeat(Math.max(0, name.length - shown.length))}${email.slice(at)}`;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
