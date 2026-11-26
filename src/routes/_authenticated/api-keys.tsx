import { userErrorMessage } from "@/lib/user-error";
import { ContextualHelp } from "@/components/app/contextual-help";
import { BulkActions } from "@/components/app/bulk-actions";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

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
      setName("");
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ["api-keys", orgId] });
    },
    onError: () => toast.error("Could not create the API key"),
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
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>Create key</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Create API key</DialogTitle>
                <DialogDescription>
                  The full key is shown once — store it somewhere safe.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="key-name">Key name</Label>
                <Input
                  id="key-name"
                  placeholder="Website contact form"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <DialogFooter>
                <Button
                  onClick={() => createMutation.mutate()}
                  disabled={!name.trim() || createMutation.isPending}
                >
                  Create key
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />

      <div className="space-y-6 p-4 md:p-8">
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
                onClick={() => {
                  void navigator.clipboard.writeText(issuedKey);
                  toast.success("Copied to clipboard");
                }}
              >
                Copy
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setIssuedKey(null)}>
                Dismiss
              </Button>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-1">
              <CardTitle className="text-base">Lead capture endpoint</CardTitle>
              <ContextualHelp
                label="Lead capture endpoint"
                description="This is the address your website's form service sends submissions to. A new submission appears under Pre-Leads → Incoming inquiries."
              />
            </div>
            <CardDescription>
              Send leads from your own server or form tool. Never put the key in website code
              visitors can see.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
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
                Incoming inquiries as Website Inquiry. An optional source such as “Google Ads” is
                recorded in the activity timeline.
              </li>
            </ul>
          </CardContent>
        </Card>

        <BulkActions
          orgId={orgId}
          targets={selected
            .filter((id) => data.some((k) => k.id === id && k.revoked_at))
            .map((id) => ({ kind: "key", id }))}
          actions={["delete"]}
          onDone={() => setSelected([])}
        />
        {data.some((k) => k.revoked_at) && (
          <label className="flex items-center gap-2 text-sm">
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
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <Table mobileLayout="cards">
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <span className="sr-only">Selection</span>
                  </TableHead>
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
                    <TableCell>
                      {key.revoked_at && (
                        <input
                          type="checkbox"
                          aria-label={`Select revoked key ${key.name}`}
                          checked={selected.includes(key.id)}
                          onChange={(e) =>
                            setSelected((ids) =>
                              e.target.checked
                                ? [...ids, key.id].slice(0, 100)
                                : ids.filter((id) => id !== key.id),
                            )
                          }
                        />
                      )}
                    </TableCell>
                    <TableCell className="font-medium">
                      {key.name}
                      {key.revoked_at ? (
                        <Badge variant="outline" className="ml-2 text-destructive">
                          Revoked
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{key.key_prefix}…</TableCell>
                    <TableCell className="text-muted-foreground">
                      {key.last_used_at ? formatDate(key.last_used_at) : "Never"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(key.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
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
                          variant="ghost"
                          size="sm"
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
