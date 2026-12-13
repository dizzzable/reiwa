import { useState, type SVGProps } from "react";
import { UserRound } from "lucide-react";

import { useSession } from "@/hooks/use-session";
import { useProfileAvatar } from "@/hooks/use-profile-avatar";
import type { ReiwaSession } from "@/types/api";

export function profileName(session: ReiwaSession) {
  return session.name?.trim() || session.username || session.webAccount?.login || "";
}

export function ProfileAvatar({ name, className, src }: { name: string; className: string; src?: string | null }) {
  const [failed, setFailed] = useState<string>();
  const initials = name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2)
    .map((part) => Array.from(part)[0]).join("").toUpperCase();

  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-(--brand-primary) font-semibold leading-none text-(--brand-primary-fg) ${className}`}
    >
      {src && src !== failed ? (
        <img alt="" referrerPolicy="no-referrer" className="size-full rounded-full object-cover"
          src={src} onError={() => setFailed(src)} />
      ) : initials || <UserRound className="size-3/5" />}
    </span>
  );
}

export function ProfileNavIcon({ className }: SVGProps<SVGSVGElement>) {
  const { session } = useSession();
  const { src } = useProfileAvatar(session);
  return (
    <ProfileAvatar
      name={session ? profileName(session) : ""}
      src={src}
      className={`${className ?? ""} text-[9px] ring-1 ring-current`}
    />
  );
}
