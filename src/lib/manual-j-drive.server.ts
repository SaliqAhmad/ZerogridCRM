import { readFile } from "node:fs/promises";
import type { JWT } from "google-auth-library";
import { z } from "zod";
import bundledFixture from "../../docs/examples/manual-j-test-drive.json?raw";
import { installationTestEnvironment } from "./installation-test.server";

const driveEntry = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mimeType: z.string(),
  parents: z.array(z.string()),
  trashed: z.boolean().optional(),
});
const fixtureSchema = z.object({
  rootId: z.string().min(1),
  files: z.array(driveEntry),
});

export type ManualJReport = {
  fileId: string;
  folderId: string;
  fileName: string;
  source: "test_drive" | "google_drive";
};

export function manualJTestMode(orgId: string, leadId: string) {
  if (
    process.env["MANUAL_J_TEST_ORG_ID"] !== orgId ||
    process.env["MANUAL_J_TEST_LEAD_ID"] !== leadId
  )
    return null;
  return installationTestEnvironment();
}

export function isManualJTestLead(orgId: string, leadId: string) {
  return manualJTestMode(orgId, leadId) !== null;
}

export function isManualJDriveEnabled() {
  return process.env["MANUAL_J_DRIVE_AUTOMATION_ENABLED"] === "true";
}

export function manualJDriveSource() {
  return process.env["MANUAL_J_GOOGLE_DRIVE_ROOT_ID"]?.trim() ? "google_drive" : "test_drive";
}

const normalizeName = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

type DriveEntry = Omit<z.infer<typeof driveEntry>, "parents">;

type ManualJDrive = {
  rootId: string;
  source: ManualJReport["source"];
  listChildren: (folderId: string) => Promise<DriveEntry[]>;
};

async function findManualJReport(drive: ManualJDrive, leadName: string) {
  const folders = (await drive.listChildren(drive.rootId)).filter(
    (file) =>
      !file.trashed &&
      file.mimeType === "application/vnd.google-apps.folder" &&
      normalizeName(file.name) === normalizeName(leadName),
  );
  const folder = folders[0];
  if (!folder) return { status: "folder_missing" } as const;
  if (folders.length > 1) return { status: "folder_ambiguous" } as const;

  const reports = (await drive.listChildren(folder.id)).filter(
    (file) =>
      !file.trashed &&
      file.mimeType === "application/pdf" &&
      /\bmanual[\s_-]*j\b/i.test(file.name) &&
      !/(?:^|[^a-z])(?:draft|preliminary|template|sample|superseded|void)(?:$|[^a-z])/i.test(
        file.name,
      ),
  );
  const report = reports[0];
  if (!report) return { status: "report_missing" } as const;
  if (reports.length > 1) return { status: "report_ambiguous" } as const;
  return {
    status: "matched",
    report: {
      fileId: report.id,
      folderId: folder.id,
      fileName: report.name,
      source: drive.source,
    } satisfies ManualJReport,
  } as const;
}

export async function checkManualJTestDrive(leadName: string, fixturePath?: string) {
  const json = fixturePath ? await readFile(fixturePath, "utf8") : bundledFixture;
  const { rootId, files } = fixtureSchema.parse(JSON.parse(json));
  return findManualJReport(
    {
      rootId,
      source: "test_drive",
      listChildren: async (folderId) => files.filter((file) => file.parents.includes(folderId)),
    },
    leadName,
  );
}

const googleFileId = z.string().regex(/^[A-Za-z0-9_-]+$/);
const credentialsSchema = z.object({
  client_email: z.string().email(),
  private_key: z.string().min(1),
});
const googleFile = driveEntry.omit({ parents: true }).extend({ id: googleFileId });
const googlePage = z.object({
  files: z.array(googleFile),
  nextPageToken: z.string().optional(),
  incompleteSearch: z.boolean().optional(),
});
const driveScope = "https://www.googleapis.com/auth/drive.metadata.readonly";
let driveAuth: JWT | undefined;

export async function checkManualJGoogleDrive(leadName: string) {
  const root = googleFileId.safeParse(process.env["MANUAL_J_GOOGLE_DRIVE_ROOT_ID"]?.trim());
  const credentials = process.env["MANUAL_J_GOOGLE_SERVICE_ACCOUNT_JSON"];
  if (!root.success || !credentials) return { status: "misconfigured" } as const;
  let json: unknown;
  try {
    json = JSON.parse(credentials);
  } catch {
    return { status: "misconfigured" } as const;
  }
  const parsed = credentialsSchema.safeParse(json);
  if (!parsed.success) return { status: "misconfigured" } as const;
  if (!driveAuth) {
    const { JWT } = await import("google-auth-library");
    driveAuth ??= new JWT({
      email: parsed.data.client_email,
      key: parsed.data.private_key,
      scopes: [driveScope],
      transporterOptions: { timeout: 8_000, retry: false },
    });
  }
  const { token } = await driveAuth.getAccessToken();
  if (!token) throw new Error("Google Drive authorization failed.");
  const signal = AbortSignal.timeout(10_000);
  const readDrive = async (path: string, params: URLSearchParams) => {
    const url = new URL(`https://www.googleapis.com/drive/v3/files${path}`);
    url.search = params.toString();
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
    if (!response.ok) throw new Error(`Google Drive request failed (${response.status}).`);
    return response.json();
  };
  const rootFolder = googleFile.extend({ driveId: googleFileId.optional() }).parse(
    await readDrive(
      `/${root.data}`,
      new URLSearchParams({
        fields: "id,name,mimeType,trashed,driveId",
        supportsAllDrives: "true",
      }),
    ),
  );
  if (rootFolder.trashed || rootFolder.mimeType !== "application/vnd.google-apps.folder") {
    return { status: "misconfigured" } as const;
  }

  return findManualJReport(
    {
      rootId: root.data,
      source: "google_drive",
      listChildren: async (folderId) => {
        const mimeType =
          folderId === root.data ? "application/vnd.google-apps.folder" : "application/pdf";
        const query = new URLSearchParams({
          q: `'${folderId}' in parents and trashed = false and mimeType = '${mimeType}'`,
          fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,trashed)",
          pageSize: "100",
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
        });
        if (rootFolder.driveId) {
          query.set("corpora", "drive");
          query.set("driveId", rootFolder.driveId);
        }
        const files = new Map<string, DriveEntry>();
        const seenTokens = new Set<string>();
        for (;;) {
          const page = googlePage.parse(await readDrive("", query));
          if (page.incompleteSearch) throw new Error("Google Drive returned an incomplete search.");
          for (const file of page.files) files.set(file.id, file);
          if (!page.nextPageToken) return [...files.values()];
          if (seenTokens.has(page.nextPageToken))
            throw new Error("Google Drive returned an invalid page token.");
          seenTokens.add(page.nextPageToken);
          query.set("pageToken", page.nextPageToken);
        }
      },
    },
    leadName,
  );
}
