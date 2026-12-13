import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api-client/transport";
import { useBranding } from "@/lib/branding-provider";
import type { ReiwaSession } from "@/types/api";

export interface Avatar {
  src: string | null;
  custom: boolean;
  hasTelegram: boolean;
  canUpload: boolean;
}

export function useProfileAvatar(session: ReiwaSession | null | undefined, full = false) {
  const { branding } = useBranding();
  const id = session?.id ?? session?.telegramId;
  const queryKey = ["profile-avatar", id, full ? "image" : "thumbnail"] as const;
  const { data } = useQuery({
    queryKey,
    enabled: Boolean(id && branding.avatarPhotos),
    queryFn: async ({ signal }) => (await apiClient.get<Avatar>("/session/avatar", {
      params: full ? { full: 1 } : undefined, signal,
    })).data,
    retry: false,
    staleTime: 60_000,
  });
  const visible = branding.avatarPhotos && (data?.custom || branding.avatarTelegram);
  return {
    queryKey,
    src: (visible && data?.src) || (branding.avatarUseLogo && branding.logoUrl) || null,
    custom: Boolean(branding.avatarPhotos && data?.custom),
    hasTelegram: Boolean(branding.avatarTelegram && data?.hasTelegram),
    canUpload: Boolean(branding.avatarPhotos && branding.avatarUpload && data?.canUpload),
  };
}
