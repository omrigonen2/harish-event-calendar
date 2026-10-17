// A selected occurrence is exported as an independent event (RFC 5545).
import { zonedParts, addDays } from '../../public/js/recurrence.js';
function pad(n) {
  return String(n).padStart(2, '0');
}

function toIcsDate(date) {
  const d = new Date(date);
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

function escapeText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

export function buildEventIcs({ uid, title, description, start, end, url, location, allDay = false, timezone }) {
  const dtEnd = end || new Date(new Date(start).getTime() + 60 * 60 * 1000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//City Events Calendar//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toIcsDate(new Date())}`,
    allDay ? `DTSTART;VALUE=DATE:${zonedParts(start, timezone).date.replace(/-/g, '')}` : `DTSTART:${toIcsDate(start)}`,
    allDay ? `DTEND;VALUE=DATE:${addDays(zonedParts(end || start, timezone).date, 1).replace(/-/g, '')}` : `DTEND:${toIcsDate(dtEnd)}`,
    `SUMMARY:${escapeText(title)}`,
    `DESCRIPTION:${escapeText(description)}`,
    url ? `URL:${escapeText(url)}` : '',
    location ? `LOCATION:${escapeText(location)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.join('\r\n');
}
