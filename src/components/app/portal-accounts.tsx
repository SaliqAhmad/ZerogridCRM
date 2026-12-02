import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck, UserPlus } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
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
type PortalScope =
  { orgId: string; kind: "customer"; leadId: string } | { orgId: string; kind: "installer" };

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
            Expires {new Date(credential.expiresAt).toLocaleString()}. Share it privately.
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
      {action.isError && (
        <p role="alert" className="text-sm text-destructive">
          {userErrorMessage(action.error, "Couldn’t update portal access. Try again.")}
        </p>
      )}
    </div>
  );
}

function AccountList({ accounts, scope }: { accounts: PortalAccount[]; scope: PortalScope }) {
  return (
    <ul aria-label="Portal accounts" className="divide-y divide-border rounded-lg border">
      {accounts.map((account) => (
        <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
          <div className="min-w-0 break-words">
            <p className="text-sm font-medium">{account.full_name}</p>
            <p className="text-sm text-muted-foreground">{account.email}</p>
          </div>
          <Badge variant={account.status === "active" ? "default" : "secondary"}>
            {statusLabels[account.status] ?? "Unknown status"}
          </Badge>
          <PortalAccountActions account={account} scope={scope} />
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
}: {
  scope: PortalScope;
  customer?: Customer;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const fieldId = useId();
  const [name, setName] = useState(customer?.name ?? "");
  const [email, setEmail] = useState(customer?.email ?? "");
  const create = useServerFn(createPortalAccount);
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: () => create({ data: { ...scope, name, email } }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["portal-accounts"] });
      toast.success(customer ? "Customer portal access saved" : "Installer account saved");
      onSaved?.();
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <div className="space-y-2">
        <Label htmlFor={`${fieldId}-name`}>Full name</Label>
        <Input
          id={`${fieldId}-name`}
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={120}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${fieldId}-email`}>Portal email</Label>
        <Input
          id={`${fieldId}-email`}
          autoComplete="email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          maxLength={254}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        {customer
          ? "Save the email to link this project. You can generate a temporary password after saving."
          : "Save the account, then generate a temporary password and share the login link."}
      </p>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {userErrorMessage(save.error, "Couldn’t save the portal account. Try again.")}
        </p>
      )}
      <DialogFooter>
        {onCancel && (
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={save.isPending || !name.trim() || !email.trim()}>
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
        <Button variant="ghost" size="sm" aria-label={`Portal access for ${customer.name}`}>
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
      <p role="status" className="text-sm text-muted-foreground">
        Loading portal accounts…
      </p>
    );
  if (query.isError)
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm">
          Couldn’t load portal accounts.
        </p>
        <Button variant="outline" onClick={() => void query.refetch()}>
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
    <section className="space-y-4 rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-semibold">Installer portal accounts</h2>
        <Dialog open={addingInstaller} onOpenChange={setAddingInstaller}>
          <DialogTrigger asChild>
            <Button>
              <UserPlus aria-hidden="true" />
              Add installer
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Add installer</DialogTitle>
              <DialogDescription>
                Use the email the installer will use to sign in.
              </DialogDescription>
            </DialogHeader>
            <AccountForm
              scope={scope}
              onSaved={() => setAddingInstaller(false)}
              onCancel={() => setAddingInstaller(false)}
            />
          </DialogContent>
        </Dialog>
      </div>
      {accounts.length ? (
        <AccountList accounts={accounts} scope={scope} />
      ) : (
        <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
          No installer accounts yet. Add an installer to prepare their portal access.
        </p>
      )}
    </section>
  );
}
