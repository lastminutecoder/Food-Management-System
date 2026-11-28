export const BDT_TIME_ZONE = 'Asia/Dhaka';
export const BDT_TIME_ZONE_LABEL = 'BDT (Asia/Dhaka · UTC+06:00)';

function toValidDate(input?: string | Date): Date | null {
  if (!input) return null;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatBdtTime(
  input?: string | Date,
  options: { includeSeconds?: boolean; withSuffix?: boolean } = {}
): string {
  const { includeSeconds = true, withSuffix = true } = options;
  const d = toValidDate(input);
  if (!d) return '—';

  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: BDT_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: true,
  }).format(d);

  return withSuffix ? `${formatted} BDT` : formatted;
}

export function formatBdtDateTime(
  input?: string | Date,
  options: { includeSeconds?: boolean; withSuffix?: boolean } = {}
): string {
  const { includeSeconds = true, withSuffix = true } = options;
  const d = toValidDate(input);
  if (!d) return '—';

  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: BDT_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: true,
  }).format(d);

  return withSuffix ? `${formatted} BDT` : formatted;
}

export function formatBdtDate(input?: string | Date): string {
  const d = toValidDate(input);
  if (!d) return '—';

  return new Intl.DateTimeFormat('en-US', {
    timeZone: BDT_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  }).format(d);
}

export function getBdtHourBucket(input: string | Date): string | null {
  const d = toValidDate(input);
  if (!d) return null;

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BDT_TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);

  const hourPart = parts.find((p) => p.type === 'hour')?.value;
  if (!hourPart) return null;
  const normalizedHour = String(Number(hourPart) % 24).padStart(2, '0');
  return `${normalizedHour}:00`;
}
