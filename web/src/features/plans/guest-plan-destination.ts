/**
 * Where a guest's press on a tariff card goes, and how `/plans` finds that
 * plan again once they are in.
 *
 * The destination rides as `?next=` (`lib/next-destination.ts`), the one rule
 * every screen between a launch and a cabinet page shares: sign-in and sign-up
 * continue to it, and `/plans?plan=<id>` opens that plan's purchase. A plan id
 * is the panel's own (a cuid or a number); anything else is not carried.
 */
import { nextDestinationQuery } from "@/lib/next-destination";

/** The query parameter `/plans` reads the guest's chosen plan from. */
export const GUEST_PLAN_PARAM = "plan";

const PLAN_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** A plan id that is safe to put in a URL and to look up, or `null`. */
export function readGuestPlanId(raw: string | null | undefined): string | null {
  return typeof raw === "string" && PLAN_ID.test(raw) ? raw : null;
}

/** `/register?next=…` (or `/sign-in?next=…` when nobody may register) for this plan. */
export function guestPlanDestination(planId: string | number, toRegister: boolean): string {
  const id = readGuestPlanId(String(planId));
  const base = toRegister ? "/register" : "/sign-in";
  if (id === null) return base;
  return `${base}${nextDestinationQuery(`/plans?${GUEST_PLAN_PARAM}=${encodeURIComponent(id)}`)}`;
}
