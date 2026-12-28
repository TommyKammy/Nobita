// Run via pnpm release:prepare. Builds are local only. No tags or uploads.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const packages = ['core', 'element', 'storage', 'react', 'collab-yjs', 'collab-automerge'];
const version = JSON.parse(readFileSync(join(root, 'packages/element/package.json'), 'utf8')).version;
assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
const name = `nobita-${version}`;
const output = join(root, 'dist', 'release', name);
mkdirSync(output, { recursive: true });
const stage = mkdtempSync(join(output, '.prepare-'));

function pack(pkg) {
  const cwd = join(root, 'packages', pkg);
  execFileSync('pnpm', ['pack', '--pack-destination', stage], { cwd, stdio: 'pipe' });
  const file = join(stage, `nobita-editor-${pkg}-${version}.tgz`);
  const files = new Set(execFileSync('tar', ['-tzf', file], { encoding: 'utf8' }).trim().split('\n'));
  assert(!files.has('package/dist/.tsbuildinfo'), pkg + ': unexpected compiler cache');
  const manifest = JSON.parse(execFileSync('tar', ['-xOzf', file, 'package/package.json'], { encoding: 'utf8' }));
  assert.equal(manifest.name, '@nobita-editor/' + pkg);
  assert.equal(manifest.version, version);
  for (const [dep, range] of Object.entries(manifest.dependencies ?? {})) {
    if (dep.startsWith('@nobita-editor/')) assert.equal(range, version, `${pkg}: unresolved ${dep}`);
  }
  for (const path of ['LICENSE', 'README.md', ...Object.values(manifest.exports).flatMap(Object.values)]) {
    assert(files.has('package/' + path.replace(/^\.\//, '')), `${pkg}: missing ${path}`);
  }
  return file;
}

function standalone() {
  const directory = join(stage, name);
  mkdirSync(join(directory, 'locales'), { recursive: true });
  const files = ['index.html', 'README.md', 'LICENSE', 'CHANGELOG.md'];
  for (const file of files) {
    const from = file === 'LICENSE' || file === 'CHANGELOG.md' ? root : join(root, 'scripts/standalone');
    copyFileSync(join(from, file), join(directory, file));
  }
  for (const entry of ['nobita.js', 'nobita.global.js', 'nobita.collaboration.js', 'locales/ja.js']) {
    for (const file of [entry, entry + '.map']) {
      copyFileSync(join(root, 'packages/element/dist', file), join(directory, file));
      files.push(file);
    }
  }
  const archive = join(stage, name + '-standalone.zip');
  execFileSync('zip', ['-Xq', archive, ...files.map(file => name + '/' + file)], { cwd: stage });
  return archive;
}

try {
  const archives = [standalone(), ...packages.map(pack)];
  const sums = archives.map(file => {
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
    return hash + '  ' + basename(file);
  });
  const manifest = join(stage, 'SHA256SUMS');
  writeFileSync(manifest, sums.join('\n') + '\n');
  // Only replace the versioned artifacts after every package has passed validation.
  for (const file of [...archives, manifest]) renameSync(file, join(output, basename(file)));
  console.log('Prepared', output, '\n' + sums.join('\n'));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
