import { create } from "zustand";

import type { GatewayOption } from "./purchase.store";
import type { AddOnTargetPart, EligibleAddOn } from "@/lib/api-client";

export type AddOnStep = "subscriptions" | "addon" | "gateway" | "review" | "checkout";

interface AddOnState {
  step: AddOnStep;
  selectedSubscriptionId: string | null;
  selectedAddOn: EligibleAddOn | null;
  selectedGateway: GatewayOption | null;
  /**
   * The part of a subscription of two parts the customer chose for the add-on
   * on the confirmation; `null` until they have. Only what they CHOSE: an
   * add-on with a single part, or none, leaves this `null` and the page reads
   * the part off the add-on (`features/addons/target-part.ts`).
   */
  selectedTargetPart: AddOnTargetPart | null;

  setStep: (step: AddOnStep) => void;
  selectSubscription: (id: string) => void;
  selectAddOn: (addOn: EligibleAddOn) => void;
  selectGateway: (gateway: GatewayOption) => void;
  selectTargetPart: (part: AddOnTargetPart) => void;
  confirm: () => void;
  reset: () => void;
}

const INITIAL: Pick<
  AddOnState,
  "step" | "selectedSubscriptionId" | "selectedAddOn" | "selectedGateway" | "selectedTargetPart"
> = {
  step: "subscriptions",
  selectedSubscriptionId: null,
  selectedAddOn: null,
  selectedGateway: null,
  selectedTargetPart: null,
};

export const useAddOnStore = create<AddOnState>((set) => ({
  ...INITIAL,

  setStep: (step) => set({ step }),
  // Choosing a subscription resets the downstream add-on/gateway selection and
  // advances to the add-on list.
  selectSubscription: (id) =>
    set({
      selectedSubscriptionId: id,
      selectedAddOn: null,
      selectedGateway: null,
      selectedTargetPart: null,
      step: "addon",
    }),
  // Re-picking an add-on clears any previously chosen gateway so a stale
  // gateway can never carry into a new selection — and the chosen part with
  // it: a part picked for one add-on is not a choice made for the next.
  selectAddOn: (addOn) =>
    set({ selectedAddOn: addOn, selectedGateway: null, selectedTargetPart: null, step: "gateway" }),
  // Gateway choice advances to an explicit review/confirmation step rather than
  // auto-starting the payment, so the user confirms subscription + add-on +
  // gateway + exact price before any charge.
  selectGateway: (gateway) => set({ selectedGateway: gateway, step: "review" }),
  // Stays on the confirmation: the customer still has to press the button.
  selectTargetPart: (part) => set({ selectedTargetPart: part }),
  confirm: () => set({ step: "checkout" }),
  reset: () => set({ ...INITIAL }),
}));
