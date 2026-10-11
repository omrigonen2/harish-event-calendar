export async function sendEmail(config, { to, subject, html, text }) {
  if (!config?.apiKey || !config.fromEmail) {
    throw new Error('SendGrid requires an API key and a verified sender in Platform Settings.');
  }
  const content = [];
  if (text) content.push({ type: 'text/plain', value: text });
  if (html) content.push({ type: 'text/html', value: html });
  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      personalizations: [{ to: (Array.isArray(to) ? to : [to]).map((email) => ({ email })) }],
      from: { email: config.fromEmail, ...(config.fromName ? { name: config.fromName } : {}) },
      subject,
      content,
    }),
  });
  if (response.status !== 202) {
    // Do not expose upstream payloads, credentials, or recipient data in errors.
    const hint = response.status === 401 ? 'Check the API key.'
      : response.status === 403 ? 'Check Mail Send permission and sender verification.'
        : response.status === 429 ? 'Rate limit reached. Try again later.' : 'Check the email configuration.';
    throw new Error(`SendGrid send failed (${response.status}). ${hint}`);
  }
  return { id: response.headers.get('x-message-id') };
}
