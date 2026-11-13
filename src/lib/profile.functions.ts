import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  isProfileAvatarPath,
  PROFILE_AVATAR_BUCKET,
  PROFILE_AVATAR_LIMIT,
  profileImageTypes,
} from "./profile";

const profileForm = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120, "Use 120 characters or fewer."),
  avatarAction: z.enum(["keep", "remove", "replace"]),
});

function matchesImageHeader(bytes: Uint8Array, type: string) {
  if (type === "image/jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (type === "image/png") {
    return [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  }
  return (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  );
}

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: FormData) => {
    if (!(input instanceof FormData)) throw new Error("Invalid profile submission.");
    profileForm.parse({ name: input.get("name"), avatarAction: input.get("avatarAction") });
    return input;
  })
  .handler(async ({ data, context }): Promise<{ fullName: string; avatarPath: string | null }> => {
    const { supabase, userId } = context;
    const { name, avatarAction } = profileForm.parse({
      name: data.get("name"),
      avatarAction: data.get("avatarAction"),
    });
    const { data: previous, error: lookupError } = await supabase
      .from("profiles")
      .select("full_name, avatar_url")
      .eq("id", userId)
      .single();
    if (lookupError) throw new Error("Could not load your profile.");

    let nextPath = avatarAction === "remove" ? null : (previous.avatar_url as string | null);
    let uploadedPath: string | null = null;
    if (avatarAction === "replace") {
      const file = data.get("avatar");
      if (!(file instanceof File) || !file.size || file.size > PROFILE_AVATAR_LIMIT) {
        throw new Error("Choose a JPG, PNG, or WebP image up to 2 MB.");
      }
      const extension = Object.hasOwn(profileImageTypes, file.type)
        ? profileImageTypes[file.type as keyof typeof profileImageTypes]
        : undefined;
      if (
        !extension ||
        !matchesImageHeader(new Uint8Array(await file.slice(0, 12).arrayBuffer()), file.type)
      ) {
        throw new Error("Choose a valid JPG, PNG, or WebP image.");
      }
      const path = `${userId}/${crypto.randomUUID()}.${extension}`;
      const { error } = await getSupabaseAdmin()
        .storage.from(PROFILE_AVATAR_BUCKET)
        .upload(path, file, { contentType: file.type, cacheControl: "3600" });
      if (error) {
        if (/bucket.*not found/i.test(error.message)) {
          throw new Error("Photo uploads are unavailable until migration 0012 is applied.");
        }
        throw new Error("Could not upload the photo. Please try again.");
      }
      uploadedPath = path;
      nextPath = path;
    }

    let update = supabase
      .from("profiles")
      .update({ full_name: name, avatar_url: nextPath })
      .eq("id", userId);
    update =
      previous.avatar_url === null
        ? update.is("avatar_url", null)
        : update.eq("avatar_url", previous.avatar_url);
    const { data: saved, error } = await update.select("full_name, avatar_url").maybeSingle();
    if (error || !saved) {
      // A transport failure can happen after a successful write. Only clean up when
      // the database explicitly returned zero affected rows.
      if (uploadedPath && !error) {
        await getSupabaseAdmin().storage.from(PROFILE_AVATAR_BUCKET).remove([uploadedPath]);
      }
      throw new Error(
        error
          ? "Could not save your profile. Please refresh and try again."
          : "Your profile changed in another tab. Refresh and try again.",
      );
    }
    const oldPath = previous.avatar_url as string | null;
    if (oldPath !== nextPath && isProfileAvatarPath(oldPath) && oldPath.startsWith(userId + "/")) {
      const { error: cleanupError } = await getSupabaseAdmin()
        .storage.from(PROFILE_AVATAR_BUCKET)
        .remove([oldPath]);
      if (cleanupError)
        console.error("Could not remove previous profile photo", {
          status: cleanupError.statusCode,
        });
    }
    return { fullName: saved.full_name, avatarPath: saved.avatar_url };
  });
