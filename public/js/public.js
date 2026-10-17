(function () {
  const t = (key) => window.__UI?.[key] || key;
  let calendarInstance = null;
  let pendingFilters = null;
  let calendarRequest = null;
  const form = document.getElementById('publicFilters');
  const dynamic = document.getElementById('calendarDynamic');

  function paramsForForm() {
    const params = new URLSearchParams(form ? new FormData(form) : location.search);
    for (const [key, value] of [...params]) if (!value) params.delete(key);
    params.delete('partial');
    return params;
  }

  function updateLinks(params) {
    document.querySelectorAll('[data-calendar-view]').forEach((link) => {
      const query = new URLSearchParams(params);
      query.set('view', link.dataset.calendarView);
      link.search = query.toString();
    });
    document.querySelectorAll('.public-header__lang a').forEach((link) => {
      const query = new URLSearchParams(params);
      query.set('lang', link.dataset.language || new URL(link.href).searchParams.get('lang'));
      link.search = query.toString();
    });
  }

  function status(message, failure = false) {
    const el = document.getElementById('calendarStatus');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('is-error', failure);
    document.getElementById('calendarRetry')?.toggleAttribute('hidden', !failure);
  }

  function initFullCalendar() {
    calendarRequest?.abort();
    calendarInstance?.destroy();
    calendarInstance = null;
    const el = document.getElementById('calendar');
    if (!el) return;
    if (typeof FullCalendar === 'undefined') { status(t('ui.calendarError'), true); return; }
    const lang = el.dataset.lang || 'he';
    const initial = paramsForForm();
    const date = initial.get('date') || initial.get('from');
    const metadata = new Map();
    calendarInstance = new FullCalendar.Calendar(el, {
      initialView: { month: 'dayGridMonth', week: 'timeGridWeek', day: 'timeGridDay' }[el.dataset.view] || 'dayGridMonth',
      ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { initialDate: date } : {}),
      direction: el.dataset.dir, locale: lang === 'he' ? 'he' : 'en', firstDay: 0,
      // The server supplies tenant-local wall times without offsets. This uses
      // FullCalendar's UTC display mode without requiring a timezone plugin.
      timeZone: 'UTC', height: 'auto', dayMaxEvents: window.matchMedia('(max-width: 600px)').matches ? 0 : 3,
      moreLinkText: (count) => t('ui.dayEvents').replace('{count}', count),
      moreLinkDidMount(info) {
        info.el.tabIndex = 0; info.el.setAttribute('role', 'button');
        info.el.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); info.el.click(); }
        });
      },
      windowResize(info) { info.view.calendar.setOption('dayMaxEvents', window.matchMedia('(max-width: 600px)').matches ? 0 : 3); },
      ...(el.dataset.now ? { now: el.dataset.now } : {}),
      buttonText: lang === 'he' ? { today: 'היום', month: 'חודש', week: 'שבוע', day: 'יום' } : { today: 'Today' },
      headerToolbar: { start: 'prev,next today', center: 'title', end: '' },
      eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
      datesSet(info) {
        const current = info.view.calendar.getDate().toISOString().slice(0, 10);
        if (form?.elements.namedItem('date')) form.elements.namedItem('date').value = current;
        const params = paramsForForm();
        updateLinks(params);
        if (form) history.replaceState(null, '', `${form.action}?${params}`);
      },
      async events(info, success, failure) {
        calendarRequest?.abort();
        const request = new AbortController(); calendarRequest = request;
        const params = paramsForForm();
        // Event loading can run before FullCalendar updates getDate(). Derive
        // the displayed month from its grid (at most six leading days).
        const visibleDate = el.dataset.view === 'month'
          ? new Date(+info.start + 7 * 86400000).toISOString().slice(0, 8) + '01'
          : info.startStr.slice(0, 10);
        params.set('date', visibleDate);
        params.set('rangeStart', info.startStr.slice(0, 10));
        // FullCalendar's end is exclusive, while calendar date filters include it.
        params.set('rangeEnd', new Date(+info.end - 86400000).toISOString().slice(0, 10));
        status(t('ui.calendarLoading'));
        dynamic?.setAttribute('aria-busy', 'true');
        try {
          const response = await fetch(`${el.dataset.eventsUrl}?${params}`, { signal: request.signal });
          if (!response.ok) throw new Error('Calendar request failed');
          const data = await response.json();
          if (request !== calendarRequest) return;
          metadata.clear(); data.events.forEach((event) => metadata.set(event.id, event));
          success(data.events.map((event) => ({
            id: event.id, title: event.title, start: event.calendarStart || event.start, end: event.calendarEnd || event.end,
            allDay: event.allDay, url: event.url, backgroundColor: event.category, borderColor: event.category,
          })));
          status(data.truncated ? t('ui.limitNotice') : t('ui.results').replace('{count}', data.events.length));
        } catch (error) {
          if (error.name !== 'AbortError') { failure(error); status(t('ui.calendarError'), true); }
        } finally {
          if (calendarRequest === request) dynamic?.setAttribute('aria-busy', 'false');
        }
      },
      eventContent(arg) {
        const meta = metadata.get(arg.event.id);
        const wrap = document.createElement('div'); wrap.className = 'fc-event-custom';
        if (arg.timeText) { const time = document.createElement('span'); time.className = 'fc-event-time'; time.textContent = arg.timeText + ' '; wrap.append(time); }
        if (meta?.characters?.length) { const badge = document.createElement('span'); badge.className = 'fc-event-character'; badge.textContent = meta.characters.join(' · '); wrap.append(badge); }
        if (meta?.isFree && meta?.requiresRegistration) { const badge = document.createElement('span'); badge.className = 'fc-event-character'; badge.textContent = t('events.freeRegistration'); wrap.append(badge); }
        const title = document.createElement('span'); title.className = 'fc-event-title'; title.textContent = (meta?.recurring ? '↻ ' : '') + arg.event.title; wrap.append(title);
        return { domNodes: [wrap] };
      },
    });
    calendarInstance.render();
  }

  async function applyFilters() {
    pendingFilters?.abort();
    const request = new AbortController(); pendingFilters = request;
    const params = paramsForForm(); params.set('partial', '1');
    dynamic.classList.add('is-loading'); dynamic.setAttribute('aria-busy', 'true');
    status(t('ui.calendarLoading'));
    try {
      const response = await fetch(`${form.action}?${params}`, { signal: request.signal, headers: { Accept: 'text/html' } });
      if (!response.ok) throw new Error('Filter request failed');
      const html = await response.text();
      if (pendingFilters !== request) return;
      dynamic.innerHTML = html; params.delete('partial');
      history.replaceState(null, '', `${form.action}?${params}`); updateLinks(params);
      initFullCalendar();
    } catch (error) {
      if (error.name !== 'AbortError') status(t('ui.calendarError'), true);
    } finally {
      if (pendingFilters === request) { dynamic.classList.remove('is-loading'); dynamic.setAttribute('aria-busy', 'false'); }
    }
  }

  if (form && dynamic) {
    let debounce;
    form.addEventListener('change', (event) => { if (event.target.type !== 'search') { clearTimeout(debounce); applyFilters(); } });
    form.querySelector('[name="q"]')?.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(applyFilters, 350); });
    form.addEventListener('submit', (event) => { event.preventDefault(); clearTimeout(debounce); applyFilters(); });
    dynamic.addEventListener('click', (event) => {
      if (event.target.closest('#calendarRetry')) {
        if (calendarInstance) calendarInstance.refetchEvents(); else applyFilters();
      }
    });
  }
  initFullCalendar();
})();
