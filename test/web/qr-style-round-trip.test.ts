import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { describePublicConfigSnapshot } from "../../src/application/ports/public-config-persistence.port";
import { LOGO_SVG_MAX_BYTES } from "@/lib/qr-logo-source";
import {
  MAX_DARK_LUMINANCE,
  QR_STYLE_PLAIN,
  isPlainStyle,
  isQrLogoSrc,
  isUsableDark,
  resolveQrStyle,
  type QrStyle,
} from "@/lib/qr-style";
import {
  CANONICAL_FIXTURE,
  CANONICAL_FIXTURE_DIGEST,
  CANONICAL_FIXTURE_FORM,
  canonicalise,
  digestDriftMessage,
  digestOf,
  EMPTY_ARRAY_DIGEST,
  EMPTY_INPUT_DIGEST,
  EMPTY_OBJECT_DIGEST,
  lfSha256,
  QR_KIT_SURFACE,
  QR_STYLE_CONTRACT_SURFACE,
} from "../support/panel-parity-digest.js";
import {
  hasPanel,
  hasPanelRepo,
  loadPanelBundle,
  missingPanelModules,
  PANEL_REPO_PATH,
  type PanelBundle,
} from "./panel-modules";

/**
 * The operator's QR style, from the control that sets it to the code a
 * subscriber scans.
 *
 * WHY, GIVEN THE MODULE TESTS. The branding save path has five places where a
 * new field vanishes without an error: a changed-field list that does not name
 * it, a tab router that does not know it, a cabinet guard that throws the whole
 * brand away, a form draft that lacks it, and a zod object that strips it. In
 * each of them the operator is told "Saved" and watches the value revert. Every
 * module can be covered on its own while the seam between them is not — so this
 * drives the real modules of BOTH repositories, end to end.
 *
 * CI checks out the cabinet alone, so there every panel-DRIVEN case skips —
 * running the panel's Zod form, DTO and persistence needs the panel's code,
 * and only a machine holding both trees has it. Run this locally, with the
 * panel checked out next to the cabinet, before releasing either side of
 * this field.
 *
 * What CI does check, in "the contract both repositories pin": the two static
 * halves of the seam, by digests the panel states too —
 *
 *   QR_KIT_DIGEST         the renderer the panel previews with is a copy of
 *                         four files here (`sync-landing-kit.mjs`); each side
 *                         hashes its own;
 *   QR_STYLE_CONTRACT_DIGEST
 *                         the backend's vocabularies, colour floor and logo
 *                         address rule (`branding-qr-style.util.ts`, the
 *                         settings interface) against this renderer's own,
 *                         including the verdicts both give on a fixed probe
 *                         list, so the arithmetic is compared and not only the
 *                         constants.
 */

let panel: PanelBundle;
if (hasPanel) panel = await loadPanelBundle();

/** The renderer's directory, and the four files the panel's kit copies out of it. */
const QR_LIB_URL = new URL("../../web/src/lib/", import.meta.url);
const QR_KIT_FILES = ["qr-logo-source.ts", "qr-logo.ts", "qr-options.ts", "qr-style.ts"] as const;

/**
 * SHA-256 of `{ files: { name: lfSha256(content) } }` over `QR_KIT_FILES`.
 *
 * Identical to `QR_KIT_DIGEST` in `rezeis-admin/test/reiwa-parity-digest.spec.ts`,
 * which hashes the panel's copies in `web/src/lib/qr/kit/` the same way. A change
 * to the renderer here moves it, and the message names the sync script.
 */
const QR_KIT_DIGEST = "ac4f884e0db33c0653d85dc7bcf94d5a250877aa2379585d9e8fd59e377e1be4";

/**
 * SHA-256 of the canonical QR contract (`cabinetQrContract`).
 *
 * Identical to `QR_STYLE_CONTRACT_DIGEST` in
 * `rezeis-admin/test/reiwa-parity-digest.spec.ts`, which computes it from the
 * backend's `QR_*` constants and its own `isUsableQrDark` / `isQrLogoSrc`.
 */
const QR_STYLE_CONTRACT_DIGEST =
  "495b9e91905fb94f2d9eb83e5731583ba5781531637b253fda33873407af03e7";

