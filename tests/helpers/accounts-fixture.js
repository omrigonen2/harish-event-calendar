import { createFixtureApp, ids } from './fixture.js';

const { default: usersRouter } = await import('../../src/routes/web/admin/users.js');
const { default: platformRouter } = await import('../../src/routes/web/platform.js');
const { default: User } = await import('../../src/models/User.js');
const { default: Tenant } = await import('../../src/models/Tenant.js');
const { default: TenantSettings } = await import('../../src/models/TenantSettings.js');
const { default: PlatformSettings } = await import('../../src/models/PlatformSettings.js');
const { encrypt } = await import('../../src/lib/crypto.js');

export function createAccountsFixtureApp() {
  const fixture = createFixtureApp();
  const { app, state } = fixture;
  const platform = new PlatformSettings({
    resend: { apiKey: encrypt('resend-fixture'), fromEmail: 'resend@example.test', fromName: 'Resend fixture' },
    sendgrid: { apiKey: encrypt('sendgrid-fixture'), fromEmail: 'sendgrid@example.test', fromName: 'SendGrid fixture' },
  });
  platform.save = async () => { await platform.validate(); return platform; };
  PlatformSettings.findOne = async () => platform;
  TenantSettings.findOne = async (query) => String(query.tenantId) === ids.tenant ? state.settings : null;
  const tenant = { _id: ids.tenant, slug: 'harish', name: 'לוח התרבות והאירועים של חריש' };
  Tenant.findById = async (id) => String(id) === ids.tenant ? tenant : null;
  state.users = []; state.flashes = []; state.emailCalls = []; state.platform = platform;
  User.findOne = async (query) => state.users.find((user) =>
    (!query.email || user.email === query.email)
    && (!query._id || String(user._id) === String(query._id))
    && (!query['tenantMemberships.tenantId'] || user.tenantMemberships.some((m) => String(m.tenantId) === String(query['tenantMemberships.tenantId'])))) || null;
  User.create = async (values) => {
    const user = new User(values);
    user.save = async () => { await user.validate(); return user; };
    await user.validate(); state.users.push(user); return user;
  };
  User.find = (query) => ({ sort: () => ({ lean: async () => state.users
    .filter((user) => user.tenantMemberships.some((m) => String(m.tenantId) === String(query['tenantMemberships.tenantId'])))
    .map((user) => user.toObject()) }) });
  const fixtureFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith('https://api.sendgrid.com/') || String(input).startsWith('https://api.resend.com/')) {
      state.emailCalls.push({ url: String(input), ...options });
      return String(input).includes('sendgrid')
        ? new Response(null, { status: state.emailStatus || 202, headers: { 'x-message-id': 'test-message' } })
        : new Response(JSON.stringify({ id: 'resend-message' }), { headers: { 'Content-Type': 'application/json' } });
    }
    return fixtureFetch(input, options);
  };
  app.use((req, res, next) => {
    const permission = req.headers['x-test-permissions'];
    if (permission === 'superadmin') req.user.platformRole = 'super_admin';
    if (permission === 'publisher') req.tenantPermissions = { eventsPublish: true };
    if (permission === 'scopeAll') req.tenantPermissions = { eventsScopeAll: true };
    req.flash = (type, message) => state.flashes.push({ type, message });
    next();
  });
  app.use('/admin/harish/users', usersRouter);
  app.use('/platform', platformRouter);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  return fixture;
}
