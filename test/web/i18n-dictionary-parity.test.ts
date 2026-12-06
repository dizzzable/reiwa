/**
 * Russian/English parity of the cabinet's dictionaries (`web/src/i18n`).
 *
 * The failure is silent by construction. The cabinet runs i18next with
 * `fallbackLng: 'ru'`, so a key English lacks renders Russian to an English
 * subscriber and nothing reports it; a key only English has is dead weight
 * nobody notices. The operator's overlay (`locale-overlay.ts`) is laid over
 * this same tree, so a branch missing in one language is also a branch the
 * overlay sanitiser cannot see there.
 *
 * `en` is typed `RuDict` (`typeof ru`), and the compiler does catch most of
 * this today. This file does not trust that alone, for the same reason the
 * panel's `bundle-parity.test.ts` exists next to its typed bundles: a cast, a
 * `@ts-expect-error`, a widened type or a dictionary that stops being typed
 * would let the shapes drift with a green typecheck, and the runtime is what
 * the subscriber sees.
 *
 * Compared per leaf, because each catches a different edit:
 *   • the key PATHS        — a string added to one language only;
 *   • the value TYPE       — a string in one language and an object in the
 *                            other, which crashes the caller of `t()`;
 *   • the `{{placeholder}}` set — a translation that drops `{{count}}` renders
 *                            a sentence with a hole, one that invents a
 *                            placeholder renders the braces literally;
 *   • emptiness            — `''` is a translation of nothing.
 *
 * English carries `_few` / `_many` next to `_one` / `_other`: Russian needs
 * those CLDR categories, English never selects them, and the shared type makes
 * English spell them out (see the note in `en.ts`). So the key sets are equal
 * with no exemptions, and this file keeps it that way.
 */
import { describe, expect, it } from 'vitest';

import { en } from '../../web/src/i18n/en.js';
import { ru } from '../../web/src/i18n/ru.js';

type Leaf = { readonly kind: string; readonly value: unknown };

/**
 * Every leaf of a dictionary by its path. Path segments are joined with a NUL
 * rather than a dot: a key that itself contains a dot would otherwise collide
 * with a nested one and two different leaves would compare as one.
 */
function leaves(node: unknown, path: readonly string[] = [], out = new Map<string, Leaf>()): Map<string, Leaf> {
  if (node !== null && typeof node === 'object' && !Array.isArray(node)) {
    for (const [key, value] of Object.entries(node)) leaves(value, [...path, key], out);
    return out;
  }
  out.set(path.join('\u0000'), { kind: Array.isArray(node) ? 'array' : typeof node, value: node });
  return out;
}

const readable = (key: string): string => key.split('\u0000').join('.');

function placeholders(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g), (match) => match[1]))].sort();
}

const RU = leaves(ru);
const EN = leaves(en);

describe('cabinet dictionaries ru/en', () => {
  it('are both non-trivial', () => {
    // Anti-emptiness anchor: a broken import or traversal would make every
    // comparison below pass by comparing two empty maps.
    expect(RU.size).toBeGreaterThan(1000);
    expect(EN.size).toBeGreaterThan(1000);
  });

  it('have the same keys', () => {
    const onlyRu = [...RU.keys()].filter((key) => !EN.has(key)).map(readable);
    const onlyEn = [...EN.keys()].filter((key) => !RU.has(key)).map(readable);
    expect(onlyRu, 'keys Russian has and English does not').toEqual([]);
    expect(onlyEn, 'keys English has and Russian does not').toEqual([]);
  });

  it('agree on what kind of value every key holds', () => {
    const mismatched = [...RU.entries()]
      .filter(([key, leaf]) => EN.has(key) && EN.get(key)?.kind !== leaf.kind)
      .map(([key, leaf]) => `${readable(key)}: ru ${leaf.kind}, en ${EN.get(key)?.kind}`);
    expect(mismatched).toEqual([]);
  });

  it('keep the same {{placeholders}} in both languages', () => {
    const broken: string[] = [];
    for (const [key, leaf] of RU) {
      const other = EN.get(key);
      if (leaf.kind !== 'string' || other?.kind !== 'string') continue;
      const ruSet = placeholders(leaf.value as string).join(',');
      const enSet = placeholders(other.value as string).join(',');
      if (ruSet !== enSet) broken.push(`${readable(key)}: ru {${ruSet}} en {${enSet}}`);
    }
    expect(broken).toEqual([]);
  });

  it('translate every string to something', () => {
    const empty = [...RU.entries(), ...EN.entries()]
      .filter(([, leaf]) => leaf.kind === 'string' && (leaf.value as string).trim() === '')
      .map(([key]) => readable(key));
    expect(empty).toEqual([]);
  });
});