/**
 * Colours the two contrast rules must give the same verdict on — both sides
 * of the 7:1 floor, both spellings, and shapes that are not colours at all.
 * The SAME list is written in the panel's spec; it is part of the digest, so
 * editing it on one side only is itself a drift.
 */
const QR_DARK_PROBES = [
  "#000", "#000000", "#595959", "#5a5a5a", "#5A5A5A", "#1e3a8a", "#1E3A8A", "#123",
  "#767676", "#808080", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#7f1d1d",
  "#14532d", "#3b0764", "#5959", "#gggggg", "000000", "#0000007f",
] as const;

/** Logo addresses the two address rules must give the same verdict on. */
const QR_LOGO_SRC_PROBES = [
  "/uploads/branding/qr-logo.png",
  "/uploads/branding/QR_Logo-2.JPEG",
  "/uploads/branding/a.jpg",
  "/uploads/branding/a.webp",
  "/uploads/branding/a.svg",
  "/uploads/branding/a.gif",
  "/uploads/branding/.png",
  "/uploads/branding/../icons/a.png",
  "/uploads/branding/a..png",
  "/uploads/icons/a.png",
  "https://cdn.example.com/qr-logo.png",
  `/uploads/branding/${"a".repeat(240)}.png`,
  `/uploads/branding/${"a".repeat(230)}.png`,
] as const;

/** `const NAME = …` in `qr-style.ts`, by the compiler's parser: these lists are module-private. */
function qrStyleConst(name: string): ts.Expression {
  const path = fileURLToPath(new URL("qr-style.ts", QR_LIB_URL));
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer) {
        return declaration.initializer;
      }
    }
  }
  throw new Error(`no \`const ${name}\` in web/src/lib/qr-style.ts — the QR contract cannot be read`);
}

function qrStyleStrings(name: string): string[] {
  const node = qrStyleConst(name);
  if (!ts.isArrayLiteralExpression(node)) throw new Error(`\`${name}\` is no longer an array literal`);
  return node.elements.map((element) => {
    if (!ts.isStringLiteralLike(element)) throw new Error(`\`${name}\` holds a member this test cannot read`);
    return element.text;
  });
}

function qrStyleRegex(name: string): { readonly source: string; readonly flags: string } {
  const node = qrStyleConst(name);
  if (node.kind !== ts.SyntaxKind.RegularExpressionLiteral) {
    throw new Error(`\`${name}\` is no longer a regular expression literal`);
  }
  const text = (node as ts.RegularExpressionLiteral).text;
  const close = text.lastIndexOf("/");
  const regex = new RegExp(text.slice(1, close), text.slice(close + 1));
  return { source: regex.source, flags: regex.flags };
}

function qrStyleNumber(name: string): number {
  const node = qrStyleConst(name);
  if (!ts.isNumericLiteral(node)) throw new Error(`\`${name}\` is no longer a numeric literal`);
  return Number(node.text);
}

/**
 * The cabinet's half of the QR contract, in the shape the panel's spec builds
 * from its backend: the closed vocabularies in declaration order, the plain
 * style, the colour floor and both patterns, the two size caps, and the
 * verdicts of the two rules on the probe lists.
 */
function cabinetQrContract() {
  return {
    moduleShapes: qrStyleStrings("MODULE_SHAPES"),
    eyeShapes: qrStyleStrings("EYE_SHAPES"),
    logoSizes: qrStyleStrings("LOGO_SIZES"),
    logoPlates: qrStyleStrings("LOGO_PLATES"),
    plain: QR_STYLE_PLAIN,
    maxDarkLuminance: MAX_DARK_LUMINANCE,
    darkHexPattern: qrStyleRegex("HEX"),
    logoSrcPattern: qrStyleRegex("LOGO_SRC"),
    logoSrcMaxLength: qrStyleNumber("LOGO_SRC_MAX_LENGTH"),
    logoSvgMaxBytes: LOGO_SVG_MAX_BYTES,
    darkVerdicts: Object.fromEntries(QR_DARK_PROBES.map((probe) => [probe, isUsableDark(probe)])),
    logoSrcVerdicts: Object.fromEntries(QR_LOGO_SRC_PROBES.map((probe) => [probe, isQrLogoSrc(probe)])),
  };
}

