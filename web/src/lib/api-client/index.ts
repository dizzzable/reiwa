/**
 * api-client barrel.
 *
 * Wave 5 split the SPA's HTTP layer into per-domain modules under
 * `lib/api-client/`. Components keep importing from `@/lib/api-client`
 * (which now points at this barrel via the legacy `api-client.ts`
 * shim) — every legacy free-function name is re-exported below.
 *
 * New code should prefer the namespace imports:
 *
 *   import * as auth from "@/lib/api-client/auth";
 *   await auth.login(...);
 *
 * over the flat re-exports, but both shapes work and stay green
 * through Wave 6.
 */
export { apiClient } from "./transport.js";

// Quests (gamification)
export {
  getQuests,
  claimQuest,
  questIconUrl,
  type QuestCabinetItem,
  type QuestCabinetResponse,
  type QuestClaimResult,
  type QuestType,
  type QuestRewardType,
} from "./quests.js";

// Wheel of fortune
export {
  getWheel,
  getWheelHistory,
  spinWheel,
  buySpins,
  type WheelView,
  type WheelSector,
  type WheelSectorKind,
  type WheelRarity,
  type WheelSpinResult,
  type WheelSpinStatus,
  type WheelPrize,
  type WheelHistoryItem,
  type WheelHistoryPage,
  type SectorUnavailable,
} from "./wheel.js";

// Contests
export {
  getContests,
  getContestIndicators,
  watchContest,
  type DrawReplay,
  type ReplayRound,
  enterContest,
  type ContestView,
  type ContestStatus,
  type ContestEntryRefusal,
  type ContestEntryAnswer,
  type ContestPrizeView,
  type ContestKind,
  type ContestMetric,
  type ContestLeaderboardView,
} from "./contests.js";

// Auth
export {
  bootstrapTelegram,
  botSignin,
  getBrowserKey,
  changePasswordAuth,
  checkUsername,
  claimAccount,
  getAuthStatus,
  linkExistingAccount,
  login,
  recoverPassword,
  registerUser,
  signOut,
  type AuthStatusResponse,
  type BotSigninResponse,
  type BrowserKeyResponse,
  type ClaimResponse,
  type LinkExistingResponse,
  type LoginRequest,
  type LoginResponse,
  type RecoverResponse,
  type RegisterResponse,
} from "./auth.js";

// Session + platform
export { acceptRules, getPlatformPolicy, getSession, setOnboardingCompleted, reportSurface } from "./session.js";

// Mandatory channel («Канал обязателен») — asked from the Telegram Mini App only
export {
  checkChannelGate,
  getChannelGate,
  readChannelGateFailure,
  type ChannelGateAnswer,
  type ChannelGateFailure,
  type ChannelGateStatus,
} from "./channel-gate.js";

// External auth (web-cabinet social sign-in)
export {
  externalStartPath,
  externalTelegramCallbackPath,
  getExternalProviders,
  finishExternalSetup,
} from "./ext-auth.js";
export type { ExternalAuthProvider, PublicExternalProvider } from "./ext-auth.js";

// Plans
export { getPlans } from "./plans.js";

// Connect page
export { getConnectPage, verifyConnectHandoff } from "./connect-page.js";

// Subscription
export {
  activateTrial,
  deleteSubscription,
  getActionPolicy,
  getAllSubscriptions,
  getQuote,
  getRenewalOptions,
  getSubscription,
  getTrialEligibility,
  getUpgradeOptions,
} from "./subscription.js";

// Payments + gateways
export {
  abandonCheckout,
  createCheckout,
  createRenewCheckout,
  createRenewalCheckout,
  createUpgradeCheckout,
  getEnabledGateways,
  getPaymentStatus,
  type CreationPurchaseType,
  type GatewayOption,
} from "./payments.js";

// Activity
export {
  getNotifications,
  getTransactions,
  getAddOnEntitlements,
  getUnreadCount,
  markAllNotificationsRead,
  getNotificationPreferences,
  updateNotificationPreferences,
  markNotificationRead,
} from "./activity.js";
export type { NotificationPreferences, TransactionStatusFilter } from "./activity.js";

// Custom emoji packs
export { getCustomEmojiPacks } from "./custom-emoji.js";
export type { CustomEmojiItem, CustomEmojiPack } from "./custom-emoji.js";

