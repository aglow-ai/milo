import { randomUUID } from 'node:crypto';

export function generateId(prefix?: string): string {
  const id = randomUUID().replace(/-/g, '');
  return prefix ? `${prefix}_${id.slice(0, 16)}` : id;
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatLocalDateTime(
  timestampMs: number,
  timezone = 'Asia/Shanghai',
): string {
  const date = new Date(timestampMs);
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('weekday')} ${get('hour')}:${get('minute')}`;
}

export function formatLocalDate(
  timestampMs: number,
  timezone = 'Asia/Shanghai',
): string {
  const date = new Date(timestampMs);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function getDayBoundsMs(
  timestampMs: number,
  timezone = 'Asia/Shanghai',
): { start: number; end: number } {
  const dateStr = formatLocalDate(timestampMs, timezone);
  // Compute UTC offset for that date in the target timezone
  const offset = getTimezoneOffsetString(timestampMs, timezone);
  const start = Date.parse(`${dateStr}T00:00:00${offset}`);
  const end = start + 24 * 60 * 60 * 1000 - 1;
  return { start, end };
}

export function getTimezoneOffsetString(
  timestampMs: number,
  timezone = 'Asia/Shanghai',
): string {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'longOffset',
    });
    const part = dtf.formatToParts(new Date(timestampMs)).find((p) => p.type === 'timeZoneName');
    const raw = part?.value ?? 'GMT+08:00';
    if (raw === 'GMT' || raw === 'UTC') return '+00:00';
    const match = raw.match(/GMT([+-]\d{2}:\d{2})/);
    return match ? match[1] : '+08:00';
  } catch {
    return '+08:00';
  }
}

/**
 * Generates a compact 7-day calendar anchor table so the LLM never miscalculates
 * relative Chinese dates like "明天", "后天", "下周三".
 */
export function buildDateAnchorBlock(
  nowMs: number,
  timezone = 'Asia/Shanghai',
): string {
  const offset = getTimezoneOffsetString(nowMs, timezone);
  const lines: string[] = [
    `当前时间：${formatLocalDateTime(nowMs, timezone)} (${timezone}, UTC${offset})`,
    '未来 10 天日期锚点：',
  ];

  const { start: todayStart } = getDayBoundsMs(nowMs, timezone);
  for (let i = 0; i < 10; i++) {
    const ts = todayStart + i * 24 * 60 * 60 * 1000 + 12 * 3600 * 1000;
    const d = new Date(ts);
    const localDate = formatLocalDate(ts, timezone);
    const weekdayIdx = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' })
        .format(d)
        .replace('Sun', '0')
        .replace('Mon', '1')
        .replace('Tue', '2')
        .replace('Wed', '3')
        .replace('Thu', '4')
        .replace('Fri', '5')
        .replace('Sat', '6'),
    );
    const label = i === 0 ? '今天' : i === 1 ? '明天' : i === 2 ? '后天' : '';
    const zhWeek = WEEKDAYS_ZH[weekdayIdx] ?? '';
    lines.push(`- ${localDate} ${zhWeek}${label ? ` (${label})` : ''}`);
  }
  return lines.join('\n');
}

export function parseIsoToMs(input: string | number | null | undefined, timezone = 'Asia/Shanghai'): number | null {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number') return Number.isFinite(input) ? Math.trunc(input) : null;

  const trimmed = input.trim();
  // If ISO string already has timezone offset or Z
  if (/[Zz]$|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  // If date-only YYYY-MM-DD
  const offset = getTimezoneOffsetString(Date.now(), timezone);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T09:00:00${offset}`);
    return Number.isNaN(parsed) ? null : parsed;
  }
  // If naive YYYY-MM-DDTHH:mm(:ss)?
  const normalized = trimmed.replace(' ', 'T');
  const parsed = Date.parse(`${normalized}${offset}`);
  return Number.isNaN(parsed) ? null : parsed;
}