/**
 * Whether the sibling panel knows `qrStyle.logo` yet. The cabinet half of the
 * logo landed first: its `QrStyle` carries `logo: null` for no logo, and a
 * panel that predates the member neither sends it nor accepts it — its zod
 * object strips it and its DTO, with `forbidNonWhitelisted`, refuses it. Until
 * the panel half lands the cases below talk to such a panel in ITS shape
 * (`forPanel`), and the logo cases skip, saying so in "reaches both checkouts".
 * Read off the panel's own form default, which comes from its vendored copy of
 * this renderer: the member appears there the moment the kit is synced.
 */
const PANEL_KNOWS_LOGO = hasPanel && panelKnowsLogo();

function panelKnowsLogo(): boolean {
  return Object.hasOwn(panel.schema.createInitialBrandingDraft({}).qrStyle as Record<string, unknown>, "logo");
}

/** A style as the sibling panel speaks it: without `logo` while it does not know the member. */
function forPanel(style: object): Record<string, unknown> {
  const { logo: _unknownToThisPanel, ...rest } = style as Record<string, unknown>;
  return PANEL_KNOWS_LOGO ? { ...(style as Record<string, unknown>) } : rest;
}

const VALIDATION_MESSAGES = {
  hexInvalid: "hex-invalid",
  imageUrlInvalid: "image-url-invalid",
  gradientInvalid: "gradient-invalid",
  qrDarkTooLight: "qr-dark-too-light",
} as const;

/** The API's own settings: the global ValidationPipe in `main.ts` runs exactly like this. */
const STRICT = { whitelist: true, forbidNonWhitelisted: true } as const;

interface RoundTripResult {
  readonly rejectedBy: string | null;
  readonly reason: string | null;
  /** What the cabinet resolves — i.e. what the subscriber's code is drawn with. */
  readonly resolved: QrStyle | null;
}

const refused = (by: string, reason: string): RoundTripResult => ({
  rejectedBy: by,
  reason,
  resolved: null,
});

/** Push one style through panel form → API → storage → cabinet, as production does. */
function roundTrip(
  block: Record<string, unknown>,
  saved: Record<string, unknown> = forPanel(QR_STYLE_PLAIN),
): RoundTripResult {
  const schema = panel.schema.createBrandingFormSchema(VALIDATION_MESSAGES);
  const baseline = panel.schema.createInitialBrandingDraft({ qrStyle: saved });
  const values = { ...baseline, qrStyle: block };

  const dirtyFields = panel.schema.getBrandingChangedFields(values, baseline);
  const patch = panel.schema.createBrandingDirtyPatch({ values, dirtyFields, schema });
  if (!patch.success) {
    return refused(
      "panel Zod schema",
      patch.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" | "),
    );
  }
  // The HTTP boundary, where an `undefined` disappears.
  const body = JSON.parse(JSON.stringify(patch.data)) as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(body, "qrStyle")) {
    // Gates four and five: a draft without the field finds nothing changed, and
    // a schema that does not know it strips it. Either way nothing is sent.
    return refused("panel form", "the request body carries no qrStyle — nothing would be saved");
  }

  const instance = panel.plainToInstance(panel.dto.UpdateBrandingSettingsDto, body);
  const errors = panel.validateSync(instance, STRICT);
  if (errors.length > 0) {
    return refused(
      "backend DTO",
      errors
        .map((error) => `${error.property}: ${Object.values(error.constraints ?? {}).join(", ")}`)
        .join(" | "),
    );
  }
  if (!Object.prototype.hasOwnProperty.call(instance, "qrStyle")) {
    return refused("backend DTO", "qrStyle is not an own property of the DTO instance");
  }

  const stored = panel.persistence.mergeBrandingSettings({
    existing: { qrStyle: saved },
    patch: body,
  });
  const branding = panel.persistence.readBrandingSettings(stored);
  const wire = JSON.parse(JSON.stringify(branding)) as Record<string, unknown>;

  const rejection = describePublicConfigSnapshot({
    branding: wire,
    locales: ["en"],
    defaultLocale: "en",
    defaultCurrency: "USD",
    customIcons: [],
    botUsername: null,
    supportUsername: null,
    platformBranding: { projectName: null, webTitle: null },
    emailEnabled: false,
  });
  if (rejection !== null) {
    return refused(
      "cabinet snapshot guard",
      `${rejection.key}: ${rejection.reason} (found ${rejection.found}) — the ENTIRE branding snapshot is discarded`,
    );
  }

  return { rejectedBy: null, reason: null, resolved: resolveQrStyle(wire.qrStyle) };
}

