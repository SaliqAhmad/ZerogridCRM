import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  FileText,
  Globe2,
  GraduationCap,
  Link2,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Shield,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  getWebsiteResources,
  saveWebsiteResources,
  type PublishResourceTarget,
  type WebsiteResources,
} from "@/lib/website-resources.functions";
import {
  isResourceDestination,
  isWebsiteLink,
  resourceAudience,
  resourceAudienceLabels,
  resourceCategoryOptions,
  resourcePlacement,
  resourcePlacementLabels,
  websiteLinkKey,
  websiteResourceLinks,
  type ResourceLink,
} from "@/lib/resource-links";
import { userErrorMessage } from "@/lib/user-error";
import { countLabel } from "@/lib/count-label";

export const Route = createFileRoute("/_authenticated/resources")({
  component: function ResourcesRoute() {
    const { activeOrg } = useWorkspace();
    return <ResourcesPage key={activeOrg.org_id} orgId={activeOrg.org_id} />;
  },
});

const resourceKey = (orgId: string, manage: boolean) =>
  ["website-resources", orgId, manage] as const;
const emptyLink: ResourceLink = {
  title: "",
  description: "",
  placement: "regular",
  url: "",
  visibility: "internal",
  adminOnly: false,
};

function destination(resource: ResourceLink, origin: string) {
  if (!isResourceDestination(resource.url)) return null;
  if (resource.visibility === "internal") return resource.url;
  return origin ? new URL(resource.url, origin).href : null;
}

function matchesSearch(link: ResourceLink, search: string) {
  const category = link.placement === "quick-links" ? "" : (link.category ?? "");
  const value = `${link.title} ${link.description} ${category}`.toLowerCase();
  return search
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => value.includes(word));
}

function websiteContent(content: WebsiteResources["content"]) {
  return JSON.stringify({ ...content, links: websiteResourceLinks(content.links) });
}

function ResourcesPage({ orgId }: { orgId: string }) {
  const fetchResources = useServerFn(getWebsiteResources);
  const client = useQueryClient();
  const [manage, setManage] = useState(false);
  const [search, setSearch] = useState("");
  const resources = useQuery({
    queryKey: resourceKey(orgId, manage),
    queryFn: () => fetchResources({ data: { orgId, edit: manage } }),
    staleTime: manage ? 0 : 60_000,
    refetchOnWindowFocus: !manage,
    retry: false,
  });
  const document = resources.data;
  const goBack = () => setManage(false);

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-5 pb-20 sm:px-7 sm:py-7">
      {manage && document?.canManage ? (
        <ResourcesManager orgId={orgId} document={document} onBack={goBack} />
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4">
            <div>
              <h1 className="font-display text-3xl tracking-tight">Resources</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Find team guides, tools, and website links.
              </p>
            </div>
            {manage ? (
              <Button variant="outline" onClick={goBack}>
                <ArrowLeft aria-hidden="true" /> Back to resources
              </Button>
            ) : (
              document?.canManage && (
                <Button
                  variant="outline"
                  className="min-h-11 sm:min-h-9"
                  onClick={() => {
                    client.removeQueries({ queryKey: resourceKey(orgId, true), exact: true });
                    setManage(true);
                  }}
                >
                  <Pencil aria-hidden="true" /> Manage resources
                </Button>
              )
            )}
          </header>
          {document?.websiteError && !manage && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
              <p role="status" className="text-sm">
                {document.websiteError}
                {document.content.links.length > 0 && " CRM-only resources are available below."}
              </p>
              <Button
                variant="outline"
                disabled={resources.isFetching}
                onClick={() => void resources.refetch()}
              >
                Try again
              </Button>
            </div>
          )}
          {document && !manage && (
            <ResourceDirectory
              links={document.content.links}
              origin={document.origin}
              search={search}
              setSearch={setSearch}
            />
          )}
        </>
      )}
      {resources.isPending && (
        <SkeletonRegion message="Loading resources…">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 rounded-xl border bg-card p-4">
                <Skeleton className="size-9 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3 w-2/3 max-w-40" />
                  <Skeleton className="h-2.5 w-1/2 max-w-24" />
                </div>
              </div>
            ))}
          </div>
        </SkeletonRegion>
      )}
      {resources.isError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
          <p role="alert" className="text-sm">
            {userErrorMessage(resources.error, "We couldn’t load resources. Try again.")}
          </p>
          <Button variant="outline" onClick={() => void resources.refetch()}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}

function ResourceSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative w-full sm:max-w-sm">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="search"
        aria-label="Search resources"
        placeholder="Search resources"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 rounded-xl bg-card px-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Clear resource search"
          className="absolute right-0.5 top-0.5 size-10"
          onClick={() => onChange("")}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

function ResourceDirectory({
  links,
  origin,
  search,
  setSearch,
}: {
  links: DirectoryLink[];
  origin: string;
  search: string;
  setSearch: (value: string) => void;
}) {
  const visible = links.filter((link) => matchesSearch(link, search));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ResourceSearch value={search} onChange={setSearch} />
        <p role="status" className="text-sm text-muted-foreground">
          {visible.length} {countLabel(visible.length, "resource")}
        </p>
      </div>
      <ResourceGroup
        title="Quick Links"
        links={visible.filter((link) => link.placement === "quick-links")}
        origin={origin}
      />
      <ResourceGroup
        title="Featured"
        links={visible.filter((link) => link.placement === "featured")}
        origin={origin}
        highlight
      />
      <ResourceGroup
        title="Resources"
        links={visible.filter((link) => link.placement === "regular")}
        origin={origin}
      />
      {!visible.length && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5 text-sm">
          <p className="text-muted-foreground">
            {search.trim()
              ? "No resources match your search."
              : "No resources have been added yet."}
          </p>
          {search.trim() && (
            <Button variant="outline" className="min-h-11" onClick={() => setSearch("")}>
              Clear search
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function ResourceIcon({ resource }: { resource: ResourceLink }) {
  const isFeatured = resource.placement === "featured";
  const Icon = isFeatured
    ? Star
    : /\bmap\b/i.test(resource.title)
      ? MapPin
      : /training|handbook|onboarding|onboading/i.test(resource.title)
        ? GraduationCap
        : resource.visibility === "external"
          ? Globe2
          : /drive\.google|docs\.google|\.pdf|\.docx/i.test(resource.url)
            ? FileText
            : Link2;
  return (
    <span
      className={`grid size-9 shrink-0 place-items-center rounded-lg ${isFeatured ? "bg-primary/15 text-foreground" : "bg-muted text-muted-foreground"}`}
    >
      <Icon className="size-4" aria-hidden="true" />
    </span>
  );
}

type DirectoryLink = ResourceLink & { websitePending: boolean };

function UnpublishedChangesBadge() {
  return (
    <span className="inline-flex rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium">
      Unpublished changes
    </span>
  );
}

function ResourceGroup({
  title,
  links,
  origin,
  highlight = false,
}: {
  title: string;
  links: DirectoryLink[];
  origin: string;
  highlight?: boolean;
}) {
  if (!links.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul
        aria-label={title}
        className={
          highlight
            ? "grid gap-2.5 sm:grid-cols-2"
            : "grid overflow-hidden rounded-xl border bg-card sm:grid-cols-2 sm:[&>li:nth-child(odd)]:border-r [&>li]:border-b [&>li:last-child]:border-b-0"
        }
      >
        {links.map((link, index) => {
          const href = destination(link, origin);
          const content = (
            <>
              <ResourceIcon resource={link} />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block break-words text-sm font-semibold">{link.title}</span>
                {link.description && (
                  <span className="block break-words text-xs leading-relaxed text-muted-foreground">
                    {link.description}
                  </span>
                )}
                {!href && <span className="block text-xs text-muted-foreground">Link pending</span>}
                {link.websitePending && <UnpublishedChangesBadge />}
              </span>
              {link.adminOnly && (
                <Shield
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-label={resourceAudienceLabels.admins}
                />
              )}
              {href && (
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              )}
            </>
          );
          const className = `flex h-full min-h-14 items-center gap-3 ${highlight ? "rounded-xl border bg-card p-4" : "px-3 py-2.5"}`;
          return (
            <li key={link.id ?? index}>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className={`${className} hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring`}
                >
                  {content}
                </a>
              ) : (
                <div className={className}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type ManagedDocument = WebsiteResources & {
  privateRevision: string | null;
  publishedLinkKeys: string[] | null;
  hasWebsiteDraft: boolean;
  catalogReady: boolean;
};
type EditorAction =
  | { type: "resource"; index: number | null; link: ResourceLink }
  | { type: "delete"; index: number; resource: ResourceLink }
  | { type: "website"; title: string; introduction: string }
  | { type: "publish" };

function ResourcesManager({
  orgId,
  document,
  onBack,
}: {
  orgId: string;
  document: ManagedDocument;
  onBack: () => void;
}) {
  const [working, setWorking] = useState(document);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState<EditorAction | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [retryStatus, setRetryStatus] = useState<WebsiteResources["status"]>("draft");
  const [retryTarget, setRetryTarget] = useState<PublishResourceTarget>();
  const [invalidUrl, setInvalidUrl] = useState(false);
  const save = useServerFn(saveWebsiteResources);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({
      content,
      status,
      workspaceOnly,
      target,
    }: Pick<WebsiteResources, "content" | "status"> & {
      workspaceOnly: boolean;
      target: PublishResourceTarget | undefined;
    }) =>
      save({
        data: {
          orgId,
          content,
          status,
          workspaceOnly,
          target,
          revision: working.revision,
          privateRevision: working.privateRevision,
        },
      }),
    onSuccess: (saved, { status, workspaceOnly, target }) => {
      setWorking((previous) => ({
        ...saved,
        catalogReady: previous.catalogReady,
        hasWebsiteDraft:
          saved.websiteError || workspaceOnly ? previous.hasWebsiteDraft : saved.status === "draft",
        publishedLinkKeys:
          saved.publishedLinkKeys ??
          (saved.status === "published"
            ? saved.content.links.filter(isWebsiteLink).map(websiteLinkKey)
            : previous.publishedLinkKeys),
      }));
      setAction(null);
      setNotice(saved.websiteError ?? "");
      setRetryStatus(status);
      setRetryTarget(target);
      setMessage(
        saved.websiteError
          ? ""
          : workspaceOnly
            ? "Workspace resource changes saved."
            : target
              ? "Website resource updated."
              : saved.status === "published"
                ? "Website resources published."
                : "Website draft saved.",
      );
      void client.invalidateQueries({ queryKey: resourceKey(orgId, false) });
    },
  });
  const { content } = working;
  const pending = mutation.isPending;
  const error = mutation.isError
    ? userErrorMessage(mutation.error, "We couldn’t save your changes. Try again.")
    : "";

  const open = (next: EditorAction | null) => {
    if (pending) return;
    setInvalidUrl(false);
    mutation.reset();
    setAction(next);
  };
  const submit = (
    next: WebsiteResources["content"],
    status: WebsiteResources["status"] = "draft",
    target?: PublishResourceTarget,
  ) => {
    setNotice("");
    setMessage("");
    const workspaceOnly =
      status === "draft" && websiteContent(next) === websiteContent(working.content);
    mutation.mutate({
      content: next,
      workspaceOnly,
      status: workspaceOnly ? working.status : status,
      target,
    });
  };
  const saveLink = (index: number | null, link: ResourceLink) => {
    const url = link.url.trim();
    if (url && !isResourceDestination(url)) {
      setInvalidUrl(true);
      return;
    }
    const links = [...content.links];
    const previous = index === null ? undefined : links[index];
    const next = { ...link, title: link.title.trim(), url };
    const publishes = isWebsiteLink(next);
    if (publishes) next.id ??= crypto.randomUUID();
    links[index ?? links.length] = next;
    if (publishes || (previous && isWebsiteLink(previous))) {
      submit({ ...content, links }, "published", {
        previous:
          previous && isWebsiteLink(previous)
            ? { id: previous.id, title: previous.title, url: previous.url }
            : null,
        linkId: publishes ? next.id! : null,
      });
    } else {
      submit({ ...content, links });
    }
  };
  const affectsWebsite = (link: ResourceLink, index: number | null) =>
    isWebsiteLink({ ...link, url: link.url.trim() }) ||
    (index !== null && isWebsiteLink(content.links[index]!));
  const neighbor = (index: number, direction: -1 | 1) => {
    const link = content.links[index]!;
    for (let at = index + direction; at >= 0 && at < content.links.length; at += direction) {
      const candidate = content.links[at]!;
      if (
        link.placement === candidate.placement &&
        isWebsiteLink(link) === isWebsiteLink(candidate)
      )
        return at;
    }
    return -1;
  };
  const move = (index: number, to: number) => {
    if (to < 0) return;
    const links = [...content.links];
    [links[index], links[to]] = [links[to]!, links[index]!];
    submit({ ...content, links });
  };
  const visible = content.links
    .map((link, index) => ({ link, index }))
    .filter(({ link }) => matchesSearch(link, search));
  const confirm = action?.type === "publish" || action?.type === "delete" ? action : null;
  const publicCount = content.links.filter(isWebsiteLink).length;
  const publishedKeys = working.publishedLinkKeys && new Set(working.publishedLinkKeys);
  const editor = action?.type === "resource" || action?.type === "website" ? action : null;
  const publishesOnSave = editor?.type === "resource" && affectsWebsite(editor.link, editor.index);

  return (
    <>
      <header className="space-y-3 border-b pb-4">
        <Button variant="ghost" size="sm" className="-ml-2" disabled={pending} onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> Back to resources
        </Button>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl tracking-tight">Manage resources</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose who can see each resource. Website links are published when you save them.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                open({ type: "website", title: content.title, introduction: content.introduction })
              }
            >
              Website settings
            </Button>
            <Button
              disabled={pending || !document.catalogReady}
              onClick={() => open({ type: "resource", index: null, link: { ...emptyLink } })}
            >
              <Plus aria-hidden="true" /> Add resource
            </Button>
          </div>
        </div>
      </header>
      {working.hasWebsiteDraft && !notice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
          <div>
            <p className="text-sm font-semibold">Unpublished website changes</p>
            <p className="text-sm text-muted-foreground">
              Publish the full draft when all pending website changes are ready to go live.
            </p>
          </div>
          <Button variant="outline" disabled={pending} onClick={() => open({ type: "publish" })}>
            Publish all website changes
          </Button>
        </div>
      )}
      {!document.catalogReady && (
        <p role="status" className="rounded-lg border bg-muted p-3 text-sm">
          Ask a workspace admin to finish setting up internal resources before adding links.
        </p>
      )}
      {notice && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 p-3 text-sm">
          <p role="alert" className="flex-1">
            {notice}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              mutation.mutate({
                content,
                status: retryStatus,
                workspaceOnly: false,
                target: retryTarget,
              });
            }}
          >
            {retryStatus === "published" ? "Retry publishing" : "Retry website draft"}
          </Button>
        </div>
      )}
      {error && !action && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ResourceSearch value={search} onChange={setSearch} />
        <p role="status" className="text-sm text-muted-foreground">
          {pending
            ? "Saving…"
            : message || (working.status === "published" ? "Website published" : "")}
        </p>
      </div>
      {visible.length ? (
        <ul aria-label="Manage resource links" className="divide-y rounded-xl border bg-card">
          {visible.map(({ link, index }) => (
            <li key={link.id ?? index} className="flex min-w-0 items-center gap-3 px-3 py-2.5">
              <ResourceIcon resource={link} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="min-w-0 break-words text-sm font-semibold">{link.title}</p>
                  {working.status === "draft" &&
                    publishedKeys &&
                    isWebsiteLink(link) &&
                    !publishedKeys.has(websiteLinkKey(link)) && <UnpublishedChangesBadge />}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {resourcePlacementLabels[link.placement]} ·{" "}
                  {resourceAudienceLabels[resourceAudience(link)]}
                  {!link.url && " · Link pending"}
                </p>
              </div>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0"
                    disabled={pending}
                    aria-label={`Actions for ${link.title}`}
                  >
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => open({ type: "resource", index, link })}>
                    <Pencil aria-hidden="true" /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={neighbor(index, -1) < 0}
                    onSelect={() => move(index, neighbor(index, -1))}
                  >
                    <ArrowUp aria-hidden="true" /> Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={neighbor(index, 1) < 0}
                    onSelect={() => move(index, neighbor(index, 1))}
                  >
                    <ArrowDown aria-hidden="true" /> Move down
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive"
                    onSelect={() => open({ type: "delete", index, resource: link })}
                  >
                    <Trash2 aria-hidden="true" /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          {search.trim() ? "No resources match your search." : "No resources have been added yet."}
        </p>
      )}
      <Dialog
        open={Boolean(editor)}
        onOpenChange={(value) => {
          if (!value) open(null);
        }}
      >
        {editor && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {editor.type === "website"
                  ? "Website settings"
                  : editor.index === null
                    ? "Add resource"
                    : "Edit resource"}
              </DialogTitle>
              <DialogDescription>
                {editor.type === "website"
                  ? "Edit the heading and introduction on the public website."
                  : "Choose the link’s placement and who can see it."}
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (editor.type === "resource") saveLink(editor.index, editor.link);
                else
                  submit({
                    ...content,
                    title: editor.title.trim(),
                    introduction: editor.introduction.trim(),
                  });
              }}
            >
              <fieldset disabled={pending} className="min-w-0 space-y-3">
                {editor.type === "website" ? (
                  <>
                    <ResourceField label="Page heading">
                      <Input
                        required
                        maxLength={90}
                        value={editor.title}
                        onChange={(event) => setAction({ ...editor, title: event.target.value })}
                      />
                    </ResourceField>
                    <ResourceField label="Introduction">
                      <Textarea
                        required
                        maxLength={400}
                        value={editor.introduction}
                        onChange={(event) =>
                          setAction({ ...editor, introduction: event.target.value })
                        }
                      />
                    </ResourceField>
                  </>
                ) : (
                  <LinkFields
                    link={editor.link}
                    categories={resourceCategoryOptions(content.links)}
                    invalidUrl={invalidUrl}
                    onChange={(update) => {
                      setInvalidUrl(false);
                      setAction({ ...editor, link: { ...editor.link, ...update } });
                    }}
                  />
                )}
              </fieldset>
              {publishesOnSave &&
                !isWebsiteLink({ ...editor.link, url: editor.link.url.trim() }) && (
                  <p className="text-sm text-muted-foreground">
                    Saving will remove this link from the public website.
                  </p>
                )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => open(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={
                    pending ||
                    !(editor.type === "website"
                      ? editor.title.trim() && editor.introduction.trim()
                      : editor.link.title.trim())
                  }
                >
                  {pending && <LoadingSpinner />}{" "}
                  {editor.type === "website"
                    ? "Save website draft"
                    : publishesOnSave
                      ? "Save and publish"
                      : "Save resource"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
      <AlertDialog
        open={Boolean(confirm)}
        onOpenChange={(value) => {
          if (!value) open(null);
        }}
      >
        {confirm && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirm.type === "delete"
                  ? `Delete ${confirm.resource.title}?`
                  : "Publish all website changes?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirm.type === "delete"
                  ? isWebsiteLink(confirm.resource)
                    ? "This removes the link from the draft. Publish all website changes to remove it from the public list."
                    : "This removes the link from the CRM directory."
                  : publicCount
                    ? `This publishes every pending change. The website will show ${publicCount} ${countLabel(publicCount, "resource")}.`
                    : "This publishes every pending change and leaves the public Resources page with no links."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={pending}
                className={
                  confirm.type === "delete"
                    ? "bg-destructive text-white hover:bg-destructive/90"
                    : undefined
                }
                onClick={(event) => {
                  event.preventDefault();
                  if (confirm.type === "delete")
                    submit({
                      ...content,
                      links: content.links.filter((_, index) => index !== confirm.index),
                    });
                  else submit(content, "published");
                }}
              >
                {pending && <LoadingSpinner />}{" "}
                {confirm.type === "delete" ? "Delete resource" : "Publish all changes"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}

function ResourceField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{label}</span>
      {children}
    </label>
  );
}

function LinkFields({
  link,
  categories,
  invalidUrl,
  onChange,
}: {
  link: ResourceLink;
  categories: ReadonlyMap<string, string>;
  invalidUrl: boolean;
  onChange: (update: Partial<ResourceLink>) => void;
}) {
  return (
    <>
      <ResourceField label="Title">
        <Input
          required
          maxLength={90}
          value={link.title}
          onChange={(event) => onChange({ title: event.target.value })}
        />
      </ResourceField>
      <ResourceField label="URL (optional)">
        <Input
          placeholder="https://example.com or /resources"
          value={link.url}
          aria-invalid={invalidUrl}
          aria-describedby={invalidUrl ? "resource-url-error" : undefined}
          onChange={(event) => onChange({ url: event.target.value })}
        />
      </ResourceField>
      {invalidUrl && (
        <p id="resource-url-error" role="alert" className="text-sm text-destructive">
          Enter a full HTTPS link or a site path such as /resources.
        </p>
      )}
      <ResourceField label="Notes (optional)">
        <Textarea
          maxLength={240}
          rows={2}
          value={link.description}
          onChange={(event) => onChange({ description: event.target.value })}
        />
      </ResourceField>
      <div className={link.placement === "quick-links" ? undefined : "grid gap-3 sm:grid-cols-2"}>
        <ResourceField label="Placement">
          <select
            className="field min-h-11 w-full"
            value={link.placement}
            onChange={(event) =>
              onChange({ placement: resourcePlacement.parse(event.target.value) })
            }
          >
            {resourcePlacement.options.map((placement) => (
              <option key={placement} value={placement}>
                {resourcePlacementLabels[placement]}
              </option>
            ))}
          </select>
        </ResourceField>
        {link.placement !== "quick-links" && (
          <ResourceField label="Category">
            <select
              className="field min-h-11 w-full"
              value={link.category?.trim().toLowerCase() || "general"}
              onChange={(event) =>
                onChange({ category: categories.get(event.target.value) ?? null })
              }
            >
              {[...categories].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </ResourceField>
        )}
      </div>
      <ResourceField label="Who can see this?">
        <select
          className="field min-h-11 w-full"
          value={resourceAudience(link)}
          aria-describedby={
            resourceAudience(link) === "public" ? "resource-public-audience" : undefined
          }
          onChange={(event) => {
            const audience = event.target.value;
            onChange({
              visibility: audience === "public" ? "external" : "internal",
              adminOnly: audience === "admins",
            });
          }}
        >
          {Object.entries(resourceAudienceLabels).map(([audience, label]) => (
            <option key={audience} value={audience}>
              {label}
            </option>
          ))}
        </select>
      </ResourceField>
      {resourceAudience(link) === "public" && (
        <p id="resource-public-audience" className="text-sm text-muted-foreground">
          After publishing, anyone can see this on the website and all CRM members can see it here.
        </p>
      )}
      {resourceAudience(link) === "public" && !link.url.trim() && (
        <p className="text-sm text-muted-foreground">
          Add a URL when you’re ready to publish this resource to the website.
        </p>
      )}
    </>
  );
}
