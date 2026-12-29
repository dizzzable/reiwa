import { describe, expect, it } from "vitest";
import i18next from "i18next";
import { ru } from "../src/i18n/ru";
import { en } from "../src/i18n/en";
import { exchangeRate, exchangeValue, referralTerms } from "../src/features/referrals/reward-terms";
import type { ReferralSummary } from "../src/types/api";

const i18n = i18next.createInstance();
await i18n.init({ lng: "ru", fallbackLng: false, resources: { ru: { translation: ru }, en: { translation: en } } });
const russian = i18n.getFixedT("ru");
const english = i18n.getFixedT("en");
const summary: ReferralSummary = {
  totalReferrals: 0, qualifiedReferrals: 0, pointsBalance: 0, referralCode: null,
  programAvailable: true,
  program: { enabled: true, reward: { type: "POINTS", amount: 21 }, secondReward: { type: "POINTS", amount: 3 } },
};

describe("Referral terms and exchange units", () => {
  it("uses the actual cost and quantity for both Russian plurals", () => {
    expect(exchangeRate(russian, "SUBSCRIPTION_DAYS", 10)).toBe("10 баллов = 1 день");
    expect(exchangeRate(russian, "DISCOUNT", 3)).toBe("3 балла = 1 %");
    expect(exchangeRate(russian, "GIFT_SUBSCRIPTION", 1)).toBe("1 балл = 1 промокод");
    expect(exchangeValue(russian, "SUBSCRIPTION_DAYS", 2)).toBe("2 дня");
    expect(exchangeValue(russian, "SUBSCRIPTION_DAYS", 11)).toBe("11 дней");
    expect(exchangeValue(russian, "SUBSCRIPTION_DAYS", 21)).toBe("21 день");
    expect(exchangeRate(english, "SUBSCRIPTION_DAYS", 1)).toBe("1 point = 1 day");
    expect(exchangeValue(english, "SUBSCRIPTION_DAYS", 2)).toBe("2 days");
  });

  it("distinguishes direct and indirect rewards, including second-only and old panels", () => {
    expect(referralTerms(summary, russian).map(r => r.value)).toEqual(["21 балл", "3 балла"]);
    expect(referralTerms({ ...summary, program: {
      enabled: true, reward: null, secondReward: { type: "EXTRA_DAYS", amount: 1 },
    } }, english)).toEqual([{ id: 2, label: "L2 · Their invitee", value: "1 day" }]);
    expect(referralTerms({ ...summary, program: { enabled: true, reward: { type: "POINTS", amount: 5 } } }, english))
      .toEqual([{ id: 1, label: "L1 · Your invitee", value: "5 points" }]);
  });

  it("keeps unavailable, disabled and unknown rewards out of the dialog", () => {
    expect(referralTerms(undefined, russian)).toEqual([]);
    expect(referralTerms({ ...summary, programAvailable: false }, russian)).toEqual([]);
    expect(referralTerms({ ...summary, program: { enabled: false, reward: null, secondReward: { type: "POINTS", amount: 12 } } }, russian)).toEqual([]);
    expect(referralTerms({ ...summary, program: { enabled: true, reward: { type: "POINTS", amount: 0 } } }, russian)).toEqual([]);
  });
});
