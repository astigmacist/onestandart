#!/usr/bin/env python3
"""First deployment of One Standart as an isolated static container on the existing VPS."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from zipfile import ZipFile

PACKAGE = Path(__file__).resolve().parent
ROOT = Path('/opt/one-standart')
EDGE = 'ctandart-erp-edge-1'
WORKER = 'one-standart-web'
NETWORK = 'one-standart-net'
DOMAIN = 'one.ctandart.kz'
IMAGE = 'caddy:2.11.7-alpine'

def run(*args, input=None):
    result = subprocess.run(args, input=input, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(f"Command failed: {' '.join(args)}\n{result.stderr[-4000:]}")
    return result.stdout.strip()

def inspect(name, template):
    return json.loads(run('docker', 'inspect', name, '--format', template))

def states():
    names = run('docker', 'ps', '--format', '{{.Names}}').splitlines()
    return {name: inspect(name, '{"id":{{json .Id}},"started":{{json .State.StartedAt}},"running":{{json .State.Running}}}') for name in names}

def mounted_bytes():
    return subprocess.run(['docker', 'exec', EDGE, 'cat', '/etc/caddy/Caddyfile'], check=True, capture_output=True).stdout

def smoke_existing_sites():
    for url in ('https://erp.ctandart.kz/', 'https://erp.ctandart.kz/api/v1/health/ready', 'https://qaz.ctandart.kz/'):
        run('curl', '--fail', '--silent', '--show-error', '--max-time', '15', '--output', '/dev/null', url)

def main():
    assert os.geteuid() == 0 and sys.platform.startswith('linux')
    os.umask(0o022)
    assert not ROOT.exists(), 'One Standart directory already exists; inspect before updating.'
    assert WORKER not in run('docker', 'ps', '-a', '--format', '{{.Names}}').splitlines()
    assert NETWORK not in run('docker', 'network', 'ls', '--format', '{{.Name}}').splitlines()
    baseline = states()
    assert EDGE in baseline
    mounts = inspect(EDGE, '{{json .Mounts}}')
    source = Path(next(m['Source'] for m in mounts if m['Destination'] == '/etc/caddy/Caddyfile' and m['Type'] == 'bind'))
    before = source.read_bytes()
    assert mounted_bytes() == before, 'Mounted Caddyfile differs from its host source.'
    assert DOMAIN.encode() not in before, 'Hostname already configured.'
    assert b'reverse_proxy web:8080' in before and b'qaz.ctandart.kz' in before
    assert '--gw-priority' in run('docker', 'network', 'connect', '--help')
    smoke_existing_sites()
    run('docker', 'exec', EDGE, 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile')
    image_id = run('docker', 'image', 'inspect', IMAGE, '--format', '{{.Id}}')
    manifest = json.loads((PACKAGE / 'manifest.json').read_text())
    archive = PACKAGE / manifest['archive']
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == manifest['sha256']
    worker_config = (PACKAGE / 'caddy/Caddyfile').read_text()
    addition = b'\n# BEGIN ONE STANDART\none.ctandart.kz {\n\tencode zstd gzip\n\theader {\n\t\t-Server\n\t\tX-Content-Type-Options nosniff\n\t}\n\treverse_proxy one-standart-web:8080\n}\n# END ONE STANDART\n'
    candidate = before + addition
    ROOT.mkdir(mode=0o755)
    backup = ROOT / 'backups'
    backup.mkdir(mode=0o700)
    (backup / 'Caddyfile.before').write_bytes(before)
    (backup / 'containers.before.json').write_text(json.dumps(baseline, indent=2))
    (ROOT / 'Caddyfile').write_text(worker_config)
    (ROOT / 'Caddyfile').chmod(0o644)
    release = ROOT / 'www/releases' / ('v0.4.0-' + manifest['sha256'][:12])
    release.mkdir(parents=True, mode=0o755)
    with ZipFile(archive) as bundle:
        assert bundle.testzip() is None
        entries = [item for item in bundle.infolist() if not item.is_dir()]
        assert len(entries) == manifest['files']
        for item in entries:
            name = Path(item.filename)
            assert not name.is_absolute() and '..' not in name.parts
            assert not any(part.startswith('.') for part in name.parts)
            assert name.suffix.lower() not in {'.db', '.sqlite', '.pem', '.key', '.map'}
            target = release / name
            target.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
            target.write_bytes(bundle.read(item))
            target.chmod(0o644)
    (ROOT / 'www/current').symlink_to(release.relative_to(ROOT / 'www'))
    run('docker', 'run', '--rm', '--network', 'none', '--user', '65534:65534', '--read-only',
        '--mount', f'type=bind,src={ROOT}/Caddyfile,dst=/etc/caddy/Caddyfile,readonly',
        image_id, 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile')
    connected = network_created = container_created = wrote_config = False
    try:
        run('docker', 'network', 'create', '--internal', '--label', 'app=one-standart', NETWORK)
        network_created = True
        run('docker', 'run', '-d', '--name', WORKER, '--network', NETWORK,
            '--restart', 'unless-stopped', '--user', '65534:65534', '--read-only',
            '--cap-drop', 'ALL', '--cap-add', 'NET_BIND_SERVICE', '--security-opt', 'no-new-privileges:true',
            '--memory', '128m', '--cpus', '0.50', '--pids-limit', '128',
            '--tmpfs', '/tmp:rw,noexec,nosuid,size=16m',
            '--mount', f'type=bind,src={ROOT}/www,dst=/srv,readonly',
            '--mount', f'type=bind,src={ROOT}/Caddyfile,dst=/etc/caddy/Caddyfile,readonly',
            '--health-cmd', 'wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1',
            '--health-interval', '30s', '--health-timeout', '5s', '--health-start-period', '5s',
            '--label', 'app=one-standart', image_id,
            'caddy', 'run', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile')
        container_created = True
        for attempt in range(10):
            try:
                html = run('docker', 'exec', WORKER, 'wget', '-qO-', 'http://127.0.0.1:8080/')
                assert 'One Standart' in html
                break
            except (RuntimeError, AssertionError):
                if attempt == 9:
                    raise
                time.sleep(0.5)
        run('docker', 'network', 'connect', '--gw-priority', '-1', NETWORK, EDGE)
        connected = True
        run('docker', 'exec', '-i', EDGE, 'caddy', 'adapt', '--config', '-', '--adapter', 'caddyfile', '--validate', input=candidate.decode())
        assert source.read_bytes() == before and mounted_bytes() == before, 'Shared Caddyfile changed during deployment.'
        # Append only; never truncate/rewrite the existing ERP/Qaz configuration.
        wrote_config = True
        with source.open('ab') as shared_file:
            shared_file.write(addition)
            shared_file.flush()
            os.fsync(shared_file.fileno())
        assert mounted_bytes() == candidate
        run('docker', 'exec', EDGE, 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile')
        run('docker', 'exec', EDGE, 'caddy', 'reload', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile')
        assert source.read_bytes() == candidate and candidate.startswith(before)
        smoke_existing_sites()
        after = states()
        assert all(after.get(name) == state for name, state in baseline.items()), 'An existing container changed state.'
        record = {'domain': DOMAIN, 'mode': 'portable', 'release': str(release), 'sha256': manifest['sha256'],
                  'edge': EDGE, 'edge_config': str(source), 'network': NETWORK, 'container': WORKER,
                  'image_id': image_id, 'existing_containers_unchanged': True}
        (ROOT / 'deployment.json').write_text(json.dumps(record, indent=2) + '\n')
        print(json.dumps(record, indent=2))
    except BaseException:
        if wrote_config:
            current = source.read_bytes()
            assert current.startswith(before) and addition.startswith(current[len(before):]), 'Unexpected shared config change; preserving it for manual recovery.'
            with source.open('r+b') as shared_file:
                shared_file.truncate(len(before))
                shared_file.flush()
                os.fsync(shared_file.fileno())
            run('docker', 'exec', EDGE, 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile')
            run('docker', 'exec', EDGE, 'caddy', 'reload', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile')
        if connected:
            run('docker', 'network', 'disconnect', NETWORK, EDGE)
        if container_created:
            run('docker', 'rm', '-f', WORKER)
        if network_created:
            run('docker', 'network', 'rm', NETWORK)
        raise

if __name__ == '__main__':
    main()
