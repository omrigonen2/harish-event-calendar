import { Resend } from 'resend';

export function buildResendClient(config) {
  if (!config || !config.apiKey) {
    throw new Error('Resend email is not configured. Set it in Platform Settings.');
  }
  return new Resend(config.apiKey);
}

export async function sendEmail(config, { to, subject, html, text }) {
  const client = buildResendClient(config);
  const from = config.fromName
    ? `${config.fromName} <${config.fromEmail}>`
    : config.fromEmail;
  const result = await client.emails.send({ from, to, subject, html, text });
  if (result.error) {
    throw new Error(result.error.message || 'Resend send failed');
  }
  return result.data;
}

export { templates } from './emailTemplates.js';
