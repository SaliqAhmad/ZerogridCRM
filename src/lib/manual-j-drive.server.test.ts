import { readFile } from "node:fs/promises";
import { afterEach, expect, it, vi } from "vitest";
import {
  checkManualJGoogleDrive,
  checkManualJTestDrive,
  manualJTestMode,
} from "./manual-j-drive.server";

vi.mock("node:fs/promises", () => ({ readFile: vi.fn() }));
vi.mock("google-auth-library", () => ({
  JWT: class {
    async getAccessToken() {
      return { token: "test-token" };
    }
  },
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("enables the bundle for the configured lead in development and preview only", async () => {
  vi.stubEnv("DEV", true);
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("MANUAL_J_TEST_ORG_ID", "workspace");
  vi.stubEnv("MANUAL_J_TEST_LEAD_ID", "test-lead");
  expect(manualJTestMode("workspace", "another-lead")).toBeNull();
  expect(manualJTestMode("another-workspace", "test-lead")).toBeNull();
  expect(manualJTestMode("workspace", "test-lead")).toBe("local");
  vi.stubEnv("DEV", false);
  vi.stubEnv("VERCEL_ENV", "preview");
  expect(manualJTestMode("workspace", "test-lead")).toBe("preview");
  await expect(checkManualJTestDrive("Alisha Example")).resolves.toMatchObject({
    status: "matched",
    report: { fileName: "Alisha manual-j-report.pdf" },
  });

  vi.stubEnv("VERCEL_ENV", "production");
  expect(manualJTestMode("workspace", "test-lead")).toBeNull();
});

const folder = {
  id: "client",
  name: "Alisha Example",
  mimeType: "application/vnd.google-apps.folder",
  parents: ["root"],
};
const report = {
  id: "report",
  name: "Alisha manual-j-report.pdf",
  mimeType: "application/pdf",
  parents: ["client"],
};

it("queries only the configured Drive folder, checks all pages, and returns the matched file ID", async () => {
  vi.stubEnv("MANUAL_J_GOOGLE_DRIVE_ROOT_ID", "root");
  vi.stubEnv(
    "MANUAL_J_GOOGLE_SERVICE_ACCOUNT_JSON",
    JSON.stringify({
      client_email: "test@example.com",
      private_key: "fake-key",
    }),
  );
  const fetchDrive = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...folder, id: "root", driveId: "shared-drive" }))
    .mockResolvedValueOnce(Response.json({ files: [], nextPageToken: "page2" }))
    .mockResolvedValueOnce(Response.json({ files: [folder] }))
    .mockResolvedValueOnce(Response.json({ files: [report] }));
  vi.stubGlobal("fetch", fetchDrive);
  await expect(checkManualJGoogleDrive("Alisha Example")).resolves.toEqual({
    status: "matched",
    report: { fileId: "report", folderId: "client", fileName: report.name, source: "google_drive" },
  });
  const urls = fetchDrive.mock.calls.map(([url]) => url as URL);
  expect(urls.map((url) => url.pathname)).toEqual([
    "/drive/v3/files/root",
    "/drive/v3/files",
    "/drive/v3/files",
    "/drive/v3/files",
  ]);
  expect(urls[1]?.searchParams.get("q")).toContain("'root' in parents");
  expect(urls[1]?.searchParams.get("driveId")).toBe("shared-drive");
  expect(urls[2]?.searchParams.get("pageToken")).toBe("page2");
  expect(urls[3]?.searchParams.get("q")).toContain("'client' in parents");
  expect(fetchDrive.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: "Bearer test-token" });
});

it.each([
  [
    "matched",
    [
      folder,
      report,
      { ...report, id: "draft", name: "Alisha Manual J Draft.pdf" },
      { ...report, id: "elsewhere", parents: ["other-folder"] },
      { ...report, id: "trashed", trashed: true },
    ],
  ],
  ["folder_missing", [{ ...folder, name: "Alisha Elsewhere" }, report]],
  ["folder_ambiguous", [folder, { ...folder, id: "another-client" }, report]],
  ["report_missing", [folder, { ...report, mimeType: "text/plain" }]],
  ["report_ambiguous", [folder, report, { ...report, id: "second-report" }]],
] as const)("checks the assigned folder and returns %s", async (status, files) => {
  vi.mocked(readFile).mockResolvedValueOnce(JSON.stringify({ rootId: "root", files }));
  const result = await checkManualJTestDrive(" alisha  example ", "dummy-drive.json");
  expect(result.status).toBe(status);
  if (result.status === "matched") {
    expect(result.report).toEqual({
      fileId: "report",
      folderId: "client",
      fileName: report.name,
      source: "test_drive",
    });
  }
});
