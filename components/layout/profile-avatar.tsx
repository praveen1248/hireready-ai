import { UserRound } from "lucide-react";
import { getInitials } from "@/lib/profile";

/** Decorative: the candidate's name is always shown as text elsewhere. */
export function ProfileAvatar({ fullName = "" }: { fullName?: string }) {
  const initials = getInitials(fullName);
  return (
    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e9e6ff] text-xs font-bold text-[#5c4dc7]">
      {initials || <UserRound size={17} />}
    </span>
  );
}
