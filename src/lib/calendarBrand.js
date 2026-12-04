import { HARISH_BRAND } from '../config/harishBrand.js';

const COLOR = /^#[0-9a-f]{6}$/i;
const PREVIOUS_HARISH_COLORS = {
  primary: ['#1f54f4', '#2563eb'],
  secondary: ['#16191b', '#1e293b'],
};

export function resolveCalendarBrand(tenant, settings) {
  const harish = !tenant || tenant.slug === HARISH_BRAND.slug;
  const colors = {};
  for (const key of ['primary', 'secondary']) {
    const saved = settings?.colors?.[key];
    const custom = COLOR.test(saved) && (!harish || !PREVIOUS_HARISH_COLORS[key].includes(saved.toLowerCase()));
    colors[key] = custom ? saved : harish ? HARISH_BRAND.colors[key] : undefined;
  }
  return { publisher: harish ? HARISH_BRAND.publisher : null, colors };
}
