#!/usr/bin/env node
// Packages browser-extension/ into frontend/downloads/studyos-focus-blocker.zip
// Pure Node/Python stdlib (zero external npm dependencies).
// Places manifest.json directly at the zip root so Chrome/Brave/Edge "Load unpacked"
// AND Chrome Web Store / Edge Add-ons uploads work on the first try.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'browser-extension');
const outDir = path.join(rootDir, 'frontend', 'downloads');
const outZip = path.join(outDir, 'studyos-focus-blocker.zip');

if (!fs.existsSync(path.join(srcDir, 'manifest.json'))) {
  console.error('Error: browser-extension/manifest.json not found.');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const pyScript = `
import os, sys, zipfile
src_dir, out_zip = sys.argv[1], sys.argv[2]
SKIP_NAMES = {'.DS_Store', 'Thumbs.db', '.git', 'node_modules'}
count = 0
with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, dirs, files in os.walk(src_dir):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_NAMES and not d.startswith('.'))
        for fname in sorted(files):
            if fname in SKIP_NAMES or fname.startswith('.'):
                continue
            full = os.path.join(root, fname)
            rel = os.path.relpath(full, src_dir).replace(os.sep, '/')
            zf.write(full, rel)
            count += 1
print(f"Packed {count} files -> {out_zip} ({os.path.getsize(out_zip)} bytes)")
`;

execFileSync('python3', ['-c', pyScript, srcDir, outZip], { stdio: 'inherit' });
