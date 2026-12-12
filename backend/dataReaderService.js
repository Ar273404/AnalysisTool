const { EventEmitter } = require("events");
const path = require("path");
const MulticastListener = require("./multicast/multicastListener");
const { DemoMulticastSender } = require("./multicast/demoMulticastSender");
const { parsePacket } = require("./multicast/packetParser");
const { validateStreamConfig } = require("./config");
const { StreamStorage } = require("./storage");

class DataReaderService extends EventEmitter {
  constructor(runtimeConfig) {
    super();
    this.runtimeConfig = runtimeConfig;
    this.active = new Map();
    this.stopping = new Map();
    this.starting = new Map();
    this.lastSession = null;
    this.recordings = new Map();
    this.pendingPackets = new Map();
    this.packetBatchTimer = null;
    this.demoSender =
      runtimeConfig.mode === "DEMO" ? new DemoMulticastSender(runtimeConfig) : null;
    this.ensurePacketBatchTimer();
  }

  startDemoSender(streamIds, options) {
    if (!this.demoSender)
      throw new Error("The demo sender is only available in DEMO mode.");
    const ids = [...new Set(streamIds)];
    if (!ids.length) throw new Error("Select at least one channel for the demo sender.");
    return this.demoSender.start(ids, options);
  }

  stopDemoSender(streamIds) {
    this.demoSender?.stop(streamIds);
  }

  ensurePacketBatchTimer() {
    if (this.packetBatchTimer) return;
    this.packetBatchTimer = setInterval(() => this.flushPacketBatches(), 100);
    this.packetBatchTimer.unref?.();
  }

  getStreamConfigurations() {
    return Object.entries(this.runtimeConfig.streamConfig).map(([id, config]) => {
      let configurationError = null;
      try {
        validateStreamConfig(id, this.runtimeConfig);
      } catch (error) {
        configurationError = error.message;
      }
      return {
        id,
        channelId: config.channelId,
        name: config.name,
        enabled: config.enabled,
        mode: config.mode,
        source: config.source,
        destination: config.destination,
        multicastAddress: config.multicastAddress || null,
        port: config.port || null,
        interfaceAddress: config.interfaceAddress || null,
        configured: !configurationError,
        configurationError,
      };
    });
  }

  snapshot() {
    const streams = {};
    for (const [id, item] of this.active) streams[id] = this.stats(item);
    return {
      running: this.active.size > 0,
      mode: this.runtimeConfig.mode,
      demoSender: this.demoSender ? this.demoSender.status() : null,
      streams,
    };
  }

  stats(item) {
    const elapsed = Math.max((Date.now() - item.startedAt) / 1000, 0.001);
    return {
      status: item.status,
      packetCount: item.storage.packetCount,
      bytes: item.storage.totalBytes,
      packetsPerSecond: Number(item.currentPacketRate.toFixed(2)),
      bytesPerSecond: Number((item.storage.totalBytes / elapsed).toFixed(2)),
      averagePacketSize: Number(item.storage.averagePacketSize.toFixed(2)),
      startTime: item.storage.startTime,
      lastPacketTime: item.storage.lastPacketTime,
      error: item.error || null,
    };
  }

  async start(streamIds, format = "bin") {
    this.ensurePacketBatchTimer();
    if (!Array.isArray(streamIds) || streamIds.length === 0)
      throw new Error("Select at least one stream.");
    const uniqueIds = [...new Set(streamIds)];
    if (uniqueIds.some((id) => !this.runtimeConfig.streamConfig[id])) {
      throw new Error("One or more selected streams are invalid.");
    }
    if (format !== "bin" && format !== "pdf") {
      throw new Error("Recording format must be bin or pdf.");
    }

    const results = await Promise.all(uniqueIds.map((id) => this.startStreamOnce(id, format)));
    this.emit("recordingStarted", this.snapshot());
    return {
      status: results.some((result) =>
        ["starting", "waiting", "receiving"].includes(result.status),
      )
        ? "started"
        : "error",
      streams: Object.fromEntries(results.map((result) => [result.id, result])),
    };
  }

  async startStreamOnce(id, format) {
    if (this.active.has(id)) {
      return { id, status: this.active.get(id).status, alreadyRunning: true };
    }
    if (this.starting.has(id)) return this.starting.get(id);
    const starting = (async () => {
      try {
        await this.startStream(id, format);
        return { id, status: this.active.get(id)?.status || "waiting" };
      } catch (error) {
        return { id, status: "error", error: error.message };
      }
    })();
    this.starting.set(id, starting);
    try {
      return await starting;
    } finally {
      if (this.starting.get(id) === starting) this.starting.delete(id);
    }
  }

