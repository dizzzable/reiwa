import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hostIdentity, product, recipe, verify } from './runtime.mjs';

const pin = JSON.parse(readFileSync(new URL('./runtime.json', import.meta.url), 'utf8'));
const dockerfile = readFileSync(new URL(product === 'rezeis' ? '../../rezeis-admin/Dockerfile'
  : '../../Dockerfile', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const current = hostIdentity();

test('official builds copy only the checked dist and web directories from a pinned image', () => {
  const built = recipe(dockerfile, pin, current);
  const external = built.split('\n').filter(line => line.includes('ghcr.io/'));
  assert.equal(external.length, 2);
  for (const [i, dir] of ['dist','web'].entries()) {
    assert(external[i].startsWith('COPY '));
    assert(external[i].endsWith('--from=ghcr.io/dizzzable/' + product + '@' + pin.image + ' /app/' + dir + ' ./' + dir));
  }
  assert(built.includes('apk upgrade --no-cache'));
  assert(!built.includes('localhost/rezeiwa-preflight/'));
  assert(built.includes(product === 'rezeis' ? 'COPY --chown=1001:1001 --from=dependencies' : 'COPY --from=prod-deps'));
  assert.equal(built, recipe(dockerfile, pin, current, pin.image)
    .replaceAll('localhost/rezeiwa-preflight/' + product + ':official-input', 'ghcr.io/dizzzable/' + product + '@' + pin.image));
});

test('wrong host, revision, digest, local source and unreviewed Dockerfile fail closed', () => {
  for (const patch of [{product:'unrelated'}, {source:'0'.repeat(64)}, {version:'0'}, {extra:true},
    {image:'latest'}, {image:pin.image+'\n'}, {image:pin.image+'\nRUN echo unexpected'}]) {
    assert.throws(() => verify({...pin,...patch}, current));
  }
  assert.throws(() => recipe(dockerfile, pin, current, 'sha256:' + '0'.repeat(64)));
  assert.throws(() => recipe(dockerfile.replace(' ./dist\n', ' ./other\n'), pin, current));
});

test('publishing and cache warmup both select the verified Dockerfile', () => {
  const workflow = readFileSync(new URL('../workflows/docker-publish.yml', import.meta.url), 'utf8');
  assert.equal(workflow.match(/^          file: .*Dockerfile\.official\s*$/gm)?.length, 2);
  assert(workflow.includes('node .github/official/runtime.mjs'));
  assert(!workflow.includes('--local'));
});
