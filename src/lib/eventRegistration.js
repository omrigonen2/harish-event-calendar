export function isWebUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && Boolean(url.hostname)
      && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function normalizeRegistration(body = {}) {
  const type = body.registrationType ?? body.registration?.type ?? '';
  const url = String(body.registrationUrl ?? body.registration?.url ?? '').trim();
  if (!type && !url) return { type: '', url: '' };
  if (!['registration', 'purchase'].includes(type) || !isWebUrl(url)) {
    const error = new Error('A registration or purchase link must be a valid HTTP(S) URL.');
    error.status = 400;
    error.code = 'INVALID_REGISTRATION';
    throw error;
  }
  return { type, url };
}
