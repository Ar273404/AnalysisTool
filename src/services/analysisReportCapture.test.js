import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { parseRadarTrackFile } from "./radar/radarTrackParser";
import { buildSelectedPlots } from "./analysisPlotService";
import { analysisPlotCapture, radarTrackCapture } from "./analysisReportCapture";

const require = createRequire(import.meta.url);
const { startServer, stopServer, getReportWorkspace } = require("../../backend/server");

describe("Analysis report capture persistence", () => {
  let directory;
  let parsed;
  let baseUrl;
  let sessionId;
  const originalWorkspace = process.env.REPORT_WORKSPACE_DIR;
  const originalOutput = process.env.DATA_READER_OUTPUT_DIR;

  const boot = async (id = "Session_test") => {
    const server = await startServer({
      userDataDirectory: directory,
      appDirectory: process.cwd(),
      envPath: path.join(directory, "no-env"),
      mode: "DEMO",
      port: 0,
      allowEphemeralPort: true,
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    sessionId = id;
    const response = await fetch(`${baseUrl}/api/session/begin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, ownerId: "test-owner" }),
    });
    expect(response.status).toBe(200);
  };
  const capture = async (operation) => {
    const response = await fetch(`${baseUrl}/api/report-workspace/operations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Application-Session": sessionId },
      body: JSON.stringify({ ...operation, sessionId }),
    });
    expect(response.status).toBe(201);
    return response.json();
  };
  const restart = async () => {
    await stopServer();
    await boot("Session_next");
  };

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "analysis-report-test-"));
    delete process.env.REPORT_WORKSPACE_DIR;
    process.env.DATA_READER_OUTPUT_DIR = path.join(directory, "DataReader");
    const contents = await fs.readFile(path.join(process.cwd(), "public", "sample_radar_tracks.json"), "utf8");
    parsed = await parseRadarTrackFile({ text: async () => contents });
    await boot();
  });

  afterEach(async () => {
    await stopServer();
    if (originalWorkspace === undefined) delete process.env.REPORT_WORKSPACE_DIR;
    else process.env.REPORT_WORKSPACE_DIR = originalWorkspace;
    if (originalOutput === undefined) delete process.env.DATA_READER_OUTPUT_DIR;
    else process.env.DATA_READER_OUTPUT_DIR = originalOutput;
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("retains selected extracted records during a session and clears them after restart", async () => {
    const tracks = [parsed.tracks[0]];
    const operation = radarTrackCapture({
      tracks, fileName: "sample_radar_tracks.json", rangeUnit: parsed.rangeUnit,
      units: parsed.units, metadata: parsed.metadata, selected: true,
    });
    const saved = await capture(operation);
    const [persisted] = await getReportWorkspace().getOperations([saved.id]);
    expect(persisted.configuration.selectedTrackIds).toEqual(["TRK-001"]);
    expect(persisted.data.tracks).toEqual(tracks);
    expect(persisted.data.tracks[0].records[0].azimuth).toBe(-18);
    await restart();
    const catalog = await (await fetch(`${baseUrl}/api/report-workspace/operations`, {
      headers: { "X-Application-Session": sessionId },
    })).json();
    expect(catalog).toEqual([]);
    await expect(getReportWorkspace().getOperations([saved.id])).rejects.toThrow("no longer exist");
  });

  it("retains real plotted values and configuration only for the current session", async () => {
    const tracks = [parsed.tracks[0]];
    const offset = { enabled: false };
    const results = buildSelectedPlots(
      [["timeVsAzimuth"]], [], tracks, parsed.rangeUnit, offset, parsed.units, "RADAR_ONLY",
    ).plots;
    expect(results).toHaveLength(1);
    const saved = await capture(analysisPlotCapture({
      mode: "RADAR_ONLY", results, dataset: { gpsRecords: [], radarTracks: tracks },
      selectedPlotOptions: ["timeVsAzimuth"], selectedTrackIds: ["TRK-001"],
      offset, radarFileName: "sample_radar_tracks.json",
      radarUnits: parsed.units, radarMetadata: parsed.metadata,
    }));
    const catalog = await (await fetch(`${baseUrl}/api/report-workspace/operations`, {
      headers: { "X-Application-Session": sessionId },
    })).json();
    const [persisted] = await getReportWorkspace().getOperations([saved.id]);
    expect(catalog.find((item) => item.id === saved.id).plotCount).toBe(1);
    expect(persisted.configuration.selectedPlotOptions).toEqual(["timeVsAzimuth"]);
    expect(persisted.configuration.selectedTrackIds).toEqual(["TRK-001"]);
    expect(persisted.data.sourceData.radarTracks).toEqual(tracks);
    expect(persisted.data.plots[0].chartData).toEqual(results[0].chartData);
    expect(persisted.data.plots[0].yAxisLabel).toBe(results[0].yAxisLabel);
    await restart();
    expect(await (await fetch(`${baseUrl}/api/report-workspace/operations`, {
      headers: { "X-Application-Session": sessionId },
    })).json()).toEqual([]);
  });
});
