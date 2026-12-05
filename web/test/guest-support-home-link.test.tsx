// @vitest-environment jsdom

/**
 * THE WAY OUT OF THE GUEST SUPPORT PAGE.
 *
 * `/support/guest` renders outside the cabinet shell: no header, no menu, no
 * bottom navigation. A guest reaches it from the sign-in screen's «Написать в
 * поддержку» and, until this capsule existed, had no way back — the page was a
 * dead end in the literal sense.
 *
 * The capsule is asserted as a real router link to `/` (the entry point for a
 * guest, which sends them to `/sign-in`), with the owner-approved caption from
 * the dictionary, under the page's own content.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getGuestConversation: vi.fn(),
  getGuestSupportConfig: vi.fn(),
  createGuestTicket: vi.fn(),
  resumeGuestConversation: vi.fn(),
  replyGuestConversation: vi.fn(),
  closeGuestConversation: vi.fn(),
  supportGuestAttachmentUrl: vi.fn(() => ""),
  // `AttachGuestConversation` (rendered by the page) hands this to its mutation
  // while rendering. The signed-in branch needs a session, which this page does
  // not have here, so nothing calls it — but a missing export throws at mount
  // and the way home this file is about would never be drawn.
  attachGuestConversation: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/api-client", async () => {
  // The page's own reading of its language — the real one, not a stand-in.
  const { guestPageLocale } = await vi.importActual<typeof import("@/lib/api-client/support")>(
    "@/lib/api-client/support",
  );
  return { ...api, guestPageLocale };
});
// The dictionary keys as text: this file asserts the STRUCTURE of the way out,
// and the real Russian and English strings are pinned by the two cases below.
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ru" } }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/features/media-viewer/use-media-viewer", () => ({
  useMediaViewer: () => ({ open: vi.fn(), openAt: vi.fn(), element: null }),
}));

import GuestSupportPage from "@/features/support/guest-support-page";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const fn of Object.values(api)) fn.mockClear();
  api.getGuestSupportConfig.mockResolvedValue({ enabled: true, turnstileSiteKey: null });
  api.getGuestConversation.mockRejectedValue({ response: { status: 404 } });
  window.history.replaceState({}, "", "/support/guest");
});

afterEach(() => {
  act(() => root.unmount());
  client.clear();
  container.remove();
  vi.unstubAllGlobals();
});

async function settle(): Promise<void> {
  for (let pass = 0; pass < 5; pass += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function open(): Promise<void> {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/support/guest"]}>
          <GuestSupportPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
}

describe("the guest support page's way home", () => {
  it("is a link to / with the dictionary's caption", async () => {
    await open();

    const link = container.querySelector<HTMLAnchorElement>('[data-testid="guest-support-home"]');
    expect(link, "the page has no way out — a guest arriving here is stranded").not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/");
    expect(link?.textContent).toBe("guestSupport.toHome");
    // The quiet glass capsule, not a second brand-coloured action.
    expect(link?.classList.contains("support-glass")).toBe(true);
    // The arrow is decoration beside the caption, never the only content.
    expect(link?.querySelector("svg")).not.toBeNull();
  });

  it("sits under the page's own content, not inside it", async () => {
    await open();

    const link = container.querySelector('[data-testid="guest-support-home"]');
    const form = container.querySelector(".glass-card");
    expect(form, "the start form is gone — this case is no longer reading the page it means to").not.toBeNull();
    // Neither is a descendant of the other: the capsule is a footer to the
    // whole page (form, thread, closed note, disabled notice alike).
    expect(form?.contains(link!)).toBe(false);
    expect(link?.contains(form!)).toBe(false);
  });

  it("speaks English when the page does", async () => {
    // The dictionary itself, not the page: the owner's rule is that every
    // visible string exists in both languages, and this one is new.
    expect(en.guestSupport.toHome).toBe("Back to the home page");
    expect(ru.guestSupport.toHome).toBe("Вернуться на главную страницу");
  });
});
