import { type QueryClient } from "@tanstack/react-query";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";

/**
 * Every successful payment can change both the subscription snapshot and its
 * exact action policy (notably trial -> ordinary after UPGRADE).
 */
export async function invalidatePaymentReturnSuccessQueries(
  queryClient: Pick<QueryClient, "invalidateQueries">,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.detail }),
    queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.all }),
    queryClient.invalidateQueries({
      queryKey: subscriptionQueryKeys.actionPolicyRoot,
    }),
    queryClient.invalidateQueries({ queryKey: ["devices"] }),
    queryClient.invalidateQueries({ queryKey: ["session"] }),
  ]);
}
