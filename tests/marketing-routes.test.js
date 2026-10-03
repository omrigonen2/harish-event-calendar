import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFixtureApp, ids } from './helpers/fixture.js';

const { app, state, cleanup } = createFixtureApp();
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((resolve) => server.close(resolve)); cleanup(); });
const generate = (body, permission = '') => fetch(`${base}/admin/harish/ai/marketing`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-Permissions': permission }, body: JSON.stringify(body),
});

test('single-event marketing uses scoped facts, public link, instructions, and exact footer', async () => {
  const response = await generate({ mode: 'event', eventId: ids.event, language: 'he', platform: 'whatsapp', includeCalendarLink: 'on' });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /הצטרפו לקהילה שלנו/); assert.match(html, /https:\/\/chat.example\/community/);
  const call = state.calls.at(-1);
  assert.match(call.messages[0].content, /Keep it concise/);
  assert.match(call.messages[1].content, /https:\/\/tickets.example\/show/);
  assert.match(call.messages[1].content, /calendar.example\/c\/harish\/events/);
  assert.doesNotMatch(call.messages[1].content, /אירוע של משתמש אחר/);
  assert.equal(state.audits.at(-1).entityType, 'event');
});

test('own-only marketer cannot select another owner or another tenant', async () => {
  const count = state.calls.length;
  for (const eventId of [ids.otherEvent, ids.foreignEvent]) {
    assert.equal((await generate({ mode: 'event', eventId })).status, 404);
  }
  assert.equal(state.calls.length, count);
});

test('marketing permission is enforced on GET and POST', async () => {
  assert.equal((await fetch(`${base}/admin/harish/ai/marketing`, { headers: { 'X-Test-Permissions': 'none' } })).status, 403);
  assert.equal((await generate({ mode: 'event', eventId: ids.event }, 'none')).status, 403);
});

test('manager may choose another owner but cannot cross tenant boundary', async () => {
  assert.equal((await generate({ mode: 'event', eventId: ids.otherEvent }, 'manager')).status, 200);
  assert.equal((await generate({ mode: 'event', eventId: ids.foreignEvent }, 'manager')).status, 404);
});

test('draft marketing omits a public event link', async () => {
  assert.equal((await generate({ mode: 'event', eventId: ids.draft, includeCalendarLink: 'on' })).status, 200);
  assert.doesNotMatch(state.calls.at(-1).messages[1].content, /calendar.example\/c\//);
});

test('unsupported selections and invalid dates never invoke AI', async () => {
  const count = state.calls.length;
  for (const body of [{ mode: 'event' }, { mode: 'event', eventId: ids.event, language: 'xx' },
    { mode: 'event', eventId: ids.event, platform: 'unknown' }, { mode: 'range', from: '2026-12-31', to: '2026-01-01' }]) {
    assert.equal((await generate(body)).status, 400);
  }
  assert.equal(state.calls.length, count);
});

test('range marketing respects owner scope and excludes drafts', async () => {
  assert.equal((await generate({ mode: 'range', platform: 'facebook' })).status, 200);
  const prompt = state.calls.at(-1).messages[1].content;
  assert.doesNotMatch(prompt, /אירוע של משתמש אחר|סדנה חדשה בטיוטה|אירוע של דייר אחר/);
  assert.ok(state.queries.some((q) => q.status === 'published' && String(q.createdBy) === ids.owner));
});

test('empty filtered collections show a useful error without an AI call', async () => {
  const count = state.calls.length;
  const response = await generate({ mode: 'range', from: '2030-01-01', to: '2030-01-02' });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /לא נמצאו אירועים/);
  assert.equal(state.calls.length, count);
});

test('manager can save persistent marketing instructions; ordinary marketer cannot', async () => {
  const request = (permission) => fetch(`${base}/admin/harish/settings/ai`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Test-Permissions': permission },
    body: JSON.stringify({ aiDefaultPrompt: 'Voice', aiMarketingInstructions: 'New tone', aiMarketingFooter: 'Join\nhttps://chat.example/group' }),
  });
  assert.equal((await request('')).status, 403);
  assert.equal((await request('manager')).status, 302);
  assert.equal(state.settings.aiMarketingInstructions, 'New tone');
  assert.equal(state.settings.aiMarketingFooter, 'Join\nhttps://chat.example/group');
});
