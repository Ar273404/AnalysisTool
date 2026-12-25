import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const require = createRequire(import.meta.url);
const { startServer, stopServer, getService, getReportWorkspace } = require("./server");
const ReportWorkspaceService = require("./reportWorkspaceService");
const JSZip = require("jszip");
const PNG = require("png-js");

describe("Report session lifecycle", () => {
  let directory;
  let outputDirectory;
  let baseUrl;
  let session;
  const originalWorkspace = process.env.REPORT_WORKSPACE_DIR;
  const originalOutput = process.env.DATA_READER_OUTPUT_DIR;

  async function boot() {
    const server = await startServer({
      userDataDirectory: directory, appDirectory: process.cwd(),
      envPath: path.join(directory, "no-env"), port: 0, allowEphemeralPort: true, mode: "DEMO",
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  }

  async function request(route, { method = "GET", body, id = session } = {}) {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: { "X-Application-Session": id, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }

  async function begin(id) {
    const response = await request("/api/session/begin", {
      method: "POST", body: { sessionId: id, ownerId: "owner-one" }, id,
    });
    expect(response.status).toBe(200);
    session = id;
  }

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "report-session-test-"));
    outputDirectory = path.join(directory, "recordings");
    delete process.env.REPORT_WORKSPACE_DIR;
    process.env.DATA_READER_OUTPUT_DIR = outputDirectory;
  });

  afterEach(async () => {
    await stopServer();
    if (originalWorkspace === undefined) delete process.env.REPORT_WORKSPACE_DIR;
    else process.env.REPORT_WORKSPACE_DIR = originalWorkspace;
    if (originalOutput === undefined) delete process.env.DATA_READER_OUTPUT_DIR;
    else process.env.DATA_READER_OUTPUT_DIR = originalOutput;
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("isolates operations while keeping reports, source snapshots, images and saved recordings", async () => {
    const png = await fs.readFile(path.join(process.cwd(), "src", "images", "Screenshot 2024-07-18 145449.png"));
    await boot();
    await begin("Session_A");
    const create = await request("/api/report-workspace/operations", {
      method: "POST", body: {
        sessionId: session, module: "analysis-tools", operation: "Radar analysis",
        data: { tracks: ["TRK-001"], plots: [{ id: "plot-one", title: "Radar plot", source: "Radar" }] },
      },
    });
    expect(create.status).toBe(201);
    const id = create.body.id;
    const image = await request(`/api/report-workspace/operations/${id}/plots/plot-one/image`, {
      method: "POST", body: { image: `data:image/png;base64,${png.toString("base64")}`, description: "Recorded radar plot." },
    });
    expect(image.status).toBe(200);
    const savedImage = path.join(getReportWorkspace().rootDirectory, ...image.body.plot.imagePath.split("/"));
    expect(await fs.readFile(savedImage)).toEqual(png);
    const reports = [];
    for (const format of ["pdf", "pptx"]) {
      const generated = await request("/api/report-workspace/reports", {
        method: "POST", body: { operationIds: [id], plotSelections: { [id]: ["plot-one"] }, configuration: { format } },
      });
      expect(generated.status).toBe(201);
      reports.push(generated.body);
    }
    const pptReport = await getReportWorkspace().resolveReport(reports[1].id);
    const zip = await JSZip.loadAsync(await fs.readFile(pptReport.outputPath));
    const media = await Promise.all(Object.keys(zip.files).filter((name) => /^ppt\/media\/.*\.png$/i.test(name))
      .map((name) => zip.file(name).async("nodebuffer")));
    expect(media.some((buffer) => buffer.equals(png))).toBe(true);

    await fs.mkdir(outputDirectory, { recursive: true });
    for (const name of ["old.bin.meta.json", "current.bin.meta.json"]) {
      await fs.writeFile(path.join(outputDirectory, name), JSON.stringify({ stream: "track", packetCount: 1 }));
    }
    getService().emit("receiverStopped", { files: { binMeta: "current.bin.meta.json" } });
    expect((await request("/api/report-workspace/operations")).body).toHaveLength(2);
    expect((await request("/api/report-workspace/operations", {
      method: "POST", body: { sessionId: "Session_other", module: "analysis-tools", operation: "Wrong", data: {} },
    })).status).toBe(400);

    await begin("Session_B");
    expect(await fs.stat(savedImage)).toBeTruthy();
    expect((await request("/api/report-workspace/operations")).body).toEqual([]);
    expect((await request("/api/report-workspace/operations", { id: "Session_A" })).status).toBe(400);
    expect(await fs.readFile(path.join(outputDirectory, "current.bin.meta.json"), "utf8")).toContain("track");
    expect(await fs.readFile(path.join(outputDirectory, "old.bin.meta.json"), "utf8")).toContain("track");
    await fs.unlink(savedImage);
    const history = await request("/api/report-workspace/reports");
    expect(history.body).toHaveLength(2);
    for (const report of reports) {
      const resolved = await getReportWorkspace().resolveReport(report.id);
      expect((await fs.stat(resolved.outputPath)).size).toBeGreaterThan(0);
      const preview = await request(`/api/report-workspace/reports/${report.id}/preview`, { method: "POST" });
      expect(preview.status).toBe(200);
      expect(preview.body.operations[0].plots[0].description).toBe("Recorded radar plot.");
      const imageResponse = await fetch(`${baseUrl}/api/report-workspace/reports/${report.id}/operations/${id}/plots/plot-one/image`, {
        headers: { "X-Application-Session": session },
      });
      expect(Buffer.from(await imageResponse.arrayBuffer())).toEqual(png);
    }
    expect((await request(`/api/report-workspace/reports/${reports[0].id}/regenerate`, { method: "POST" })).status).toBe(201);
    const current = await request("/api/report-workspace/operations", {
      method: "POST", body: { module: "analysis-tools", operation: "GPS current", data: { value: 3 } },
    });
    expect(current.status).toBe(201);
    await begin("Session_B");
    expect((await request("/api/report-workspace/operations")).body.map((item) => item.id)).toEqual([current.body.id]);
    const newReport = await request("/api/report-workspace/reports", {
      method: "POST", body: { operationIds: [current.body.id], configuration: { format: "pdf" } },
    });
    expect(newReport.status).toBe(201);
    const sources = await getReportWorkspace().reportSources((await getReportWorkspace().resolveReport(newReport.body.id)).metadata);
    expect(sources.map((item) => item.id)).toEqual([current.body.id]);
    await stopServer();
    await boot();
    await begin("Session_C");
    expect((await request("/api/report-workspace/operations")).body).toEqual([]);
    expect((await request("/api/report-workspace/reports")).body).toHaveLength(4);
    expect((await request(`/api/report-workspace/reports/${reports[1].id}/preview`, { method: "POST" })).status).toBe(200);
    for (const [report, signature] of [[reports[0], "%PDF-"], [reports[1], "PK"]]) {
      const response = await fetch(`${baseUrl}/api/report-workspace/reports/${report.id}/download`);
      expect(response.status).toBe(200);
      expect(Buffer.from(await response.arrayBuffer()).subarray(0, signature.length).toString()).toBe(signature);
    }
    const pdfReport = await getReportWorkspace().resolveReport(reports[0].id);
    const pdfBytes = await fs.readFile(pdfReport.outputPath);
    const decoded = await new Promise((resolve) => new PNG(png).decode(resolve));
    const rgb = Buffer.alloc(decoded.length / 4 * 3);
    for (let source = 0, target = 0; source < decoded.length; source += 4) {
      rgb[target++] = decoded[source];
      rgb[target++] = decoded[source + 1];
      rgb[target++] = decoded[source + 2];
    }
    const pdf = pdfBytes.toString("latin1");
    const imageStreams = [];
    let position = 0;
    while ((position = pdf.indexOf("/Subtype /Image", position)) !== -1) {
      const stream = pdf.indexOf("stream\n", position);
      const header = pdf.slice(position, stream);
      const length = Number(header.match(/\/Length\s+(\d+)/)?.[1]);
      if (header.includes("/DeviceRGB")) imageStreams.push(zlib.inflateSync(pdfBytes.subarray(stream + 7, stream + 7 + length)));
      position = stream + 7 + length;
    }
    expect(imageStreams.some((buffer) => buffer.equals(rgb))).toBe(true);
    const pptAfterRestart = await getReportWorkspace().resolveReport(reports[1].id);
    const restoredZip = await JSZip.loadAsync(await fs.readFile(pptAfterRestart.outputPath));
    const restoredMedia = await Promise.all(Object.keys(restoredZip.files).filter((name) => /^ppt\/media\/.*\.png$/i.test(name))
      .map((name) => restoredZip.file(name).async("nodebuffer")));
    expect(restoredMedia.some((buffer) => buffer.equals(png))).toBe(true);
  }, 30000);

  it("cleans abandoned managed sessions but preserves unrecognized and explicitly saved files", async () => {
    const options = { userDataDirectory: directory, outputDirectory, isolatedSessions: true };
    const abandoned = new ReportWorkspaceService(options);
    await abandoned.initialize();
    await abandoned.beginSession("Session_abandoned");
    const operation = await abandoned.recordOperation({
      module: "analysis-tools", operation: "GPS", data: { value: 1, plots: [{ id: "plot", title: "Plot" }] },
    });

    const png = await fs.readFile(path.join(process.cwd(), "public", "bharat-electronics-logo-png_seeklogo-304466.png"));
    const saved = await abandoned.savePlotImage(operation.id, "plot", { image: `data:image/png;base64,${png.toString("base64")}` });
    const savedPath = path.join(abandoned.rootDirectory, ...saved.plot.imagePath.split("/"));
    const report = await abandoned.generate({ operationIds: [operation.id], configuration: { format: "pdf" } });
    const reportPath = (await abandoned.resolveReport(report.id)).outputPath;
    await fs.writeFile(path.join(abandoned.runtimeSessionsDirectory, "Session_abandoned", ".session.json"),
      JSON.stringify({ version: 1, sessionId: "Session_abandoned", processId: process.pid + 1 }));
    const untouched = path.join(abandoned.runtimeSessionsDirectory, "Session_unmanaged");
    await fs.mkdir(untouched);
    await fs.writeFile(path.join(untouched, "personal.txt"), "preserve");
    const malformed = path.join(abandoned.runtimeSessionsDirectory, "Session_malformed");
    await fs.mkdir(malformed);
    await fs.writeFile(path.join(malformed, ".session.json"), "{invalid");
    const invalidMarker = path.join(abandoned.runtimeSessionsDirectory, "Session_null");
    await fs.mkdir(invalidMarker);
    await fs.writeFile(path.join(invalidMarker, ".session.json"), "null");
    const outside = path.join(directory, "outside");
    await fs.mkdir(outside);
    await fs.writeFile(path.join(outside, "keep.txt"), "preserve");
    await fs.symlink(outside, path.join(abandoned.runtimeSessionsDirectory, "Session_link"), "junction");
    await fs.symlink(outside, path.join(abandoned.runtimeSessionsDirectory, "Session_abandoned", "outside-link"), "junction");
    const restarted = new ReportWorkspaceService(options);
    await restarted.initialize();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const processCheck = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("No such process"), { code: "ESRCH" });
    });
    try {
      await restarted.beginSession("Session_fresh");
      expect(warning).toHaveBeenCalled();
    } finally {
      warning.mockRestore();
      processCheck.mockRestore();
    }
    await expect(fs.stat(path.join(restarted.runtimeSessionsDirectory, "Session_abandoned"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await fs.readFile(savedPath)).toEqual(png);
    expect(await fs.readFile(path.join(untouched, "personal.txt"), "utf8")).toBe("preserve");
    expect(await fs.readFile(path.join(outside, "keep.txt"), "utf8")).toBe("preserve");
    expect((await fs.lstat(path.join(restarted.runtimeSessionsDirectory, "Session_link"))).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(path.join(malformed, ".session.json"), "utf8")).toBe("{invalid");
    expect(await fs.readFile(path.join(invalidMarker, ".session.json"), "utf8")).toBe("null");
    expect(await restarted.listOperations()).toEqual([]);
    expect((await fs.stat(reportPath)).size).toBeGreaterThan(0);
    expect((await restarted.previewReport(report.id)).operations).toHaveLength(1);
    await restarted.endSession();
    await restarted.endSession();
  });

  it("does not clean a session owned by a different live process", async () => {
    const workspace = new ReportWorkspaceService({ userDataDirectory: directory, outputDirectory, isolatedSessions: true });
    await workspace.initialize();
    const existing = path.join(workspace.runtimeSessionsDirectory, "Session_live");
    await fs.mkdir(existing);
    await fs.writeFile(path.join(existing, ".session.json"), JSON.stringify({
      version: 1, sessionId: "Session_live", processId: process.pid + 1,
    }));
    await fs.writeFile(path.join(existing, "keep.txt"), "preserve");
    const check = vi.spyOn(process, "kill").mockReturnValue(true);
    try {
      await expect(workspace.beginSession("Session_next")).rejects.toThrow("owned by a running process");
      expect(check).toHaveBeenCalledWith(process.pid + 1, 0);
    } finally {
      check.mockRestore();
    }
    expect(await fs.readFile(path.join(existing, "keep.txt"), "utf8")).toBe("preserve");
  });

  it("recreates a missing temporary session directory", async () => {
    const workspace = new ReportWorkspaceService({ userDataDirectory: directory, outputDirectory, isolatedSessions: true });
    await workspace.initialize();
    await fs.rmdir(workspace.runtimeSessionsDirectory);
    await workspace.beginSession("Session_new");
    expect(await workspace.listOperations()).toEqual([]);
    await workspace.endSession();
  });

  it("reports missing new snapshots without removing the saved report", async () => {
    const workspace = new ReportWorkspaceService({ userDataDirectory: directory, outputDirectory, isolatedSessions: true });
    await workspace.initialize();
    await workspace.beginSession("Session_one");
    const operation = await workspace.recordOperation({
      module: "analysis-tools", operation: "Radar", data: { value: 7 },
    });
    const report = await workspace.generate({ operationIds: [operation.id], configuration: { format: "pdf" } });
    const resolved = await workspace.resolveReport(report.id);
    await fs.unlink(path.join(workspace.reportAssetsDirectory, report.id, "sources.json"));
    await expect(workspace.previewReport(report.id)).rejects.toThrow("source snapshot is missing");
    expect((await fs.stat(resolved.outputPath)).size).toBeGreaterThan(0);
    expect(await workspace.listReports()).toHaveLength(1);
    await workspace.endSession();
  });

  it("hides legacy operations without deleting their sources or breaking old report previews", async () => {
    const legacy = new ReportWorkspaceService({ userDataDirectory: directory, outputDirectory });
    await legacy.initialize();
    const operation = await legacy.recordOperation({
      module: "analysis-tools", operation: "Legacy radar", data: { value: 5 },
    });
    const report = await legacy.generate({ operationIds: [operation.id], configuration: { format: "pdf" } });
    await fs.rm(path.join(legacy.reportAssetsDirectory, report.id), { recursive: true });
    const historyPath = path.join(legacy.reportsDirectory, "PDF", `${report.id}.json`);
    const metadata = JSON.parse(await fs.readFile(historyPath, "utf8"));
    delete metadata.snapshotOperationIds;
    delete metadata.snapshotPlotSelections;
    await fs.writeFile(historyPath, JSON.stringify(metadata));
    await boot();
    await begin("Session_new");
    expect((await request("/api/report-workspace/operations")).body).toEqual([]);
    expect((await request("/api/report-workspace/reports")).body).toHaveLength(1);
    expect((await request(`/api/report-workspace/reports/${report.id}/preview`, { method: "POST" })).body.operations[0].operation).toBe("Legacy radar");
    expect((await request(`/api/report-workspace/reports/${report.id}/regenerate`, { method: "POST" })).status).toBe(201);
    expect((await legacy.getOperations([operation.id]))[0].data.value).toBe(5);
  });
});
