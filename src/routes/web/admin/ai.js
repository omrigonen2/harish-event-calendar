import express from 'express';

import { asyncHandler } from '../../../lib/asyncHandler.js';

import { aiLimiter } from '../../../middleware/rateLimiters.js';

import { requirePermission, eventScope } from '../../../middleware/requireRole.js';

import * as aiService from '../../../services/aiService.js';

import * as eventService from '../../../services/eventService.js';

import { listCategories, listAudiences } from '../../../services/taxonomyService.js';

import { sanitizeHtml } from '../../../lib/sanitize.js';

import { applyEventTranslations, resolveLabel } from '../../../lib/i18n.js';

import { audit } from '../../../services/auditService.js';

import { notify } from '../../../services/notificationService.js';

import {

  AUDIT_ACTIONS,

  MARKETING_PLATFORMS,

  NOTIFICATION_TYPES,

  EVENT_STATUS,

  TENANT_PERMISSIONS,

} from '../../../config/constants.js';

import env from '../../../config/env.js';
import mongoose from '../../../lib/db.js';
import { translate } from '../../../lib/ui-i18n.js';
import { resolvePreferredModel } from '../../../services/settingsService.js';

import { createShareLink, buildShortShareUrl, buildEventUrl } from '../../../lib/calendarLink.js';

const router = express.Router({ mergeParams: true });

function supportedLangs(req) {
  return req.tenantSettings.supportedLanguages || [];
}

function parseTargetLangs(body, supported, sourceLang) {

  let targetLangs = body.targetLangs || [];

  if (!Array.isArray(targetLangs)) targetLangs = [targetLangs];

  return targetLangs.filter((l) => supported.includes(l) && l !== sourceLang);

}

// --- AI translation (preview) ---

router.post(

  '/translate/:eventId/preview',

  aiLimiter,

  asyncHandler(async (req, res) => {

    const event = await eventService.getEvent(req.tenant._id, req.params.eventId, eventScope(req));

    if (!event) return res.status(404).json({ error: 'Not found' });

    const supported = supportedLangs(req);

    const sourceLang = req.body.sourceLang;

    if (!supported.includes(sourceLang)) {

      return res.status(400).json({ error: 'Source language is not enabled for this calendar.' });

    }

    const targetLangs = parseTargetLangs(req.body, supported, sourceLang);

    if (!targetLangs.length) {

      return res.status(400).json({ error: 'Select at least one target language (other than the source).' });

    }

    try {

      const results = await aiService.translateEvent({
        event,
        sourceLang,
        targetLangs,
        model: req.tenantSettings.aiPreferredModel,
        tenantId: req.tenant._id,
      });

      await audit({

        tenantId: req.tenant._id,

        actor: req.user,

        action: AUDIT_ACTIONS.TRANSLATION_EXECUTED,

        entityType: 'event',

        entityId: event._id,

        metadata: { sourceLang, targetLangs },

      });

      res.json({ results });

    } catch (err) {

      res.status(400).json({ error: err.message });

    }

  }),

);

// --- AI translation (save edited preview) ---

router.post(

  '/translate/:eventId/save',

  asyncHandler(async (req, res) => {

    const event = await eventService.getEvent(req.tenant._id, req.params.eventId, eventScope(req));

    if (!event) return res.status(404).json({ error: 'Not found' });

    const supported = supportedLangs(req);

    const incoming = req.body.translations || {};

    const entries = {};

    for (const code of supported) {

      const t = incoming[code];

      if (t && (t.title || t.descriptionHtml)) {

        entries[code] = {

          title: (t.title || '').trim(),

          descriptionHtml: sanitizeHtml(t.descriptionHtml || ''),

        };

      }

    }

    if (!Object.keys(entries).length) {

      return res.status(400).json({ error: 'No translations to save.' });

    }

    applyEventTranslations(event, entries);

    event.lastModifiedBy = req.user._id;

    await event.save();

    await notify({

      userId: req.user._id,

      tenantId: req.tenant._id,

      type: NOTIFICATION_TYPES.TRANSLATION_COMPLETED,

      title: 'Translation saved',

      body: event.titleIn(req.tenantSettings.defaultLanguage),

      link: `/admin/${req.tenant.slug}/events/${event._id}/edit`,

    });

    res.json({ ok: true, saved: Object.keys(entries) });

  }),

);

// Both the event chooser and generation honor the current user's record scope.
async function marketingOptions(req, selectedId = '') {
  const [categories, audiences, result] = await Promise.all([
    listCategories(req.tenant._id),
    listAudiences(req.tenant._id),
    eventService.listEvents(req.tenant._id, {
      scopeUserId: eventScope(req), sort: 'newest', limit: 100,
      tenantSettings: req.tenantSettings,
    }),
  ]);
  let selectedEvent = null;
  if (selectedId) {
    if (!mongoose.Types.ObjectId.isValid(selectedId)) {
      const error = new Error(translate('marketing.eventUnavailable', req.tenantSettings.defaultLanguage));
      error.status = 404;
      throw error;
    }
    selectedEvent = await eventService.getEvent(req.tenant._id, selectedId, eventScope(req));
    if (!selectedEvent) {
      const error = new Error(translate('marketing.eventUnavailable', req.tenantSettings.defaultLanguage));
      error.status = 404;
      throw error;
    }
    if (!result.items.some((event) => String(event._id) === String(selectedEvent._id))) {
      result.items.unshift(selectedEvent);
    }
  }
  return { categories, audiences, eventOptions: result.items, selectedEvent };
}

