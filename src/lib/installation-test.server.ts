export function installationTestEnvironment() {
  const deployment = process.env["VERCEL_ENV"];
  if (deployment === "preview") return "preview";
  if (import.meta.env.DEV && (!deployment || deployment === "development")) return "local";
  return null;
}

export function isInstallationTestLead(leadId: string) {
  return Boolean(
    installationTestEnvironment() && process.env["INSTALLATION_TEST_LEAD_ID"]?.trim() === leadId,
  );
}
