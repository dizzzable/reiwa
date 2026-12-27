/**
 * PublicTariffsPage — `/tariffs`, the catalogue for a visitor who has not
 * signed in (D4, owner's «Показывать тарифы гостям»).
 *
 * Outside the protected shell, so a guest is not bounced to `/bootstrap`. What
 * it shows is the ANONYMOUS catalogue `GET /api/v1/plans` already serves
 * without a session (`src/api/routes/plans.ts`): the panel prices it with no
 * user — no personal or one-time discount, only plans open to everyone — so
 * nothing about any customer reaches a guest. The query runs only once the
 * page knows there is no session; a signed-in visitor is sent to `/plans`,
 * where their own prices are.
 *
 * The cards are the ones `/plans` draws, with the operator's «Цены в кабинете»
 * (EMR) from the same branding context. A card selects nothing here: its press
 * goes to sign-up — or sign-in when registration is closed — carrying
 * `?next=/plans?plan=<id>`, and `/plans` opens that plan's purchase once the
 * visitor is in.
 *
 * Off in the panel (the default), the page does not exist for a guest: it sends
 * them to sign in, as `/tariffs` always did.
 */
import { SessionUnavailable } from "@/features/auth/session-unavailable";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Shield } from "lucide-react";

import { getPlans } from "@/lib/api-client";
import { useBranding } from "@/lib/branding-provider";
import { DEFAULT_ENTRY_SETTINGS } from "@/lib/entry-settings";
import { useAccessMode } from "@/lib/use-access-mode";
import { useSession } from "@/hooks/use-session";
import { StadiumButton } from "@/components/ui/stadium-button";
import type { Plan } from "@/types/api";
import { TariffCard } from "./tariff-card";
import { guestPlanDestination } from "./guest-plan-destination";

export default function PublicTariffsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const brandingContext = useBranding();
  const entry = brandingContext.entry ?? DEFAULT_ENTRY_SETTINGS;
  const { registrationBlocked } = useAccessMode();
  const { session, isLoading: sessionLoading, error: sessionError } = useSession();
  // Until the operator's config has arrived the switch reads as its default
  // (off): deciding then would send every guest to sign-in on a cabinet that
  // shows its tariffs.
  const configPending = brandingContext.isLoading;
  const open = entry.showTariffs;
  const anonymous = !sessionError && !sessionLoading && session === null;

  const { data: plans = [], isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["public-tariffs"],
    queryFn: getPlans,
    enabled: open && anonymous,
    staleTime: 300_000,
  });

  if (sessionError) return <SessionUnavailable />;
  if (configPending || sessionLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status" aria-live="polite">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
      </div>
    );
  }
  if (session !== null) return <Navigate to="/plans" replace />;
  if (!open) return <Navigate to="/sign-in" replace />;

  // Free trials are claimed after sign-in, not bought — as on `/plans`.
  const shown = plans.filter((plan) => !(plan.isTrial && plan.trialFree));
  const toRegister = entry.showCreateAccount && !registrationBlocked;
  const choose = (plan: Plan) => navigate(guestPlanDestination(plan.id, toRegister));

  return (
    <div className="h-dvh overflow-y-auto">
      <div className="mx-auto max-w-md px-5 pb-12 pt-8">
        <header className="mb-5 space-y-1">
          <h1 className="text-xl font-semibold">{t("publicTariffs.title")}</h1>
          <p className="text-sm text-[color:var(--brand-muted-foreground)]">
            {toRegister ? t("publicTariffs.subtitle") : t("publicTariffs.subtitleSignIn")}
          </p>
        </header>

        <div className="space-y-4">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="theme-skeleton h-[150px] animate-pulse rounded-card" />
            ))
          ) : isError && shown.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-[color:var(--brand-muted-foreground)]">
              <Shield className="h-12 w-12 opacity-30" />
              <p>{t("plans.empty")}</p>
              <StadiumButton variant="secondary" loading={isFetching} onClick={() => void refetch()}>
                {t("common.retry")}
              </StadiumButton>
            </div>
          ) : shown.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-[color:var(--brand-muted-foreground)]">
              <Shield className="h-12 w-12 opacity-30" />
              <p>{t("plans.emptyAvailable")}</p>
            </div>
          ) : (
            shown.map((plan, i) => (
              <div key={plan.id} className="space-y-2" data-testid="public-tariff">
                <TariffCard plan={plan} index={i} onClick={() => choose(plan)} />
                <StadiumButton fullWidth variant="secondary" onClick={() => choose(plan)}>
                  {toRegister ? t("publicTariffs.cta") : t("publicTariffs.ctaSignIn")}
                </StadiumButton>
              </div>
            ))
          )}
        </div>

        <p className="mt-8 text-center text-sm text-[color:var(--brand-muted-foreground)]">
          {t("publicTariffs.haveAccount")}{" "}
          <Link to="/sign-in" className="text-(--brand-ink-text) underline-offset-4 hover:underline">
            {t("publicTariffs.signIn")}
          </Link>
        </p>
      </div>
    </div>
  );
}
