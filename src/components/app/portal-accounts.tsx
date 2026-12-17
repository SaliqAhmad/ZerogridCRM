import { formatBusinessTimestamp } from "@/lib/crm-time";
import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { portalAccountFields, type PortalAccountScope } from "@/lib/portal-account-input";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ShieldCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
  createPortalAccount,
  generatePortalPassword,
  getPortalLoginUrl,
  listPortalAccounts,
  revokePortalAccess,
  type PortalAccount,
} from "@/lib/portal-accounts.functions";
import { userErrorMessage } from "@/lib/user-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { badgeVariants } from "@/components/ui/badge-variants";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Customer = { id: string; name: string; email: string | null };
type PortalScope = PortalAccountScope;

const statusLabels: Record<string, string> = {
  pending: "Sign-in pending",
  invited: "Invited",
  active: "Active",
  disabled: "Disabled",
};

function PortalAccountActions({ account, scope }: { account: PortalAccount; scope: PortalScope }) {
  const [confirm, setConfirm] = useState<"revoke" | "replace">();
  const [credential, setCredential] = useState<{ password: string; expiresAt: string }>();
  const generate = useServerFn(generatePortalPassword);
  const revoke = useServerFn(revokePortalAccess);
  const getLoginUrl = useServerFn(getPortalLoginUrl);
  const loginUrl = useQuery({
    queryKey: ["portal-login-url", scope.orgId, scope.kind],
    queryFn: () => getLoginUrl({ data: scope }),
    enabled: account.status === "active",
  });
  const cache = useQueryClient();
  const data = { ...scope, accountId: account.id };
  const isCustomer = scope.kind === "customer";
  const loginEmail =
    loginUrl.data &&
    `mailto:${encodeURIComponent(account.email)}?subject=${encodeURIComponent("Your ZeroGrid portal sign-in")}&body=${encodeURIComponent(`Hi ${account.full_name},\n\nSign in to your ZeroGrid portal at ${loginUrl.data} using ${account.email}. Your temporary password is shared separately.`)}`;
  const action = useMutation({
    mutationFn: async (operation: "generate" | "revoke") => {
      if (operation === "generate") setCredential(await generate({ data }));
      else await revoke({ data });
    },
    onSuccess: (_result, operation) => {
      setConfirm(undefined);
      if (operation === "revoke")
        toast.success(isCustomer ? "Project access revoked" : "Installer access revoked");
      void cache.invalidateQueries({ queryKey: ["portal-accounts"] });
    },
    gcTime: 0,
  });

  return (
    <div className="w-full space-y-3">
      {credential && (
        <div className="space-y-2 rounded-md bg-muted p-3">
          <p className="text-sm font-medium">Temporary password</p>
          <code className="block break-all rounded border bg-background p-2">
            {credential.password}
          </code>
          <p className="text-xs text-muted-foreground">
            Expires {formatBusinessTimestamp(credential.expiresAt)}. Share it privately.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(credential.password).then(
                  () => toast.success("Password copied"),
                  () => toast.error("Copy unavailable. Select and copy the password above."),
                );
              }}
            >
              Copy password
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setCredential(undefined);
                action.reset();
              }}
            >
              Hide password
            </Button>
          </div>
        </div>
      )}
      {confirm ? (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm">
            {confirm === "revoke"
              ? isCustomer
                ? "Remove this account’s access to this project?"
                : "Revoke this installer’s portal access?"
              : "Replace this account’s password? The recipient will need the new password to sign in."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending}
              onClick={() => {
                setConfirm(undefined);
                action.reset();
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant={confirm === "revoke" ? "destructive" : "default"}
              disabled={action.isPending}
              onClick={() => {
                setCredential(undefined);
                action.mutate(confirm === "revoke" ? "revoke" : "generate");
              }}
            >
              {action.isPending && <LoadingSpinner />}
              {action.isPending
                ? "Saving…"
                : confirm === "revoke"
                  ? "Revoke access"
                  : "Replace password"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(account.status !== "disabled" || !isCustomer) && (
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending}
              onClick={() => {
                if (account.status === "pending" || account.status === "disabled")
                  action.mutate("generate");
                else setConfirm("replace");
              }}
            >
              {action.isPending && <LoadingSpinner />}
              {action.isPending
                ? "Generating…"
                : account.status === "disabled"
                  ? "Restore with new password"
                  : "Generate temporary password"}
            </Button>
          )}
          {account.status === "active" && loginEmail && (
            <Button size="sm" variant="outline" asChild>
              <a href={loginEmail}>Email login link</a>
            </Button>
          )}
          {(account.status !== "disabled" || isCustomer) && (
            <Button
              size="sm"
              variant="ghost"
              disabled={action.isPending}
              onClick={() => {
                action.reset();
                setConfirm("revoke");
              }}
            >
              Revoke access
            </Button>
          )}
        </div>
      )}
      {account.status === "active" && loginUrl.data === null && (
        <p className="text-xs text-muted-foreground">Set the portal URL to email a login link.</p>
      )}
      {account.status === "active" && loginUrl.isPending && (
        <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          <LoadingSpinner /> Loading login link
        </span>
      )}
      {account.status === "active" && loginUrl.isError && (
        <Button
          size="sm"
          variant="outline"
          disabled={loginUrl.isFetching}
          onClick={() => void loginUrl.refetch()}
        >
          {loginUrl.isFetching && <LoadingSpinner />} Retry login link
        </Button>
      )}
      {action.isError && (
        <p role="alert" className="text-sm text-destructive">
          {userErrorMessage(action.error, "Couldn’t update portal access. Try again.")}
        </p>
      )}
    </div>
  );
}

