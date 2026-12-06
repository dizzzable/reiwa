/**
 * SkipToContentLink
 * ─────────────────
 * «Перейти к содержимому» — the first thing a keyboard (or switch, or screen
 * reader) user reaches on every cabinet screen: the authenticated shell, where
 * it jumps over the side or bottom navigation, and the entry screens.
 *
 * Invisible until it receives focus (`sr-only` → `focus:not-sr-only`), so it
 * costs a pointer user nothing and a sighted keyboard user sees where the
 * first Tab went.
 *
 * The target is the screen's `<main id={MAIN_CONTENT_ID} tabIndex={-1}>`.
 * `tabIndex={-1}` is what lets the landmark take focus at all, and moving
 * focus — not just scrolling — is the point: the next Tab must start inside
 * the content, not back at the navigation.
 */

import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";

/** The id every cabinet `<main>` landmark carries, and the skip link's target. */
export const MAIN_CONTENT_ID = "main-content";

export function SkipToContentLink() {
  const { t } = useTranslation();

  // The click is handled instead of letting the browser follow `#main-content`.
  // Following it would REPLACE the URL fragment, and inside the Mini App the
  // fragment is where Telegram writes the launch data (`tgWebAppData`); the
  // cabinet restores it from a captured copy, but a skip link has no business
  // rewriting it. The `href` stays for what it says to assistive technology,
  // and as the fallback if the landmark is somehow missing.
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(MAIN_CONTENT_ID);
    if (target === null) return;
    event.preventDefault();
    target.focus();
  };

  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={onClick}
      data-skip-link=""
      className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-[max(0.75rem,env(safe-area-inset-top))] focus:z-[100] focus:rounded-full focus:bg-(--brand-bg-primary) focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-(--brand-ink) focus:shadow-lg focus:outline-2 focus:outline-offset-2 focus:outline-(--brand-ink)"
    >
      {t("common.skipToContent")}
    </a>
  );
}
