#!/usr/bin/env python3
"""Update only /opt/one-standart/www/current. Does not alter Caddy or containers."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys
import urllib.request
import zipfile

archive, manifest_path = map(Path, sys.argv[1:3])
manifest = json.loads(manifest_path.read_text())
assert manifest['domain'] == 'one.ctandart.kz' and manifest['mode'] == 'portable'
assert hashlib.sha256(archive.read_bytes()).hexdigest() == manifest['sha256']
root = Path('/opt/one-standart')
www = root / 'www'
current = www / 'current'
assert current.is_symlink(), 'Existing deployment required'
previous = os.readlink(current)
release_name = 'v' + manifest['version'] + '-' + manifest['sha256'][:12]
assert all(c.isalnum() or c in '.-' for c in release_name)
release = www / 'releases' / release_name
assert not release.exists(), 'Release directory already exists'

def sha(data): return hashlib.sha256(data).hexdigest()
def fetch(url):
    with urllib.request.urlopen(url, timeout=20) as response:
        assert response.status == 200, (url, response.status)
        return response.read()
def containers():
    ids = subprocess.check_output(['docker','ps','-q'], text=True).split()
    records = json.loads(subprocess.check_output(['docker','inspect',*ids]))
    return {r['Name']:{'id':r['Id'],'startedAt':r['State']['StartedAt']} for r in records}

services = ['https://erp.ctandart.kz/', 'https://erp.ctandart.kz/api/v1/health/ready', 'https://qaz.ctandart.kz/']
for url in services: fetch(url)
before = containers()
(root/'backups').mkdir(exist_ok=True)
(root/'backups'/f'{release_name}-before.json').write_text(json.dumps({'current':previous,'containers':before},indent=2))
with zipfile.ZipFile(archive) as z:
    entries = z.infolist()
    names = [info.filename for info in entries]
    assert len(names) == len(set(names)) == manifest['files']
    assert set(names) == set(manifest['fileHashes'])
    for info in entries:
        name = PurePosixPath(info.filename)
        assert not name.is_absolute() and '..' not in name.parts and not info.is_dir()
        assert (info.external_attr >> 16) & 0o170000 != 0o120000, 'No symlinks'
        assert sha(z.read(info.filename)) == manifest['fileHashes'][info.filename]
    release.mkdir(mode=0o755)
    for info in entries:
        destination = release / info.filename
        destination.parent.mkdir(parents=True,exist_ok=True)
        destination.write_bytes(z.read(info.filename)); destination.chmod(0o644)

def switch(target):
    temp = www/'current.next'
    assert not temp.exists() and not temp.is_symlink()
    temp.symlink_to(target)
    os.replace(temp,current)

switch('releases/'+release_name)
try:
    for path in ['/', '/app/', '/demo/']: fetch('https://one.ctandart.kz'+path)
    for name, expected in manifest['fileHashes'].items():
        assert sha(fetch('https://one.ctandart.kz/'+name)) == expected, name
    for url in services: fetch(url)
    assert containers() == before, 'Container identities or start times changed'
except Exception:
    switch(previous)
    raise
result = {'version':manifest['version'],'release':str(release),'previous':previous,'sha256':manifest['sha256'],'verifiedFiles':manifest['files'],'containersUnchanged':True,'otherServices':'HTTP 200'}
(root/f"verification-{manifest['version']}.json").write_text(json.dumps(result,indent=2))
print(json.dumps(result))
