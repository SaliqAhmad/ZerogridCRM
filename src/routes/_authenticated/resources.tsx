import { PageHeader, useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  getWebsiteResources,
  saveWebsiteResources,
  type WebsiteResourceContent,
  type WebsiteResources,
} from "@/lib/website-resources.functions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, ArrowUpRight, BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

export const Route = createFileRoute("/_authenticated/resources")({
  component: () => {
    const { activeOrg } = useWorkspace();
    return <ResourcesPage key={activeOrg.org_id} orgId={activeOrg.org_id} />;
  },
});

function resourceDestination(url: string, origin: string) {
  try {
    if (/[\s\p{Cc}\\]/u.test(url)) return null;
    if (url.startsWith("/") && !url.startsWith("//")) return new URL(url, origin).href;
    const absolute = new URL(url);
    return absolute.protocol === "https:" && !absolute.username && !absolute.password
      ? absolute.href
      : null;
  } catch {
    return null;
  }
}

function ResourcesPage({ orgId }: { orgId: string }) {
  const fetchResources = useServerFn(getWebsiteResources);
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const queryKey = ["website-resources", orgId, editing] as const;
  const resources = useQuery({
    queryKey,
    queryFn: () => fetchResources({ data: { orgId, edit: editing } }),
    staleTime: editing ? 0 : 60_000,
    refetchOnWindowFocus: !editing,
    retry: false,
  });
  const available = resources.data;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3 py-5 pb-20 sm:px-6 sm:py-7">
      <PageHeader
        title="Resources"
        description={
          editing
            ? "Manage the Resource links on the ZeroGrid website."
            : (available?.content.introduction ?? "")
        }
        action={
          editing ? (
            <Button variant="outline" onClick={() => setEditing(false)}>
              Back to resources
            </Button>
          ) : available?.canManage ? (
            <Button
              onClick={() => {
                client.removeQueries({
                  queryKey: ["website-resources", orgId, true],
                  exact: true,
                });
                setEditing(true);
              }}
            >
              <Pencil aria-hidden="true" /> Edit resources
            </Button>
          ) : undefined
        }
      />
      {resources.isPending && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoadingSpinner /> Loading resources…
        </div>
      )}
      {resources.isError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
          <p role="alert" className="text-sm">
            {resources.error.message}
          </p>
          <Button variant="outline" onClick={() => void resources.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {available &&
        (editing ? (
          <ResourcesEditor orgId={orgId} document={available} origin={available.origin} />
        ) : (
          <ul aria-label="Published resources" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {available.content.links.map((resource, index) => {
              const href = resourceDestination(resource.url, available.origin);
              if (!href) return null;
              return (
                <li key={resource.id ?? index}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex h-full min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      <BookOpen
                        className="size-5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="flex-1 break-words font-semibold">{resource.title}</span>
                      <ArrowUpRight
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="text-sm text-muted-foreground">{resource.description}</span>
                    {resource.category && (
                      <span className="mt-auto self-start rounded-md bg-muted px-2 py-1 text-xs">
                        {resource.category}
                      </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}

function ResourcesEditor({
  orgId,
  document,
  origin,
}: {
  orgId: string;
  document: WebsiteResources;
  origin: string;
}) {
  const [working, setWorking] = useState(document);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const [validationError, setValidationError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const client = useQueryClient();
  const save = useServerFn(saveWebsiteResources);
  const mutation = useMutation({
    mutationFn: (status: WebsiteResources["status"]) =>
      save({ data: { ...working, status, orgId } }),
    onSuccess: (saved) => {
      setWorking(saved);
      setSavedMessage(saved.status === "published" ? "Published to the website." : "Draft saved.");
      if (saved.status === "published") {
        void client.invalidateQueries({ queryKey: ["website-resources", orgId, false] });
      }
    },
  });
  const { content } = working;

  const updateContent = (update: Partial<WebsiteResourceContent>) => {
    setSavedMessage("");
    setValidationError("");
    mutation.reset();
    setWorking((previous) => ({ ...previous, content: { ...previous.content, ...update } }));
  };
  const updateLink = (index: number, update: Partial<WebsiteResourceContent["links"][number]>) => {
    updateContent({
      links: content.links.map((link, i) => (i === index ? { ...link, ...update } : link)),
    });
  };
  const moveLink = (index: number, direction: -1 | 1) => {
    const links = [...content.links];
    const destination = index + direction;
    [links[destination], links[index]] = [links[index]!, links[destination]!];
    updateContent({ links });
  };
  const valid = () => {
    setSavedMessage("");
    setValidationError("");
    if (!form.current?.reportValidity()) return false;
    const invalidIndex = content.links.findIndex((link) => !resourceDestination(link.url, origin));
    if (invalidIndex === -1) return true;
    setValidationError(`Resource ${invalidIndex + 1} needs a site path or full HTTPS link.`);
    return false;
  };

  return (
    <>
      <form
        ref={form}
        onSubmit={(event) => {
          event.preventDefault();
          if (valid()) mutation.mutate("draft");
        }}
      >
        <fieldset disabled={mutation.isPending} className="min-w-0 space-y-4">
          <div className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="font-semibold">Website page</h2>
            <label className="block space-y-1 text-sm">
              <span>Page heading</span>
              <Input
                required
                maxLength={90}
                value={content.title}
                onChange={(e) => updateContent({ title: e.target.value })}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span>Introduction</span>
              <Textarea
                required
                maxLength={400}
                value={content.introduction}
                onChange={(e) => updateContent({ introduction: e.target.value })}
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Resource links</h2>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                updateContent({
                  links: [...content.links, { title: "", description: "", category: "", url: "" }],
                })
              }
            >
              <Plus aria-hidden="true" /> Add resource
            </Button>
          </div>
          <ol className="grid gap-3 lg:grid-cols-2">
            {content.links.map((link, index) => (
              <li key={link.id ?? index} className="space-y-3 rounded-xl border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="min-w-0 truncate text-sm font-semibold">
                    {link.title || "New resource"}
                  </h3>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move resource ${index + 1} up`}
                      disabled={index === 0}
                      onClick={() => moveLink(index, -1)}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move resource ${index + 1} down`}
                      disabled={index === content.links.length - 1}
                      onClick={() => moveLink(index, 1)}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove resource ${index + 1}`}
                      disabled={content.links.length === 1}
                      onClick={() =>
                        updateContent({ links: content.links.filter((_, i) => i !== index) })
                      }
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                <label className="block space-y-1 text-sm">
                  <span>Title</span>
                  <Input
                    required
                    maxLength={90}
                    value={link.title}
                    onChange={(e) => updateLink(index, { title: e.target.value })}
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span>Description</span>
                  <Textarea
                    required
                    maxLength={240}
                    value={link.description}
                    onChange={(e) => updateLink(index, { description: e.target.value })}
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span>Category (optional)</span>
                  <Input
                    maxLength={36}
                    value={link.category ?? ""}
                    onChange={(e) => updateLink(index, { category: e.target.value })}
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span>Link destination</span>
                  <Input
                    required
                    placeholder="/faq or https://example.com"
                    value={link.url}
                    onChange={(e) => updateLink(index, { url: e.target.value })}
                  />
                </label>
              </li>
            ))}
          </ol>
          {(validationError || mutation.isError) && (
            <p role="alert" className="text-sm text-destructive">
              {validationError || mutation.error?.message}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p role="status" className="mr-auto text-sm text-muted-foreground">
              {mutation.isPending
                ? "Saving resources…"
                : savedMessage || (working.status === "draft" ? "Draft" : "Published")}
            </p>
            <Button type="submit" variant="outline">
              Save draft
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (valid()) setConfirmPublish(true);
              }}
            >
              Publish
            </Button>
          </div>
        </fieldset>
      </form>
      <AlertDialog open={confirmPublish} onOpenChange={setConfirmPublish}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish website resources?</AlertDialogTitle>
            <AlertDialogDescription>
              These changes will appear on the public ZeroGrid Resources page after it refreshes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => mutation.mutate("published")}>
              Publish resources
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
