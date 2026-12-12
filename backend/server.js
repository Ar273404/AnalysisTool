const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");
const DataReaderService = require("./dataReaderService");
const { loadRuntimeConfig } = require("./config");

let server = null;
let starting = null;
let stopping = null;
let webSocketServer = null;
let service = null;
let runtimeConfig = null;
let activePort = null;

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

async function requestBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error("Request body exceeds 64 KB.");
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
      response.setHeader("Access-Control-Allow-Headers", "Content-Type");
      return json(request, response, 204, {});
    }

    try {
      const requestUrl = new URL(request.url, "http://127.0.0.1");
      const pathname = requestUrl.pathname;

      if (request.method === "GET" && pathname === "/api/health") {
        return json(request, response, 200, { status: "ready" });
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
        const result = await service.start(body.streams, body.format);
        return json(request, response, 200, result);
      }
      if (
        request.method === "POST" &&
        pathname === "/api/data-reader/stop"
      ) {
        const body = await requestBody(request);
        const requested = Array.isArray(body.streams) ? body.streams : null;
        const stoppedStreams = await service.stop(requested);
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
        const streams = await service.startDemoSender(body.streams || [], {
          intervalMs: body.intervalMs,
          payloadSize: body.payloadSize,
        });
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
        service.stopDemoSender(Array.isArray(body.streams) ? body.streams : null);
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
    service = new DataReaderService(runtimeConfig);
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
    if (service) {
      service.stopDemoSender();
      try {
        await service.stop();
      } catch (error) {
        failures.push(error);
      }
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
    runtimeConfig = null;
    activePort = null;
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
};