function survive(block: Record<string, unknown>, saved?: Record<string, unknown>): QrStyle {
  const result = roundTrip(block, saved);
  expect(
    result.rejectedBy,
    `${JSON.stringify(block)} was refused by the ${result.rejectedBy}: ${result.reason}`,
  ).toBeNull();
  return result.resolved as QrStyle;
}

const BRAND_NAVY: QrStyle = { modules: "dots", eyes: "rounded", dark: "#1e3a8a", logo: null };

describe("QR style round trip, panel → API → cabinet", () => {
  it("reaches both checkouts", () => {
    console.info(
      hasPanel
        ? `qr-style round trip: driving the panel at ${PANEL_REPO_PATH}` +
            (PANEL_KNOWS_LOGO
              ? " — it knows qrStyle.logo, and the logo cases run"
              : " — it does NOT know qrStyle.logo yet: the logo cases SKIP until the panel half lands")
        : `qr-style round trip: no sibling checkout at ${PANEL_REPO_PATH} — the panel-driven cases SKIP (they need the panel code); QR_KIT_DIGEST and QR_STYLE_CONTRACT_DIGEST still run`,
    );
    if (hasPanelRepo) {
      expect(
        missingPanelModules,
        `the rezeis-admin checkout is at ${PANEL_REPO_PATH} but these are missing — every case below is skipping instead of guarding`,
      ).toEqual([]);
    }
    expect(typeof resolveQrStyle).toBe("function");
  });

  describe.skipIf(!hasPanel)("the owner's rule: plain unless the operator chose otherwise", () => {
    it("opens the form on the plain code", () => {
      expect(panel.schema.createInitialBrandingDraft({}).qrStyle).toEqual(forPanel(QR_STYLE_PLAIN));
    });

    it("delivers the plain code from a panel that never stored a style", () => {
      const wire = JSON.parse(JSON.stringify(panel.persistence.readBrandingSettings({}))) as {
        qrStyle?: unknown;
      };
      expect(resolveQrStyle(wire.qrStyle)).toEqual(QR_STYLE_PLAIN);
    });
  });

  describe.skipIf(!hasPanel)("what the operator set", () => {
    const STYLES: ReadonlyArray<readonly [string, QrStyle]> = [
      ["rounded modules", { modules: "rounded", eyes: "square", dark: "#000000", logo: null }],
      ["dots, rounded eyes, brand navy", BRAND_NAVY],
      // The palest grey the contrast floor lets through: 7.00:1 against white.
      ["rounded eyes at the contrast floor", { modules: "square", eyes: "rounded", dark: "#595959", logo: null }],
    ];

    it.each(STYLES)("delivers %s", (_name, style) => {
      expect(survive(forPanel(style))).toEqual(style);
    });

    it("delivers a colour however the operator typed it", () => {
      // The panel stores what was typed; the cabinet reads `#1E3A8A` and
      // `#123` like their canonical forms. Nothing between them may refuse the
      // spelling on the way.
      expect(survive({ modules: "rounded", eyes: "square", dark: "#1E3A8A" }).dark).toBe("#1e3a8a");
      expect(survive({ modules: "rounded", eyes: "square", dark: "#123" }).dark).toBe("#112233");
    });

    it("goes back to the plain code", () => {
      // The reset the section offers. From a styled saved row, so it is a real edit.
      const resolved = survive(forPanel(QR_STYLE_PLAIN), forPanel(BRAND_NAVY));
      expect(isPlainStyle(resolved)).toBe(true);
    });
  });

  describe.skipIf(!hasPanel)("what is refused, and where", () => {
    it("refuses a colour too light to scan in the form, where the operator can see why", () => {
      // WCAG's 4.5:1 grey — the one that failed to decode through the camera model.
      const result = roundTrip({ modules: "square", eyes: "square", dark: "#767676" });
      expect(result.rejectedBy, "a too-light colour got past the panel form").toBe("panel Zod schema");
    });

    /** The DTO alone, with no panel form in front of it — the API has other callers. */
    const dtoRejects = (block: unknown): boolean => {
      const instance = panel.plainToInstance(panel.dto.UpdateBrandingSettingsDto, {
        qrStyle: block,
      });
      return panel.validateSync(instance, STRICT).length > 0;
    };

    it("the API refuses on its own what the form would have refused", () => {
      expect(dtoRejects(forPanel(QR_STYLE_PLAIN))).toBe(false);
      expect(dtoRejects(forPanel(BRAND_NAVY))).toBe(false);
      expect(dtoRejects({ modules: "square", eyes: "square", dark: "#595959" })).toBe(false);

      expect(dtoRejects({ modules: "square", eyes: "square", dark: "#767676" })).toBe(true);
      expect(dtoRejects({ modules: "hearts", eyes: "square", dark: "#000000" })).toBe(true);
      // Half a block would replace the stored one whole and wipe the other two.
      expect(dtoRejects({ modules: "dots" })).toBe(true);
      expect(dtoRejects({ ...forPanel(QR_STYLE_PLAIN), extra: 1 })).toBe(true);
    });

    it("answers a key named after the prototype with no crash, even without the HTTP pipe", () => {
      // In production Nest's ValidationPipe deletes such keys before
      // class-transformer runs; here there is no pipe, and a nested DTO class
      // still must not throw — `serversGlobe`'s bare record does.
      expect(() => dtoRejects({ ...forPanel(QR_STYLE_PLAIN), constructor: 1 })).not.toThrow();
    });
  });

  describe.skipIf(!hasPanel || !PANEL_KNOWS_LOGO)("the logo — armed once the panel half has landed", () => {
    // The contract the panel half has to meet, written before it exists: these
    // cases SKIP against a panel whose vendored renderer has no `logo`, and the
    // first case in this file says so in its output. Run them the day the kit is
    // synced; a case here that has never run guards nothing.
    const LOGO = { src: "/uploads/branding/qr-logo.png", size: "large", plate: "dark" } as const;

    it("delivers a logo the operator set, with the style around it", () => {
      expect(survive({ ...BRAND_NAVY, logo: { ...LOGO } })).toEqual({ ...BRAND_NAVY, logo: LOGO });
    });

    it("takes the logo away again", () => {
      const resolved = survive({ ...BRAND_NAVY, logo: null }, { ...BRAND_NAVY, logo: { ...LOGO } });
      expect(resolved.logo).toBeNull();
    });

    it("refuses a logo that is not a relayed upload, in the form and in the API alike", () => {
      const external = { ...BRAND_NAVY, logo: { ...LOGO, src: "https://cdn.example.com/qr-logo.png" } };
      expect(roundTrip(external).rejectedBy, "an external logo got past the panel form").toBe("panel Zod schema");

      const dtoRejects = (block: unknown): boolean =>
        panel.validateSync(panel.plainToInstance(panel.dto.UpdateBrandingSettingsDto, { qrStyle: block }), STRICT)
          .length > 0;
      expect(dtoRejects({ ...BRAND_NAVY, logo: { ...LOGO } })).toBe(false);
      expect(dtoRejects({ ...BRAND_NAVY, logo: null })).toBe(false);
      for (const logo of [
        { ...LOGO, src: "https://cdn.example.com/qr-logo.png" },
        { ...LOGO, src: "/uploads/branding/../icons/qr-logo.png" },
        { ...LOGO, size: "huge" },
        { ...LOGO, plate: "glass" },
        { src: LOGO.src, size: LOGO.size },
        { ...LOGO, extra: 1 },
      ]) {
        expect(dtoRejects({ ...BRAND_NAVY, logo }), JSON.stringify(logo)).toBe(true);
      }
    });
  });

  describe("the contract both repositories pin", () => {
    // Runs everywhere. The literals are stated again in
    // `rezeis-admin/test/reiwa-parity-digest.spec.ts`, computed there from the
    // panel's kit copy and its backend sources.
    it("hashes the renderer to the digest the panel's kit copy hashes to", () => {
      expect(QR_KIT_DIGEST).toBe("ac4f884e0db33c0653d85dc7bcf94d5a250877aa2379585d9e8fd59e377e1be4");
      for (const vacuous of [EMPTY_INPUT_DIGEST, EMPTY_OBJECT_DIGEST, EMPTY_ARRAY_DIGEST]) {
        expect(QR_KIT_DIGEST).not.toBe(vacuous);
      }
      const files: Record<string, string> = {};
      for (const name of QR_KIT_FILES) {
        files[name] = lfSha256(readFileSync(fileURLToPath(new URL(name, QR_LIB_URL)), "utf8"));
      }
      const computed = digestOf({ files });
      expect(computed, digestDriftMessage(QR_KIT_SURFACE, computed, "reiwa")).toBe(QR_KIT_DIGEST);
    });

    it("states the same QR contract as the panel's backend", () => {
      expect(QR_STYLE_CONTRACT_DIGEST).toBe(
        "495b9e91905fb94f2d9eb83e5731583ba5781531637b253fda33873407af03e7",
      );
      expect(canonicalise(CANONICAL_FIXTURE)).toBe(CANONICAL_FIXTURE_FORM);
      expect(digestOf(CANONICAL_FIXTURE)).toBe(CANONICAL_FIXTURE_DIGEST);

      const contract = cabinetQrContract();
      // NON-VACUITY: every list read back, and the probes split both ways —
      // a reader that answered `false` (or `true`) for everything would
      // otherwise hash to a stable, meaningless value.
      expect(contract.moduleShapes.length).toBe(3);
      expect(contract.eyeShapes.length).toBe(2);
      expect(contract.logoSizes.length).toBe(2);
      expect(contract.logoPlates.length).toBe(2);
      expect(Object.values(contract.darkVerdicts)).toContain(true);
      expect(Object.values(contract.darkVerdicts)).toContain(false);
      expect(Object.values(contract.logoSrcVerdicts)).toContain(true);
      expect(Object.values(contract.logoSrcVerdicts)).toContain(false);

      const computed = digestOf(contract);
      expect(computed, digestDriftMessage(QR_STYLE_CONTRACT_SURFACE, computed, "reiwa")).toBe(
        QR_STYLE_CONTRACT_DIGEST,
      );
    });

    it("draws every shape, size and plate in that contract as itself", () => {
      // The vocabularies above are read out of the renderer's source; this is
      // what proves they are the lists the reader actually narrows against.
      const contract = cabinetQrContract();
      for (const modules of contract.moduleShapes) {
        for (const eyes of contract.eyeShapes) {
          expect(resolveQrStyle({ modules, eyes, dark: "#000000" })).toMatchObject({ modules, eyes });
        }
      }
      for (const size of contract.logoSizes) {
        for (const plate of contract.logoPlates) {
          const logo = { src: "/uploads/branding/qr-logo.png", size, plate };
          expect(resolveQrStyle({ ...QR_STYLE_PLAIN, logo }).logo).toEqual(logo);
        }
      }
    });
  });

  describe("the cabinet reader on its own", () => {
    // Runs without the panel too — in CI this is all that runs. An old panel
    // sends no `qrStyle` at all; a hand-edited row can send anything.
    it.each([undefined, null, 0, "dots", [], true, { modules: "hearts" }, { dark: "#ffffff" }])(
      "answers a scannable style for %p",
      (garbage) => {
        const style = resolveQrStyle(garbage);
        expect(["square", "rounded", "dots"]).toContain(style.modules);
        expect(["square", "rounded"]).toContain(style.eyes);
        expect(isUsableDark(style.dark)).toBe(true);
        expect(style.logo).toBeNull();
      },
    );

    it("answers the plain code when the key is missing — an older panel", () => {
      expect(resolveQrStyle(undefined)).toEqual(QR_STYLE_PLAIN);
    });
  });
});
