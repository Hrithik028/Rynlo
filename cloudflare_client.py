"""Run an already-paired laptop agent for an HTTPS Cloudflare Relay hub."""
import argparse
import os
import sys
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

from agent import Agent
from relay_anywhere import protect_state, state_lock, write_json

ROOT = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--hub', required=True)
    parser.add_argument('--state-directory', type=Path, default=ROOT / '.state/cloudflare-client')
    parser.add_argument('--root', action='append')
    parser.add_argument('--allow-coding', action='store_true')
    parser.add_argument('--allow-desktop', action='store_true')
    parser.add_argument('--allow-shell', action='store_true')
    args = parser.parse_args()
    parsed = urlsplit(args.hub)
    if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
            or parsed.query or parsed.fragment or parsed.path not in ('', '/')):
        raise ValueError('Use an HTTPS hub origin without credentials, query, or path.')
    hub = args.hub.rstrip('/')
    roots = [str(Path(root).resolve(strict=True)) for root in args.root or [r'D:\Project']]
    if any(not Path(root).is_dir() for root in roots):
        raise ValueError('Choose a project directory for each root.')
    state = args.state_directory.absolute()
    protect_state(state)
    with state_lock(state):
        run(args, hub, roots, state)


def run(args, hub, roots, state):
    status_file = state / 'client-status.json'
    stop_file = state / 'client-stop.request'
    if not (state / 'agent.json').is_file():
        raise ValueError('Pair this laptop first using agent.py and this directory\'s agent.json state file.')
    codex = Path(os.environ.get('LOCALAPPDATA', '')) / 'Programs/OpenAI/Codex/bin'
    if codex.is_dir():
        os.environ['PATH'] = str(codex) + os.pathsep + os.environ.get('PATH', '')
    agent = worker = None
    failed = threading.Event()
    stop_file.unlink(missing_ok=True)
    details = dict(pid=os.getpid(), hub=hub, roots=roots, started=time.time())
    write_json(status_file, dict(details, status='starting'))
    try:
        agent = Agent(hub, state / 'agent.json', roots, shell=args.allow_shell,
                      allow_desktop=args.allow_desktop, allow_coding=args.allow_coding)
        if not agent.credentials.get('token'):
            raise ValueError('The device has not been paired. Pair it before starting the client.')

        def run_agent():
            try:
                agent.run()
            except Exception:
                failed.set()
                print('The laptop agent stopped unexpectedly. Check pairing and local prerequisites.', file=sys.stderr, flush=True)
            finally:
                agent.stopped.set()

        # A foreground worker can finish cancellation before this process exits.
        worker = threading.Thread(target=run_agent, name='relay-cloudflare-agent')
        worker.start()
        write_json(status_file, dict(details, status='running'))
        print('Relay laptop client started for ' + hub, flush=True)
        print('Confirm the laptop is online in Relay. Keep this terminal open.', flush=True)
        print('Use Stop-CloudflareAgent.ps1 with the same state directory, or press Ctrl+C.', flush=True)
        while not stop_file.exists():
            if agent.stopped.wait(.5):
                if failed.is_set():
                    raise RuntimeError('The laptop agent could not continue.')
                raise RuntimeError('The laptop agent ended. Check device authorization before restarting.')
    except KeyboardInterrupt:
        pass
    finally:
        cleanup_errors = []
        if agent is not None:
            try:
                agent.stopped.set()
            except Exception:
                cleanup_errors.append('agent shutdown')
            try:
                agent.native_desktop.stop_video()
            except Exception:
                cleanup_errors.append('desktop shutdown')
        if worker is not None:
            try:
                write_json(status_file, dict(details, status='stopping'))
            except Exception:
                cleanup_errors.append('stopping status')
            worker.join(timeout=35)
            if worker.is_alive():
                print('Waiting for the active task to finish cancellation safely.', file=sys.stderr, flush=True)
                worker.join()
        try:
            write_json(status_file, dict(details, status='stopped', stopped=time.time(), cleanup_errors=cleanup_errors))
        except Exception:
            cleanup_errors.append('stopped status')
        if cleanup_errors:
            print('Cleanup needs attention: ' + ', '.join(cleanup_errors), file=sys.stderr, flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # Do not print exceptions containing request data or local credential content.
        print('Relay Cloudflare client could not run. Check the HTTPS hub, paired state, roots, and permissions.', file=sys.stderr, flush=True)
        sys.exit(1)
