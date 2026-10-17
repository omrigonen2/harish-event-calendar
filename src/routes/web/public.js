import express from 'express';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { resolveTenantPublic } from '../../middleware/resolveTenant.js';
import * as eventService from '../../services/eventService.js';
import { listCategories, listAudiences, listEventCharacters } from '../../services/taxonomyService.js';
import { urlFor } from '../../services/mediaService.js';
import { buildEventIcs } from '../../lib/ics.js';
import { stripHtml } from '../../lib/sanitize.js';
import { resolveEventTranslation, resolveLabel } from '../../lib/i18n.js';
import { EVENT_STATUS, isRtl } from '../../config/constants.js';
import env from '../../config/env.js';
import { zonedParts, addDays } from '../../../public/js/recurrence.js';
import {
  pickCalendarContext,
  buildEventUrl,
  buildCalendarBackUrl,
  buildClearFiltersUrl,
  hasActivePublicFilters,
} from '../../lib/calendarLink.js';

const router = express.Router({ mergeParams: true });

router.use(resolveTenantPublic);

const VIEWS = ['month', 'week', 'day', 'agenda', 'list', 'cards'];

function pickLang(req) {
  const supported = req.tenantSettings.supportedLanguages || [];
  const requested = req.query.lang;
  if (requested && supported.includes(requested)) return requested;
  return req.tenantSettings.defaultLanguage;
}

function publicFilters(req) {
  return {
    status: EVENT_STATUS.PUBLISHED,
    category: req.query.category,
    audience: req.query.audience,
    character: req.query.character,
    price: req.query.price,
    from: req.query.from,
    to: req.query.to,
    q: req.query.q,
  };
}

async function loadCalendarData(req) {
  const view = VIEWS.includes(req.query.view) ? req.query.view : 'month';
  const lang = pickLang(req);
  const filters = publicFilters(req);
  const calendarContext = pickCalendarContext(req.query);
  const occurrenceFilters = { ...filters };
  if (req.query.rangeStart && (!filters.from || req.query.rangeStart > filters.from)) occurrenceFilters.from = req.query.rangeStart;
  if (req.query.rangeEnd && (!filters.to || req.query.rangeEnd < filters.to)) occurrenceFilters.to = req.query.rangeEnd;
  const emptyRange = occurrenceFilters.from && occurrenceFilters.to && occurrenceFilters.from > occurrenceFilters.to;

  // Calendar grids request their visible window separately. List/card views
  // default to the coming year, with explicit date filters taking precedence.
  const [{ items, truncated }, categories, audiences, eventCharacters] = await Promise.all([
    emptyRange ? { items: [], truncated: false } : eventService.listOccurrences(req.tenant._id, {
      filters: occurrenceFilters,
      tenantSettings: req.tenantSettings,
    }),
    listCategories(req.tenant._id),
    listAudiences(req.tenant._id),
    listEventCharacters(req.tenant._id),
  ]);

  const fallback = [req.tenantSettings.defaultLanguage].filter((c) => c !== lang);
  const allEvents = items.map((ev) => {
    const tr = resolveEventTranslation(ev.translations, lang, fallback);
    const characters = (ev.eventCharacterIds || [])
      .map((c) => resolveLabel(c.name, lang, fallback))
      .filter(Boolean);
    return {
      id: ev.occurrenceId,
      title: tr.title || '(untitled)',
      start: ev.startAt,
      end: ev.endAt,
      calendarStart: ev.allDay ? ev.occurrenceDate : Object.values(zonedParts(ev.startAt, ev.timezone)).join('T'),
      calendarEnd: ev.allDay ? addDays(zonedParts(ev.endAt || ev.startAt, ev.timezone).date, 1)
        : ev.endAt ? Object.values(zonedParts(ev.endAt, ev.timezone)).join('T') : null,
      allDay: ev.allDay,
      url: buildEventUrl(req.tenant.slug, ev._id, calendarContext, ev.recurrence ? ev.occurrenceDate : ''),
      category: ev.categoryIds?.[0]?.color || req.tenantSettings.colors.primary,
      characters,
      coverMediaId: ev.coverMediaId,
      excerpt: stripHtml(tr.descriptionHtml || '').slice(0, 160),
      isFree: ev.pricing?.isFree,
      requiresRegistration: ev.pricing?.requiresRegistration || false,
      price: ev.pricing?.price,
      currency: ev.pricing?.currency,
      recurring: Boolean(ev.recurrence),
    };
  });
  const pages = ['month', 'week', 'day'].includes(view) ? 1 : Math.max(1, Math.ceil(allEvents.length / 24));
  const page = Math.min(pages, Math.max(1, Number.parseInt(req.query.page, 10) || 1));
  const events = pages > 1 ? allEvents.slice((page - 1) * 24, page * 24) : allEvents;

  const showClearFilters = hasActivePublicFilters(filters);
  const base = `/c/${req.tenant.slug}`;

  return {
    view,
    lang,
    dir: isRtl(lang) ? 'rtl' : 'ltr',
    events,
    resultTotal: allEvents.length,
    pages,
    page,
    pagerContext: calendarContext,
    categories,
    audiences,
    eventCharacters,
    filters,
    views: VIEWS,
    showClearFilters,
    clearFiltersUrl: buildClearFiltersUrl(req.tenant.slug, { lang, view }),
    base,
    truncated,
    timezone: req.tenantSettings.timezone,
    calendarNow: Object.values(zonedParts(new Date(), req.tenantSettings.timezone)).join('T'),
    eventsUrl: `${base}/calendar-events`,
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const data = await loadCalendarData(req);

    if (req.query.partial === '1') {
      return res.render('public/calendar-content', {
        layout: false,
        title: req.tenant.name,
        ...data,
      });
    }

    res.render('public/calendar', {
      title: req.tenant.name,
      layout: 'layouts/public',
      ...data,
    });
  }),
);

