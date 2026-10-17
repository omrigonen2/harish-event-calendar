// Shared by the server and the browser preview. Calendar arithmetic uses civil
// dates, never milliseconds between occurrences, so local times survive DST.
const DAY = 86400000;
const formatters = new Map();

function invalid(code = 'invalid') {
  const error = new Error(`recurrence.${code}`);
  error.code = 'INVALID_RECURRENCE';
  error.status = 400;
  throw error;
}

export function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function zonedParts(value, timezone = 'Asia/Jerusalem') {
  if (!formatters.has(timezone)) {
    formatters.set(timezone, new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }));
  }
  const parts = Object.fromEntries(formatters.get(timezone).formatToParts(new Date(value)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function localDateTime(date, time = '00:00', timezone = 'Asia/Jerusalem') {
  if (!isDateKey(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) invalid('invalidDates');
  const wall = Date.parse(`${date}T${time}:00Z`);
  // Try the offsets on both sides of a possible clock change; for a repeated
  // time select the earlier instant. A nonexistent spring time is rejected.
  const candidates = new Set();
  for (const shift of [-DAY, 0, DAY]) {
    const sample = wall + shift;
    const p = zonedParts(sample, timezone);
    const offset = Date.parse(`${p.date}T${p.time}:00Z`) - sample;
    const candidate = wall - offset;
    const check = zonedParts(candidate, timezone);
    if (check.date === date && check.time === time) candidates.add(candidate);
  }
  if (!candidates.size) invalid('invalidDates');
  return new Date(Math.min(...candidates));
}

export function addDays(date, days) {
  if (!isDateKey(date) || !Number.isInteger(days)) invalid('invalidDates');
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
}

function integer(value, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) invalid();
  return number;
}

export function normalizeRecurrence(raw, startAt, timezone = 'Asia/Jerusalem') {
  if (!raw || raw.frequency === 'none') return null;
  if (!['daily', 'weekly', 'monthly'].includes(raw.frequency)) invalid();
  const start = zonedParts(startAt, timezone).date;
  const weekday = new Date(start).getUTCDay();
  const rule = { frequency: raw.frequency, interval: integer(raw.interval ?? 1, 1, 52), timezone };
  if (rule.frequency === 'weekly') {
    const selected = raw.weekdays === undefined ? [weekday] : Array.isArray(raw.weekdays) ? raw.weekdays : [raw.weekdays];
    rule.weekdays = [...new Set(selected.map((d) => integer(d, 0, 6)))].sort();
    if (!rule.weekdays.length || !rule.weekdays.includes(weekday)) invalid('startMismatch');
  }
  if (rule.frequency === 'monthly') {
    rule.monthlyMode = raw.monthlyMode || 'day';
    if (!['day', 'ordinal'].includes(rule.monthlyMode)) invalid();
    if (rule.monthlyMode === 'day') rule.monthDay = integer(raw.monthDay ?? Number(start.slice(8)), 1, 31);
    else {
      rule.ordinal = integer(raw.ordinal ?? Math.ceil(Number(start.slice(8)) / 7), -1, 5);
      if (rule.ordinal === 0) invalid();
      rule.weekday = integer(raw.weekday ?? weekday, 0, 6);
    }
    if (!matchesDate(start, start, rule)) invalid('startMismatch');
  }
  rule.endMode = raw.endMode || 'never';
  if (!['never', 'until', 'count'].includes(rule.endMode)) invalid();
  if (rule.endMode === 'until') {
    if (!isDateKey(raw.until) || raw.until < start) invalid('invalidUntil');
    rule.until = raw.until;
  }
  if (rule.endMode === 'count') rule.count = integer(raw.count, 1, 1000);
  const exceptions = Array.isArray(raw.exceptions) ? raw.exceptions : String(raw.exceptions || '').split(/[\s,]+/).filter(Boolean);
  if (exceptions.length > 200 || exceptions.some((d) => !isDateKey(d) || d < start)) invalid('invalidExceptions');
  rule.exceptions = [...new Set(exceptions)].sort();
  return rule;
}

function matchesDate(date, anchor, rule) {
  const dayDelta = Math.round((Date.parse(date) - Date.parse(anchor)) / DAY);
  const d = new Date(date);
  if (rule.frequency === 'daily') return dayDelta % rule.interval === 0;
  if (rule.frequency === 'weekly') {
    // Weeks start Sunday, consistently with the Hebrew calendar UI.
    const week = Math.floor((dayDelta + new Date(anchor).getUTCDay()) / 7);
    return week % rule.interval === 0 && rule.weekdays.includes(d.getUTCDay());
  }
  const a = new Date(anchor);
  const months = (d.getUTCFullYear() - a.getUTCFullYear()) * 12 + d.getUTCMonth() - a.getUTCMonth();
  if (months % rule.interval !== 0) return false;
  if (rule.monthlyMode === 'day') return d.getUTCDate() === rule.monthDay;
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return d.getUTCDay() === rule.weekday && (rule.ordinal === -1
    ? d.getUTCDate() + 7 > lastDay : Math.ceil(d.getUTCDate() / 7) === rule.ordinal);
}

export function expandOccurrences(event, { from, to, limit = 2000 } = {}) {
  const startAt = new Date(event.startAt);
  const lower = new Date(from);
  const upper = new Date(to);
  if (!Number.isFinite(+lower) || !Number.isFinite(+upper) || upper < lower || upper - lower > DAY * 1096) invalid('invalidRange');
  const raw = event.recurrence;
  const timezone = raw?.timezone || event.timezone || 'Asia/Jerusalem';
  const anchor = zonedParts(startAt, timezone);
  const end = event.endAt ? zonedParts(event.endAt, timezone) : null;
  const durationDays = end ? Math.round((Date.parse(end.date) - Date.parse(anchor.date)) / DAY) : 0;
  const result = [];
  const push = (date, start, finish) => {
    if (start <= upper && (finish || start) >= lower) result.push({
      ...event, startAt: start, endAt: finish, occurrenceDate: date,
      occurrenceId: `${event._id || 'preview'}:${date}`,
    });
  };
  if (!raw || raw.frequency === 'none') {
    push(anchor.date, startAt, event.endAt ? new Date(event.endAt) : null);
    return result;
  }
  const rule = normalizeRecurrence(raw, startAt, timezone);
  const last = zonedParts(upper, timezone).date;
  const firstVisible = addDays(zonedParts(lower, timezone).date, -durationDays - 1);
  // Count-limited series must count from their anchor, even for a later query.
  // Other rules can jump directly to the requested window.
  let date = rule.endMode === 'count' ? anchor.date : (firstVisible > anchor.date ? firstVisible : anchor.date);
  let count = 0;
  const excluded = new Set(rule.exceptions);
  for (; date <= last && result.length < limit; date = addDays(date, 1)) {
    if (rule.until && date > rule.until) break;
    if (!matchesDate(date, anchor.date, rule)) continue;
    let start, finish;
    try {
      start = localDateTime(date, anchor.time, timezone);
      finish = end ? localDateTime(addDays(date, durationDays), end.time, timezone) : null;
    } catch {
      continue; // Nonexistent DST wall times are skipped and do not count.
    }
    count++;
    if (rule.count && count > rule.count) break;
    if (!excluded.has(date)) push(date, start, finish);
  }
  return result;
}

export function recurrenceSummary(rule, t) {
  if (!rule || rule.frequency === 'none') return t('recurrence.none');
  let text = t(`recurrence.every.${rule.frequency}`).replace('{interval}', rule.interval);
  if (rule.frequency === 'weekly') text += ' · ' + rule.weekdays.map((d) => t(`weekday.${d}`)).join(', ');
  if (rule.frequency === 'monthly') text += ' · ' + (rule.monthlyMode === 'ordinal'
    ? `${t(`weekday.${rule.weekday}`)} ${t(`ordinal.${rule.ordinal}`)}` : t('recurrence.dayNumber').replace('{day}', rule.monthDay));
  if (rule.endMode === 'until') text += ' · ' + t('recurrence.untilSummary').replace('{date}', rule.until);
  if (rule.endMode === 'count') text += ' · ' + t('recurrence.countSummary').replace('{count}', rule.count);
  return text;
}
