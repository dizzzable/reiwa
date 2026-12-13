import type { SVGProps } from "react";
import { UserRound } from "lucide-react";

import { useSession } from "@/hooks/use-session";
import type { ReiwaSession } from "@/types/api";

export function profileName(session: ReiwaSession) {
  return session.name?.trim() || session.username || session.webAccount?.login || "";
}

export function ProfileAvatar({ name, className }: { name: string; className: string }) {
  const initials = name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2)
    .map((part) => Array.from(part)[0]).join("").toUpperCase();

  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-(--brand-primary) font-semibold leading-none text-(--brand-primary-fg) ${className}`}
    >
      {initials || <UserRound className="size-3/5" />}
    </span>
  );
}

export function ProfileNavIcon({ className }: SVGProps<SVGSVGElement>) {
  const { session } = useSession();
  return (
    <ProfileAvatar
      name={session ? profileName(session) : ""}
      className={`${className ?? ""} text-[9px] ring-1 ring-current`}
    />
  );
}
