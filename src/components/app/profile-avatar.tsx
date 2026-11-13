import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { isProfileAvatarPath, PROFILE_AVATAR_BUCKET } from "@/lib/profile";
import { cn } from "@/lib/utils";

export function ProfileAvatar({
  name,
  path,
  preview,
  className,
}: {
  name: string;
  path?: string | null | undefined;
  preview?: string | undefined;
  className?: string;
}) {
  const src =
    preview ??
    (isProfileAvatarPath(path)
      ? supabase.storage.from(PROFILE_AVATAR_BUCKET).getPublicUrl(path).data.publicUrl
      : undefined);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0] ?? "")
      .join("")
      .toUpperCase() || "?";
  return (
    <Avatar aria-hidden="true" className={cn("size-8", className)}>
      {src && <AvatarImage src={src} alt="" className="object-cover" />}
      <AvatarFallback className="bg-brand-soft text-[0.65em] font-semibold text-primary">
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
