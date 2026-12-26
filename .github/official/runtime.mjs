// Release tooling only. The running application never loads JavaScript from a plugin.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export const product = 'reiwa';
const panel = product === 'rezeis';
const repo = fileURLToPath(new URL('../../', import.meta.url));
const root = resolve(repo, panel ? 'rezeis-admin' : '.');
const prefix = panel ? 'rezeis-admin/' : '';
const read = file => readFileSync(resolve(root, file), 'utf8').replaceAll('\r\n', '\n');
const digest = data => createHash('sha256').update(data).digest('hex');
const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + repo.replaceAll('\\', '/').replace(/\/$/, ''),
  '-C', repo, ...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

// Git object IDs are independent of checkout line endings and file mtimes.
// Do not use a previous runtime for a changed application, even at the same version.
export function hostIdentity() {
  const paths = ['Dockerfile', '.dockerignore', 'package.json', 'package-lock.json', 'src', 'web', 'tsconfig.json',
    ...(panel ? ['tsconfig.build.json', 'nest-cli.json', 'prisma', 'prisma.config.ts', 'knowledge', 'docker-entrypoint.sh']
      : ['assets'])].map(p => prefix + p);
  const tree = git('ls-tree', '-r', '-z', 'HEAD', '--', ...paths);
  assert(tree.length > 0 && tree.includes(prefix + 'src/'), 'Missing source tree');
  assert.equal(git('status','--porcelain','-uall','--',...paths), '', 'Commit host changes before preparing the release');
  const version = JSON.parse(read('package.json')).version;
  for (const dir of ['', 'web/']) {
    const lock = JSON.parse(read(dir + 'package-lock.json'));
    assert.equal(JSON.parse(read(dir + 'package.json')).version, version);
    assert.equal(lock.version, version);
    assert.equal(lock.packages[''].version, version);
  }
  return { product, version, source: digest(tree) };
}

export function verify(pin, current) {
  assert.deepEqual(Object.keys(pin).sort(), ['image','product','source','version']);
  assert.match(pin.image, /^sha256:[a-f0-9]{64}$/);
  assert.equal(pin.image.length, 71);
  assert.equal(pin.product, product);
  assert.equal(pin.version, current.version, 'Official build has a different application version');
  assert.equal(pin.source, current.source, 'Outdated official build. Prepare a reviewed runtime for this source tree.');
}

export function recipe(input, pin, current, localId) {
  verify(pin, current);
  const target = 'ghcr.io/dizzzable/' + product + '@' + pin.image;
  if (localId !== undefined) assert.equal(localId, pin.image, 'Local runtime digest mismatch');
  const from = localId === undefined ? target : localName;
  const [server, web] = panel ? ['build-backend /app/dist', 'build-frontend /app/dist'] :
    ['build /app/dist', 'build-web /app/web/dist'];
  // COPY reads only these directories. Never use the publisher image as a
  // parent, run its entrypoint during build, or copy its config or dependencies.
  const replace = (before, after) => {
    assert.equal(input.split(before).length, 2, 'Unexpected Dockerfile instruction: ' + before);
    input = input.replace(before, () => after);
  };
  replace('COPY --from=' + server + ' ./dist', 'COPY --from=' + from + ' /app/dist ./dist');
  replace('COPY --from=' + web + ' ./web', 'COPY --from=' + from + ' /app/web ./web');
  replace('FROM node:26-alpine AS runtime\n',
    'FROM node:26-alpine AS runtime\nLABEL cc.neix.catalog="3.2" org.rezeiwa.official.input="' + pin.image + '"\n');
  if (panel) {
    // Apply ownership at copy time rather than duplicating the dependency layer.
    const index = input.indexOf('FROM node:26-alpine AS runtime\n');
    input = input.slice(0,index) + input.slice(index).replace(/^COPY (?!docker-entrypoint\.sh)/gm,'COPY --chown=1001:1001 ');
    replace('chown -R rezeis:rezeis /app', 'chown rezeis:rezeis /app /app/data /app/data/backups /app/data/uploads');
  }
  return input;
}

const localName = 'localhost/rezeiwa-preflight/' + product + ':official-input';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, mode, ...rest] = process.argv.slice(2);
  assert(out && !rest.length && (mode === undefined || mode === '--local'));
  const pin = JSON.parse(readFileSync(new URL('./runtime.json', import.meta.url), 'utf8'));
  const localId = mode ? execFileSync('docker',
    ['image','inspect','--format','{{.Descriptor.digest}}',localName], {encoding:'utf8'}).trim() : undefined;
  writeFileSync(out, recipe(read('Dockerfile'), pin, hostIdentity(), localId), {flag:'wx'});
  console.log('Verified official runtime', pin.product, pin.version, pin.image);
}