// Promocodes
export {
  activatePromocode,
  getEligibleSubscriptions,
  getPromoActivations,
} from "./promocodes.js";
export type { PromoActivationResult, PromoActivationStep } from "./promocodes.js";

// Referrals
export {
  createReferralInvite,
  exchangePoints,
  getInviteCapacity,
  getInvitedUsers,
  getPointsExchangeOptions,
  getPointsLedger,
  getReferralInvites,
  getReferralRewards,
  getReferralSummary,
  revokeReferralInvite,
  type InviteCapacity,
  type InvitedUser,
  type InvitedUsersResponse,
  type PointsExchangeOptions,
  type PointsLedgerEntry,
  type PointsLedgerPage,
  type PointsLedgerSource,
} from "./referrals.js";

// Devices
export {
  deleteUserDevice,
  getUserDevices,
  getSubscriptionDevices,
  deleteSubscriptionDevice,
  regenerateSubscriptionLink,
} from "./devices.js";

// Payment methods (saved cards / wallets for autopay)
export {
  getPaymentMethods,
  getPaymentMethodSetupStatus,
  startPaymentMethodSetup,
  unbindPaymentMethod,
  setPaymentMethodAutopay,
  cancelProviderSubscription,
  hasManageablePaymentMethods,
  type ProviderSubscription,
  type SavedPaymentMethod,
  type SavedPaymentMethodsResponse,
  type PaymentMethodSetup,
  type PaymentMethodSetupStatus,
} from "./payment-methods.js";

// Partner
export {
  cancelWithdrawal,
  createWithdrawal,
  getPartnerEarnings,
  getPartnerInfo,
  getPartnerReferrals,
  getPartnerStatus,
  getPartnerWithdrawals,
  payAddOnWithPartnerBalance,
  payWithPartnerBalance,
  type PartnerStatus,
  type PartnerInfo,
  type PartnerBalancePayResult,
  type PartnerReferralUser,
  type PartnerReferralsResponse,
} from "./partner.js";

// Profile
export {
  completeEmailVerification,
  requestEmailVerification,
  updateLanguage,
  updateThemeMode,
} from "./profile.js";

// Branding
export {
  getBranding,
  getPublicConfig,
  getReiwaPublicConfig,
} from "./branding.js";

// Support
export {
  createTicket,
  getTicket,
  getTickets,
  replyToTicket,
  attachToTicket,
  createGuestTicket,
  getGuestConversation,
  resumeGuestConversation,
  replyGuestConversation,
  closeGuestConversation,
  attachGuestConversation,
  getGuestSupportConfig,
  guestPageLocale,
  supportAttachmentUrl,
  supportGuestAttachmentUrl,
  type GuestPageLocale,
  type SupportTicket,
  type SupportTicketMessage,
  type SupportAttachmentMeta,
  type GuestTicket,
  type GuestResumeResult,
} from "./support.js";

// Web push
export {
  getPushPublicKey,
  pushSubscribe,
  pushUnsubscribe,
  getPushSubscriptions,
  removePushSubscription,
  type PushPublicKeyResponse,
  type PushSubscribePayload,
  type PushSubscriptionSummary,
  type PushUnsubscribePayload,
} from "./push.js";

// Linking (Telegram + Email)
export {
  initiateEmailLink,
  initiateTelegramLink,
  verifyEmailLink,
  type EmailLinkInitiateResponse,
  type EmailLinkVerifyResponse,
  type TelegramLinkInitiateResponse,
} from "./linking.js";

// Content (FAQ + add-ons)
export {
  claimFreeTrafficReset,
  getFaq,
  getLegalDocuments,
  getSubscriptionAddOns,
  purchaseAddOn,
  type AddOnCheckoutResult,
  type AddOnEligibilityResult,
  type AddOnSubscriptionPart,
  type AddOnTargetPart,
  type EligibleAddOn,
  type FaqItem,
  type LegalDocument,
} from "./content.js";

// Device signals (quiet ban-evasion observation; never surfaced to the user)
export { reportDeviceSignals, type DeviceSignalsPayload } from "./device-signals.js";

// Advertising (click ingest + partner self-service)
export {
  recordAdClick,
  getPartnerAdRequests,
  createPartnerAdRequest,
  acceptPartnerAdRequest,
  getPartnerAdStats,
  type AdPlatform,
  type AdDeepLinks,
  type PartnerAdRequest,
  type PartnerAdPlacementStat,
  type CreatePartnerAdRequestInput,
} from "./advertising.js";
