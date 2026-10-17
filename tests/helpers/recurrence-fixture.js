// Isolated model doubles: this fixture never connects to MongoDB or AI services.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/calendar-tests';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.ENCRYPTION_KEY = '1'.repeat(64);
process.env.APP_BASE_URL = 'https://calendar.example';

const { default: express } = await import('express');
const { default: ejsMate } = await import('ejs-mate');
const { default: path } = await import('node:path');
const { viewHelpers } = await import('../../src/lib/helpers.js');
const { default: adminRouter } = await import('../../src/routes/web/admin/events.js');
const { default: publicRouter } = await import('../../src/routes/web/public.js');
const { default: apiRouter } = await import('../../src/routes/api/v1/events.js');
const { default: Event } = await import('../../src/models/Event.js');
const { default: Tenant } = await import('../../src/models/Tenant.js');
const { default: TenantSettings } = await import('../../src/models/TenantSettings.js');
const { default: Category } = await import('../../src/models/Category.js');
const { default: Audience } = await import('../../src/models/Audience.js');
const { default: EventCharacter } = await import('../../src/models/EventCharacter.js');
const { default: User } = await import('../../src/models/User.js');
const { default: AuditLog } = await import('../../src/models/AuditLog.js');
const { localDateTime, normalizeRecurrence } = await import('../../public/js/recurrence.js');

export const ids = { tenant: '111111111111111111111111', owner: '222222222222222222222222',
  otherOwner: '333333333333333333333333', series: '444444444444444444444444', otherSeries: '555555555555555555555555',
  foreignSeries: '666666666666666666666666', draft: '777777777777777777777777' };

export function createRecurrenceFixture() {
  const tenant = { _id: ids.tenant, slug: 'harish', name: 'לוח התרבות והאירועים של חריש', status: 'active' };
  const settings = new TenantSettings({ tenantId: ids.tenant, defaultLanguage: 'he', supportedLanguages: ['he', 'en'],
    colors: { primary: '#1F54F4', secondary: '#16191B' }, timezone: 'Asia/Jerusalem', autoTranslateOnSave: false,
    description: 'תרבות, קהילה וחוויות קרוב לבית.' });
  const state = { events: [], queries: [], audits: [], tenant, settings };
  function document(values) {
    const doc = new Event(values);
    doc.save = async () => { await doc.validate(); if (!state.events.includes(doc)) state.events.push(doc); return doc; };
    return doc;
  }
  function reset() {
    const startAt = localDateTime('2026-10-04', '18:00', settings.timezone);
    const recurrence = normalizeRecurrence({ frequency: 'weekly', weekdays: [0], endMode: 'until', until: '2027-12-31' }, startAt, settings.timezone);
    state.events = [
      document({ _id: ids.series, tenantId: ids.tenant, createdBy: ids.owner, status: 'published', startAt, recurrence,
        endAt: localDateTime('2026-10-04', '20:00', settings.timezone), translations: { he: { title: 'מוזיקה בקהילה', descriptionHtml: '<p>ערב של מוזיקה ומפגש קהילתי.</p>' } } }),
      document({ _id: ids.otherSeries, tenantId: ids.tenant, createdBy: ids.otherOwner, status: 'published', startAt, recurrence, translations: { he: { title: 'סדרה של יוצר אחר' } } }),
      document({ _id: ids.foreignSeries, tenantId: '999999999999999999999999', createdBy: ids.owner, status: 'published', startAt, recurrence, translations: { he: { title: 'סדרה של דייר אחר' } } }),
      document({ _id: ids.draft, tenantId: ids.tenant, createdBy: ids.owner, status: 'draft', startAt, recurrence, translations: { he: { title: 'סדרה בטיוטה' } } }),
    ];
    state.queries = []; state.audits = []; tenant.status = 'active';
  }
  reset();
  function matches(event, query) {
    return Object.entries(query).every(([key, wanted]) => {
      if (key === '$and') return wanted.every((part) => matches(event, part));
      if (key === '$or') return wanted.some((part) => matches(event, part));
      const actual = key.split('.').reduce((value, part) => value?.get ? value.get(part) : value?.[part], event);
      if (wanted instanceof RegExp) return wanted.test(actual || '');
      if (wanted && typeof wanted === 'object' && !(wanted instanceof Date) && !wanted._bsontype) {
        return Object.entries(wanted).every(([op, value]) => op === '$gte' ? actual >= value : op === '$lte' ? actual <= value
          : op === '$in' ? value.includes(actual) : false);
      }
      return String(actual) === String(wanted);
    });
  }
  function chain(initial) {
    let result = initial;
    const query = {
      then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
      sort: () => query, populate: () => query, select: () => query,
      skip: (n) => { result = result.slice(n); return query; },
      limit: (n) => { result = result.slice(0, n); return query; },
      lean: async () => Array.isArray(result) ? result.map((item) => item.toObject ? item.toObject() : item) : result,
    };
    return query;
  }
  Event.find = (query) => { state.queries.push(query); return chain(state.events.filter((event) => matches(event, query))); };
  Event.findOne = (query) => { state.queries.push(query); return chain(state.events.find((event) => matches(event, query)) || null); };
  Event.countDocuments = async (query) => state.events.filter((event) => matches(event, query)).length;
  Event.aggregate = async () => [];
  Event.create = async (values) => { const doc = document(values); await doc.save(); return doc; };
  Event.deleteOne = async (query) => { const before = state.events.length; state.events = state.events.filter((event) => !matches(event, query)); return { deletedCount: before - state.events.length }; };
  Tenant.findOne = async ({ slug }) => slug === tenant.slug ? tenant : null;
  TenantSettings.findOne = async ({ tenantId }) => String(tenantId) === ids.tenant ? settings : null;
  Category.find = Audience.find = EventCharacter.find = User.find = () => chain([]);
  AuditLog.create = async (entry) => { state.audits.push(entry); return entry; };
  AuditLog.countDocuments = User.countDocuments = async () => 0;
  const app = express();
  app.engine('ejs', ejsMate); app.set('view engine', 'ejs'); app.set('views', path.resolve('src/views'));
  app.use(express.static(path.resolve('public'))); app.use(express.urlencoded({ extended: true })); app.use(express.json());
  app.use((req, res, next) => {
    const role = req.headers['x-test-role'] || 'writer';
    req.tenant = tenant; req.tenantSettings = settings; req.user = { _id: ids.owner, email: 'fixture@example.test' };
    req.tenantPermissions = role === 'manager' ? { tenantManage: true } : role === 'publisher' ? { eventsPublish: true }
      : role === 'all' ? { eventsWrite: true, eventsScopeAll: true } : { eventsWrite: true };
    req.apiToken = { createdBy: ids.owner, scopes: role === 'api-reader' ? ['events:read'] : ['events:read', 'events:write'] };
    req.flash = () => {}; req.session = {};
    Object.assign(res.locals, { tenant, tenantSettings: settings, currentUser: req.user, tenantPermissions: req.tenantPermissions,
      lang: 'he', adminLang: 'he', adminDir: 'rtl', csrfToken: 'fixture', unreadNotifications: 0, flash: [] });
    next();
  });
  app.use(viewHelpers);
  app.use('/admin/harish/events', adminRouter);
  app.use('/c/:tenantSlug', publicRouter);
  app.use('/api/events', apiRouter);
  app.get('/preview/new', (req, res) => res.render('admin/events/form', { event: null, categories: [], audiences: [], eventCharacters: [], title: 'אירוע חדש', activeNav: 'events' }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  return { app, state, reset };
}
