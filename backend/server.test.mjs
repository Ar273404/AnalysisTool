import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { startServer, stopServer } = require("./server");

const wait = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitFor(check, timeout = 5000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition.");
    await wait(50);
  }
}

describe("Data Reader UDP multicast backend (DEMO mode, real sockets)", () => {
  let temporaryDirectory;
  let outputDirectory;
  let baseUrl;
  const originalOutput = process.env.DATA_READER_OUTPUT_DIR;

  const post = async (route, body = {}) => {
    const response = await fetch(`${baseUrl}/api/data-reader/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const status = async () =>
    (await fetch(`${baseUrl}/api/data-reader/status`)).json();

  async function boot(options = {}) {
    const server = await startServer({
      userDataDirectory: temporaryDirectory,
      appDirectory: path.resolve(__dirname_(), ".."),
      envPath: path.join(temporaryDirectory, "no-env-file"),
      port: 0,
      allowEphemeralPort: true,
      ...options,
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  }

  beforeEach(async () => {
    temporaryDirectory = await fs.mkdtemp(
      path.join(os.tmpdir(), "engineering-analysis-"),
    );
    outputDirectory = path.join(temporaryDirectory, "recordings");
    process.env.DATA_READER_OUTPUT_DIR = outputDirectory;
  });

  afterEach(async () => {
    await stopServer();
    if (originalOutput === undefined) delete process.env.DATA_READER_OUTPUT_DIR;
    else process.env.DATA_READER_OUTPUT_DIR = originalOutput;
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  });

  it("receives real multicast datagrams per channel, keeps channels independent and records exact BIN bytes", async () => {
    await boot({ mode: "DEMO" });
    const config = await (await fetch(`${baseUrl}/api/data-reader/config`)).json();
    expect(config.mode).toBe("DEMO");
    expect(config.channels).toHaveLength(7);
    expect(config.channels.every((channel) => channel.configured)).toBe(true);

    const started = await post("start", { streams: ["track", "plot", "detection"] });
    expect(started.body.streams.track.status).toBe("waiting");

    const duplicate = await post("start", { streams: ["track"] });
    expect(duplicate.body.streams.track.alreadyRunning).toBe(true);

    expect((await status()).streams.track.packetCount).toBe(0);

    const demo = await post("demo-sender/start", {
      streams: ["track", "plot", "detection"],
      intervalMs: 20,
      payloadSize: 80,
    });
    expect(demo.status).toBe(200);

    await waitFor(async () => {
      const current = (await status()).streams;
      return ["track", "plot", "detection"].every(
        (id) => current[id].packetCount >= 5 && current[id].status === "receiving",
      );
    });

    const stopOne = await post("stop", { streams: ["plot"] });
    expect(stopOne.body.streams.plot.packetCount).toBeGreaterThanOrEqual(5);
    const afterStop = (await status()).streams;
    expect(afterStop.plot).toBeUndefined();
    const trackBefore = afterStop.track.packetCount;
    await waitFor(async () => (await status()).streams.track.packetCount > trackBefore);

    await post("demo-sender/stop");
    const stopped = await post("stop");
    expect(Object.keys(stopped.body.streams).sort()).toEqual(["detection", "track"]);
    expect((await status()).running).toBe(false);

    const files = await fs.readdir(outputDirectory);
    const binName = files.find((name) => /^Track_.*\.bin$/.test(name));
    const bin = await fs.readFile(path.join(outputDirectory, binName));
    const meta = JSON.parse(
      await fs.readFile(path.join(outputDirectory, binName.replace(/\.bin$/, ".bin.meta.json")), "utf8"),
    );
    const json = JSON.parse(
      await fs.readFile(path.join(outputDirectory, binName.replace(/\.bin$/, ".json")), "utf8"),
    );
    expect(meta.packetCount).toBe(json.packetCount);
    expect(bin.length).toBe(meta.totalBytes);
    meta.packets.forEach((packet, index) => {
      const slice = bin.subarray(packet.offset, packet.offset + packet.length);
      expect(slice.toString("hex")).toBe(json.records[index].rawHex);
    });
    expect(json.records[0]).toMatchObject({
      mode: "DEMO",
      status: "DEMO format",
      destinationMulticastIp: "239.255.10.1",
      destinationPort: 50101,
    });
    expect(json.records[0].sequenceNumber).toBe(1);
    expect(files.some((name) => name.startsWith("Plot_") && name.endsWith(".bin"))).toBe(true);
    expect(files.some((name) => name.endsWith(".csv"))).toBe(true);
    expect(files.some((name) => name.endsWith(".txt"))).toBe(true);
  });

  it("receives all seven channels with their own DEMO message type", async () => {
    await boot({ mode: "DEMO" });
    const ids = ["track", "plot", "detection", "dwellPlayedStatus", "dwellRequest", "spSyncError", "stmSp"];
    const types = ["DEMO_TRACK", "DEMO_PLOT", "DEMO_DETECTION", "DEMO_DWELL_STATUS", "DEMO_DWELL_REQUEST", "DEMO_SP_SYNC_ERROR", "DEMO_STM_SP"];
    const started = await post("start", { streams: ids });
    ids.forEach((id) => expect(started.body.streams[id].status).toBe("waiting"));
    expect((await post("demo-sender/start", { streams: ids, intervalMs: 20 })).status).toBe(200);
    await waitFor(async () => {
      const current = (await status()).streams;
      return ids.every((id) => current[id].packetCount >= 3);
    });
    const live = await status();
    expect(live.demoSender.totalPacketsSent).toBeGreaterThan(0);
    await post("demo-sender/stop");
    await post("stop");
    const files = await fs.readdir(outputDirectory);
    for (const [index, id] of ids.entries()) {
      const prefix = ["Track_", "Plot_", "Detection_", "Dwell_Played_Status_", "Dwell_Request_", "SP_Sync_Error_", "STM_SP_"][index];
      const jsonName = files.find((name) => name.startsWith(prefix) && name.endsWith(".json") && !name.endsWith(".meta.json"));
      expect(jsonName, id).toBeTruthy();
      const json = JSON.parse(await fs.readFile(path.join(outputDirectory, jsonName), "utf8"));
      expect(json.records[0].decodedMessage).toContain(`messageType=${types[index]}`);
    }
  });

  it("does not use DEMO values or the demo sender in LIVE mode and reports missing configuration", async () => {
    await boot({ mode: "LIVE" });
    const config = await (await fetch(`${baseUrl}/api/data-reader/config`)).json();
    expect(config.mode).toBe("LIVE");
    expect(config.channels.every((channel) => !channel.configured)).toBe(true);
    expect(config.channels[0].multicastAddress).toBeNull();

    const started = await post("start", { streams: ["track"] });
    expect(started.body.streams.track.status).toBe("error");
    expect(started.body.streams.track.error).toMatch(/not configured/);
    expect((await post("demo-sender/start", { streams: ["track"] })).status).toBe(400);
  });

  it("rejects invalid interface, bad port and duplicate multicast settings", async () => {
    const source = JSON.parse(
      await fs.readFile(path.resolve(__dirname_(), "..", "config", "multicast-config.json"), "utf8"),
    );
    const channels = source.modes.DEMO.channels;
    channels[0].networkInterface = "10.255.255.254";
    channels[1].port = 70000;
    channels[3].multicastGroup = channels[2].multicastGroup;
    channels[3].port = channels[2].port;
    const configPath = path.join(temporaryDirectory, "bad-config.json");
    await fs.writeFile(configPath, JSON.stringify(source));
    await boot({ mode: "DEMO", multicastConfigPath: configPath });

    const config = await (await fetch(`${baseUrl}/api/data-reader/config`)).json();
    const errors = Object.fromEntries(config.channels.map((c) => [c.id, c.configurationError]));
    expect(errors.track).toMatch(/not available/);
    expect(errors.plot).toMatch(/1 to 65535/);
    expect(errors.detection).toMatch(/Duplicate/);
    expect(errors.dwellPlayedStatus).toMatch(/Duplicate/);
    expect(errors.dwellRequest).toBeNull();
  });
});

function __dirname_() {
  return path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
}
