import { now } from './utils.js';

const PHONE_LINKS = Object.freeze({
  android: 'https://github.com/rustdesk/rustdesk/releases/latest',
  iphone: 'https://apps.apple.com/app/rustdesk-remote-desktop/id1581225015',
  guide: 'https://rustdesk.com/blog/rustdesk-remote-control-android-ios/',
});
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function peer_id(value) {
  const text = String(value || '').trim();
  return /^(?:[0-9]{6,16}|[A-Za-z][A-Za-z0-9_-]{5,63})$/.test(text) ? text : '';
}

export function gateway_url(value) {
  const text = String(value || '').trim();
  if (text.length > 1500 || /[\u0000-\u0020\u007f\\]/.test(text)) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password &&
      !url.hash && !url.search && !text.includes('#') && !text.includes('?') ? text : '';
  } catch { return ''; }
}

export function sanitize_report(value) {
  const data = object(value) ? value : {};
  return { provider: 'rustdesk', installed: data.installed === true, running: data.running === true,
    peer_id: peer_id(data.peer_id), service_installed: data.service_installed === true,
    service_running: data.service_running === true, checked: now() };
}

export function profile(device, fallback_gateway = '') {
  const config = object(device.desktop_config) ? device.desktop_config : {};
  const report = object(device.desktop_report) ? device.desktop_report : {};
  let provider = config.provider ?? 'rustdesk', enabled = config.enabled === true;
  const identity = peer_id(config.peer_id || report.peer_id);
  let gateway = gateway_url(config.gateway_url);
  if (!Object.keys(config).length && gateway_url(fallback_gateway)) {
    provider = 'gateway'; gateway = gateway_url(fallback_gateway); enabled = true;
  }
  const url = provider === 'rustdesk' ? (identity ? 'rustdesk://connection/new/' + identity : '') : gateway;
  const fresh = now() - (device.seen || 0) < 40;
  return { provider, enabled, peer_id: identity, gateway_url: gateway,
    connection_url: enabled ? url : '', configured: Boolean(enabled && url),
    installed: report.installed ?? false, client_running: Boolean(fresh && report.running),
    service_installed: report.service_installed ?? false,
    service_running: Boolean(fresh && report.service_running), last_checked: report.checked ?? null,
    presence_fresh: fresh, authentication: 'Managed by RustDesk; Relay does not store desktop passwords.',
    phone_links: PHONE_LINKS, network_verified: false };
}
