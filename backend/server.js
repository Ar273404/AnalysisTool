const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");
const DataReaderService = require("./dataReaderService");
const ReportWorkspaceService = require("./reportWorkspaceService");
const RrmLiveService = require("./rrmLiveService");
const { inspectRrmPacket } = require("./multicast/rrmPacketInspector");
const { loadRuntimeConfig } = require("./config");

let server = null;
let starting = null;
let stopping = null;
let webSocketServer = null;
let service = null;
let reportWorkspace = null;
let rrmLive = null;
let runtimeConfig = null;
let activePort = null;
let activeApplicationSession = null;
let activeApplicationOwner = null;
let sessionTransition = Promise.resolve();

function inSessionTransition(action) {
  const result = sessionTransition.then(action, action);
  sessionTransition = result.then(() => undefined, () => undefined);
  return result;
}

function sessionAction(request, action) {
  return inSessionTransition(async () => {
    if (stopping) throw new Error("The backend is shutting down.");
    const id = request.headers["x-application-session"];
    if ((activeApplicationSession && id !== activeApplicationSession) ||
        (id && id !== activeApplicationSession)) {
      throw new Error("This application session has ended. Refresh the application.");
    }
    return action();
  });
}

function reportSessionAction(request, action) {
  return sessionAction(request, () => {
    if (!activeApplicationSession) throw new Error("Start an application session before accessing temporary report data.");
    return action();
  });
}

async function stopTemporaryServices() {
  const failures = [];
  if (rrmLive?.session) {
    try {
      await rrmLive.stop();
    } catch (error) {
      failures.push(`RRM monitoring: ${error.message}`);
    }
  }
  if (service) {
    try {
      const stopped = await service.stop();
      failures.push(...stopped.filter((item) => item?.error).map((item) => `${item.stream}: ${item.error}`));
      if (!failures.length) {
        service.recordings.clear();
        service.lastSession = null;
      }
    } catch (error) {
      failures.push(`Data Reader: ${error.message}`);
    }
  }
  if (failures.length) throw new Error(`Could not safely stop temporary services: ${failures.join("; ")}`);
}

function isAllowedOrigin(origin) {
  return (
    !origin ||
    origin === "null" ||
    /^https?:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
  );
}

function json(request, response, status, body) {
  const origin = request.headers.origin;
  if (isAllowedOrigin(origin) && origin) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
  }
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.writeHead(status);
  response.end(status === 204 ? undefined : JSON.stringify(body));
}

function filenameFromUrl(value) {
  let filename;
  try {
    filename = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (
    !filename ||
    filename === "." ||
    filename === ".." ||
    filename !== path.basename(filename) ||
    filename.includes("/") ||
    filename.includes("\\") ||
    filename.includes("\0")
  ) {
    return null;
  }
  return filename;
}

function isRecordingFile(filename) {
  const streamNames = Object.values(runtimeConfig.streamConfig).map((stream) =>
    stream.name.replace(/[^A-Za-z0-9_]+/g, "_"),
  );
  return streamNames.some((name) =>
    new RegExp(
      `^${name}_\\d{8}_\\d{6}(?:_\\d{3,})?(?:\\.bin\\.meta\\.json|\\.(?:bin|pdf|json|csv|txt))$`,
      "i",
    ).test(filename),
  );
}

async function requestBody(request, maximumBytes = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maximumBytes) {
      throw new Error(`Request body exceeds ${Math.round(maximumBytes / 1024)} KB.`);
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Request body must contain valid JSON.");
  }
}

function attachEvents(ws) {
  const send = (type, payload) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type, ...payload }));
    }
  };
  const handlers = new Map();
  [
    "receiverStarted",
    "receiverStopped",
    "receiverError",
    "packetReceived",
    "packetBatch",
    "recordingStarted",
    "recordingStopped",
  ].forEach((type) => {
    const handler = (payload) => send(type, payload);
    handlers.set(type, handler);
    service.on(type, handler);
  });
  ws.on("close", () => {
    handlers.forEach((handler, type) => service.off(type, handler));
  });
  send("status", service.snapshot());
}