  async startStream(id, format) {
    const config = validateStreamConfig(id, this.runtimeConfig);
    const storage = new StreamStorage(
      id,
      config,
      format,
      this.runtimeConfig.outputDirectory,
    );
    const receiver = new MulticastListener(id, config);
    const item = {
      id,
      config,
      storage,
      receiver,
      startedAt: Date.now(),
      status: "starting",
      error: null,
      currentPacketRate: 0,
      rateWindowStartedAt: Date.now(),
      rateWindowPackets: 0,
    };
    this.active.set(id, item);
    storage.on("writeError", (error) => this.handleStreamError(item, error));
    receiver.on("started", () => {
      item.status = "waiting";
      this.emit("receiverStarted", { stream: id, ...this.stats(item) });
    });
    receiver.on("packet", (packetEvent) => {
      try {
        const receivedAt = packetEvent.receivedAt || new Date();
        const packet = packetEvent.payload;
        storage.write(packet, receivedAt, packetEvent);
        item.status = "receiving";
        const now = Date.now();
        item.rateWindowPackets += 1;
        if (now - item.rateWindowStartedAt >= 1000) {
          item.currentPacketRate =
            item.rateWindowPackets /
            ((now - item.rateWindowStartedAt) / 1000);
          item.rateWindowPackets = 0;
          item.rateWindowStartedAt = now;
        }
        const parsed = parsePacket(packet, this.runtimeConfig.mode);
        const maxPreviewBytes = 2048;
        const preview = packet.subarray(0, maxPreviewBytes);
        const batch = this.pendingPackets.get(id) || [];
        batch.push({
          timestamp: receivedAt.toISOString(),
          channel: item.config.name,
          sourceIp: packetEvent.remoteInfo?.address || null,
          sourcePort: packetEvent.remoteInfo?.port || null,
          destinationIp: item.config.multicastAddress || null,
          destinationPort: item.config.port || null,
          sequenceNumber: parsed.sequenceNumber,
          decodedMessage: parsed.decodedMessage,
          packetSizeBytes: packet.length,
          rawHex: preview.toString("hex"),
          displayTruncated: packet.length > maxPreviewBytes,
          status: parsed.parserStatus,
          demo: this.runtimeConfig.mode === "DEMO",
        });
        this.pendingPackets.set(id, batch);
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

  flushPacketBatches(streamId = null) {
    const streamIds = streamId ? [streamId] : [...this.pendingPackets.keys()];
    streamIds.forEach((id) => {
      const packets = this.pendingPackets.get(id);
      if (!packets?.length) return;
      this.pendingPackets.delete(id);
      const item = this.active.get(id);
      if (!item) return;
      for (let index = 0; index < packets.length; index += 100) {
        this.emit("packetBatch", {
          stream: id,
          packets: packets.slice(index, index + 100),
          ...this.stats(item),
        });
      }
    });
  }

  handleStreamError(item, error) {
    if (
      this.active.get(item.id) !== item ||
      item.status === "stopping" ||
      item.status === "error"
    ) {
      return;
    }
    const shouldStopReceiver = item.status !== "starting";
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
    this.flushPacketBatches(id);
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
    this.recordings.set(id, metadata);
    this.emit("receiverStopped", { stream: id, ...metadata });
    return metadata;
  }

  async stop(requestedIds = null) {
    if (!requestedIds) this.stopDemoSender();
    const ids = requestedIds
      ? requestedIds.filter((id) => this.active.has(id))
      : [...this.active.keys()];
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
    if (!requestedIds && this.packetBatchTimer) {
      clearInterval(this.packetBatchTimer);
      this.packetBatchTimer = null;
    }
    this.emit("recordingStopped", {
      status: "stopped",
      running: this.active.size > 0,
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

  getRecordingFile(streamId, format) {
    if (!["bin", "binMeta", "csv", "json", "txt", "pdf"].includes(format))
      throw new Error("Unsupported recording format.");
    const recording = this.recordings.get(streamId);
    const name = recording?.files?.[format];
    if (!name) throw new Error("No stopped recording is available for this channel.");
    return path.join(this.runtimeConfig.outputDirectory, name);
  }

  getRecordingFiles(streamIds) {
    if (!Array.isArray(streamIds) || !streamIds.length)
      throw new Error("Select at least one recorded channel.");
    return streamIds.flatMap((id) => {
      const recording = this.recordings.get(id);
      if (!recording)
        throw new Error(`No stopped recording is available for ${id}.`);
      return Object.entries(recording.files || {})
        .filter(([, name]) => Boolean(name))
        .map(([format, name]) => ({
          stream: id,
          format,
          name,
          path: path.join(this.runtimeConfig.outputDirectory, name),
        }));
    });
  }
}

module.exports = DataReaderService;
