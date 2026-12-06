/**
 * The cabinet no longer has a client for the panel's AI-config channel.
 *
 * `adminClient.aiConfig` wrapped `GET /api/internal/ai-config/settings` (the AI
 * provider settings with the key DECRYPTED) and `.../instructions`. Its only
 * caller, the cabinet's AI chat, was retired in v0.9.7.58 («one support — no
 * separate AI chat»), after which nothing called it. The owner had the channel
 * deleted on both sides (06.12.2026): the panel answers 404 there now
 * (rezeis `test/internal-ai-config-route-removed.spec.ts`), and nothing here
 * may name it again — a revived client would only ever get that 404.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { AdminClient } from '../../src/infrastructure/admin-client/admin-client.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

describe('the AI-config client', () => {
  it('is not on the admin client any more', () => {
    const adminClient = new AdminClient('http://127.0.0.1:9', 'internal-token');
    expect('aiConfig' in adminClient).toBe(false);
    void adminClient.close();
  });

  it('is named nowhere in src/ or web/src/ — no namespace, no type, no route', () => {
    const naming = [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'web', 'src'))]
      .filter((file) => /AiConfigNamespace|AiConfigSettings|internal\/ai-config|namespaces\/ai-config/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file).split(sep).join('/'));
    expect(naming).toEqual([]);
  });
});
