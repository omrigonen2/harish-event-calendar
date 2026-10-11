import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountsFixtureApp } from './helpers/accounts-fixture.js';
import { ids } from './helpers/fixture.js';

const { getEmailConfig, getMaskedSettings, getMaskedTenantIntegrations, updateSettings,
  updateTenantIntegrations, clearTenantIntegrationOverride } = await import('../src/services/settingsService.js');
const { addUserDirect, issueResetTokenForUser } = await import('../src/services/userService.js');
const { verifyPassword } = await import('../src/services/authService.js');
const { send, sendTestEmail, templates } = await import('../src/services/emailService.js');
const { decrypt } = await import('../src/lib/crypto.js');
const { app, state, cleanup } = createAccountsFixtureApp();
let server, base;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((resolve) => server.close(resolve)); cleanup(); });
const post = (path, body, permission = 'manager') => fetch(`${base}${path}`, {
  method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Test-Permissions': permission },
  body: JSON.stringify(body),
});

test('legacy email defaults to Resend and secrets are encrypted and masked', async () => {
  assert.equal((await getEmailConfig()).provider, 'resend');
  await updateSettings('sendgrid', { apiKey: ' SG-fixture-new ', fromEmail: 'sender@example.test' });
  const encrypted = state.platform.sendgrid.apiKey;
  assert.notEqual(encrypted, 'SG-fixture-new');
  assert.equal(decrypt(encrypted), 'SG-fixture-new');
  await updateSettings('sendgrid', { apiKey: '  ' });
  assert.equal(state.platform.sendgrid.apiKey, encrypted);
  const masked = await getMaskedSettings();
  assert.equal(masked.sendgrid.hasApiKey, true);
  assert.doesNotMatch(JSON.stringify(masked), /SG-fixture-new|resend-fixture|apiKey"/);
});

test('tenant provider and encrypted credentials override independently and stay scoped', async () => {
  await updateSettings('email', { provider: 'sendgrid' });
  await updateTenantIntegrations(ids.tenant, 'email', { provider: 'resend' });
  assert.equal((await getEmailConfig(ids.tenant)).provider, 'resend');
  await updateTenantIntegrations(ids.tenant, 'email', { provider: 'sendgrid' });
  await updateTenantIntegrations(ids.tenant, 'sendgrid', { override: 'on', apiKey: 'tenant-fixture', fromName: 'הלוח שלי' });
  const config = await getEmailConfig(ids.tenant);
  assert.equal(config.apiKey, 'tenant-fixture');
  assert.equal(config.fromName, 'הלוח שלי');
  assert.equal(config.fromEmail, 'sender@example.test');
  assert.equal((await getEmailConfig('999999999999999999999999')).apiKey, 'SG-fixture-new');
  assert.doesNotMatch(JSON.stringify(await getMaskedTenantIntegrations(ids.tenant)), /tenant-fixture|apiKey"/);
  await clearTenantIntegrationOverride(ids.tenant, 'sendgrid');
  assert.equal((await getEmailConfig(ids.tenant)).apiKey, 'SG-fixture-new');
  await clearTenantIntegrationOverride(ids.tenant, 'email');
  assert.equal(state.settings.integrations.emailProvider, '');
  await assert.rejects(updateSettings('email', { provider: 'unknown' }));
});

test('SendGrid transports Unicode HTML/text, recipients, sender, and auth using v3 Mail Send', async () => {
  const result = await send({ to: ['one@example.test', 'two@example.test'], subject: 'שלום', html: '<p>שלום</p>', text: 'שלום', tenantId: ids.tenant });
  assert.equal(result.id, 'test-message');
  const call = state.emailCalls.at(-1);
  assert.equal(call.url, 'https://api.sendgrid.com/v3/mail/send');
  assert.equal(call.headers.Authorization, 'Bearer SG-fixture-new');
  const payload = JSON.parse(call.body);
  assert.equal(payload.subject, 'שלום');
  assert.equal(payload.from.email, 'sender@example.test');
  assert.deepEqual(payload.personalizations[0].to, [{ email: 'one@example.test' }, { email: 'two@example.test' }]);
  assert.deepEqual(payload.content, [{ type: 'text/plain', value: 'שלום' }, { type: 'text/html', value: '<p>שלום</p>' }]);
});

test('SendGrid errors are reported safely without retrying another provider', async () => {
  for (const status of [400, 401, 403, 429, 500]) {
    state.emailStatus = status;
    const count = state.emailCalls.length;
    await assert.rejects(send({ to: 'one@example.test', ...templates.test(), tenantId: ids.tenant }), (error) => {
      assert.match(error.message, new RegExp(String(status)));
      assert.doesNotMatch(error.message, /SG-fixture-new|one@example/);
      return true;
    });
    assert.equal(state.emailCalls.length, count + 1);
  }
  state.emailStatus = 202;
  const key = state.platform.sendgrid.apiKey;
  state.platform.sendgrid.apiKey = '';
  const count = state.emailCalls.length;
  await assert.rejects(send({ to: 'one@example.test', ...templates.test() }), /requires an API key/);
  assert.equal(state.emailCalls.length, count);
  state.platform.sendgrid.apiKey = key;
});

test('named test buttons use their provider even when the active provider differs', async () => {
  await sendTestEmail('one@example.test', 'resend', ids.tenant);
  assert.match(state.emailCalls.at(-1).url, /resend/);
  assert.match(JSON.parse(state.emailCalls.at(-1).body).text, /Resend/);
  const response = await post('/platform/settings/test/sendgrid', {}, 'superadmin');
  assert.equal(response.status, 302);
  assert.match(JSON.parse(state.emailCalls.at(-1).body).content[0].value, /SendGrid/);
});

test('integration changes require super admin and validate provider selection', async () => {
  for (const path of ['/platform/settings/sendgrid', `/platform/tenants/${ids.tenant}/integrations/sendgrid`]) {
    assert.equal((await post(path, { apiKey: 'not-saved' })).status, 403);
  }
  assert.equal((await post('/platform/settings/email', { provider: 'unknown' }, 'superadmin')).status, 400);
  assert.equal((await post(`/platform/tenants/${ids.tenant}/integrations/email`, { provider: '' }, 'superadmin')).status, 302);
  assert.equal((await post('/platform/settings/sendgrid', { fromName: 'שם הלוח' }, 'superadmin')).status, 302);
});

test('manager creates an active user in the trusted tenant with hashed password and no email', async () => {
  const password = 'fixture-password-123';
  const emails = state.emailCalls.length;
  const response = await post('/admin/harish/users/create', {
    email: ' NEW@example.test ', name: 'חדש', password, eventsPublish: 'on',
    tenantId: '999999999999999999999999', platformRole: 'super_admin',
  });
  assert.equal(response.status, 302);
  const user = state.users.at(-1);
  assert.equal(user.email, 'new@example.test');
  assert.equal(user.active, true);
  assert.equal(await verifyPassword(password, user.passwordHash), true);
  assert.notEqual(user.passwordHash, password);
  assert.equal(user.platformRole, undefined);
  assert.equal(user.inviteToken, null);
  assert.equal(String(user.tenantMemberships[0].tenantId), ids.tenant);
  assert.equal(user.tenantMemberships[0].permissions.eventsPublish, true);
  assert.equal(user.tenantMemberships[0].permissions.eventsWrite, false);
  assert.equal(state.emailCalls.length, emails);
  assert.equal(state.audits.at(-1).action, 'user.created');
  assert.doesNotMatch(JSON.stringify(state.audits.at(-1)), /fixture-password|passwordHash/);
});

test('editor, publisher, scope-all user and ordinary marketer cannot create users', async () => {
  const count = state.users.length;
  for (const permission of ['none', 'publisher', 'scopeAll', '']) {
    assert.equal((await post('/admin/harish/users/create', { email: 'denied@example.test', password: 'valid-password' }, permission)).status, 403);
  }
  assert.equal(state.users.length, count);
});

test('direct creation refuses existing identities and never changes their password, memberships, or activity', async () => {
  const user = state.users[0];
  const before = user.toObject();
  assert.equal((await post('/admin/harish/users/create', { email: user.email, password: 'replacement-password', tenantManage: 'on' })).status, 302);
  assert.deepEqual(user.toObject(), before);
  assert.equal(state.flashes.at(-1).type, 'error');
  await assert.rejects(addUserDirect('999999999999999999999999', {
    email: user.email, password: 'replacement-password', permissions: { tenantManage: true },
  }), { code: 'USER_EXISTS' });
  assert.deepEqual(user.toObject(), before);
});

test('direct creation validates email and bcrypt password limits on the server', async () => {
  const count = state.users.length;
  for (const data of [{ email: 'invalid', password: 'long-password' }, { email: 'a@example.test', password: 'short' },
    { email: 'a@example.test', password: 'א'.repeat(37) }]) {
    await assert.rejects(addUserDirect(ids.tenant, { ...data, permissions: {} }), { code: 'INVALID_USER' });
  }
  assert.equal(state.users.length, count);
});

test('manager permissions imply all flags; super admin also uses the safe creation flow', async () => {
  assert.equal((await post(`/platform/tenants/${ids.tenant}/users`, {
    email: 'manager@example.test', password: 'valid-password', tenantManage: 'on',
  }, 'superadmin')).status, 302);
  assert.ok(Object.values(state.users.at(-1).tenantMemberships[0].permissions.toObject()).every(Boolean));
});

test('password reset is restricted to members of the trusted tenant', async () => {
  const foreign = await addUserDirect('999999999999999999999999', {
    email: 'foreign@example.test', password: 'valid-password', permissions: {},
  });
  const emails = state.emailCalls.length;
  assert.equal((await post(`/admin/harish/users/${foreign._id}/reset`, {})).status, 302);
  assert.equal(foreign.resetToken, null);
  assert.equal(state.emailCalls.length, emails);
  const user = state.users[0];
  assert.equal(await issueResetTokenForUser('999999999999999999999999', user._id), null);
  assert.equal(user.resetToken, null);
  assert.equal((await issueResetTokenForUser(ids.tenant, user._id)).user, user);
});

test('Hebrew user and provider screens render real forms without exposing saved secrets', async () => {
  for (const path of ['/admin/harish/users', '/platform/settings', `/platform/tenants/${ids.tenant}/integrations`, `/platform/tenants/${ids.tenant}/users`]) {
    const response = await fetch(`${base}${path}`, { headers: { 'X-Test-Permissions': 'superadmin' } });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /dir="rtl"/);
    assert.doesNotMatch(html, /SG-fixture-new|resend-fixture|fixture-password-123|\$2[aby]\$/);
    if (path.endsWith('users')) assert.match(html, /type="password" name="password" required minlength="8" autocomplete="new-password"/);
    else assert.match(html, /name="provider"/);
  }
});
