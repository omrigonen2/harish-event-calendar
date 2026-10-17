import Event from '../models/Event.js';
import Category from '../models/Category.js';
import AuditLog from '../models/AuditLog.js';
import User from '../models/User.js';
import { EVENT_STATUS, AUDIT_ACTIONS } from '../config/constants.js';
import { translationCompleteness, listOccurrences } from './eventService.js';
import { zonedParts, addDays } from '../../public/js/recurrence.js';

function eventFilter(tenantId, scopeUserId) {
  const filter = { tenantId };
  if (scopeUserId) filter.createdBy = scopeUserId;
  return filter;
}

export async function getDashboard(tenant, settings, scopeUserId = null) {
  const tenantId = tenant._id;
  const base = eventFilter(tenantId, scopeUserId);
  const now = new Date();
  const today = zonedParts(now, settings.timezone).date;
  const monthStart = today.slice(0, 8) + '01';
  const monthEnd = addDays(new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)).toISOString().slice(0, 10), -1);

  const [
    upcoming,
    drafts,
    published,
    thisMonth,
    topCategoriesRaw,
    aiUsage,
    editorCount,
    recentEvents,
    allEvents,
  ] = await Promise.all([
    listOccurrences(tenantId, { filters: { status: EVENT_STATUS.PUBLISHED }, tenantSettings: settings, scopeUserId }),
    Event.countDocuments({ ...base, status: EVENT_STATUS.DRAFT }),
    Event.countDocuments({ ...base, status: EVENT_STATUS.PUBLISHED }),
    listOccurrences(tenantId, { filters: { from: monthStart, to: monthEnd }, tenantSettings: settings, scopeUserId }),
    Event.aggregate([
      { $match: base },
      { $unwind: '$categoryIds' },
      { $group: { _id: '$categoryIds', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]),
    AuditLog.countDocuments({
      tenantId,
      ...(scopeUserId ? { actorId: scopeUserId } : {}),
      action: { $in: [AUDIT_ACTIONS.TRANSLATION_EXECUTED, AUDIT_ACTIONS.MARKETING_GENERATED] },
    }),
    User.countDocuments({ 'tenantMemberships.tenantId': tenantId }),
    Event.find(base).sort({ updatedAt: -1 }).limit(5).populate('createdBy', 'name email').lean(),
    Event.find(base).select('translations').lean(),
  ]);

  // Resolve top category names.
  const catIds = topCategoriesRaw.map((c) => c._id);
  const cats = await Category.find({ tenantId, _id: { $in: catIds } }).lean();
  const topCategories = topCategoriesRaw.map((c) => ({
    category: cats.find((x) => String(x._id) === String(c._id)),
    count: c.count,
  }));

  // Average translation completeness across all events.
  const supported = settings.supportedLanguages || [];
  let completenessSum = 0;
  for (const ev of allEvents) {
    completenessSum += translationCompleteness(ev, supported);
  }
  const translationCompletion = allEvents.length
    ? Math.round((completenessSum / allEvents.length) * 100)
    : 0;

  // Content completion: events that have a cover image and at least one category.
  const contentComplete = await Event.countDocuments({
    ...base,
    coverMediaId: { $ne: null },
    categoryIds: { $ne: [] },
  });
  const totalEvents = allEvents.length;

  return {
    upcoming: upcoming.items.length,
    upcomingTruncated: upcoming.truncated,
    drafts,
    published,
    thisMonth: thisMonth.items.length,
    thisMonthTruncated: thisMonth.truncated,
    topCategories,
    aiUsage,
    editorCount,
    recentEvents,
    translationCompletion,
    contentCompletion: totalEvents ? Math.round((contentComplete / totalEvents) * 100) : 0,
    totalEvents,
  };
}
