#!/usr/bin/env python3
"""Build Webxdc Creator Studio.

Outputs:
  creator-studio.xdc             the default package (CodeMirror editor)
  monaco-creator-studio.xdc      the same app plus the optional Monaco editor (named to sort after
                                 the light build: the store takes the first .xdc asset)
  demo/creator-studio-demo.html  single-file browser demo with a mock webxdc
  .stage/                        unpacked package for local testing (python3 build.py --stage)
  --lite                         build only the light package (default: both; a missing
                                 vendor/monaco is an error, never a silent single build)

Builds are reproducible: fixed timestamps and sorted entries give the same bytes.
"""
import hashlib
import io
import os
import re
import shutil
import sys
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
STAGE = os.path.join(ROOT, '.stage')
FIXED_DATE = (1980, 1, 1, 0, 0, 0)
STATIC = ['manifest.toml', 'icon.png', 'vendor/LICENSE-codemirror.txt']


def fail(message):
    print('build error: ' + message)
    sys.exit(1)


def read(rel):
    path = os.path.join(SRC, rel)
    if not os.path.isfile(path):
        fail('missing file ' + rel)
    with open(path, 'rb') as fh:
        return fh.read()


def modules():
    css, js, seen = [], [], set()
    for number, line in enumerate(read('modules.txt').decode().splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        parts = line.split(None, 1)
        if len(parts) != 2:
            fail('modules.txt:%d: expected "<css|js> <path>"' % number)
        kind, path = parts
        if kind not in ('css', 'js'):
            fail('modules.txt:%d: unknown kind %r (expected css or js)' % (number, kind))
        if path in seen:
            fail('modules.txt:%d: duplicate module %s' % (number, path))
        seen.add(path)
        if not os.path.isfile(os.path.join(SRC, path)):
            fail('missing module ' + path)
        (css if kind == 'css' else js).append(path)
    check_orphans(seen)
    return css, js


def check_orphans(listed):
    """Every file under src/ must be packaged on purpose: listed in modules.txt,
    a static file, the shell page, or part of vendor/monaco. Anything else would
    be silently left out of the .xdc, so it is a build error."""
    allowed = listed | set(STATIC) | {'index.html', 'modules.txt'}
    orphans = []
    for dirpath, dirnames, filenames in os.walk(SRC):
        dirnames.sort()
        for name in sorted(filenames):
            rel = os.path.relpath(os.path.join(dirpath, name), SRC).replace('\\', '/')
            if rel in allowed or rel.startswith('vendor/monaco/'):
                continue
            orphans.append(rel)
    if orphans:
        fail('files under src/ not listed in modules.txt (they would be left out of the package): '
             + ', '.join(orphans))


def monaco_files():
    root = os.path.join(SRC, 'vendor', 'monaco')
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in sorted(filenames):
            out.append(os.path.relpath(os.path.join(dirpath, name), SRC).replace('\\', '/'))
    return out


def assemble(with_monaco):
    css, js = modules()
    files = {}
    files['app.css'] = b'\n'.join(b'/* ' + p.encode() + b' */\n' + read(p) for p in css)
    tags = '\n'.join('  <script src="%s"></script>' % p for p in js)
    html = read('index.html').decode()
    if '<!-- scripts -->' not in html:
        fail('index.html has no <!-- scripts --> marker')
    files['index.html'] = html.replace('  <!-- scripts -->', tags).encode()
    for p in js + STATIC:
        files[p] = read(p)
    flag = b'const MONACO_BUNDLED = true;'
    flipped = b'const MONACO_BUNDLED = false;'
    carriers = [p for p in js if flag in files[p] or flipped in files[p]]
    if not carriers:
        fail('MONACO_BUNDLED flag not found in any module; cannot tell the builds apart')
    for p in carriers:
        files[p] = files[p].replace(flag if not with_monaco else flipped,
                                     flipped if not with_monaco else flag, 1)
        if (flag if not with_monaco else flipped) in files[p]:
            fail('MONACO_BUNDLED flag did not flip in ' + p)
    if with_monaco:
        bundled = monaco_files()
        if not bundled:
            fail('src/vendor/monaco is missing or empty; use --lite to build only the light package')
        for p in bundled:
            files[p] = read(p)
    if any(name.lower() == 'webxdc.js' for name in files):
        fail('webxdc.js must not be packaged')
    return files


def package(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, date_time=FIXED_DATE)
            info.create_system = 3
            info.external_attr = 0o600 << 16
            z.writestr(info, files[name], compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    return buf.getvalue()


def stage(files):
    shutil.rmtree(STAGE, ignore_errors=True)
    for name, data in files.items():
        path = os.path.join(STAGE, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as fh:
            fh.write(data)
    mock = os.path.join(ROOT, 'tests', 'mock-webxdc.js')
    if os.path.isfile(mock):
        shutil.copy(mock, os.path.join(STAGE, 'webxdc.js'))


def demo(files):
    html = files['index.html'].decode()
    mock = os.path.join(ROOT, 'tests', 'mock-webxdc.js')
    mock_js = open(mock, encoding='utf-8').read() if os.path.isfile(mock) else 'window.webxdc=null;'
    html = html.replace('<script src="webxdc.js"></script>', '<script>' + mock_js.replace('</script', '<\\/script') + '</script>')
    html = html.replace('<link rel="stylesheet" href="app.css">', '<style>' + files['app.css'].decode() + '</style>')

    def inline(match):
        return '<script>' + files[match.group(1)].decode().replace('</script', '<\\/script') + '</script>'
    html = re.sub(r'<script src="([^"]+)"></script>', inline, html)
    icon = 'data:image/png;base64,' + __import__('base64').b64encode(files['icon.png']).decode()
    html = html.replace('url("icon.png")', 'url("' + icon + '")')
    os.makedirs(os.path.join(ROOT, 'demo'), exist_ok=True)
    with open(os.path.join(ROOT, 'demo', 'creator-studio-demo.html'), 'w', encoding='utf-8') as fh:
        fh.write(html)


def main():
    unknown = [a for a in sys.argv[1:] if a not in ('--stage', '--lite')]
    if unknown:
        fail('unknown argument(s): ' + ', '.join(unknown) + ' (expected --stage and/or --lite)')
    lite = assemble(False)
    if '--stage' in sys.argv:
        stage(lite)
        print('staged %d files in .stage/' % len(lite))
        return
    outputs = [('creator-studio.xdc', lite)]
    if '--lite' not in sys.argv:
        if not os.path.isdir(os.path.join(SRC, 'vendor', 'monaco')):
            fail('src/vendor/monaco is missing; use --lite to build only the light package')
        outputs.append(('monaco-creator-studio.xdc', assemble(True)))
    for name, files in outputs:
        data = package(files)
        if package(files) != data:
            fail('non-reproducible build for ' + name)
        with open(os.path.join(ROOT, name), 'wb') as fh:
            fh.write(data)
        print('%-28s %8d bytes  %d files  sha256 %s' % (name, len(data), len(files), hashlib.sha256(data).hexdigest()[:16]))
    demo(lite)
    stage(lite)


if __name__ == '__main__':
    main()