function AccountList({ accounts, scope }: { accounts: PortalAccount[]; scope: PortalScope }) {
  if (scope.kind === "installer") {
    return (
      <div className="overflow-hidden rounded-xl border bg-card">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[minmax(0,1fr)_9rem_5.5rem] gap-4 border-b bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground sm:grid"
        >
          <span>Installer</span>
          <span>Status</span>
        </div>
        <ul role="list" aria-label="Installer accounts" className="divide-y divide-border">
          {accounts.map((account) => (
            <li key={account.id}>
              <details name="workspace-installers" className="group open:bg-muted/25">
                <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 px-3 py-3 hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_9rem_5.5rem] sm:gap-x-4 sm:px-4 [&::-webkit-details-marker]:hidden">
                  <span className="col-start-1 row-start-1 min-w-0">
                    <span className="block text-sm font-semibold [overflow-wrap:anywhere]">
                      {account.full_name}
                    </span>
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {account.email}
                    </span>
                  </span>
                  <span
                    className={cn(
                      badgeVariants({ variant: "outline" }),
                      "col-start-1 row-start-2 justify-self-start sm:col-start-2 sm:row-start-1",
                      account.status === "active"
                        ? "border-positive/20 bg-positive-soft text-positive"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {statusLabels[account.status] ?? "Unknown status"}
                  </span>
                  <span className="col-start-2 row-start-1 flex min-h-10 items-center gap-1 justify-self-end text-xs font-medium text-muted-foreground sm:col-start-3">
                    Details
                    <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
                  </span>
                </summary>
                <div className="space-y-2 border-t px-3 py-3 sm:px-4">
                  <p className="text-sm font-medium">Portal access</p>
                  <PortalAccountActions account={account} scope={scope} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <ul
      aria-label="Portal accounts"
      className="space-y-2 sm:space-y-0 sm:divide-y sm:divide-border sm:rounded-lg sm:border"
    >
      {accounts.map((account) => (
        <li
          key={account.id}
          className="rounded-xl border bg-card p-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:rounded-none sm:border-0"
        >
          <div className="mb-2 flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 sm:mb-0 sm:justify-start">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold">{account.full_name}</p>
              <p className="break-all text-xs text-muted-foreground">{account.email}</p>
            </div>
            <Badge variant={account.status === "active" ? "default" : "secondary"}>
              {statusLabels[account.status] ?? "Unknown status"}
            </Badge>
          </div>
          <div className="border-t pt-2 sm:border-0 sm:pt-0">
            <PortalAccountActions account={account} scope={scope} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function AccountForm({
  scope,
  customer,
  onSaved,
  onCancel,
  savingRef,
}: {
  scope: PortalScope;
  customer?: Customer;
  onSaved?: () => void;
  onCancel?: () => void;
  savingRef?: { current: boolean };
}) {
  const fieldId = useId();
  const form = useForm({
    resolver: zodResolver(portalAccountFields),
    defaultValues: { name: customer?.name ?? "", email: customer?.email ?? "" },
  });
  const { errors } = form.formState;
  const create = useServerFn(createPortalAccount);
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: (values: { name: string; email: string }) =>
      create({ data: { ...scope, ...values } }),
    onError: (error) => {
      const message = userErrorMessage(error, "We couldn’t save the portal account. Try again.");
      form.setError("root", { message });
    },
    onSuccess: async (result) => {
      if (!result.saved) {
        form.setError("email", {
          message:
            "An installer account already exists for this email. Manage it in the Installers list.",
        });
        return;
      }
      await cache.invalidateQueries({ queryKey: ["portal-accounts"] });
      toast.success(customer ? "Customer portal access saved" : "Installer account saved");
      onSaved?.();
    },
    onSettled: () => {
      if (savingRef) savingRef.current = false;
    },
  });

  return (
    <form
      className="space-y-4"
      aria-busy={save.isPending}
      noValidate
      onSubmit={form.handleSubmit((values) => {
        if (save.isPending || savingRef?.current) return;
        if (savingRef) savingRef.current = true;
        save.mutate(values);
      })}
    >
      <fieldset className="space-y-4 py-2" disabled={save.isPending}>
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-name`}>Full name</Label>
          <Input
            id={`${fieldId}-name`}
            autoComplete="name"
            placeholder="e.g. Alex Morgan"
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? `${fieldId}-name-error` : undefined}
            {...form.register("name")}
            required
            maxLength={120}
          />
          {errors.name && (
            <p id={`${fieldId}-name-error`} role="alert" className="text-xs text-destructive">
              {errors.name.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-email`}>Email address</Label>
          <Input
            id={`${fieldId}-email`}
            autoComplete="email"
            type="email"
            placeholder="alex@example.com"
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? `${fieldId}-email-error` : undefined}
            {...form.register("email")}
            required
            maxLength={254}
          />
          {errors.email && (
            <p id={`${fieldId}-email-error`} role="alert" className="text-xs text-destructive">
              {errors.email.message}
            </p>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {customer
            ? "Save the email to link this project. You can generate a temporary password after saving."
            : "Save the account, then generate a temporary password and share the login link."}
        </p>
      </fieldset>
      {errors.root?.message && (
        <p role="alert" className="text-sm text-destructive">
          {errors.root.message}
        </p>
      )}
      <DialogFooter>
        {onCancel && (
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <LoadingSpinner />}
          {save.isPending ? "Saving…" : customer ? "Save portal access" : "Save installer account"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CustomerPortalAccess({ orgId, customer }: { orgId: string; customer: Customer }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 px-3 sm:min-h-8 sm:border-transparent sm:bg-transparent sm:px-2.5 sm:shadow-none sm:hover:bg-accent"
          aria-label={`Portal access for ${customer.name}`}
        >
          <ShieldCheck aria-hidden="true" />
          Portal access
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Customer portal access</DialogTitle>
          <DialogDescription>{customer.name}</DialogDescription>
        </DialogHeader>
        <PortalAccounts key={orgId} orgId={orgId} customer={customer} />
      </DialogContent>
    </Dialog>
  );
}

export function PortalAccounts({ orgId, customer }: { orgId: string; customer?: Customer }) {
  const [addingInstaller, setAddingInstaller] = useState(false);
  const savingInstaller = useRef(false);
  const load = useServerFn(listPortalAccounts);
  const scope: PortalScope = customer
    ? { orgId, kind: "customer", leadId: customer.id }
    : { orgId, kind: "installer" };
  const query = useQuery({
    queryKey: ["portal-accounts", scope],
    queryFn: () => load({ data: scope }),
    retry: false,
  });

  if (query.isPending)
    return (
      <div role="status" className="space-y-3 rounded-lg border bg-card p-4">
        <span className="sr-only">Loading portal accounts</span>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-12 w-full" />
        {!customer && <Skeleton className="h-12 w-full" />}
      </div>
    );
  if (query.isError)
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm">
          {userErrorMessage(query.error, "We couldn’t load portal accounts. Try again.")}
        </p>
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {query.isFetching && <LoadingSpinner />}
          Try again
        </Button>
      </div>
    );
  if (query.data.unavailable)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Portal accounts will be available after the database update is applied.
      </p>
    );

  const { accounts } = query.data;
  if (customer && scope.kind === "customer") {
    return accounts.length ? (
      <div className="space-y-3">
        <AccountList accounts={accounts} scope={scope} />
      </div>
    ) : (
      <AccountForm scope={scope} customer={customer} />
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Installer portal accounts</h2>
        <Dialog
          open={addingInstaller}
          onOpenChange={(open) => {
            if (!savingInstaller.current) setAddingInstaller(open);
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <UserPlus aria-hidden="true" />
              Add installer
            </Button>
          </DialogTrigger>
          <DialogContent
            className="sm:max-w-md"
            onEscapeKeyDown={(event) => {
              if (savingInstaller.current) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (savingInstaller.current) event.preventDefault();
            }}
          >
            <DialogHeader>
              <DialogTitle>Add installer</DialogTitle>
              <DialogDescription>
                Use the email the installer will use to sign in.
              </DialogDescription>
            </DialogHeader>
            <AccountForm
              scope={scope}
              savingRef={savingInstaller}
              onSaved={() => setAddingInstaller(false)}
              onCancel={() => setAddingInstaller(false)}
            />
          </DialogContent>
        </Dialog>
      </div>
      {accounts.length ? (
        <AccountList accounts={accounts} scope={scope} />
      ) : (
        <p className="rounded-lg border border-dashed bg-card p-5 text-sm text-muted-foreground">
          No installer accounts yet. Add an installer to prepare their portal access.
        </p>
      )}
    </section>
  );
}
