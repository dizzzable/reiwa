// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * B1 — «Капсула поддержки» (`entry.showSupport`) is honoured on EVERY screen
 * that draws the capsule, not only on sign-in and registration.
 *
 * The switch was read on `sign-in-page` and `register-page`; `recover-page`,
 * `reset-password-page` and `recover-subscription-page` mounted the capsule
 * unconditionally, so turning it off left it on three of the five screens it
 * appears on. The component owns the switch now — one decision, five screens.
 *
 * The other switch in play is a different one: `getGuestSupportConfig().enabled`
 * is the operator's anonymous-chat switch, not the capsule's.
 */

const state = vi.hoisted(() => ({
  entry: { showSupport: true } as { showSupport: boolean },
  config: { enabled: true } as { enabled: boolean },
}));

vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({ entry: state.entry }),
}));
vi.mock("@/lib/api-client", () => ({
  getGuestSupportConfig: async () => state.config,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("react-router", () => ({
  Link: ({ to, children, className }: { to: string; children?: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: state.config }),
}));

import { GuestSupportLink } from "../src/features/support/guest-support-link";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  state.entry = { showSupport: true };
  state.config = { enabled: true };
});

function render(): HTMLDivElement {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<GuestSupportLink />));
  return container;
}

describe("GuestSupportLink and the operator's switches", () => {
  it("draws the capsule when the operator allows it and the chat is on", () => {
    const node = render();
    expect(node.querySelector("a")).not.toBeNull();
  });

  it("draws NOTHING when «Капсула поддержки» is switched off", () => {
    state.entry = { showSupport: false };
    const node = render();
    expect(node.querySelector("a")).toBeNull();
  });

  it("draws NOTHING when the anonymous chat itself is off", () => {
    state.config = { enabled: false };
    const node = render();
    expect(node.querySelector("a")).toBeNull();
  });

  it("does not make the screen carry a second copy of the condition", () => {
    // The three recovery screens and the two forms all mount the component with
    // no `showSupport` around it; a screen-level copy is how the five came to
    // disagree. Checked on the sources, because it is a wiring fact.
    const files = [
      "sign-in-page.tsx",
      "register-page.tsx",
      "recover-page.tsx",
      "reset-password-page.tsx",
      "recover-subscription-page.tsx",
    ];
    for (const file of files) {
      // `process.cwd()` is the repository root; in the jsdom environment
      // `import.meta.url` is not a `file:` URL and `readFileSync` refuses it.
      const source = readFileSync(
        join(process.cwd(), "web", "src", "features", "auth", file),
        "utf8",
      );
      expect(source, file).toContain("<GuestSupportLink");
      expect(source, file).not.toContain("entry.showSupport && <GuestSupportLink");
    }
  });
});
