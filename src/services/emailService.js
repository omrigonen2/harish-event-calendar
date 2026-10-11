import { sendEmail as sendResend } from '../lib/resend.js';
import { sendEmail as sendSendGrid } from '../lib/sendgrid.js';
import { templates } from '../lib/emailTemplates.js';
import { getEmailConfig } from './settingsService.js';

export { templates };

export async function send({ to, subject, html, text, tenantId = null }) {
  const config = await getEmailConfig(tenantId);
  return deliver(config, { to, subject, html, text });
}

function deliver(config, message) {
  return config.provider === 'sendgrid' ? sendSendGrid(config, message) : sendResend(config, message);
}

export async function sendTestEmail(to, provider, tenantId = null) {
  const config = await getEmailConfig(tenantId, provider);
  return deliver(config, { to, ...templates.test(provider === 'sendgrid' ? 'SendGrid' : 'Resend') });
}

export async function sendTemplate(to, template, tenantId = null) {
  return send({ to, subject: template.subject, html: template.html, text: template.text, tenantId });
}

export async function trySend({ to, subject, html, text, tenantId = null }) {
  try {
    await send({ to, subject, html, text, tenantId });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