function renderMarketing(res, options, values = {}) {
  return res.render('admin/marketing', {
    title: translate('nav.marketing', res.locals.adminLang || 'he'), activeNav: 'marketing', platforms: MARKETING_PLATFORMS,
    result: null, error: null, calendarLink: null, form: {}, ...options, ...values,
  });
}

router.get('/marketing', requirePermission(TENANT_PERMISSIONS.AI_MARKETING),
  asyncHandler(async (req, res) => {
    const eventId = typeof req.query.eventId === 'string' ? req.query.eventId : '';
    const options = await marketingOptions(req, eventId);
    renderMarketing(res, options, {
      form: { mode: eventId ? 'event' : 'range', eventId,
        language: req.tenantSettings.defaultLanguage, includeCalendarLink: 'on' },
    });
  }),
);

router.post('/marketing', requirePermission(TENANT_PERMISSIONS.AI_MARKETING), aiLimiter,
  asyncHandler(async (req, res) => {
    const mode = req.body.mode || 'range';
    const eventId = mode === 'event' ? req.body.eventId : '';
    const options = await marketingOptions(req, eventId);
    const uiLang = req.tenantSettings.defaultLanguage;
    const language = req.body.language || uiLang;
    const platform = req.body.platform || 'facebook';
    let result = null;
    let error = null;
    let calendarLink = null;
    let items = [];
    try {
      if (!['event', 'range'].includes(mode)
        || !supportedLangs(req).includes(language)
        || !MARKETING_PLATFORMS.includes(platform)) {
        throw new Error(translate('marketing.invalidSelection', uiLang));
      }
      if (mode === 'event') {
        if (!options.selectedEvent) throw new Error(translate('marketing.chooseEvent', uiLang));
        items = [options.selectedEvent];
      } else {
        const filters = { from: req.body.from, to: req.body.to,
          category: req.body.category, audience: req.body.audience, status: EVENT_STATUS.PUBLISHED };
        const from = filters.from ? new Date(filters.from) : null;
        const to = filters.to ? new Date(filters.to) : null;
        if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))
          || (from && to && from > to)) throw new Error(translate('marketing.invalidDates', uiLang));
        const loadEvents = filters.from || filters.to ? eventService.listOccurrences : eventService.listEvents;
        const found = await loadEvents(req.tenant._id, {
          filters, sort: 'upcoming', limit: 20, scopeUserId: eventScope(req),
          tenantSettings: req.tenantSettings,
        });
        items = found.items;
      }
      if (!items.length) throw new Error(translate('marketing.noEvents', uiLang));
      const includeCalendarLink = req.body.includeCalendarLink === 'on';
      if (includeCalendarLink && mode === 'event' && options.selectedEvent.status === EVENT_STATUS.PUBLISHED) {
        calendarLink = `${env.appBaseUrl.replace(/\/$/, '')}${buildEventUrl(req.tenant.slug, eventId, { lang: language })}`;
      } else if (includeCalendarLink && mode === 'range') {
        const code = await createShareLink(req.tenant._id, req.user._id, {
          from: req.body.from, to: req.body.to, category: req.body.category,
          audience: req.body.audience, lang: language,
          view: ['list', 'cards', 'agenda', 'month'].includes(req.body.calendarView) ? req.body.calendarView : 'list',
        });
        calendarLink = buildShortShareUrl(env.appBaseUrl, code);
      }
      result = await aiService.generateMarketing({
        tenantPrompt: req.tenantSettings.aiDefaultPrompt,
        instructions: req.tenantSettings.aiMarketingInstructions || '',
        footer: req.tenantSettings.aiMarketingFooter || '',
        events: items, language, defaultLanguage: uiLang,
        timezone: req.tenantSettings.timezone || 'Asia/Jerusalem', platform,
        audience: mode === 'range' ? labelFor(options.audiences, req.body.audience, language) : '',
        categories: mode === 'range' ? labelFor(options.categories, req.body.category, language) : '',
        keywords: String(req.body.keywords || '').slice(0, 2000),
        model: await resolvePreferredModel(req.tenant._id, req.tenantSettings),
        tenantId: req.tenant._id, calendarLink: calendarLink || '',
      });
      await audit({ tenantId: req.tenant._id, actor: req.user,
        action: AUDIT_ACTIONS.MARKETING_GENERATED,
        entityType: mode === 'event' ? 'event' : 'tenant',
        entityId: options.selectedEvent?._id,
        metadata: { platform, count: items.length, mode, includeCalendarLink },
      });
    } catch (err) {
      error = err.code === 'INVALID_RECURRENCE' ? translate(err.message, uiLang) : err.message;
    }
    if (error) res.status(400);
    renderMarketing(res, options, { result, error, calendarLink,
      matchedCount: items.length, form: req.body });
  }),
);

function labelFor(list, id, lang) {
  const item = list.find((entry) => String(entry._id) === String(id));
  return item ? resolveLabel(item.name, lang, [lang]) : '';
}

export default router;
