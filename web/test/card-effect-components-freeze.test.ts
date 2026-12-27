import { fragmentFor, type ShaderId } from "@/components/reactbits/studio-source";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { CARD_EFFECT_COMPONENTS } from "@/components/reactbits/card-effect-manifest";
import {
  CARD_EFFECT_COMPONENTS_SURFACE,
  digestDriftMessage,
  digestOf,
  EMPTY_ARRAY_DIGEST,
  EMPTY_INPUT_DIGEST,
  EMPTY_OBJECT_DIGEST,
  lfSha256,
} from "../../test/support/panel-parity-digest.js";

/**
 * The cabinet half of the card-effect byte-freeze.
 *
 * Both apps draw the same subscription card. The components under
 * `components/reactbits/` are COPIES: the panel repo is the source, because it
 * is the only tree that can run them — its `gl-stub.ts` and the lifecycle,
 * canvas-ownership and render-scale suites all live there, and nothing in this
 * repository mounts a shader component at all. A change made here first is a
 * change no test anywhere can execute.
 *
 * `rezeis-admin/web/scripts/sync-card-effects.mjs` does the copying and writes
 * `card-effects.manifest.json` into BOTH trees. The panel's own
 * `card-effects-manifest.test.ts` is the other half of this pair.
 *
 * This file exists rather than leaving the whole check over there because the
 * two repositories have separate CI: on the machine that builds this one the
 * panel checkout does not exist, the cross-repo assertion there is
 * `skipIf`-ed away, and a component hand-edited HERE would pass every test this
 * project runs. The manifest travelling with the copy is what closes that.
 *
 * What it cannot catch: identical bytes are not identical behaviour. The two
 * builds resolve `react`, `three` and `ogl` from their own lockfiles and bundle
 * with their own config. Nor does it say anything about the props each app
 * passes — `test/web/card-effect-catalog-parity.test.ts` is what compares those.
 */

const COMPONENT_DIR = fileURLToPath(
  new URL("../src/components/reactbits/", import.meta.url),
);
const MANIFEST_PATH = `${COMPONENT_DIR}card-effects.manifest.json`;
/** `<workspace>/rezeis/rezeis-admin/web/src/components/reactbits/`. */
const PANEL_COMPONENT_DIR = fileURLToPath(
  new URL(
    "../../../rezeis/rezeis-admin/web/src/components/reactbits/",
    import.meta.url,
  ),
);

/**
 * Hash the canonical LF form, matching the sync script.
 *
 * Both repos are checked out with `core.autocrlf=true`, so identical committed
 * content is LF in git and CRLF on disk. Hashing raw bytes would make every
 * assertion below depend on the checkout's line-ending policy.
 */
const sha256 = (text: string): string =>
  createHash("sha256").update(text.replace(/\r\n/g, "\n"), "utf8").digest("hex");

