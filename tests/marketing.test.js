import test from 'node:test';
import assert from 'node:assert/strict';

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/calendar-tests';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.ENCRYPTION_KEY = '1'.repeat(64);

const { normalizeRegistration } = await import('../src/lib/eventRegistration.js');
const { buildMarketingMessages, appendMarketingFooter } = await import('../src/lib/marketing.js');
const { normalizeInput, buildQuery } = await import('../src/services/eventService.js');
const { default: Event } = await import('../src/models/Event.js');

test('registration links support form/API input, clearing, and safe protocols', () => {
  assert.deepEqual(normalizeRegistration({ registrationType: 'purchase', registrationUrl: ' https://tickets.example/event?a=1 ' }),
    { type: 'purchase', url: 'https://tickets.example/event?a=1' });
  assert.equal(normalizeInput({ registration: { type: 'registration', url: 'https://signup.example' } }).registration.type, 'registration');
  assert.deepEqual(normalizeRegistration({}), { type: '', url: '' });
  for (const url of ['javascript:alert(1)', 'data:text/html,hello', '//evil.example', 'https://user:password@example.com', 'invalid', '']) {
    assert.throws(() => normalizeRegistration({ registrationType: 'purchase', registrationUrl: url }), { code: 'INVALID_REGISTRATION' });
  }
  assert.throws(() => normalizeRegistration({ registrationType: 'other', registrationUrl: 'https://example.com' }));
});

test('event schema validates links without database access', async () => {
  const event = new Event({ tenantId: '111111111111111111111111', createdBy: '222222222222222222222222',
    startAt: new Date(), registration: { type: 'registration', url: 'https://example.com' } });
  await event.validate();
  event.registration.url = 'javascript:alert(1)';
  await assert.rejects(event.validate());
});

test('creator filters cannot replace an enforced owner or tenant scope', () => {
  const owned = buildQuery('tenant-a', { creator: 'other-user', status: 'published' }, 'owner');
  assert.equal(owned.tenantId, 'tenant-a');
  assert.equal(owned.createdBy, 'owner');
  assert.equal(buildQuery('tenant-a', { creator: 'other-user' }).createdBy, 'other-user');
});

test('marketing includes fallback translations, prices, links, and tenant-local time', () => {
  const input = {
    tenantPrompt: 'Community voice', instructions: 'No hashtags',
    events: [{ translations: new Map([['he', { title: 'מופע קהילתי', descriptionHtml: '<p>לכל המשפחה</p>' }]]),
      startAt: new Date('2026-10-03T15:00:00Z'), status: 'published',
      pricing: { isFree: false, price: 45, currency: 'ILS' },
      registration: { type: 'purchase', url: 'https://tickets.example/show' } }],
    language: 'en', defaultLanguage: 'he', platform: 'whatsapp', timezone: 'Asia/Jerusalem',
    calendarLink: 'https://calendar.example/c/harish/events/1',
  };
  const { system, user } = buildMarketingMessages(input);
  assert.match(system, /Community voice/); assert.match(system, /No hashtags/);
  assert.match(user, /מופע קהילתי/); assert.match(user, /18:00/);
  assert.match(user, /Price: 45 ILS/); assert.match(user, /https:\/\/tickets.example\/show/);
  assert.match(user, /https:\/\/calendar.example/); assert.doesNotMatch(user, /<p>/);
  input.events[0].registration.url = 'javascript:alert(1)';
  assert.doesNotMatch(buildMarketingMessages(input).user, /javascript:/);
});

test('fixed footer preserves exact content and is appended only once', () => {
  const footer = 'הצטרפו לקבוצה שלנו\nhttps://chat.example/community';
  const result = appendMarketingFooter('  הודעת אירוע  ', footer);
  assert.equal(result, `הודעת אירוע\n\n${footer}`);
  assert.equal(appendMarketingFooter(result, footer), result);
  assert.equal(appendMarketingFooter(' message ', ''), 'message');
});

test('free advance registration and the event page link are distinct marketing facts', () => {
  const { user } = buildMarketingMessages({ events: [{ translations: { he: { title: 'אירוע' } },
    pricing: { isFree: true, requiresRegistration: true }, eventPageUrl: 'https://culture.example/details',
    registration: { type: 'registration', url: 'https://signup.example/register' } }], language: 'he', platform: 'whatsapp' });
  assert.match(user, /Free entry; advance registration required/);
  assert.match(user, /Event information page URL: https:\/\/culture.example\/details/);
  assert.match(user, /Registration URL: https:\/\/signup.example\/register/);
  const paid = normalizeInput({ startDate: '2026-10-25', pricingType: 'paid', requiresRegistration: true, price: 35 });
  assert.equal(paid.pricing.isFree, false); assert.equal(paid.pricing.requiresRegistration, false); assert.equal(paid.pricing.price, 35);
});
