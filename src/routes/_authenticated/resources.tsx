import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  FolderOpen,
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
  Zap,
} from "lucide-react";
import { useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  const category = link.placement === "quick-links" ? "" : (link.category ?? "General");
  const value =
    `${link.title} ${link.description} ${category} ${directoryPlacementLabels[link.placement]}`.toLowerCase();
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
  const [section, setSection] = useState<DirectorySection>("browse");
  const pageTop = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const resources = useQuery({
    queryKey: resourceKey(orgId, manage),
    queryFn: () => fetchResources({ data: { orgId, edit: manage } }),
    staleTime: manage ? 0 : 60_000,
    refetchOnWindowFocus: !manage,
    retry: false,
  });
  const document = resources.data;
  const changeMode = (next: boolean) => {
    setManage(next);
    pageTop.current?.scrollIntoView({ block: "start" });
    pageTop.current?.focus({ preventScroll: true });
  };
  const goBack = () => changeMode(false);

  return (
    <div
      ref={pageTop}
      tabIndex={-1}
      className="mx-auto max-w-6xl space-y-4 px-3 pb-20 pt-4 outline-none sm:space-y-5 sm:px-7 sm:pb-10 sm:pt-7"
    >
      {manage && document?.canManage ? (
        <ResourcesManager orgId={orgId} document={document} onBack={goBack} />
      ) : (
        <>
          <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:gap-x-4">
            <div className="contents">
              <h1 className="font-display text-2xl tracking-tight sm:text-3xl">
                {manage ? "Manage resources" : "Resources"}
              </h1>
              <p className="col-span-full row-start-2 text-sm text-muted-foreground">
                {manage
                  ? "Manage team links and public website content."
                  : "Team shortcuts, guides, and reference material."}
              </p>
            </div>
            {manage ? (
              <Button
                variant="outline"
                className="col-start-2 row-start-1 min-h-11"
                onClick={goBack}
              >
                <ArrowLeft aria-hidden="true" /> Back to resources
              </Button>
            ) : (
              document?.canManage && (
                <Button
                  variant="outline"
                  className="col-start-2 row-start-1 min-h-11 max-sm:px-2.5 sm:min-h-10"
                  aria-label="Manage resources"
                  onClick={() => {
                    client.removeQueries({ queryKey: resourceKey(orgId, true), exact: true });
                    changeMode(true);
                  }}
                >
                  <Pencil aria-hidden="true" /> <span className="sm:hidden">Manage</span>
                  <span className="hidden sm:inline">Manage resources</span>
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
              section={section}
              setSection={setSection}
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
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative w-full min-w-0 flex-1 sm:max-w-sm">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        ref={input}
        type="search"
        aria-label="Search resources"
        placeholder="Search all resources"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 rounded-lg bg-card pl-9 pr-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Clear resource search"
          className="absolute right-0 top-0 size-11"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

const directorySections = [
  { value: "browse", label: "Browse", icon: BookOpen },
  { value: "shortcuts", label: "Quick links", icon: Zap },
  { value: "library", label: "Library", icon: FolderOpen },
] as const;
type DirectorySection = (typeof directorySections)[number]["value"];

function ResourceTabs({ children, label }: { children: ReactNode; label: string }) {
  return (
    <TabsList
      aria-label={label}
      className="grid h-auto w-full grid-flow-col auto-cols-fr gap-1 bg-muted/75 p-1 sm:w-fit sm:auto-cols-auto md:h-auto"
    >
      {children}
    </TabsList>
  );
}

const resourceTabClass =
  "min-h-11 gap-1 whitespace-nowrap px-1.5 text-xs sm:min-h-10 sm:gap-1.5 sm:px-4 sm:text-sm";

function ResourceDirectory({
  links,
  origin,
  search,
  setSearch,
  section,
  setSection,
}: {
  links: DirectoryLink[];
  origin: string;
  search: string;
  setSearch: (value: string) => void;
  section: DirectorySection;
  setSection: (value: DirectorySection) => void;
}) {
  const [category, setCategory] = useState("");
  const tabList = useRef<HTMLDivElement>(null);
  const searching = Boolean(search.trim());
  const featured = links.filter((link) => link.placement === "featured");
  const quick = links.filter((link) => link.placement === "quick-links");
  const library = links.filter((link) => link.placement === "regular");
  // Prefer working shortcuts in the preview; the full list is kept in its saved order.
  const readyQuick = quick.filter((link) => destination(link, origin));
  const previewQuick = (readyQuick.length ? readyQuick : quick).slice(0, 4);
  const results = searching ? links.filter((link) => matchesSearch(link, search)) : [];
  const grouped = new Map<string, { label: string; items: DirectoryLink[] }>();
  for (const link of [...featured, ...library]) {
    const label = link.category?.trim() || "General";
    const key = label.toLowerCase();
    const group = grouped.get(key);
    if (group) group.items.push(link);
    else grouped.set(key, { label, items: [link] });
  }
  const categories = [...grouped.entries()].sort(([, a], [, b]) => a.label.localeCompare(b.label));
  const selectedCategory = grouped.has(category) ? category : "";
  const showSection = (value: DirectorySection) => {
    if (value === "library") setCategory("");
    setSection(value);
    tabList.current
      ?.querySelector<HTMLButtonElement>(`[data-resource-section="${value}"]`)
      ?.focus();
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:p-4">
        <ResourceSearch value={search} onChange={setSearch} />
        <p
          role="status"
          className="px-1 text-xs tabular-nums text-muted-foreground sm:shrink-0 sm:px-0 sm:text-sm"
        >
          {searching
            ? `${results.length} ${countLabel(results.length, "result")} across all resources`
            : `${links.length} ${countLabel(links.length, "resource")} in this directory`}
        </p>
      </div>
      {searching ? (
        results.length ? (
          <ResourceGroup title="Search results" links={results} origin={origin} showPlacement />
        ) : (
          <ResourceEmpty
            title="No matching resources"
            detail="Try a title, topic, or town name."
            action={
              <Button variant="outline" className="min-h-11" onClick={() => setSearch("")}>
                Clear search
              </Button>
            }
          />
        )
      ) : (
        <Tabs value={section} onValueChange={(value) => setSection(value as DirectorySection)}>
          <div ref={tabList}>
            <ResourceTabs label="Browse resources">
              {directorySections.map(({ value, label, icon: Icon }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  data-resource-section={value}
                  className={resourceTabClass}
                >
                  <Icon className="size-4 shrink-0 max-[359px]:hidden" aria-hidden="true" />
                  {label}
                </TabsTrigger>
              ))}
            </ResourceTabs>
          </div>
          <TabsContent value="browse" className="mt-4 space-y-5 sm:mt-5 sm:space-y-6">
            {!links.length ? (
              <ResourceEmpty
                title="No resources yet"
                detail="Team links and guides will appear here once they’re added."
              />
            ) : (
              <>
                <ResourceGroup
                  title="Featured"
                  detail="Highlighted by your team"
                  links={featured.slice(0, 4)}
                  origin={origin}
                  highlight
                  action={
                    featured.length > 4 ? (
                      <ResourceSectionLink onClick={() => showSection("library")}>
                        View library
                      </ResourceSectionLink>
                    ) : undefined
                  }
                />
                <ResourceGroup
                  title="Quick links"
                  detail="Frequently used maps and tools."
                  links={previewQuick}
                  origin={origin}
                  action={
                    quick.length > previewQuick.length ? (
                      <ResourceSectionLink onClick={() => showSection("shortcuts")}>
                        View all {quick.length}
                      </ResourceSectionLink>
                    ) : undefined
                  }
                />
                <ResourceGroup
                  title="Resource library"
                  detail="Guides, tools, forms, and reference material."
                  links={library.slice(0, 4)}
                  origin={origin}
                  action={
                    library.length > 4 ? (
                      <ResourceSectionLink onClick={() => showSection("library")}>
                        View library
                      </ResourceSectionLink>
                    ) : undefined
                  }
                />
              </>
            )}
          </TabsContent>
          <TabsContent value="shortcuts" className="mt-4 sm:mt-5">
            {quick.length ? (
              <ResourceGroup title="Quick links" links={quick} origin={origin} />
            ) : (
              <ResourceEmpty
                title="No quick links yet"
                detail="Find guides and reference material in the library."
                action={
                  <ResourceSectionLink onClick={() => showSection("library")}>
                    View library
                  </ResourceSectionLink>
                }
              />
            )}
          </TabsContent>
          <TabsContent value="library" className="mt-4 space-y-5 sm:mt-5">
            {categories.length ? (
              <>
                {categories.length > 1 && (
                  <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    Category
                    <select
                      className="field min-h-11 w-full sm:w-48"
                      aria-label="Category"
                      value={selectedCategory}
                      onChange={(event) => setCategory(event.target.value)}
                    >
                      <option value="">All categories</option>
                      {categories.map(([key, { label }]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {categories
                  .filter(([key]) => selectedCategory === "" || selectedCategory === key)
                  .map(([key, { label, items }]) => (
                    <ResourceGroup key={key} title={label} links={items} origin={origin} />
                  ))}
              </>
            ) : (
              <ResourceEmpty
                title="The library is empty"
                detail="Guides and reference material will appear here once they’re added."
              />
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function ResourceEmpty({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-card p-4 sm:p-5">
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>
      </div>
      {action}
    </div>
  );
}

function ResourceSectionLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="min-h-11 shrink-0 gap-1 px-2 sm:min-h-9"
      onClick={onClick}
    >
      {children} <ChevronRight className="size-4" aria-hidden="true" />
    </Button>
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

const directoryPlacementLabels: Record<ResourceLink["placement"], string> = {
  regular: "Library",
  featured: "Featured",
  "quick-links": "Quick links",
};

const shortAudienceLabels: Record<ReturnType<typeof resourceAudience>, string> = {
  admins: "Admins only",
  members: "CRM members",
  public: "CRM + website",
};

function ResourceGroup({
  title,
  detail,
  action,
  links,
  origin,
  highlight = false,
  showPlacement = false,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  links: DirectoryLink[];
  origin: string;
  highlight?: boolean;
  showPlacement?: boolean;
}) {
  if (!links.length) return null;
  return (
    <section className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1.5">
        <div className="min-w-0">
          <h2 className="break-words text-base font-semibold tracking-tight sm:text-lg">{title}</h2>
          {detail && (
            <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">{detail}</p>
          )}
        </div>
        {action}
      </div>
      <ul
        aria-label={title}
        className="grid divide-y overflow-hidden rounded-xl border bg-card lg:grid-cols-2 lg:divide-y-0 lg:[&>li:nth-child(odd):not(:last-child)]:border-r lg:[&>li:nth-child(n+3)]:border-t lg:[&>li:nth-child(odd):last-child]:col-span-2"
      >
        {links.map((link, index) => {
          const href = destination(link, origin);
          const content = (
            <>
              <ResourceIcon resource={link} />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block break-words text-sm font-semibold leading-snug">
                  {link.title}
                </span>
                {link.description && (
                  <span className="block break-words text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {link.description}
                  </span>
                )}
                {(showPlacement || !href || link.adminOnly || link.websitePending) && (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    {showPlacement && <span>{directoryPlacementLabels[link.placement]}</span>}
                    {!href && <span>{link.url ? "Link unavailable" : "No link yet"}</span>}
                    {link.adminOnly && (
                      <span className="inline-flex items-center gap-1">
                        <Shield className="size-3" aria-hidden="true" /> Admins only
                      </span>
                    )}
                    {link.websitePending && <UnpublishedChangesBadge />}
                  </span>
                )}
              </span>
              {href && (
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              )}
            </>
          );
          const className = `flex h-full min-h-14 items-center gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-4 ${highlight ? "bg-primary/5" : ""}`;
          return (
            <li key={link.id ?? index} className="min-w-0">
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className={`${className} transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring`}
                >
                  {content}
                  <span className="sr-only"> (opens in a new tab)</span>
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
  const [section, setSection] = useState<"links" | "website">("links");
  const [placementFilter, setPlacementFilter] = useState("");
  const [audienceFilter, setAudienceFilter] = useState("");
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
    .filter(
      ({ link }) =>
        (!placementFilter || link.placement === placementFilter) &&
        (!audienceFilter || resourceAudience(link) === audienceFilter) &&
        matchesSearch(link, search),
    );
  const hasFilters = Boolean(search.trim() || placementFilter || audienceFilter);
  const resetFilters = () => {
    setSearch("");
    setPlacementFilter("");
    setAudienceFilter("");
  };
  const confirm = action?.type === "publish" || action?.type === "delete" ? action : null;
  const publicCount = content.links.filter(isWebsiteLink).length;
  const publishedKeys = working.publishedLinkKeys && new Set(working.publishedLinkKeys);
  const editor = action?.type === "resource" || action?.type === "website" ? action : null;
  const publishesOnSave = editor?.type === "resource" && affectsWebsite(editor.link, editor.index);

  return (
    <>
      <header className="space-y-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 min-h-11 px-2 sm:min-h-9"
          disabled={pending}
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" /> Back to resources
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <h1 className="font-display text-2xl tracking-tight sm:text-3xl">Manage resources</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Add and organize links, or edit the public Resources page.
            </p>
          </div>
          <Button
            className="min-h-11 sm:min-h-10"
            disabled={pending || !document.catalogReady}
            onClick={() => open({ type: "resource", index: null, link: { ...emptyLink } })}
          >
            <Plus aria-hidden="true" /> Add resource
          </Button>
        </div>
      </header>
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
      {(pending || message) && (
        <p
          role="status"
          className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground"
        >
          {pending ? "Saving changes…" : message}
        </p>
      )}
      <Tabs value={section} onValueChange={(value) => setSection(value as "links" | "website")}>
        <ResourceTabs label="Manage resources">
          <TabsTrigger value="links" className={resourceTabClass}>
            <Link2 className="size-4" aria-hidden="true" /> Resource links
          </TabsTrigger>
          <TabsTrigger value="website" className={resourceTabClass}>
            <Globe2 className="size-4" aria-hidden="true" /> Public website
            {working.hasWebsiteDraft && (
              <span className="size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400">
                <span className="sr-only">Unpublished changes</span>
              </span>
            )}
          </TabsTrigger>
        </ResourceTabs>
        <TabsContent value="links" className="mt-4 space-y-3 sm:mt-5">
          <div className="space-y-3 rounded-xl border bg-card p-3 sm:p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
              <ResourceSearch value={search} onChange={setSearch} />
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 lg:flex lg:justify-end">
                <label className="min-w-0 space-y-1 text-xs font-medium">
                  <span>Section</span>
                  <select
                    className="field min-h-11 w-full lg:w-40"
                    aria-label="Section"
                    value={placementFilter}
                    onChange={(event) => setPlacementFilter(event.target.value)}
                  >
                    <option value="">All sections</option>
                    {resourcePlacement.options.map((placement) => (
                      <option key={placement} value={placement}>
                        {directoryPlacementLabels[placement]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 space-y-1 text-xs font-medium">
                  <span>Audience</span>
                  <select
                    className="field min-h-11 w-full lg:w-44"
                    aria-label="Audience"
                    value={audienceFilter}
                    onChange={(event) => setAudienceFilter(event.target.value)}
                  >
                    <option value="">All audiences</option>
                    {Object.entries(shortAudienceLabels).map(([audience, label]) => (
                      <option key={audience} value={audience}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <p role="status" className="text-xs text-muted-foreground">
              {visible.length} {countLabel(visible.length, "resource")}
              {hasFilters && ` of ${content.links.length}`}
            </p>
          </div>
          {visible.length ? (
            <ul aria-label="Manage resource links" className="divide-y rounded-xl border bg-card">
              {visible.map(({ link, index }) => (
                <li key={link.id ?? index} className="flex min-w-0 items-center px-2 sm:px-3">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => open({ type: "resource", index, link })}
                    aria-label={`Edit ${link.title}`}
                    className="flex min-h-16 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60 sm:gap-3 sm:px-2"
                  >
                    <ResourceIcon resource={link} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold leading-snug">
                        {link.title}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span>{directoryPlacementLabels[link.placement]}</span>
                        <span className="border-l pl-2">
                          {shortAudienceLabels[resourceAudience(link)]}
                        </span>
                        {!link.url && <span className="border-l pl-2">No link yet</span>}
                        {working.status === "draft" &&
                          publishedKeys &&
                          isWebsiteLink(link) &&
                          !publishedKeys.has(websiteLinkKey(link)) && <UnpublishedChangesBadge />}
                      </span>
                    </span>
                    <Pencil className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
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
            <ResourceEmpty
              title={hasFilters ? "No matching resources" : "No resources yet"}
              detail={
                hasFilters
                  ? "Clear the filters to see all resources."
                  : "Add a link to make it available to your team or the public."
              }
              action={
                hasFilters ? (
                  <Button variant="outline" className="min-h-11" onClick={resetFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          )}
        </TabsContent>
        <TabsContent value="website" className="mt-4 space-y-3 sm:mt-5">
          <section
            aria-labelledby="resource-website-heading"
            className="rounded-xl border bg-card p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 basis-48">
                <h2 id="resource-website-heading" className="text-base font-semibold">
                  Public Resources page
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Edit what visitors see above the public links.
                </p>
              </div>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={pending}
                onClick={() =>
                  open({
                    type: "website",
                    title: content.title,
                    introduction: content.introduction,
                  })
                }
              >
                <Pencil aria-hidden="true" /> Edit heading and intro
              </Button>
            </div>
            <div className="mt-4 space-y-1 border-t pt-4">
              <p className="break-words text-sm font-semibold">{content.title}</p>
              <p className="break-words text-sm leading-relaxed text-muted-foreground">
                {content.introduction}
              </p>
            </div>
          </section>
          {working.hasWebsiteDraft && (
            <section
              aria-labelledby="resource-website-draft"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 sm:p-5"
            >
              <div>
                <h2 id="resource-website-draft" className="text-sm font-semibold">
                  Unpublished website changes
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Publish the full draft to make all pending changes live.
                </p>
              </div>
              <Button
                className="min-h-11"
                disabled={pending || Boolean(notice)}
                onClick={() => open({ type: "publish" })}
              >
                Publish all website changes
              </Button>
            </section>
          )}
        </TabsContent>
      </Tabs>
      <Dialog
        open={Boolean(editor)}
        onOpenChange={(value) => {
          if (!value) open(null);
        }}
      >
        {editor && (
          <DialogContent className="sm:max-w-xl">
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
                  : "Add the link details, then choose where it appears and who can see it."}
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
              <fieldset disabled={pending} className="min-w-0 space-y-3 [&_input]:min-h-11">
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
      <ResourceField label="Link URL (optional)">
        <Input
          placeholder="https://example.com or /resources"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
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
      <ResourceField label="Description (optional)">
        <Textarea
          maxLength={240}
          rows={2}
          value={link.description}
          onChange={(event) => onChange({ description: event.target.value })}
        />
      </ResourceField>
      <div className={link.placement === "quick-links" ? undefined : "grid gap-3 sm:grid-cols-2"}>
        <ResourceField label="Show in">
          <select
            className="field min-h-11 w-full"
            aria-label="Show in"
            value={link.placement}
            onChange={(event) =>
              onChange({ placement: resourcePlacement.parse(event.target.value) })
            }
          >
            {resourcePlacement.options.map((placement) => (
              <option key={placement} value={placement}>
                {directoryPlacementLabels[placement]}
              </option>
            ))}
          </select>
        </ResourceField>
        {link.placement !== "quick-links" && (
          <ResourceField label="Category">
            <select
              className="field min-h-11 w-full"
              aria-label="Category"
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
          aria-label="Who can see this?"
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
          A public link with a URL goes live when you select Save and publish.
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
