/**
 * What the profile header may honestly say about the account.
 *
 * It said «Активен» unconditionally — a placeholder with no source — so a
 * blocked account read as active on the one card that should have said
 * otherwise. The panel sends `isBlocked`, `createdAt` and `lastSeenAt` on the
 * session already (the BFF acts on the block flag to end the session); this
 * turns them into the three facts the header shows.
 *
 * Every field is optional in the cabinet's session type: an older panel sends
 * none of them, and the card then keeps the active wording and shows no dates
 * rather than inventing any.
 */
import type { ReiwaSession } from "@/types/api";

export interface ProfileStatus {
  /** The panel's block flag. */
  readonly blocked: boolean;
  /** When the account was created (ISO), or `null` when the panel did not say. */
  readonly registeredAt: string | null;
  /** Latest cabinet activity the panel recorded (ISO), or `null`. */
  readonly lastSeenAt: string | null;
}

export function profileStatusOf(
  session: Pick<ReiwaSession, "isBlocked" | "createdAt" | "lastSeenAt"> | null | undefined,
): ProfileStatus {
  return {
    blocked: session?.isBlocked === true,
    registeredAt:
      typeof session?.createdAt === "string" && session.createdAt.length > 0
        ? session.createdAt
        : null,
    lastSeenAt:
      typeof session?.lastSeenAt === "string" && session.lastSeenAt.length > 0
        ? session.lastSeenAt
        : null,
  };
}
