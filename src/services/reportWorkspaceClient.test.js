import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("identifies an outdated backend instead of reporting an ambiguous missing resource", async () => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: false, status: 404, json: async () => ({ error: "Not found." }),
  }));
  const { reportApi } = await import("./reportWorkspaceClient");
  await expect(reportApi("/api/report-workspace/operations", { method: "POST" }))
    .rejects.toThrow("does not support Report Workspace. Restart the Electron application");
});
