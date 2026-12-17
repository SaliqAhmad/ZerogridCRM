import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { PageHeader, useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SessionSummary } from "@/lib/orgs.functions";
import { isProfileQuery, PROFILE_AVATAR_LIMIT, profileImageTypes } from "@/lib/profile";
import { updateMyProfile } from "@/lib/profile.functions";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [{ title: "Account settings — ZeroGrid CRM" }, { name: "robots", content: "noindex" }],
  }),
  component: AccountSettings,
});

function AccountSettings() {
  const { session, activeOrg } = useWorkspace();
  const queryClient = useQueryClient();
  const updateProfile = useServerFn(updateMyProfile);
  const [draftName, setDraftName] = useState<string | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [fileError, setFileError] = useState<string | null>(null);
  const name = draftName ?? session.fullName;
  const dirty = name.trim() !== session.fullName || !!photo || removePhoto;

  useEffect(() => {
    if (!photo) {
      setPreview(undefined);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function clearDraft() {
    setDraftName(null);
    setPhoto(null);
    setRemovePhoto(false);
    setFileError(null);
  }

  const save = useMutation({
    mutationFn: () => {
      const data = new FormData();
      data.set("name", name);
      data.set("avatarAction", photo ? "replace" : removePhoto ? "remove" : "keep");
      if (photo) data.set("avatar", photo);
      return updateProfile({ data });
    },
    onSuccess: async (profile) => {
      await queryClient.cancelQueries({ queryKey: ["session-summary"] });
      queryClient.setQueryData<SessionSummary>(["session-summary"], (cached) =>
        cached?.userId === session.userId ? { ...cached, ...profile } : cached,
      );
      clearDraft();
      void queryClient.invalidateQueries({ predicate: isProfileQuery });
    },
  });

  return (
    <>
      <PageHeader title="Account settings" />
      <div className="mx-auto grid max-w-4xl gap-5 p-4 md:p-8">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-5"
              aria-busy={save.isPending}
              onSubmit={(event) => {
                event.preventDefault();
                if (name.trim() && dirty && !fileError && !save.isPending) save.mutate();
              }}
            >
              <div className="flex flex-wrap items-center gap-4">
                <ProfileAvatar
                  name={name}
                  path={removePhoto ? null : session.avatarPath}
                  preview={preview}
                  className="size-20 text-3xl"
                />
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-accent focus-within:ring-2 focus-within:ring-ring">
                      <Camera className="size-4" aria-hidden="true" /> Change photo
                      <input
                        aria-label="Change profile photo"
                        type="file"
                        className="sr-only"
                        accept={Object.keys(profileImageTypes).join(",")}
                        disabled={save.isPending}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = "";
                          if (!file) return;
                          save.reset();
                          if (
                            !file.size ||
                            file.size > PROFILE_AVATAR_LIMIT ||
                            !Object.hasOwn(profileImageTypes, file.type)
                          ) {
                            setFileError("Choose a JPG, PNG, or WebP image up to 2 MB.");
                            return;
                          }
                          setFileError(null);
                          setRemovePhoto(false);
                          setPhoto(file);
                        }}
                      />
                    </label>
                    {(photo || (session.avatarPath && !removePhoto)) && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={save.isPending}
                        onClick={() => {
                          save.reset();
                          setPhoto(null);
                          setFileError(null);
                          if (!photo) setRemovePhoto(true);
                        }}
                      >
                        {photo ? "Discard photo" : "Remove photo"}
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    JPG, PNG, or WebP up to 2 MB. Anyone with the image link can view it.
                  </p>
                </div>
              </div>
              <div className="max-w-md space-y-2">
                <Label htmlFor="profile-name">Display name</Label>
                <Input
                  id="profile-name"
                  value={name}
                  maxLength={120}
                  required
                  autoComplete="name"
                  disabled={save.isPending}
                  onChange={(event) => {
                    save.reset();
                    setDraftName(event.target.value);
                  }}
                />
              </div>
              {(fileError || save.error) && (
                <p className="text-sm text-destructive" role="alert">
                  {fileError ?? save.error?.message}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  className="min-h-11"
                  disabled={!dirty || !name.trim() || !!fileError || save.isPending}
                >
                  {save.isPending ? "Saving…" : save.isError ? "Try again" : "Save changes"}
                </Button>
                {(dirty || fileError) && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={save.isPending}
                    onClick={() => {
                      clearDraft();
                      save.reset();
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
              {save.isSuccess && (
                <p role="status" className="text-sm text-success">
                  Profile saved
                </p>
              )}
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Account information</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Sign-in email</dt>
                <dd className="break-all font-medium">{session.email}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Role in {activeOrg.name}</dt>
                <dd className="font-medium capitalize">{activeOrg.role_name ?? activeOrg.role}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