router.get('/calendar-events', asyncHandler(async (req, res) => {
  const data = await loadCalendarData(req);
  res.json({ events: data.events, truncated: data.truncated });
}));

router.get(
  '/events/:id',
  asyncHandler(async (req, res) => {
    const lang = pickLang(req);
    const calendarContext = pickCalendarContext(req.query);
    const event = await eventService.getEvent(req.tenant._id, req.params.id);
    if (!event || event.status !== EVENT_STATUS.PUBLISHED) {
      return res.status(404).render('errors/404', { title: 'Not found' });
    }
    const occurrence = eventService.selectOccurrence(event, req.query.occurrence, req.tenantSettings.timezone);
    if (!occurrence) return res.status(404).render('errors/404', { title: 'Not found' });
    const fallback = [req.tenantSettings.defaultLanguage].filter((c) => c !== lang);
    const tr = resolveEventTranslation(event.translations, lang, fallback);
    const title = tr.title || event.titleIn(lang, fallback);
    const primary = event.translations?.get ? event.translations.get(lang) : event.translations?.[lang];
    const usedFallback = !(primary && primary.title);

    let coverUrl = null;
    if (event.coverMediaId) {
      coverUrl = `/c/${req.tenant.slug}/media/${event.coverMediaId}/raw`;
    }

    res.render('public/event', {
      title,
      layout: 'layouts/public',
      lang,
      dir: isRtl(lang) ? 'rtl' : 'ltr',
      event: occurrence,
      content: tr,
      eventTitle: title,
      usedFallback,
      coverUrl,
      calendarBackUrl: buildCalendarBackUrl(req.tenant.slug, calendarContext),
      icsUrl: `/c/${req.tenant.slug}/events/${event._id}/ics?lang=${lang}${req.query.occurrence ? `&occurrence=${occurrence.occurrenceDate}` : ''}`,
    });
  }),
);

router.get(
  '/events/:id/ics',
  asyncHandler(async (req, res) => {
    const lang = pickLang(req);
    const event = await eventService.getEvent(req.tenant._id, req.params.id);
    if (!event || event.status !== EVENT_STATUS.PUBLISHED) {
      return res.status(404).end();
    }
    const occurrence = eventService.selectOccurrence(event, req.query.occurrence, req.tenantSettings.timezone);
    if (!occurrence) return res.status(404).end();
    const fallback = [req.tenantSettings.defaultLanguage].filter((c) => c !== lang);
    const tr = resolveEventTranslation(event.translations, lang, fallback);
    const ics = buildEventIcs({
      uid: `${event._id}${req.query.occurrence ? '-' + occurrence.occurrenceDate : ''}@${req.tenant.slug}`,
      title: tr.title || event.titleIn(lang, fallback),
      description: stripHtml(tr.descriptionHtml || ''),
      start: occurrence.startAt,
      end: occurrence.endAt,
      allDay: event.allDay,
      timezone: event.timezone || req.tenantSettings.timezone,
      url: `${env.appBaseUrl}/c/${req.tenant.slug}/events/${event._id}${req.query.occurrence ? '?occurrence=' + occurrence.occurrenceDate : ''}`,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="event-${event._id}.ics"`);
    res.send(ics);
  }),
);

router.get(
  '/media/:id/raw',
  asyncHandler(async (req, res) => {
    const url = await urlFor(req.tenant._id, req.params.id);
    if (!url) return res.status(404).end();
    res.redirect(url);
  }),
);

export default router;
