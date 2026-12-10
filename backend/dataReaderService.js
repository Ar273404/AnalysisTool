const { EventEmitter } = require("events");
const MulticastReceiver = require("./multicastReceiver");
const { validateStreamConfig } = require("./config");
const { StreamStorage } = require("./storage");

class DataReaderService extends EventEmitter {
  constructor(runtimeConfig) {
    super();
    this.runtimeConfig = runtimeConfig;
    this.active = new Map();
    this.stopping = new Map();
    this.lastSession = null;
  }

  snapshot() {
    const streams = {};
    for (const [id, item] of this.active) streams[id] = this.stats(item);
    return {
      running: this.active.size > 0,
      testMode: this.runtimeConfig.testMode,
      streams,
    };
  }

  stats(item) {
    const elapsed = Math.max((Date.now() - item.startedAt) / 1000, 0.001);
    return {
      status: item.status,
      packetCount: item.storage.packetCount,
      bytes: item.storage.totalBytes,
      packetsPerSecond: Number((item.storage.packetCount / elapsed).toFixed(2)),
      bytesPerSecond: Number((item.storage.totalBytes / elapsed).toFixed(2)),
      startTime: item.storage.startTime,
      lastPacketTime: item.storage.lastPacketTime,
      error: item.error || null,
    };
  }

  async start(streamIds, format = "bin") {
    if (!Array.isArray(streamIds) || streamIds.length === 0)
      throw new Error("Select at least one stream.");
    const uniqueIds = [...new Set(streamIds)];
    if (uniqueIds.some((id) => !this.runtimeConfig.streamConfig[id])) {
      throw new Error("One or more selected streams are invalid.");
    }
    if (format !== "bin" && format !== "pdf") {
      throw new Error("Recording format must be bin or pdf.");
    }

    const results = await Promise.all(
      uniqueIds.map(async (id) => {
        try {
          await this.stopStream(id);
          await this.startStream(id, format);
          return { id, status: "receiving" };
        } catch (error) {
          return { id, status: "error", error: error.message };
        }
      }),
    );
    this.emit("recordingStarted", this.snapshot());
    return {
      status: results.some((result) => result.status === "receiving")
        ? "started"
        : "error",
      streams: Object.fromEntries(results.map((result) => [result.id, result])),
    };
  }

  async startStream(id, format) {
    const config = validateStreamConfig(id, this.runtimeConfig);
    const storage = new StreamStorage(
      id,
      config,
      format,
      this.runtimeConfig.outputDirectory,
    );
    const receiver = new MulticastReceiver(
      id,
      config,
      this.runtimeConfig.testMode,
    );
    const item = {
      id,
      config,
      storage,
      receiver,
      startedAt: Date.now(),
      status: "starting",
      error: null,
    };
    this.active.set(id, item);
    storage.on("writeError", (error) => this.handleStreamError(item, error));
    receiver.on("started", () => {
      item.status = "receiving";
      this.emit("receiverStarted", { stream: id, ...this.stats(item) });
    });
    receiver.on("packet", (packet) => {
      try {
        storage.write(packet, new Date());
        this.emit("packetReceived", { stream: id, ...this.stats(item) });
      } catch (error) {
        this.handleStreamError(item, error);
      }
    });
    receiver.on("error", (error) => {
      this.handleStreamError(item, error);
    });
    try {
      await receiver.start();
      return { id };
    } catch (error) {
      this.handleStreamError(item, error);
      try {
        await this.stopStream(id);
      } catch (stopError) {
        this.emit("receiverError", {
          stream: id,
          error: `${error.message}; cleanup failed: ${stopError.message}`,
        });
      }
      throw new Error(`${config.name}: ${error.message}`);
    }
  }

  handleStreamError(item, error) {
    if (
      this.active.get(item.id) !== item ||
      item.status === "stopping" ||
      item.status === "error"
    ) {
      return;
    }
    const shouldStopReceiver = item.status === "receiving";
    item.status = "error";
    item.error = error.message;
    this.emit("receiverError", { stream: item.id, ...this.stats(item) });
    if (shouldStopReceiver) {
      this.stopStream(item.id).catch((cleanupError) => {
        item.error = `${error.message}; cleanup failed: ${cleanupError.message}`;
        this.emit("receiverError", { stream: item.id, ...this.stats(item) });
      });
    }
  }

  async stopStream(id) {
    if (this.stopping.has(id)) return this.stopping.get(id);
    const item = this.active.get(id);
    if (!item) return null;
    const stopping = this.finishStream(item).finally(() => {
      this.stopping.delete(id);
    });
    this.stopping.set(id, stopping);
    return stopping;
  }

  async finishStream(item) {
    const { id } = item;
    item.status = "stopping";
    let receiverError;
    let metadata;
    try {
      await item.receiver.stop();
    } catch (error) {
      receiverError = error;
    }
    try {
      metadata = await item.storage.close();
    } catch (error) {
      receiverError = receiverError
        ? new AggregateError([receiverError, error], "Stream cleanup failed.")
        : error;
    }
    this.active.delete(id);
    if (receiverError) {
      item.status = "error";
      item.error = receiverError.message;
      this.emit("receiverError", { stream: id, ...this.stats(item) });
      throw receiverError;
    }
    this.emit("receiverStopped", { stream: id, ...metadata });
    return metadata;
  }

  async stop() {
    const ids = [...this.active.keys()];
    const stopped = await Promise.allSettled(
      ids.map((id) => this.stopStream(id)),
    );
    const metadata = stopped.map((result, index) =>
      result.status === "fulfilled"
        ? result.value
        : {
            stream: ids[index],
            status: "error",
            error: result.reason.message,
          },
    );
    this.lastSession = metadata;
    this.emit("recordingStopped", {
      status: "stopped",
      streams: Object.fromEntries(
        metadata
          .filter(Boolean)
          .map((item) => {
            const value = {
              packetCount: item.packetCount || 0,
              bytes: item.totalBytes || 0,
            };
            if (item.error) value.error = item.error;
            return [item.stream, value];
          }),
      ),
    });
    return this.lastSession;
  }
}

module.exports = DataReaderService;
