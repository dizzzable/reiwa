/**
 * The feed now hands `resolveNotificationTarget` the row's payload as well as
 * its type — and for every type but «Помощь с подключением» that must change
 * NOTHING.
 *
 * The payload is there for one reason: a connect-help notice names its
 * subscription in it, and the dashboard's deep link should open that card.
 * Other families carry ids too — an expiry reminder names its subscription, a
 * support reply its ticket — and a mapping that started reading them would
 * quietly move a tap on «Подписка скоро закончится» somewhere new. So the table
 * below is every family the feed can show, each with the payloads it really
 * carries and some it does not, and each is held to what the type alone
 * decided before the payload was passed.
 */
import { describe, expect, it } from "vitest";

import { resolveNotificationTarget, type NotificationTarget } from "../src/lib/notification-target";

const ROUTE = (path: string): NotificationTarget => ({ kind: "route", path });
const MODAL: NotificationTarget = { kind: "modal" };

/** Payloads a row may carry, from none at all to ones that name things. */
const PAYLOADS: ReadonlyArray<Record<string, unknown> | null | undefined> = [
  undefined,
  null,
  {},
  { subscriptionId: "cmsub0001abcdefghijklmno" },
  { subscriptionId: "cmsub0001abcdefghijklmno", daysLeft: 3, planName: "Стандарт" },
  { ticketId: "t1", subject: "Не работает" },
  { title: "Заголовок", text: "Текст", url: "https://evil.example/phish" },
  { subscriptionId: 42 },
];

/** Every non-connect-help type the feed shows, and where a tap went before. */
const BEFORE: ReadonlyArray<readonly [string, NotificationTarget]> = [
  ["SUPPORT_TICKET_CLOSED", ROUTE("/support")],
  ["referral.reward_issued", ROUTE("/referrals")],
  ["referral_joined", ROUTE("/referrals")],
  ["expires_in_3_days", ROUTE("/renew")],
  ["expires_in_2_days", ROUTE("/renew")],
  ["expires_in_1_days", ROUTE("/renew")],
  ["expired", ROUTE("/renew")],
  ["expired_1_day_ago", ROUTE("/renew")],
  ["limited", ROUTE("/renew")],
  ["subscription_limited", ROUTE("/renew")],
  // Every contest notice opens «События» (30.10.2026; it used to show in place).
  ["contest_started", ROUTE("/events")],
  ["contest_won", ROUTE("/events")],
  ["contest_won_review", ROUTE("/events")],
  ["contest_rank", ROUTE("/events")],
  ["contest_reminder_chasing", ROUTE("/events")],
  ["broadcast", MODAL],
  ["ADMIN_MESSAGE", MODAL],
  ["cashback_credited", MODAL],
  ["partner_payout", MODAL],
  ["connect", MODAL],
  ["help", MODAL],
  ["connect_helper", MODAL],
  ["", MODAL],
];

it("only deep-links replies with a valid ticket identifier", () => {
  for (const payload of PAYLOADS) {
    expect(resolveNotificationTarget("support_reply", payload)).toEqual(
      ROUTE(payload?.ticketId === "t1" ? "/support?ticket=t1" : "/support"),
    );
  }
});

describe("every other type, with any payload, goes exactly where it went before", () => {
  for (const [type, before] of BEFORE) {
    it(`${type || "(empty type)"} → ${before.kind === "route" ? before.path : "modal"}`, () => {
      // The old call: the type alone.
      expect(resolveNotificationTarget(type)).toEqual(before);
      for (const payload of PAYLOADS) {
        expect(resolveNotificationTarget(type, payload), JSON.stringify(payload)).toEqual(before);
      }
    });
  }
});

describe("«Помощь с подключением» reads its subscription from the payload", () => {
  const TYPES = ["connect_help", "connect_help_trial", "CONNECT_HELP"];

  it("opens the named card", () => {
    for (const type of TYPES) {
      expect(resolveNotificationTarget(type, { subscriptionId: "cmsub0001abcdefghijklmno" })).toEqual(
        ROUTE("/dashboard?connect=help&subscriptionId=cmsub0001abcdefghijklmno"),
      );
    }
  });

  it("opens the deep link with no card named when the payload names none it can trust", () => {
    for (const type of TYPES) {
      for (const payload of [undefined, null, {}, { subscriptionId: 42 }, { subscriptionId: "../../renew" }]) {
        expect(resolveNotificationTarget(type, payload), JSON.stringify(payload)).toEqual(
          ROUTE("/dashboard?connect=help"),
        );
      }
    }
  });
});

// The owner, 24.09.2026: a subscription with no end date is never renewed, so
// «Трафик исчерпан» about one opens the add-on page on it — where the panel's
// push and bot button send it. The notice states the expiry, and `null` there
// is no end date; every payload in the table above states none, and keeps
// its renewal.
describe("«Трафик исчерпан» for a subscription with no end date opens the add-on page", () => {
  it("on the subscription the payload names, under both of the type's names", () => {
    for (const type of ["limited", "subscription_limited", "LIMITED"]) {
      expect(resolveNotificationTarget(type, { subscriptionId: "cmsub0001abcdefghijklmno", expiresAt: null })).toEqual(
        ROUTE("/addons?subscriptionId=cmsub0001abcdefghijklmno"),
      );
    }
  });

  it("without a card named when the payload names none it can use", () => {
    for (const payload of [{ expiresAt: null }, { expiresAt: null, subscriptionId: 42 }, { expiresAt: null, subscriptionId: "" }]) {
      expect(resolveNotificationTarget("limited", payload), JSON.stringify(payload)).toEqual(ROUTE("/addons"));
    }
  });

  it("control: a subscription with a date keeps renewal, and so does another notice with no date", () => {
    expect(
      resolveNotificationTarget("limited", { subscriptionId: "cmsub0001abcdefghijklmno", expiresAt: "2026-10-24T00:00:00.000Z" }),
    ).toEqual(ROUTE("/renew"));
    expect(resolveNotificationTarget("expired", { subscriptionId: "cmsub0001abcdefghijklmno", expiresAt: null })).toEqual(
      ROUTE("/renew"),
    );
  });

  // N1 gap 4 (25.09.2026): when the panel found nothing that brings traffic
  // back for that subscription — no traffic add-on, no traffic reset — it
  // writes `trafficTopUp: false` into the notice and leaves the bot button out.
  it("shows the notice in place when there is nothing there to buy — never an empty add-on page, nor renewal", () => {
    for (const type of ["limited", "subscription_limited"]) {
      expect(
        resolveNotificationTarget(type, { subscriptionId: "cmsub0001abcdefghijklmno", expiresAt: null, trafficTopUp: false }),
      ).toEqual(MODAL);
    }
  });

  it("control: something to buy, or a notice written before the panel said, still opens the add-on page", () => {
    for (const trafficTopUp of [true, undefined, "false", 0]) {
      expect(
        resolveNotificationTarget("limited", { subscriptionId: "cmsub0001abcdefghijklmno", expiresAt: null, trafficTopUp }),
        String(trafficTopUp),
      ).toEqual(ROUTE("/addons?subscriptionId=cmsub0001abcdefghijklmno"));
    }
    // A dated subscription's notice never reads the key.
    expect(
      resolveNotificationTarget("limited", {
        subscriptionId: "cmsub0001abcdefghijklmno",
        expiresAt: "2026-10-24T00:00:00.000Z",
        trafficTopUp: false,
      }),
    ).toEqual(ROUTE("/renew"));
  });
});
