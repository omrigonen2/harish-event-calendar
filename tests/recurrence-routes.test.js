import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRecurrenceFixture, ids } from './helpers/recurrence-fixture.js';

const { app, state, reset } = createRecurrenceFixture();
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve)); base = `http://127.0.0.1:${server.address().port}`; });
beforeEach(reset);
after(async () => { await new Promise((resolve) => server.close(resolve)); });
const request = (path, role = 'writer', body) => fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'manual',
  headers: { 'X-Test-Role': role, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const input = () => ({ startDate: '2026-10-04', startTime: '18:00', endDate: '2026-10-04', endTime: '20:00',
  translations: { he: { title: 'סדרה חדשה' } }, pricingType: 'free', recurrence: { frequency: 'weekly', interval: 2, weekdays: [0], endMode: 'count', count: 5 } });

test('creating a series stores one draft, a trusted tenant/owner and local-time rule', async () => {
  const before = state.events.length;
  const response = await request('/admin/harish/events', 'writer', { ...input(), tenantId: '999999999999999999999999', createdBy: ids.otherOwner, status: 'published' });
  assert.equal(response.status, 302);
  assert.equal(state.events.length, before + 1);
  const event = state.events.at(-1);
  assert.equal(String(event.tenantId), ids.tenant); assert.equal(String(event.createdBy), ids.owner);
  assert.equal(event.status, 'draft'); assert.equal(event.recurrence.interval, 2);
  assert.equal(event.startAt.toISOString(), '2026-10-04T15:00:00.000Z');
});

test('invalid schedules retain submitted content and escaped/sanitized descriptions', async () => {
  const body = input(); body.recurrence.weekdays = [1];
  body.translations.he.descriptionHtml = '<p>התוכן נשמר</p><script>window.pwned=1</script>';
  const response = await request('/admin/harish/events', 'writer', body);
  assert.equal(response.status, 400); const html = await response.text();
  assert.match(html, /סדרה חדשה/); assert.match(html, /התוכן נשמר/); assert.match(html, /תאריך האירוע הראשון צריך להתאים/);
  assert.doesNotMatch(html, /<script>window.pwned/); assert.equal(state.events.length, 4);
});

test('own-only editors cannot edit another owner or tenant; scope-all still cannot cross tenants', async () => {
  for (const id of [ids.otherSeries, ids.foreignSeries]) assert.equal((await request(`/admin/harish/events/${id}`, 'writer', input())).status, 404);
  assert.equal((await request(`/admin/harish/events/${ids.otherSeries}`, 'all', input())).status, 302);
  assert.equal((await request(`/admin/harish/events/${ids.foreignSeries}`, 'all', input())).status, 404);
});

test('publishing is independent of editing and acts on the whole series', async () => {
  assert.equal((await request(`/admin/harish/events/${ids.draft}`, 'publisher', input())).status, 403);
  assert.equal((await request(`/admin/harish/events/${ids.draft}/status`, 'writer', { status: 'published' })).status, 403);
  assert.equal((await request(`/admin/harish/events/${ids.draft}/status`, 'publisher', { status: 'published' })).status, 302);
  assert.equal(state.events.find((e) => String(e._id) === ids.draft).status, 'published');
  const html = await (await request('/admin/harish/events', 'publisher')).text();
  assert.doesNotMatch(html, /href="[^"]+\/edit"|data-confirm=/);
});

test('own-only editors delete only their own draft series and the UI reflects this', async () => {
  const html = await (await request('/admin/harish/events')).text();
  assert.doesNotMatch(html, new RegExp(`action="[^" ]+/${ids.series}/delete"`));
  assert.match(html, new RegExp(`action="[^" ]+/${ids.draft}/delete"`));
  assert.equal((await request(`/admin/harish/events/${ids.series}/delete`, 'writer', {})).status, 302);
  assert.ok(state.events.find((e) => String(e._id) === ids.series));
  assert.equal((await request(`/admin/harish/events/${ids.otherSeries}/delete`, 'writer', {})).status, 404);
  await request(`/admin/harish/events/${ids.draft}/delete`, 'writer', {});
  assert.equal(state.events.find((e) => String(e._id) === ids.draft), undefined);
});

test('calendar expands old anchors in the visible period and excludes drafts and other tenants', async () => {
  const response = await request('/c/harish/calendar-events?rangeStart=2026-11-01&rangeEnd=2026-11-30&lang=he&view=month&date=2026-11-10');
  assert.equal(response.status, 200); const data = await response.json();
  assert.equal(data.events.length, 10);
  assert.ok(data.events.every((e) => !e.title.includes('דייר אחר') && !e.title.includes('בטיוטה')));
  const event = data.events[0];
  assert.equal(event.calendarStart, '2026-11-01T18:00');
  assert.match(event.url, /occurrence=2026-11-01/); assert.match(event.url, /date=2026-11-10/);
});

test('weekly Wednesday events end on their occurrence day even with a later series end', async () => {
  const response = await request(`/admin/harish/events/${ids.series}`, 'writer', {
    ...input(),
    startDate: '2026-11-11',
    endDate: '2026-11-11',
    recurrence: { frequency: 'weekly', interval: 1, weekdays: [3], endMode: 'until', until: '2026-12-16' },
  });
  assert.equal(response.status, 302);
  const feed = await request('/c/harish/calendar-events?rangeStart=2026-11-29&rangeEnd=2027-01-09&view=month');
  assert.equal(feed.status, 200);
  const { events } = await feed.json();
  const occurrences = events.filter((event) => event.id.startsWith(`${ids.series}:`));
  assert.deepEqual(occurrences.map(({ calendarStart, calendarEnd }) => [calendarStart, calendarEnd]), [
    ['2026-12-02T18:00', '2026-12-02T20:00'],
    ['2026-12-09T18:00', '2026-12-09T20:00'],
    ['2026-12-16T18:00', '2026-12-16T20:00'],
  ]);
});

test('public occurrence detail and ICS use the selected date, and reject skips/forged dates', async () => {
  const path = `/c/harish/events/${ids.series}`;
  const html = await (await request(`${path}?occurrence=2026-11-01&view=cards&category=music`)).text();
  assert.match(html, /1 בנוב|1 בנו/); assert.match(html, /occurrence=2026-11-01/);
  assert.match(html, /view=cards&amp;category=music/);
  const response = await request(`${path}/ics?occurrence=2026-11-01`);
  assert.equal(response.status, 200); assert.match(await response.text(), /DTSTART:20261101T160000Z/);
  assert.equal((await request(`${path}?occurrence=2026-11-02`)).status, 404);
  state.events[0].recurrence.exceptions = ['2026-11-01'];
  assert.equal((await request(`${path}?occurrence=2026-11-01`)).status, 404);
  assert.equal((await request(`/c/harish/events/${ids.foreignSeries}?occurrence=2026-11-01`)).status, 404);
});

test('public range filters intersect the visible period and suspended tenants remain unavailable', async () => {
  const data = await (await request('/c/harish/calendar-events?rangeStart=2026-11-01&rangeEnd=2026-11-30&from=2026-11-10&to=2026-11-22')).json();
  assert.equal(data.events.length, 4);
  assert.ok(data.events.every((e) => e.start.slice(0, 10) >= '2026-11-10' && e.start.slice(0, 10) <= '2026-11-22'));
  state.tenant.status = 'suspended';
  assert.equal((await request('/c/harish/calendar-events?from=2026-11-01&to=2026-11-30')).status, 404);
});

test('API round-trips recurrence and cannot replace the token tenant', async () => {
  const response = await request('/api/events', 'writer', { ...input(), tenantId: '999999999999999999999999' });
  assert.equal(response.status, 201); const { data } = await response.json();
  assert.equal(data.recurrence.frequency, 'weekly'); assert.equal(data.recurrence.interval, 2);
  assert.equal((await request(`/api/events/${ids.foreignSeries}`)).status, 404);
  assert.equal((await request('/api/events', 'api-reader', input())).status, 403);
});

test('API occurrence reads retain tenant scope and updates preserve or explicitly clear recurrence', async () => {
  const data = await (await request('/api/events/occurrences?from=2026-11-01&to=2026-11-30&status=published')).json();
  assert.equal(data.data.length, 10);
  assert.ok(data.data.every((event) => event.occurrenceId && event.id !== ids.foreignSeries && event.status === 'published'));
  const update = (body) => fetch(`${base}/api/events/${ids.series}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const body = input(); delete body.recurrence;
  const preserved = await update(body);
  assert.equal(preserved.status, 200); assert.equal((await preserved.json()).data.recurrence.frequency, 'weekly');
  const cleared = await update({ ...body, recurrence: { frequency: 'none' } });
  assert.equal(cleared.status, 200); assert.equal((await cleared.json()).data.recurrence, null);
});

test('occurrence search retains metadata filters and cannot replace creator scope', async () => {
  const { listOccurrences } = await import('../src/services/eventService.js');
  const result = await listOccurrences(ids.tenant, { filters: { from: '2026-11-01', to: '2026-11-30', status: 'published', q: 'מוזיקה', creator: ids.otherOwner },
    scopeUserId: ids.owner, tenantSettings: state.settings });
  assert.equal(result.items.length, 5);
  assert.ok(result.items.every((event) => String(event.createdBy) === ids.owner));
  assert.ok(state.queries.some((query) => String(query.createdBy) === ids.owner && query.$or && query.$and));
});

test('dashboard occurrence totals count old recurring anchors within own/all tenant scope', async () => {
  const { getDashboard } = await import('../src/services/dashboardService.js');
  const own = await getDashboard(state.tenant, state.settings, ids.owner);
  const all = await getDashboard(state.tenant, state.settings);
  // Compute the month count from the actual current month rather than freezing
  // process time (the fixture's series ends at the end of 2027).
  assert.equal(all.thisMonth * 2, own.thisMonth * 3);
  assert.equal(all.upcoming, own.upcoming * 2);
  assert.equal(own.published, 1); assert.equal(all.published, 2);
});

test('public cards paginate occurrences and retain page/date context in details and partials', async () => {
  const query = 'view=cards&from=2026-10-01&to=2027-12-31&page=2';
  const html = await (await request('/c/harish?' + query)).text();
  assert.equal((html.match(/class="ev-card"/g) || []).length, 24);
  assert.match(html, /page=2&amp;[^"\n]*occurrence=/);
  assert.match(html, /class="pager__item is-active" aria-current="page"/);
  const partial = await (await request('/c/harish?' + query + '&partial=1')).text();
  assert.doesNotMatch(partial, /<!doctype|partial=1/);
  assert.equal((partial.match(/class="ev-card"/g) || []).length, 24);
});

test('legacy events without stored timezone fall back to the trusted tenant timezone', async () => {
  const { listOccurrences, selectOccurrence } = await import('../src/services/eventService.js');
  Object.assign(state.events[0], { timezone: null, recurrence: null, startAt: new Date('2026-10-25T00:00:00Z'), endAt: null });
  const settings = { timezone: 'America/Chicago', supportedLanguages: ['he'], defaultLanguage: 'he' };
  const result = await listOccurrences(ids.tenant, { filters: { from: '2026-10-24', to: '2026-10-24', q: 'מוזיקה' }, tenantSettings: settings });
  assert.equal(result.items.length, 1); assert.equal(result.items[0].occurrenceDate, '2026-10-24');
  assert.equal(selectOccurrence(state.events[0], '2026-10-24', settings.timezone).occurrenceDate, '2026-10-24');
  assert.equal(selectOccurrence(state.events[0], undefined, settings.timezone).timezone, settings.timezone);
  assert.equal((await request(`/c/harish/events/${ids.series}`)).status, 200);
});

test('free advance-registration events persist both independent links and display them publicly', async () => {
  const body = { ...input(), pricingType: 'free_registration', price: 99,
    registrationType: 'registration', registrationUrl: 'https://signup.example/register', eventPageUrl: 'https://culture.example/details' };
  const response = await request('/api/events', 'writer', body);
  assert.equal(response.status, 201); const { data } = await response.json();
  assert.equal(data.pricing.isFree, true); assert.equal(data.pricing.requiresRegistration, true); assert.equal(data.pricing.price, 0);
  assert.equal(data.eventPageUrl, body.eventPageUrl); assert.equal(data.registration.url, body.registrationUrl);
  const event = state.events.find((item) => String(item._id) === data.id); event.status = 'published';
  const detail = await (await request('/c/harish/events/' + data.id)).text();
  assert.match(detail, /ללא עלות, ברישום מראש/);
  assert.match(detail, /class="btn btn--ghost event-page-link" href="https:\/\/culture.example\/details"/);
  assert.match(detail, /href="https:\/\/signup.example\/register"/);
  const cards = await (await request('/c/harish?view=cards&from=2026-10-01&to=2026-12-31&q=סדרה')).text();
  assert.match(cards, /ללא עלות, ברישום מראש/);
  const edit = await (await request(`/admin/harish/events/${data.id}/edit`)).text();
  assert.match(edit, /value="free_registration" checked/); assert.match(edit, /value="https:\/\/culture.example\/details"/);
});

test('API preserves omitted new fields and supports clearing the event page link and advance registration', async () => {
  Object.assign(state.events[0], { eventPageUrl: 'https://culture.example/details' });
  state.events[0].pricing.requiresRegistration = true;
  const body = input(); delete body.pricingType; body.isFree = true;
  const update = (value) => fetch(`${base}/api/events/${ids.series}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  const kept = await (await update(body)).json();
  assert.equal(kept.data.eventPageUrl, 'https://culture.example/details'); assert.equal(kept.data.pricing.requiresRegistration, true);
  const cleared = await (await update({ ...body, eventPageUrl: '', pricing: { requiresRegistration: false } })).json();
  assert.equal(cleared.data.eventPageUrl, ''); assert.equal(cleared.data.pricing.requiresRegistration, false);
});

test('invalid external event links are rejected without overwriting events; validation retains the form', async () => {
  for (const eventPageUrl of ['javascript:alert(1)', 'data:text/html,hello', '//evil.example', 'https://user:password@example.com']) {
    const result = await request('/api/events', 'writer', { ...input(), eventPageUrl });
    assert.equal(result.status, 400); assert.equal(state.events.length, 4);
  }
  const response = await request('/admin/harish/events', 'writer', { ...input(), eventPageUrl: 'invalid' });
  assert.equal(response.status, 400); const html = await response.text();
  assert.match(html, /סדרה חדשה/); assert.match(html, /יש להזין קישור תקין לדף האירוע/);
});
