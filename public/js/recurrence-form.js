import { localDateTime, normalizeRecurrence, expandOccurrences, recurrenceSummary, addDays } from './recurrence.js';

const form = document.getElementById('eventForm');
if (form) {
  const t = (key) => window.__UI?.[key] || key;
  const field = (name) => form.elements.namedItem(name);
  const repeat = (name) => field(`recurrence[${name}]`);
  const frequency = repeat('frequency');
  const timezone = form.dataset.timezone;
  const error = document.getElementById('repeatError');
  const preview = document.getElementById('repeatPreview');
  const startDate = field('startDate');
  const endDate = field('endDate');
  const endDateHelp = document.getElementById('occurrenceEndHelp');
  let hasRule = frequency.value !== 'none';
  let lastInput = null;
  const alignButton = document.getElementById('alignRepeatStart');

  function show(id, visible) {
    const group = document.getElementById(id);
    group.hidden = !visible;
    group.querySelectorAll('input, select, textarea').forEach((el) => { el.disabled = !visible; });
  }

  function defaults() {
    if (!startDate.value || hasRule) return;
    const date = new Date(`${startDate.value}T12:00:00Z`);
    const weekday = date.getUTCDay();
    form.querySelectorAll('[name="recurrence[weekdays]"]').forEach((el) => { el.checked = Number(el.value) === weekday; });
    repeat('monthDay').value = date.getUTCDate();
    repeat('weekday').value = weekday;
    repeat('ordinal').value = Math.ceil(date.getUTCDate() / 7);
  }

  function update() {
    defaults();
    const enabled = frequency.value !== 'none';
    const weekly = frequency.value === 'weekly';
    document.getElementById('saveHint').textContent = enabled ? t('recurrence.saveHint') : t(form.dataset.isEdit === 'true' ? 'ui.saveExistingHint' : 'ui.saveHint');
    document.getElementById('eventEndDateLabel').textContent = t(enabled ? 'recurrence.occurrenceEndDate' : 'events.endDate');
    endDateHelp.hidden = !enabled;
    if (enabled) endDate.setAttribute('aria-describedby', endDateHelp.id);
    else endDate.removeAttribute('aria-describedby');
    show('repeatOptions', enabled);
    show('repeatWeekdays', weekly);
    document.getElementById('repeatWeeklyHelp').hidden = !weekly;
    show('repeatMonthly', enabled && frequency.value === 'monthly');
    show('repeatMonthDay', enabled && frequency.value === 'monthly' && repeat('monthlyMode').value === 'day');
    show('repeatOrdinal', enabled && frequency.value === 'monthly' && repeat('monthlyMode').value === 'ordinal');
    show('repeatUntil', enabled && repeat('endMode').value === 'until');
    show('repeatCount', enabled && repeat('endMode').value === 'count');
    document.getElementById('repeatUnit').textContent = enabled ? t(`recurrence.unit.${frequency.value}`) : '';
    const allDay = field('allDay').checked;
    form.querySelectorAll('[data-time-field]').forEach((el) => {
      el.hidden = allDay;
      el.querySelector('input').disabled = allDay;
    });
    endDate.min = startDate.value;
    repeat('until').min = startDate.value;
    frequency.setCustomValidity('');
    endDate.setCustomValidity('');
    error.hidden = true;
    alignButton.hidden = true;
    preview.replaceChildren();
    document.getElementById('repeatSummary').textContent = '';
    if (!startDate.value) return;
    try {
      const startAt = localDateTime(startDate.value, allDay ? '00:00' : field('startTime').value || '00:00', timezone);
      const endAt = endDate.value ? localDateTime(endDate.value, allDay ? '00:00' : field('endTime').value || '00:00', timezone) : null;
      if (endAt && endAt < startAt) {
        endDate.setCustomValidity(t('recurrence.invalidDates'));
        throw new Error('recurrence.invalidDates');
      }
      if (!enabled) return;
      const raw = {};
      new FormData(form).forEach((value, key) => {
        const match = key.match(/^recurrence\[(\w+)\]$/);
        if (match && match[1] !== 'weekdays') raw[match[1]] = value;
      });
      if (weekly) raw.weekdays = new FormData(form).getAll('recurrence[weekdays]');
      lastInput = raw;
      const rule = normalizeRecurrence(raw, startAt, timezone);
      document.getElementById('repeatSummary').textContent = recurrenceSummary(rule, t);
      const upcoming = expandOccurrences({ startAt, endAt, recurrence: rule }, {
        from: startAt, to: localDateTime(addDays(startDate.value, 1095), '23:59', timezone), limit: 6,
      });
      const formatter = new Intl.DateTimeFormat(document.documentElement.lang === 'he' ? 'he-IL' : 'en-GB', {
        timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
        ...(!allDay ? { hour: '2-digit', minute: '2-digit' } : {}),
      });
      upcoming.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = item.endAt
          ? formatter.formatRange(item.startAt, item.endAt)
          : formatter.format(item.startAt);
        preview.append(li);
      });
      if (!upcoming.length) { error.textContent = t('recurrence.previewEmpty'); error.hidden = false; }
    } catch (err) {
      error.textContent = t(err.message);
      error.hidden = false;
      alignButton.hidden = err.message !== 'recurrence.startMismatch';
      if (enabled) frequency.setCustomValidity(error.textContent);
    }
  }
  form.addEventListener('input', update);
  form.addEventListener('change', (event) => {
    if (event.target === frequency) {
      if (!hasRule) defaults();
      hasRule = frequency.value !== 'none';
    }
    update();
  });
  alignButton.addEventListener('click', () => {
    if (!lastInput || !startDate.value) return;
    const previous = startDate.value;
    for (let offset = 1; offset <= 366; offset++) {
      const candidate = addDays(previous, offset);
      try {
        normalizeRecurrence(lastInput, localDateTime(candidate, field('allDay').checked ? '00:00' : field('startTime').value || '00:00', timezone), timezone);
        startDate.value = candidate;
        if (endDate.value) endDate.value = addDays(endDate.value, offset);
        startDate.dispatchEvent(new Event('change', { bubbles: true }));
        break;
      } catch { /* Keep looking for a valid first date. */ }
    }
  });
  update();
}
