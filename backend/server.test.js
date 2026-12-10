const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const WebSocket = require("ws");
const { afterEach, beforeEach, describe, expect, it } = require("vitest");
const { startServer, stopServer, getPort } = require("./server");

const wait = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function nextWebSocketMessage(socket, predicate) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("Timed out waiting for backend status."));
    }, 3000);
    const onMessage = (data) => {
      const message = JSON.parse(data.toString());
      if (!predicate(message)) return;
      clearTimeout(timeout);
      socket.off("message", onMessage);
      resolve(message);
    };
    socket.on("message", onMessage);
    socket.once("error", (error) => {
      clearTimeout(timeout);
      socket.off("message", onMessage);
      reject(error);
    });
  });
}

describe("Data Reader local backend", () => {
  let temporaryDirectory;
  let outputDirectory;
  let baseUrl;
  let originalTestMode;
  let originalOutputDirectory;

  beforeEach(async () => {
    temporaryDirectory = await fs.mkdtemp(
      path.join(os.tmpdir(), "engineering-analysis-"),
    );
    outputDirectory = path.join(temporaryDirectory, "recordings");
    originalTestMode = process.env.DATA_READER_TEST_MODE;
    originalOutputDirectory = process.env.DATA_READER_OUTPUT_DIR;
    process.env.DATA_READER_TEST_MODE = "true";
    process.env.DATA_READER_OUTPUT_DIR = outputDirectory;

    const server = await startServer({
      userDataDirectory: temporaryDirectory,
      appDirectory: temporaryDirectory,
      envPath: path.join(temporaryDirectory, "no-env-file"),
      port: 0,
      allowEphemeralPort: true,
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    await stopServer();
    if (originalTestMode === undefined) {
      delete process.env.DATA_READER_TEST_MODE;
    } else {
      process.env.DATA_READER_TEST_MODE = originalTestMode;
    }
    if (originalOutputDirectory === undefined) {
      delete process.env.DATA_READER_OUTPUT_DIR;
    } else {
      process.env.DATA_READER_OUTPUT_DIR = originalOutputDirectory;
    }
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  });

  it("starts selected streams concurrently, streams framed BIN data, and restarts safely", async () => {
    expect(getPort()).toBe(Number(new URL(baseUrl).port));

    const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`);
    const initialStatus = await nextWebSocketMessage(socket, (message) =>
      Boolean(message.streams),
    );
    expect(initialStatus.running).toBe(false);

    const startedEvent = nextWebSocketMessage(
      socket,
      (message) =>
        message.type === "receiverStarted" && message.stream === "track",
    );
    const startResponse = await fetch(`${baseUrl}/api/data-reader/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ streams: ["track", "plot"], format: "bin" }),
    });
    expect(startResponse.status).toBe(200);
    expect(await startedEvent).toMatchObject({
      type: "receiverStarted",
      stream: "track",
      status: "receiving",
    });
    await wait(300);

    const statusResponse = await fetch(`${baseUrl}/api/data-reader/status`);
    const status = await statusResponse.json();
    expect(Object.keys(status.streams).sort()).toEqual(["plot", "track"]);
    expect(status.streams.track.packetCount).toBeGreaterThan(0);
    expect(status.streams.plot.packetCount).toBeGreaterThan(0);

    const stopResponse = await fetch(`${baseUrl}/api/data-reader/stop`, {
      method: "POST",
    });
    const stopped = await stopResponse.json();
    expect(stopped.status).toBe("stopped");
    expect(stopped.streams.track.packetCount).toBeGreaterThan(0);
    socket.close();

    const firstFiles = await fs.readdir(outputDirectory);
    const binFiles = firstFiles.filter((name) => name.endsWith(".bin"));
    expect(binFiles).toHaveLength(2);
    const firstTrackFile = binFiles.find((name) => name.startsWith("Track_"));
    const record = await fs.readFile(path.join(outputDirectory, firstTrackFile));
    const timestamp = record.readBigInt64BE(0);
    const packetLength = record.readUInt32BE(8);
    expect(timestamp).toBeGreaterThan(0n);
    expect(packetLength).toBeGreaterThan(0);
    expect(12 + packetLength).toBeLessThanOrEqual(record.length);
    expect(JSON.parse(await fs.readFile(
      path.join(outputDirectory, firstTrackFile.replace(/\.bin$/, ".json")),
      "utf8",
    )).packetCount).toBeGreaterThan(0);

    await fetch(`${baseUrl}/api/data-reader/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ streams: ["track"], format: "bin" }),
    });
    await wait(300);
    await fetch(`${baseUrl}/api/data-reader/stop`, { method: "POST" });
    const restartedFiles = (await fs.readdir(outputDirectory)).filter((name) =>
      name.startsWith("Track_") && name.endsWith(".bin"),
    );
    expect(restartedFiles).toHaveLength(2);
    expect(new Set(restartedFiles).size).toBe(2);
  });

  it("writes per-stream PDF output and rejects traversal filenames", async () => {
    const response = await fetch(`${baseUrl}/api/data-reader/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ streams: ["track"], format: "pdf" }),
    });
    expect(response.status).toBe(200);
    await wait(300);
    await fetch(`${baseUrl}/api/data-reader/stop`, { method: "POST" });

    const files = await fs.readdir(outputDirectory);
    const pdfFile = files.find((name) => name.endsWith(".pdf"));
    expect(pdfFile).toBeTruthy();
    const pdf = await fs.readFile(path.join(outputDirectory, pdfFile));
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");

    const traversalResponse = await fetch(
      `${baseUrl}/api/data-reader/files/%2e%2e%5csecret.bin`,
      { method: "DELETE" },
    );
    expect(traversalResponse.ok).toBe(false);
  });
});