function createServer() {
  const httpServer = http.createServer(async (request, response) => {
    const origin = request.headers.origin;
    if (!isAllowedOrigin(origin)) {
      return json(request, response, 403, { error: "Origin is not allowed." });
    }
    if (request.method === "OPTIONS") {
      response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Application-Session");
      return json(request, response, 204, {});
    }

    try {
      const requestUrl = new URL(request.url, "http://127.0.0.1");
      const pathname = requestUrl.pathname;

      if (request.method === "POST" && (pathname === "/api/session/begin" || pathname === "/api/session/end")) {
        const body = await requestBody(request);
        if (typeof body.sessionId !== "string" || !/^Session_[A-Za-z0-9_-]{1,72}$/.test(body.sessionId) ||
            typeof body.ownerId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(body.ownerId)) {
          throw new TypeError("A valid application session and owner ID are required.");
        }
        const result = await inSessionTransition(async () => {
          if (stopping) throw new Error("The backend is shutting down.");
          const beginning = pathname.endsWith("/begin");
          if (!beginning && (body.sessionId !== activeApplicationSession || body.ownerId !== activeApplicationOwner)) {
            return { status: "superseded" };
          }
          if (beginning && activeApplicationOwner && body.ownerId !== activeApplicationOwner) {
            throw new Error("Another application session owns the active backend services.");
          }
          if (beginning && !activeApplicationOwner &&
              (rrmLive?.session || service?.active.size || service?.demoSender?.status().running)) {
            throw new Error("Backend services are already in use by another client.");
          }
          if (beginning && activeApplicationOwner === body.ownerId && activeApplicationSession === body.sessionId) {
            return { status: "ready" };
          }
          if (!beginning || activeApplicationOwner) {
            await stopTemporaryServices();
            await reportWorkspace.endSession();
            activeApplicationOwner = null;
            activeApplicationSession = null;
          }
          if (beginning) {
            await reportWorkspace.beginSession(body.sessionId);
            activeApplicationOwner = body.ownerId;
            activeApplicationSession = body.sessionId;
          }
          return { status: beginning ? "ready" : "stopped" };
        });
        return json(request, response, 200, result);
      }

      if (request.method === "GET" && pathname === "/api/health") {
        return json(request, response, 200, { status: "ready" });
      }
      if (request.method === "GET" && pathname === "/api/rrm-live/status") {
        return json(request, response, 200, rrmLive.status());
      }
      if (request.method === "GET" && pathname === "/api/rrm-live/config") {
        return json(request, response, 200, rrmLive.config());
      }
      if (request.method === "POST" && pathname === "/api/rrm-live/inspect") {
        return json(request, response, 200, inspectRrmPacket(await requestBody(request, 256 * 1024)));
      }
      if (request.method === "POST" && pathname === "/api/rrm-live/start") {
        const body = await requestBody(request);
        return json(request, response, 200, await sessionAction(request, () => rrmLive.start(body.selectedDwellIds, body.settings)));
      }
      if (request.method === "POST" && pathname === "/api/rrm-live/stop") {
        return json(request, response, 200, await sessionAction(request, () => rrmLive.stop()));
      }
      if (
        request.method === "GET" &&
        pathname === "/api/report-workspace/operations"
      ) {
        const modules = requestUrl.searchParams
          .getAll("module")
          .flatMap((value) => value.split(","));
        return json(
          request,
          response,
          200,
          await reportSessionAction(request, () => reportWorkspace.listOperations(modules)),
        );
      }
      if (
        request.method === "POST" &&
        pathname === "/api/report-workspace/operations"
      ) {
        const body = await requestBody(request, 32 * 1024 * 1024);
        return json(request, response, 201, await reportSessionAction(request, () => reportWorkspace.recordOperation(body)));
      }
      const plotImageMatch = pathname.match(
        /^\/api\/report-workspace\/operations\/([0-9a-f-]{36})\/plots\/([A-Za-z0-9_-]+)\/image$/i,
      );
      if (plotImageMatch && request.method === "POST") {
        const body = await requestBody(request, 17 * 1024 * 1024);
        return json(request, response, 200, await reportSessionAction(request, () => reportWorkspace.savePlotImage(plotImageMatch[1], plotImageMatch[2], body)));
      }
      if (plotImageMatch && request.method === "GET") {
        const [operation] = await reportSessionAction(request, () => reportWorkspace.getOperations([plotImageMatch[1]]));
        const plot = operation.data?.plots?.find((item) => item.id === plotImageMatch[2]);
        if (!plot) return json(request, response, 404, { error: "Plot not found." });
        const version = requestUrl.searchParams.get("version");
        if (version && version !== plot.imageName) {
          return json(request, response, 409, { error: `Plot ${plot.id} image changed; refresh the report preview.` });
        }
        const { buffer } = await reportWorkspace.plotImage(operation, plot);
        if (origin) {
          response.setHeader("Access-Control-Allow-Origin", origin);
          response.setHeader("Vary", "Origin");
        }
        response.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": buffer.length,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        return response.end(buffer);
      }
      if (
        request.method === "POST" &&
        pathname === "/api/report-workspace/preview"
      ) {
        const body = await requestBody(request);
        return json(request, response, 200, await reportSessionAction(request, () => reportWorkspace.preview(body)));
      }
      if (
        request.method === "GET" &&
        pathname === "/api/report-workspace/reports"
      ) {
        return json(request, response, 200, await reportWorkspace.listReports());
      }
      if (
        request.method === "POST" &&
        pathname === "/api/report-workspace/reports"
      ) {
        const body = await requestBody(request);
        return json(request, response, 201, await reportSessionAction(request, () => reportWorkspace.generate(body)));
      }
      const historyAction = pathname.match(
        /^\/api\/report-workspace\/reports\/([0-9a-f-]{36})\/(preview|regenerate)$/i,
      );
      if (historyAction && request.method === "POST") {
        const result = await reportSessionAction(request, () => historyAction[2] === "preview"
          ? reportWorkspace.previewReport(historyAction[1])
          : reportWorkspace.regenerateReport(historyAction[1]));
        return json(request, response, historyAction[2] === "preview" ? 200 : 201, result);
      }
      const historyImage = pathname.match(
        /^\/api\/report-workspace\/reports\/([0-9a-f-]{36})\/operations\/([A-Za-z0-9_-]+)\/plots\/([A-Za-z0-9_-]+)\/image$/i,
      );
      if (historyImage && request.method === "GET") {
        const buffer = await reportSessionAction(request, async () => {
          const report = await reportWorkspace.resolveReport(historyImage[1]);
          if (!report || report.metadata.status !== "completed") throw new Error("Completed report not found.");
          const operations = await reportWorkspace.reportSources(report.metadata);
          const operation = operations.find((item) => item.id === historyImage[2]);
          const plot = operation?.data?.plots?.find((item) => item.id === historyImage[3]);
          if (!plot) throw new Error("Saved report plot not found.");
          return (await reportWorkspace.plotImage(operation, plot)).buffer;
        });
        if (origin) {
          response.setHeader("Access-Control-Allow-Origin", origin);
          response.setHeader("Vary", "Origin");
        }
        response.writeHead(200, {
          "Content-Type": "image/png", "Content-Length": buffer.length,
          "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        });
        return response.end(buffer);
      }
      const reportMatch = pathname.match(
        /^\/api\/report-workspace\/reports\/([0-9a-f-]{36})(\/download)?$/i,
      );
      if (reportMatch) {
        const report = await reportWorkspace.resolveReport(reportMatch[1]);
        if (!report) {
          return json(request, response, 404, { error: "Report not found." });
        }
        if (request.method === "DELETE" && !reportMatch[2]) {
          return json(
            request,
            response,
            200,
            await reportWorkspace.deleteReport(reportMatch[1]),
          );
        }
        if (request.method === "GET" && reportMatch[2]) {
          const stat = await fs.promises.stat(report.outputPath);
          response.writeHead(200, {
            "Content-Disposition": `attachment; filename="${path.basename(report.outputPath)}"`,
            "Content-Length": stat.size,
            "Content-Type":
              report.metadata.format === "pptx"
                ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                : "application/pdf",
            "X-Content-Type-Options": "nosniff",
          });
          return fs.createReadStream(report.outputPath).pipe(response);
        }
      }
      if (
        request.method === "GET" &&
        pathname === "/api/data-reader/config"
      ) {
        return json(request, response, 200, {
          mode: runtimeConfig.mode,
          configPath: runtimeConfig.configPath,
          interfaces: runtimeConfig.interfaces,
          channels: service.getStreamConfigurations(),
        });
      }
      if (
        request.method === "POST" &&
        pathname === "/api/data-reader/start"
      ) {
        const body = await requestBody(request);
        const result = await sessionAction(request, () => service.start(body.streams, body.format));
        return json(request, response, 200, result);
      }
      if (
        request.method === "POST" &&
        pathname === "/api/data-reader/stop"
      ) {
        const body = await requestBody(request);
        const requested = Array.isArray(body.streams) ? body.streams : null;
        const stoppedStreams = await sessionAction(request, () => service.stop(requested));
        return json(request, response, 200, {
          status: "stopped",
          streams: Object.fromEntries(
            stoppedStreams.map((item) => [
              item.stream,
              {
                packetCount: item.packetCount || 0,
                bytes: item.totalBytes || 0,
                averagePacketSize: item.averagePacketSize || 0,
                files: item.files || {},
                ...(item.error ? { error: item.error } : {}),
              },
            ]),
          ),
        });
      }
      if (
        request.method === "POST" &&
        pathname === "/api/data-reader/demo-sender/start"
      ) {
        const body = await requestBody(request);
        const streams = await sessionAction(request, () => service.startDemoSender(body.streams || [], {
          intervalMs: body.intervalMs,
          payloadSize: body.payloadSize,
        }));
        const failed = Object.values(streams).some((item) => item.status === "error");
        return json(request, response, 200, {
          status: failed ? "error" : "started",
          streams,
        });
      }
      if (
        request.method === "POST" &&
        pathname === "/api/data-reader/demo-sender/stop"
      ) {
        const body = await requestBody(request);
        await sessionAction(request, () => service.stopDemoSender(Array.isArray(body.streams) ? body.streams : null));
        return json(request, response, 200, { status: "stopped" });
      }
      if (
        request.method === "GET" &&
        pathname === "/api/data-reader/status"
      ) {
        return json(request, response, 200, service.snapshot());
      }
      if (
        request.method === "GET" &&
        pathname === "/api/data-reader/files"
      ) {
        await fs.promises.mkdir(runtimeConfig.outputDirectory, {
          recursive: true,
        });
        const entries = await fs.promises.readdir(
          runtimeConfig.outputDirectory,
          { withFileTypes: true },
        );
        const files = await Promise.all(
          entries
            .filter(
              (entry) =>
                entry.isFile() &&
                isRecordingFile(entry.name),
            )
            .map(async (entry) => {
              const stat = await fs.promises.stat(
                path.join(runtimeConfig.outputDirectory, entry.name),
              );
              const matchingStream = Object.entries(
                runtimeConfig.streamConfig,
              ).find(([, config]) =>
                entry.name.startsWith(
                  `${config.name.replace(/[^A-Za-z0-9_]+/g, "_")}_`,
                ),
              );
              return {
                name: entry.name,
                stream: matchingStream ? matchingStream[0] : null,
                type: path.extname(entry.name).slice(1),
                size: stat.size,
                createdAt: stat.birthtime.toISOString(),
              };
            }),
        );
        return json(request, response, 200, files);
      }

      const match = pathname.match(
        /^\/api\/data-reader\/files\/([^/]+)(\/download)?$/,
      );
      if (match) {
        const filename = filenameFromUrl(match[1]);
        if (!filename || !isRecordingFile(filename)) {
          return json(request, response, 400, {
            error: "Invalid recording filename.",
          });
        }
        const filePath = path.join(runtimeConfig.outputDirectory, filename);
        if (request.method === "DELETE" && !match[2]) {
          const stat = await fs.promises.lstat(filePath);
          if (!stat.isFile() || stat.isSymbolicLink()) {
            return json(request, response, 404, { error: "File not found." });
          }
          await fs.promises.unlink(filePath);
          return json(request, response, 200, {
            status: "deleted",
            name: filename,
          });
        }
        if (request.method === "GET" && match[2]) {
          const stat = await fs.promises.lstat(filePath);
          if (!stat.isFile() || stat.isSymbolicLink()) {
            return json(request, response, 404, { error: "File not found." });
          }
          response.writeHead(200, {
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Content-Length": stat.size,
            "Content-Type": "application/octet-stream",
            "X-Content-Type-Options": "nosniff",
          });
          return fs.createReadStream(filePath).pipe(response);
        }
      }

      return json(request, response, 404, { error: "Not found." });
    } catch (error) {
      if (!response.headersSent) {
        const status = error.code === "ENOENT" ? 404 : 400;
        return json(request, response, status, { error: error.message });
      }
      response.destroy(error);
    }
  });
  const wsServer = new WebSocketServer({ server: httpServer, path: "/ws" });
  wsServer.on("connection", attachEvents);
  return { httpServer, wsServer };
}

function verifyReadiness(port) {
  return new Promise((resolve, reject) => {
    const request = http.get(
      { host: "127.0.0.1", port, path: "/api/health", timeout: 1500 },
      (response) => {
        response.resume();
        if (response.statusCode === 200) resolve();
        else reject(new Error(`Backend health check returned ${response.statusCode}.`));
      },
    );
    request.on("timeout", () => {
      request.destroy(new Error("Backend health check timed out."));
    });
    request.on("error", reject);
  });
}

function closeWebSocketServer(wsServer) {
  if (!wsServer) return Promise.resolve();
  wsServer.clients.forEach((client) => client.terminate());
  return new Promise((resolve, reject) => {
    wsServer.close((error) => (error ? reject(error) : resolve()));
  });
}

function startServer(options = {}) {
  if (server && server.listening) return Promise.resolve(server);
  if (starting) return starting;
  if (stopping) return stopping.then(() => startServer(options));

  starting = (async () => {
    runtimeConfig = loadRuntimeConfig(options);
    reportWorkspace = new ReportWorkspaceService({
      userDataDirectory: runtimeConfig.userDataDirectory,
      outputDirectory: runtimeConfig.outputDirectory,
      isolatedSessions: true,
      appDirectory: options.appDirectory,
      isPackaged: options.isPackaged,
    });
    await reportWorkspace.initialize();
    rrmLive = new RrmLiveService(reportWorkspace);
    service = new DataReaderService(runtimeConfig);
    service.on("receiverStopped", (recording) => reportWorkspace.registerRecording(recording.files?.binMeta));
    const created = createServer();
    server = created.httpServer;
    webSocketServer = created.wsServer;
    activePort = runtimeConfig.port;

    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.removeListener("listening", onListening);
        if (error.code === "EADDRINUSE") {
          reject(
            new Error(
              `Data Reader backend cannot start: 127.0.0.1:${activePort} is already in use.`,
              { cause: error },
            ),
          );
          return;
        }
        reject(error);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(runtimeConfig.port, "127.0.0.1");
    });

    activePort = server.address().port;
    await verifyReadiness(activePort);
    return server;
  })()
    .catch(async (error) => {
      const failedServer = server;
      const failedWebSocketServer = webSocketServer;
      server = null;
      webSocketServer = null;
      service = null;
      reportWorkspace = null;
      rrmLive = null;
      runtimeConfig = null;
      activePort = null;
      await closeWebSocketServer(failedWebSocketServer);
      if (failedServer && failedServer.listening) {
        await new Promise((resolve, reject) => {
          failedServer.close((closeError) =>
            closeError ? reject(closeError) : resolve(),
          );
        });
      }
      throw error;
    })
    .finally(() => {
      starting = null;
    });
  return starting;
}

function stopServer() {
  if (stopping) return stopping;
  stopping = (async () => {
    if (starting) {
      try {
        await starting;
      } catch (error) {
        console.error("Backend startup did not complete before shutdown:", error);
      }
    }

    const failures = [];
    try {
      await inSessionTransition(async () => {
        await stopTemporaryServices();
        await reportWorkspace?.endSession();
      });
    } catch (error) {
      failures.push(error);
    }
    try {
      await closeWebSocketServer(webSocketServer);
    } catch (error) {
      failures.push(error);
    }
    if (server && server.listening) {
      try {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      } catch (error) {
        failures.push(error);
      }
    }

    server = null;
    webSocketServer = null;
    service = null;
    reportWorkspace = null;
    rrmLive = null;
    runtimeConfig = null;
    activePort = null;
    activeApplicationSession = null;
    activeApplicationOwner = null;
    if (failures.length) {
      throw new AggregateError(failures, "Backend shutdown was incomplete.");
    }
  })().finally(() => {
    stopping = null;
  });
  return stopping;
}

module.exports = {
  startServer,
  stopServer,
  getPort: () => activePort,
  getService: () => service,
  getReportWorkspace: () => reportWorkspace,
};
