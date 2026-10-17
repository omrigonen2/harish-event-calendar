(function () {
  const navButton = document.querySelector('[data-nav-toggle]');
  const nav = document.getElementById('adminNav');
  const main = document.getElementById('mainContent');
  function setNav(open) {
    document.body.classList.toggle('nav-open', open);
    navButton?.setAttribute('aria-expanded', String(open));
    if (main) main.inert = open;
    if (open) nav?.querySelector('a')?.focus();
  }
  navButton?.addEventListener('click', () => setNav(!document.body.classList.contains('nav-open')));
  document.querySelector('.nav-scrim')?.addEventListener('click', () => setNav(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('nav-open')) {
      setNav(false); navButton?.focus();
    }
    if (event.key === 'Tab' && document.body.classList.contains('nav-open')) {
      const links = [...nav.querySelectorAll('a')];
      const first = links[0]; const last = links[links.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  window.matchMedia('(min-width: 769px)').addEventListener('change', (event) => { if (event.matches) setNav(false); });
  document.querySelectorAll('.sidenav__link.is-active').forEach((link) => link.setAttribute('aria-current', 'page'));
  document.querySelectorAll('label.btn').forEach((label) => {
    const input = label.querySelector('input[type=file][hidden]');
    if (!input) return;
    label.tabIndex = 0; label.setAttribute('role', 'button');
    label.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); input.click(); }
    });
  });
  document.addEventListener('submit', (event) => {
    const message = event.target.dataset.confirm;
    if (message && !window.confirm(message)) event.preventDefault();
  });
  document.querySelectorAll('[data-share-page]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        if (navigator.share) await navigator.share({ title: document.title, url: location.href });
        else {
          await navigator.clipboard.writeText(location.href);
          button.textContent = window.__UI?.['marketing.copied'] || 'Copied';
        }
      } catch (error) {
        if (error.name !== 'AbortError') button.textContent = window.__UI?.['marketing.copyFailed'] || 'Copy the address from your browser.';
      }
    });
  });
  const type = document.getElementById('registrationType');
  const url = document.getElementById('registrationUrl');
  if (type && url) {
    const updateRegistration = () => {
      const enabled = Boolean(type.value);
      url.disabled = !enabled;
      url.required = enabled;
      document.getElementById('registrationLinkField').hidden = !enabled;
    };
    type.addEventListener('change', updateRegistration);
    updateRegistration();
  }
  const eventForm = document.getElementById('eventForm');
  if (eventForm) {
    let dirty = false;
    let submitting = false;
    const markDirty = () => {
      dirty = true;
      document.getElementById('saveState').textContent = window.__UI?.['ui.unsaved'] || '';
    };
    eventForm.addEventListener('input', markDirty);
    eventForm.addEventListener('change', markDirty);
    window.addEventListener('beforeunload', (event) => {
      if (dirty && !submitting) { event.preventDefault(); event.returnValue = ''; }
    });
    eventForm.addEventListener('submit', (event) => {
      if (event.defaultPrevented) return;
      if (submitting) { event.preventDefault(); return; }
      submitting = true;
      const button = eventForm.querySelector('button[type=submit]');
      button.disabled = true; button.textContent = window.__UI?.['ui.saving'] || '';
    });
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      submitting = false;
      const button = eventForm.querySelector('button[type=submit]');
      button.disabled = false; button.textContent = window.__UI?.['events.save'] || '';
    });
    const updatePrice = () => {
      const selected = eventForm.querySelector('[name=pricingType]:checked')?.value;
      const paid = selected === 'paid';
      document.getElementById('pricingFields').hidden = !paid;
      const help = document.getElementById('advanceRegistrationHelp');
      if (help) help.hidden = selected !== 'free_registration';
    };
    eventForm.querySelectorAll('[name=pricingType]').forEach((el) => el.addEventListener('change', updatePrice));
    updatePrice();
    document.getElementById('formError')?.focus();
  }
})();
