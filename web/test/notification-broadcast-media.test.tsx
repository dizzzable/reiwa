// @vitest-environment jsdom

/**
 * Panel C3: a broadcast's picture, GIF or clip and its link buttons reached
 * the Telegram chat only — the cabinet feed showed the text. The feed row now
 * carries `media` and `buttons`; the presenter accepts only safe addresses and
 * the dialog draws them: a picture/GIF inline, a clip as a muted player with
 * controls that never autoplays, link buttons as links.
 */
import i18next, { type TFunction } from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.hoisted(() => vi.fn());
const openExternalUrl = vi.hoisted(() => vi.fn());

vi.mock("react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ru" } }),
}));
vi.mock("@/components/ui/emoji-text", () => ({ EmojiText: ({ text }: { readonly text: string }) => <>{text}</> }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { readonly open: boolean; readonly children?: ReactNode }) =>
    open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { readonly children?: ReactNode }) => <h2>{children}</h2>,
}));
vi.mock("@/lib/utils", () => ({
  formatDateTime: () => "date",
  openExternalUrl,
}));

import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";
import { copyViaSelection } from "../src/features/connect/clipboard";
import { NotificationModal } from "../src/features/settings/components/notification-modal";
import {
  presentNotification,
  readNotificationButtons,
  readNotificationMedia,
} from "../src/lib/notification-presenter";
import type { PresentedNotification } from "../src/types/api";

let t: TFunction;
beforeAll(async () => {
  const instance = i18next.createInstance();
  await instance.init({ lng: "ru", resources: { ru: { translation: ru } }, interpolation: { escapeValue: false } });
  t = instance.t.bind(instance);
});

describe("the presenter reads only safe media and link buttons", () => {
  it("passes the panel upload path and https, nothing else", () => {
    expect(readNotificationMedia({ media: { url: "/uploads/broadcast/a.gif", kind: "animation" } })).toEqual({
      url: "/uploads/broadcast/a.gif",
      kind: "animation",
    });
    expect(readNotificationMedia({ media: { url: "https://cdn.example.com/v.mp4", kind: "video" } })).not.toBeNull();
    for (const url of ["javascript:alert(1)", "data:image/png;base64,AA", "//evil.example/x.png", "/uploads/faq/a.png", "http://x.example/a.png"]) {
      expect(readNotificationMedia({ media: { url, kind: "image" } }), url).toBeNull();
    }
    expect(readNotificationMedia({ media: { url: "/uploads/broadcast/a.png", kind: "document" } })).toBeNull();
    expect(readNotificationMedia({})).toBeNull();
  });

  it("keeps https and in-cabinet paths, drops the rest", () => {
    expect(
      readNotificationButtons({
        buttons: [
          { label: "🎁 Активировать промокод", url: "/promo?code=SALE" },
          { label: "Site", url: "https://example.com" },
          { label: "Bad", url: "javascript:alert(1)" },
          { label: "Proto", url: "//evil.example" },
          { label: "", url: "/x" },
        ],
      }),
    ).toEqual([
      { label: "🎁 Активировать промокод", url: "/promo?code=SALE" },
      { label: "Site", url: "https://example.com" },
    ]);
  });

  it("a broadcast row carries them; a text row is unchanged", () => {
    const withMedia = presentNotification(
      {
        id: "n1",
        type: "broadcast",
        payload: { title: "Sale", text: "Body", media: { url: "/uploads/broadcast/a.png", kind: "image" } },
        createdAt: "2026-12-01T10:00:00.000Z",
      },
      t,
    );
    expect(withMedia.media).toEqual({ url: "/uploads/broadcast/a.png", kind: "image" });
    const plain = presentNotification(
      { id: "n2", type: "broadcast", payload: { text: "Body" }, createdAt: "2026-12-01T10:00:00.000Z" },
      t,
    );
    expect("media" in plain).toBe(false);
    expect("buttons" in plain).toBe(false);
  });

  it("names the media in both languages", () => {
    expect(ru.notifications.mediaVideo).toBeTruthy();
    expect(en.notifications.mediaVideo).toBeTruthy();
    expect(en.notifications.mediaImage).toBeTruthy();
  });
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(notification: PresentedNotification, onOpenChange = vi.fn()): typeof onOpenChange {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(<NotificationModal notification={notification} open onOpenChange={onOpenChange} />);
  });
  return onOpenChange;
}

