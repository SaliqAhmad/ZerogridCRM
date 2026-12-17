import { userErrorMessage } from "@/lib/user-error";
import { BulkActions } from "@/components/app/bulk-actions";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";

import { createApiKey, listApiKeys, revokeApiKey } from "@/lib/api-keys.functions";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import { formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/api-keys")({
  head: () => ({
    meta: [
      { title: "API keys — ZeroGrid CRM" },
      { name: "description", content: "Create and revoke keys for the ZeroGrid lead capture API." },
      { property: "og:title", content: "API keys — ZeroGrid CRM" },
      { property: "og:description", content: "Manage lead capture API keys." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ApiKeysPage,
});

function ApiKeysPage() {
  const { activeOrg, hasPermission, session } = useWorkspace();
  if (!hasPermission("api_keys.manage"))
    return (
      <EmptyState
        title="Developer access required"
        description="Workspace developers manage lead capture API keys."
      />
    );
  return <ApiKeyManager key={activeOrg.org_id + session.userId} orgId={activeOrg.org_id} />;
}

function ApiKeyManager({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();

  const fetchKeys = useServerFn(listApiKeys);
  const revoke = useServerFn(revokeApiKey);
  const create = useServerFn(createApiKey);

  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "error" | null>(null);

  const {
    data = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["api-keys", orgId],
    queryFn: () => fetchKeys({ data: { orgId } }),
    staleTime: 60_000,
  });

  const createMutation = useMutation({
    mutationFn: () => create({ data: { orgId, key: { name: name.trim() } } }),
    onSuccess: (result) => {
      setIssuedKey(result.key);
      setCopyStatus(null);
      setName("");
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ["api-keys", orgId] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (keyId: string) => revoke({ data: { orgId, keyId } }),
    onSuccess: () => {
      toast.success("Key revoked");
      queryClient.invalidateQueries({ queryKey: ["api-keys", orgId] });
    },
    onError: () => toast.error("Could not revoke the key"),
  });

  return (
    <>
      <PageHeader
        title="API keys"
        description="Authenticate requests to the ZeroGrid lead capture API."
        action={
          <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
              if (createMutation.isPending) return;
              if (nextOpen) createMutation.reset();
              setOpen(nextOpen);
            }}
          >
            <DialogTrigger asChild>
              <Button className="min-h-11 sm:min-h-9">Create key</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Create API key</DialogTitle>
                <DialogDescription>
                  The full key is shown once — store it somewhere safe.
                </DialogDescription>
              </DialogHeader>
              <form
                className="space-y-4"
                aria-busy={createMutation.isPending}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (name.trim() && !createMutation.isPending) createMutation.mutate();
                }}
              >
                <div className="space-y-2">
                  <Label htmlFor="key-name">Key name</Label>
                  <Input
                    id="key-name"
                    placeholder="Website contact form"
                    value={name}
                    disabled={createMutation.isPending}
                    onChange={(event) => {
                      createMutation.reset();
                      setName(event.target.value);
                    }}
                  />
                </div>
                {createMutation.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    {userErrorMessage(
                      createMutation.error,
                      "Could not create the API key. Try again.",
                    )}
                  </p>
                )}
                <DialogFooter>
                  <Button
                    type="submit"
                    className="min-h-11"
                    disabled={!name.trim() || createMutation.isPending}
                  >
                    {createMutation.isPending
                      ? "Creating…"
                      : createMutation.isError
                        ? "Try again"
                        : "Create key"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      <div className="space-y-4 px-3 py-4 sm:px-4 md:space-y-6 md:p-8">
        {issuedKey ? (
          <Card className="border-primary/40 bg-primary/5">
            <CardHeader>
              <CardTitle className="text-base">Copy your new key now</CardTitle>
              <CardDescription>This is the only time it will be shown.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <code className="max-w-full break-all rounded-md bg-card px-3 py-2 font-mono text-sm">
                {issuedKey}
              </code>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(issuedKey);
                    setCopyStatus("copied");
                  } catch {
                    setCopyStatus("error");
                  }
                }}
              >
                Copy
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="min-h-11"
                onClick={() => setIssuedKey(null)}
              >
                Dismiss
              </Button>
              {copyStatus === "copied" && (
                <p role="status" className="w-full text-sm text-success">
                  Key copied
                </p>
              )}
              {copyStatus === "error" && (
                <p role="alert" className="w-full text-sm text-destructive">
                  Could not copy the key. Select and copy it manually.
                </p>
              )}
            </CardContent>
          </Card>
        ) : null}

        <details className="group rounded-xl border bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            Lead capture setup
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <div className="space-y-4 border-t p-3 text-sm sm:p-4">
            <p className="text-muted-foreground">
              Send leads from your own server or form tool. Never put the key in website code
              visitors can see.
            </p>
            <pre className="overflow-x-auto rounded-md bg-muted p-4 text-xs">
              {`POST ${typeof window !== "undefined" ? window.location.origin : ""}/api/public/v1/leads
x-api-key: zerogrid_live_...
x-idempotency-key: form-submission-8f3a2c   (optional, 8–128 chars)
Content-Type: application/json

{
  "name": "Jane Homeowner",
  "email": "jane@example.com",
  "phone": "555-0134",
  "address": "12 Main St",
  "service_type": "hvac",
  "estimated_value": 24000,
  "source": "Google Ads"
}`}
            </pre>
            <ul className="space-y-1 text-muted-foreground">
              <li>
                <span className="font-medium text-foreground">201</span> — website inquiry created:{" "}
                {`{ "id", "created_at", "duplicate": false }`}
              </li>
              <li>
                <span className="font-medium text-foreground">200</span> — same email or phone
                already exists: {`{ "id", "duplicate": true }`}, noted on that lead's timeline
              </li>
              <li>
                <span className="font-medium text-foreground">400</span> —{" "}
                {`{ "error": { "code", "message", "fields" } }`} for invalid JSON or fields
              </li>
              <li>
                <span className="font-medium text-foreground">401</span> — missing, invalid or
                revoked key · <span className="font-medium text-foreground">429</span> — over 60
                requests/minute
              </li>
              <li>
                Name plus email or phone is required. New submissions appear under Pre-Leads →
                Households as Website Inquiry. An optional source such as “Google Ads” is recorded
                in the activity timeline.
              </li>
            </ul>
          </div>
        </details>

        <BulkActions
          orgId={orgId}
          targets={selected
            .filter((id) => data.some((k) => k.id === id && k.revoked_at))
            .map((id) => ({ kind: "key", id }))}
          actions={["delete"]}
          onDone={() => setSelected([])}
        />
        {data.some((k) => k.revoked_at) && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:min-h-8">
            <input
              type="checkbox"
              checked={data
                .filter((k) => k.revoked_at)
                .slice(0, 100)
                .every((k) => selected.includes(k.id))}
              onChange={(e) =>
                setSelected(
                  e.target.checked
                    ? data
                        .filter((k) => k.revoked_at)
                        .map((k) => k.id)
                        .slice(0, 100)
                    : [],
                )
              }
            />
            Select revoked keys (up to 100)
          </label>
        )}
        {isError ? (
          <EmptyState
            title="Could not load API keys"
            description={userErrorMessage(error, "We couldn’t load the API keys. Try again.")}
            action={
              <Button variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : isLoading ? (
          <ListSkeleton message="Loading API keys..." />
        ) : data.length === 0 ? (
          <EmptyState
            title="No API keys"
            description="Create a key to start capturing leads from your site."
          />
        ) : (
          <div className="sm:overflow-hidden sm:rounded-lg sm:border sm:border-border sm:bg-card">
            <Table mobileLayout="cards" className="mobile-record-stack" aria-label="API keys">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Prefix</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((key) => (
                  <TableRow key={key.id}>
                    <TableCell className="mobile-record-title font-medium">
                      <div className="flex items-center gap-2">
                        {key.revoked_at && (
                          <label className="inline-flex size-11 shrink-0 items-center justify-center sm:size-8">
                            <input
                              type="checkbox"
                              aria-label={`Select revoked key ${key.name}`}
                              checked={selected.includes(key.id)}
                              onChange={(event) => {
                                const checked = event.target.checked;
                                setSelected((ids) =>
                                  checked
                                    ? [...ids, key.id].slice(0, 100)
                                    : ids.filter((id) => id !== key.id),
                                );
                              }}
                            />
                          </label>
                        )}
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="min-w-0 break-words font-semibold">{key.name}</span>
                          {key.revoked_at && (
                            <Badge variant="outline" className="text-destructive">
                              Revoked
                            </Badge>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="mobile-record-subtitle font-mono text-xs text-muted-foreground">
                      {key.key_prefix}…
                    </TableCell>
                    <TableCell className="mobile-record-fact text-muted-foreground">
                      {key.last_used_at ? formatDate(key.last_used_at) : "Never"}
                    </TableCell>
                    <TableCell className="mobile-record-fact text-muted-foreground">
                      {formatDate(key.created_at)}
                    </TableCell>
                    <TableCell className="mobile-record-actions text-right">
                      {key.revoked_at ? (
                        <BulkActions
                          compact
                          orgId={orgId}
                          targets={[{ kind: "key", id: key.id }]}
                          actions={["delete"]}
                          onDone={() => setSelected([])}
                        />
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-fit"
                          onClick={() => revokeMutation.mutate(key.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </>
  );
}
