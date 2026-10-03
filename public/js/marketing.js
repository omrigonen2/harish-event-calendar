(function () {
  const form = document.getElementById('marketingForm');
  if (!form) return;
  const mode = document.getElementById('marketingMode');
  const eventSelect = document.getElementById('marketingEvent');
  function updateMode() {
    document.querySelectorAll('[data-marketing-fields]').forEach((panel) => {
      const active = panel.dataset.marketingFields === mode.value;
      panel.hidden = !active;
      panel.querySelectorAll('input, select').forEach((input) => { input.disabled = !active; });
    });
    eventSelect.required = mode.value === 'event';
  }
  mode.addEventListener('change', updateMode);
  updateMode();
  if (document.querySelector('[data-generated-result="true"]')) {
    document.getElementById('marketingOutputTitle').focus();
  }
  let busy = false;
  form.addEventListener('submit', (event) => {
    if (busy) { event.preventDefault(); return; }
    busy = true;
    form.setAttribute('aria-busy', 'true');
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    button.textContent = button.dataset.busyLabel;
    form.querySelector('[data-busy-status]').textContent = button.dataset.busyLabel;
  });
  window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
  document.querySelectorAll('[data-copy-target]').forEach((button) => {
    button.addEventListener('click', async () => {
      const field = document.getElementById(button.dataset.copyTarget);
      const status = button.parentElement.querySelector('[data-copy-status]');
      try {
        await navigator.clipboard.writeText(field.value);
        status.textContent = window.__UI?.['marketing.copied'] || 'Copied';
      } catch {
        field.focus(); field.select();
        status.textContent = window.__UI?.['marketing.copyFailed'] || 'Select and copy the text manually.';
      }
    });
  });
})();