const BASE: PresentedNotification = {
  id: "n1",
  type: "broadcast",
  title: "Sale",
  body: "Body",
  isRead: false,
  createdAt: "2026-12-01T10:00:00.000Z",
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the dialog draws the broadcast's media and buttons", () => {
  it("an image or a GIF inline", () => {
    render({ ...BASE, media: { url: "/uploads/broadcast/a.gif", kind: "animation" } });
    const img = container?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/uploads/broadcast/a.gif");
    expect(container?.querySelector("video")).toBeNull();
  });

  it("a clip as a muted player with controls and no autoplay", () => {
    render({ ...BASE, media: { url: "https://cdn.example.com/v.mp4", kind: "video" } });
    const video = container?.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("src")).toBe("https://cdn.example.com/v.mp4");
    expect(video?.hasAttribute("controls")).toBe(true);
    expect(video?.muted).toBe(true);
    expect(video?.hasAttribute("autoplay")).toBe(false);
  });

  it("an in-cabinet button closes the dialog and navigates; an https one opens outside", () => {
    const onOpenChange = render({
      ...BASE,
      buttons: [
        { label: "Promo", url: "/promo?code=SALE" },
        { label: "Site", url: "https://example.com/" },
      ],
    });
    const links = [...(container?.querySelectorAll("a") ?? [])];
    expect(links.map((a) => a.textContent)).toEqual(["Promo", "Site"]);
    act(() => {
      links[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigate).toHaveBeenCalledWith("/promo?code=SALE");
    act(() => {
      links[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(openExternalUrl).toHaveBeenCalledWith("https://example.com/");
    expect(links[1]?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("a text-only notification draws neither", () => {
    render(BASE);
    expect(container?.querySelector("img")).toBeNull();
    expect(container?.querySelector("video")).toBeNull();
    expect(container?.querySelectorAll("a")).toHaveLength(0);
  });
});

describe("personal tournament prizes", () => {
  const code = "GAME-1234567890ABCDEF12345678";
  it("copies only the personal code after a user action, with feedback", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(presentNotification({
      type: "PLUGIN_PROMOCODE", id: "award", createdAt: BASE.createdAt,
      payload: { title: "Место №1 · Сезон 17", text: "Ваш код " + code + " на продление подписки." },
    }, t));
    expect(writeText).not.toHaveBeenCalled();
    const button = container?.querySelector("button");
    expect(button?.textContent).toBe("notifications.copyPrize");
    await act(async () => { button?.click(); });
    expect(writeText).toHaveBeenCalledExactlyOnceWith(code);
    expect(container?.querySelector('[role="status"]')?.textContent).toBe("common.copied");
    expect(ru.notifications.copyPrize).toBeTruthy();
    expect(en.notifications.copyPrize).toBeTruthy();
  });

  it.each([
    ["broadcast", code],
    ["PLUGIN_PROMOCODE", "https://example.test/" + code],
    ["PLUGIN_PROMOCODE", code + " " + code],
    ["PLUGIN_PROMOCODE", code + "0"],
  ])("does not copy ambiguous or unrelated content for %s", (type, body) => {
    render({ ...BASE, type, body });
    expect(container?.querySelector("button")).toBeNull();
  });

  it("removes the temporary field when a WebView blocks the selection fallback", () => {
    const previous = Object.getOwnPropertyDescriptor(document, "execCommand");
    try {
      Object.defineProperty(document, "execCommand", { configurable: true, value: () => { throw Error("blocked"); } });
      expect(copyViaSelection(code)).toBe(false);
      expect(document.querySelector("textarea")).toBeNull();
    } finally {
      if (previous) Object.defineProperty(document, "execCommand", previous);
      else Reflect.deleteProperty(document, "execCommand");
    }
  });
});
