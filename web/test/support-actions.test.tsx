// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * B4 and B5 — the two dead ends of the support screens.
 *
 * B4: a CLOSED conversation was a dead end. The reply box is hidden for it and
 * nothing else was offered, so the customer could read the thread and had no way
 * to act on it. The panel keeps CLOSED closed on a message («CLOSED never moves
 * on a message», `support-tickets.service.ts`), and reopening is an operator
 * action, so the honest offer is what the guest chat already makes: start a new
 * conversation. That is what the closed branch renders now.
 *
 * B5: a conversation started before signing in lives in an httpOnly cookie and
 * the BFF has had `POST /support/guest/attach` for it all along — but the
 * cabinet never called it, so after signing in the ticket list did not show the
 * conversation and nothing could move it into the account. The action is
 * rendered on both ends of that flow.
 *
 * These are source contracts: the claims are about which markup and which calls
 * exist on screens that need the whole chat stack (router, queries, media
 * viewer) to render, and rendering them would assert less than the wiring does.
 */

/**
 * These paths are read from the repository root: in the jsdom environment
 * `import.meta.url` is not a `file:` URL, and `readFileSync` refuses it.
 */
const ROOT = join(process.cwd(), "web", "src");

function source(name: string): string {
  return readFileSync(join(ROOT, "features", "support", name), "utf8");
}

describe("B4: a closed conversation offers a way forward", () => {
  it("explains why a reply cannot be sent and offers a new conversation", () => {
    const page = source("support-page.tsx");
    expect(page).toContain("t('support.closedHint')");
    expect(page).toContain("t('support.closedNewTicket')");
    // The branch is the closed one, not an unconditional block.
    expect(page).toContain("ticket.status === 'closed' &&");
  });

  it("routes the offer to the create form instead of back to the closed thread", () => {
    const page = source("support-page.tsx");
    expect(page).toContain("onCreateNew");
    expect(page).toContain("onCreateNew={() => { setSelectedTicketId(null); setView('create') }}");
  });
});

describe("B5: an anonymous conversation can be claimed", () => {
  it("has a client call for the route the BFF already serves", () => {
    const client = readFileSync(join(ROOT, "lib", "api-client", "support.ts"), "utf8");
    expect(client).toContain('"/support/guest/attach"');
    expect(client).toContain("attachGuestConversation");
  });

  it("renders the action on the ticket list AND on the guest screen", () => {
    expect(source("support-page.tsx")).toContain("<AttachGuestConversation />");
    expect(source("guest-support-page.tsx")).toContain("<AttachGuestConversation");
  });

  it("only offers it to a signed-in visitor holding a conversation", () => {
    const component = source("attach-guest-conversation.tsx");
    expect(component).toContain("useSession()");
    expect(component).toContain('queryKey: ["guest-conversation"]');
    expect(component).toContain("if (!signedIn || !guest) return null");
  });
});