interface Manifest {
  readonly sourceCommit: string;
  readonly sourcePath: string;
  readonly excluded: Record<string, string>;
  readonly files: Record<string, string>;
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as Manifest;
const frozen = Object.keys(manifest.files).sort();

/**
 * SHA-256 of the canonical form of the frozen copies: every component the
 * manifest lists, hashed from the file ON DISK (not from the manifest), plus
 * the excluded names.
 *
 * The cross-repo half of this freeze used to be the lockstep case at the
 * bottom, which skips in CI because the panel checkout is absent — so a
 * component re-synced on one side only, or a manifest copied without its
 * components, went green on both pipelines. Now
 * `rezeis-admin/test/reiwa-parity-digest.spec.ts` hashes the panel's own
 * copies the same way and states THIS literal as
 * `CARD_EFFECT_COMPONENTS_DIGEST`: a sync that touched one tree moves one
 * side's digest and that side's CI goes red.
 */
const CARD_EFFECT_COMPONENTS_DIGEST =
  "94c059b6d2693f258905a7470d3f2a88db1c06601b7ea26761356ea56f7a9376";

describe("frozen card-effect components", () => {
  it("carries a manifest that names its source", () => {
    // Anchors every case below: an emptied manifest would make them all iterate
    // nothing and pass.
    expect(frozen.length).toBeGreaterThanOrEqual(30);
    expect(manifest.sourcePath).toContain("rezeis-admin");
    expect(manifest.sourceCommit).toMatch(/^[0-9a-f]{40}(-dirty)?$|^unknown$/);
  });

  it("matches the manifest byte-for-byte (these copies are not hand-editable)", () => {
    const mismatched = frozen.filter(
      (name) => sha256(readFileSync(`${COMPONENT_DIR}${name}`, "utf8")) !== manifest.files[name],
    );
    expect(
      mismatched,
      "a copied component was edited here — edit it in the panel repo and run scripts/sync-card-effects.mjs",
    ).toEqual([]);
  });

  it("draws every frozen component from a card effect, and every card effect it can", () => {
    // Both directions at once, because each catches a different mistake: a
    // frozen file no effect names is dead weight in a subscriber's bundle, and
    // an effect drawn from this directory without being frozen is one that can
    // drift away from the operator's preview.
    const SUPPORT = new Set(["render-scale.ts", "fiber-render-scale.tsx", "fiber-cleanup.ts", "studio-source.ts", "studio-theme.ts"]);
    const offered = new Set(
      Object.keys(CARD_EFFECT_COMPONENTS).map((id) => id.toLowerCase()),
    );
    const studioIds = Object.keys(CARD_EFFECT_COMPONENTS).filter(id => id.startsWith("studio"))
    expect(studioIds).toHaveLength(40)
    expect(new Set(studioIds.map(id => fragmentFor(id as ShaderId))).size).toBe(40)
    expect(frozen).toContain("StudioShader.tsx")
    offered.add("studioshader")
    const orphans = frozen
      .filter((file) => !SUPPORT.has(file))
      .filter((file) => !offered.has(file.replace(/\.tsx$/, "").toLowerCase()));
    expect(orphans, "frozen components no effect draws").toEqual([]);
  });

  it("states why anything shared is left unfrozen", () => {
    // `paper.tsx` is written per repo in each repo's house style; `Aurora` is
    // drawn here from `components/ui/aurora` instead, eagerly, because it is
    // the default card. Both are decisions, and both are recorded rather than
    // dropped out of a glob.
    expect(Object.keys(manifest.excluded).sort()).toEqual([
      "Aurora.tsx",
      "paper.tsx",
    ]);
  });

  it("hashes to the digest the panel's copies hash to", () => {
    // THE ANSWER, restated — so silencing a failure by editing the constant
    // above has to be done twice, in two places that read differently.
    expect(CARD_EFFECT_COMPONENTS_DIGEST).toBe(
      "94c059b6d2693f258905a7470d3f2a88db1c06601b7ea26761356ea56f7a9376",
    );
    for (const vacuous of [EMPTY_INPUT_DIGEST, EMPTY_OBJECT_DIGEST, EMPTY_ARRAY_DIGEST]) {
      expect(CARD_EFFECT_COMPONENTS_DIGEST).not.toBe(vacuous);
    }

    const files: Record<string, string> = {};
    for (const name of frozen) files[name] = lfSha256(readFileSync(`${COMPONENT_DIR}${name}`, "utf8"));
    const computed = digestOf({ files, excluded: Object.keys(manifest.excluded).sort() });
    expect(
      computed,
      digestDriftMessage(CARD_EFFECT_COMPONENTS_SURFACE, computed, "reiwa"),
    ).toBe(CARD_EFFECT_COMPONENTS_DIGEST);
  });

  // Cross-repo half, the local extra: it names the file that drifted, which
  // the digest above cannot. Skips where the panel checkout is absent (CI);
  // the digest is what runs there.
  const hasSibling = existsSync(PANEL_COMPONENT_DIR);
  console.info(
    hasSibling
      ? `card-effect freeze: also comparing file by file with ${PANEL_COMPONENT_DIR}`
      : `card-effect freeze: no panel checkout at ${PANEL_COMPONENT_DIR} — the file-by-file lockstep skips; CARD_EFFECT_COMPONENTS_DIGEST still guards it`,
  );
  it.skipIf(!hasSibling)("is in lockstep with the sibling panel checkout", () => {
    const drifted = frozen.filter(
      (name) =>
        existsSync(`${PANEL_COMPONENT_DIR}${name}`) &&
        sha256(readFileSync(`${PANEL_COMPONENT_DIR}${name}`, "utf8")) !== manifest.files[name],
    );
    expect(
      drifted,
      "the panel's components changed after the last sync — run scripts/sync-card-effects.mjs",
    ).toEqual([]);

    const missing = frozen.filter((name) => !existsSync(`${PANEL_COMPONENT_DIR}${name}`));
    expect(missing, "frozen components absent from the panel tree").toEqual([]);
  });
});
