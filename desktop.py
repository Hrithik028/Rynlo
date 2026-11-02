"""RustDesk desktop integration. Never reads, transmits, or stores desktop passwords."""
from __future__ import annotations
import csv, io, json, os, re, shutil, subprocess, time
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
PHONE_LINKS = {
    'android': 'https://github.com/rustdesk/rustdesk/releases/latest',
    'iphone': 'https://apps.apple.com/app/rustdesk-remote-desktop/id1581225015',
    'guide': 'https://rustdesk.com/blog/rustdesk-remote-control-android-ios/',
}
ID_PATTERN = re.compile(r'(?:[0-9]{6,16}|[A-Za-z][A-Za-z0-9_-]{5,63})')

def peer_id(value):
    value = str(value or '').strip()
    return value if ID_PATTERN.fullmatch(value) else ''

def gateway_url(value):
    value = str(value or '').strip()
    try:
        parsed = urlsplit(value)
    except ValueError:
        return ''
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
        return ''
    # Do not accept credentials embedded in gateway links.
    if parsed.query or len(value) > 1500:
        return ''
    return value

def sanitize_report(data):
    data = data if isinstance(data, dict) else {}
    return {
        'provider': 'rustdesk',
        'installed': data.get('installed') is True,
        'running': data.get('running') is True,
        'peer_id': peer_id(data.get('peer_id')),
        'service_installed': data.get('service_installed') is True,
        'service_running': data.get('service_running') is True,
        'checked': time.time(),
    }

def profile(device, fallback_gateway=''):
    config = device.get('desktop_config', {})
    report = device.get('desktop_report', {})
    provider = config.get('provider', 'rustdesk')
    enabled = config.get('enabled') is True
    identity = peer_id(config.get('peer_id') or report.get('peer_id'))
    gateway = gateway_url(config.get('gateway_url', ''))
    # Preserve the older explicitly configured HTTPS gateway as an optional provider.
    if not config and gateway_url(fallback_gateway):
        provider, gateway, enabled = 'gateway', gateway_url(fallback_gateway), True
    url = ('rustdesk://connection/new/' + identity if identity else '') if provider == 'rustdesk' else gateway
    fresh = time.time() - device.get('seen', 0) < 40
    return {
        'provider': provider, 'enabled': enabled, 'peer_id': identity, 'gateway_url': gateway,
        'connection_url': url if enabled else '', 'configured': bool(enabled and url),
        'installed': report.get('installed', False), 'client_running': bool(fresh and report.get('running')),
        'service_installed': report.get('service_installed', False),
        'service_running': bool(fresh and report.get('service_running')),
        'last_checked': report.get('checked'), 'presence_fresh': fresh,
        'authentication': 'Managed by RustDesk; Relay does not store desktop passwords.',
        'phone_links': PHONE_LINKS,
        'network_verified': False,
    }

class DesktopProbe:
    def __init__(self, executable=None):
        self.explicit = executable or os.getenv('RELAY_RUSTDESK_EXE')
        self.cached, self.updated = {}, 0

    def executable(self):
        candidates = []
        if self.explicit:
            candidates.append(Path(self.explicit))
        if os.name == 'nt':
            candidates.extend([ROOT/'tools'/'RustDesk'/'rustdesk.exe',
                               Path(os.getenv('ProgramFiles', r'C:\Program Files'))/'RustDesk'/'rustdesk.exe'])
            candidates.extend(sorted((ROOT/'tools'/'rustdesk').glob('rustdesk-*-x86_64.exe'), reverse=True))
        other = shutil.which('rustdesk')
        if other: candidates.append(Path(other))
        return next((p.resolve() for p in candidates if p.is_file()), None)

    @staticmethod
    def run(args):
        result = subprocess.run(args, capture_output=True, text=True, errors='replace', timeout=6,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        return result.returncode, result.stdout

    def read(self, force=False):
        if not force and self.cached and time.monotonic() - self.updated < 30:
            return dict(self.cached)
        path = self.executable()
        report = dict(installed=bool(path), running=False, peer_id='', service_installed=False, service_running=False)
        try:
            if path:
                if os.name == 'nt':
                    _, rows = self.run(['tasklist', '/FI', 'IMAGENAME eq rustdesk*', '/FO', 'CSV', '/NH'])
                    report['running'] = any(row and row[0].lower().startswith('rustdesk') for row in csv.reader(io.StringIO(rows)))
                    code, service = self.run(['sc.exe', 'query', 'RustDesk'])
                    report['service_installed'] = code == 0
                    report['service_running'] = code == 0 and bool(re.search(r'STATE\s*:\s*4\b', service))
                else:
                    code, _ = self.run(['pgrep', '-x', 'rustdesk'])
                    report['running'] = code == 0
                if report['running']:
                    code, identity = self.run([str(path), '--get-id'])
                    if code == 0:
                        for line in identity.splitlines():
                            candidate = line.strip().replace(' ', '')
                            if re.fullmatch(r'[0-9]{6,16}', candidate):
                                report['peer_id'] = candidate
                                break
        except (OSError, subprocess.TimeoutExpired):
            pass
        self.cached, self.updated = report, time.monotonic()
        return dict(report)
