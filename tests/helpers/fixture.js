// In-memory HTTP fixture: no database, production credentials, or external AI calls.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/calendar-tests';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.ENCRYPTION_KEY = '1'.repeat(64);
process.env.APP_BASE_URL = 'https://calendar.example';

const { default: express } = await import('express');
const { default: ejsMate } = await import('ejs-mate');
const { default: path } = await import('node:path');
const { viewHelpers } = await import('../../src/lib/helpers.js');
const { default: router } = await import('../../src/routes/web/admin/ai.js');
const { default: settingsRouter } = await import('../../src/routes/web/admin/settings.js');
const { default: Event } = await import('../../src/models/Event.js');
const { default: Category } = await import('../../src/models/Category.js');
const { default: Audience } = await import('../../src/models/Audience.js');
const { default: TenantSettings } = await import('../../src/models/TenantSettings.js');
const { default: PlatformSettings } = await import('../../src/models/PlatformSettings.js');
const { default: AuditLog } = await import('../../src/models/AuditLog.js');
const { encrypt } = await import('../../src/lib/crypto.js');

export const ids = { tenant: '111111111111111111111111', owner: '222222222222222222222222',
  otherOwner: '333333333333333333333333', event: '444444444444444444444444',
  otherEvent: '555555555555555555555555', foreignEvent: '666666666666666666666666',
  draft: '777777777777777777777777' };

export function createFixtureApp() {
  const tenant = { _id: ids.tenant, slug: 'harish', name: 'לוח התרבות והאירועים של חריש' };
  const settings = new TenantSettings({ tenantId: ids.tenant, defaultLanguage: 'he', supportedLanguages: ['he', 'en'],
    colors: { primary: '#1F54F4', secondary: '#16191B' }, timezone: 'Asia/Jerusalem',
    aiDefaultPrompt: 'Write warmly', aiPreferredModel: 'gpt-4o-mini', aiMarketingInstructions: 'Keep it concise',
    aiMarketingFooter: 'הצטרפו לקהילה שלנו\nhttps://chat.example/community',
    description: 'מופעים, תרבות ופעילויות לכל המשפחה — גלו מה קורה בעיר.' });
  const events = [
    new Event({ _id: ids.event, tenantId: ids.tenant, createdBy: ids.owner, status: 'published',
      translations: { he: { title: 'ערב מוזיקה בפארק', descriptionHtml: '<p>מוזיקה חיה וחוויה משותפת לכל המשפחה.</p>' } },
      startAt: new Date('2026-10-12T15:00:00Z'), pricing: { isFree: false, price: 45, currency: 'ILS' },
      registration: { type: 'purchase', url: 'https://tickets.example/show' } }),
    new Event({ _id: ids.otherEvent, tenantId: ids.tenant, createdBy: ids.otherOwner, status: 'published',
      translations: { he: { title: 'אירוע של משתמש אחר' } }, startAt: new Date() }),
    new Event({ _id: ids.foreignEvent, tenantId: '999999999999999999999999', createdBy: ids.owner, status: 'published',
      translations: { he: { title: 'אירוע של דייר אחר' } }, startAt: new Date() }),
    new Event({ _id: ids.draft, tenantId: ids.tenant, createdBy: ids.owner, status: 'draft',
      translations: { he: { title: 'סדנה חדשה בטיוטה' } }, startAt: new Date() }),
  ];
  const state = { calls: [], queries: [], audits: [], settings };
  const matches = (event, query) => ['_id', 'tenantId', 'createdBy', 'status'].every((key) => !query[key] || String(event[key]) === String(query[key]))
    && (!query.startAt?.$gte || event.startAt >= query.startAt.$gte)
    && (!query.startAt?.$lte || event.startAt <= query.startAt.$lte);
  const chain = (value) => {
    const obj = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject), lean: async () => Array.isArray(value) ? value.map((v) => v.toObject ? v.toObject() : v) : value };
    for (const key of ['sort', 'skip', 'limit', 'populate']) obj[key] = () => obj;
    return obj;
  };
  Event.find = (query) => { state.queries.push(query); return chain(events.filter((e) => matches(e, query))); };
  Event.countDocuments = async (query) => events.filter((e) => matches(e, query)).length;
  Event.findOne = (query) => { state.queries.push(query); return chain(events.find((e) => matches(e, query)) || null); };
  Category.find = Audience.find = () => chain([]);
  TenantSettings.findOne = async () => settings;
  settings.save = async () => { await settings.validate(); return settings; };
  PlatformSettings.findOne = async () => ({ openai: { apiKey: encrypt('test-key'), defaultModel: 'gpt-4o-mini' } });
  AuditLog.create = async (entry) => { state.audits.push(entry); return entry; };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith('https://api.openai.com/')) {
      state.calls.push(JSON.parse(options.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'בואו לערב מוזיקה בפארק!\nלכרטיסים: https://tickets.example/show' } }] }), { headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input, options);
  };
  const app = express();
  app.engine('ejs', ejsMate); app.set('view engine', 'ejs'); app.set('views', path.resolve('src/views'));
  app.use(express.static(path.resolve('public'))); app.use(express.urlencoded({ extended: true })); app.use(express.json());
  app.use((req, res, next) => {
    req.tenant = tenant; req.tenantSettings = settings; req.user = { _id: ids.owner, email: 'fixture@example.test' };
    req.tenantPermissions = req.headers['x-test-permissions'] === 'none' ? {} : req.headers['x-test-permissions'] === 'manager'
      ? { tenantManage: true } : { aiMarketing: true, eventsWrite: true };
    req.flash = () => {}; req.session = {};
    Object.assign(res.locals, { tenant, tenantSettings: settings, currentUser: req.user,
      tenantPermissions: req.tenantPermissions, lang: 'he', adminLang: 'he', adminDir: 'rtl', csrfToken: 'fixture', unreadNotifications: 0, flashes: [] });
    next();
  });
  app.use(viewHelpers);
  app.use('/admin/harish/ai', router);
  app.use('/admin/harish/settings', settingsRouter);
  app.get('/preview/event', (req, res) => res.render('public/event', {
    title: 'ערב מוזיקה בפארק', eventTitle: 'ערב מוזיקה בפארק', event: events[0], content: { descriptionHtml: '<p>מוזיקה חיה וחוויה לכל המשפחה. הזמינו מקום והצטרפו אלינו.</p>' },
    coverUrl: null, calendarBackUrl: '/preview/calendar', icsUrl: '/preview/calendar', lang: 'he', dir: 'rtl' }));
  app.get('/preview/calendar', (req, res) => res.render('public/calendar', {
    title: tenant.name, lang: 'he', dir: 'rtl', view: 'cards', views: ['month','week','day','agenda','list','cards'],
    categories: [], audiences: [], eventCharacters: [], filters: {}, showClearFilters: false, clearFiltersUrl: '',
    events: [{ id: ids.event, title: 'ערב מוזיקה בפארק', start: events[0].startAt, url: '/preview/event', characters: ['כללי'], excerpt: 'מוזיקה חיה וחוויה לכל המשפחה', isFree: false, price: 45, currency: 'ILS' }] }));
  app.get('/preview/form', (req, res) => res.render('admin/events/form', {
    title: 'עריכת אירוע', event: events[0], categories: [], audiences: [], eventCharacters: [], activeNav: 'events' }));
  app.get('/preview/settings', (req, res) => res.render('admin/settings', {
    title: 'הגדרות', models: ['gpt-4o-mini'], modelError: null, tokens: [], apiScopes: [], newToken: null, activeNav: 'settings' }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  return { app, state, cleanup: () => { globalThis.fetch = realFetch; } };
}
