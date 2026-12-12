const dgram = require("dgram");

const DEMO_PREFIX = "DEMO_";

const rand = (min, max, digits = 2) =>
  Number((min + Math.random() * (max - min)).toFixed(digits));
const randInt = (min, max) => Math.floor(min + Math.random() * (max - min + 1));

// Demonstration message formats only; these are NOT Radar ICD packet formats.
const MESSAGE_BUILDERS = {
  track: (n, timestamp) => ({
    messageType: "DEMO_TRACK",
    trackId: 1000 + (n % 8),
    timestamp,
    rangeKm: rand(5, 250),
    azimuthDeg: rand(0, 359.99),
    elevationDeg: rand(-2, 60),
    speedMps: rand(0, 600),
    snrDb: rand(5, 40),
  }),
  plot: (n, timestamp) => ({
    messageType: "DEMO_PLOT",
    plotId: n,
    timestamp,
    rangeKm: rand(5, 250),
    azimuthDeg: rand(0, 359.99),
    elevationDeg: rand(-2, 60),
    amplitude: rand(0, 100),
  }),
  detection: (n, timestamp) => ({
    messageType: "DEMO_DETECTION",
    detectionId: n,
    timestamp,
    rangeCell: randInt(0, 4095),
    dopplerHz: rand(-5000, 5000),
    amplitude: rand(0, 100),
  }),
  dwellPlayedStatus: (n, timestamp) => ({
    messageType: "DEMO_DWELL_STATUS",
    dwellId: n,
    beamNumber: randInt(1, 64),
    cpiNumber: n,
    status: ["PLAYED", "SKIPPED", "LATE"][n % 3],
    timestamp,
  }),
  dwellRequest: (n, timestamp) => ({
    messageType: "DEMO_DWELL_REQUEST",
    requestId: n,
    trackId: 1000 + (n % 8),
    priority: randInt(1, 5),
    requestedDwellMs: randInt(1, 50),
    timestamp,
  }),
  spSyncError: (n, timestamp) => ({
    messageType: "DEMO_SP_SYNC_ERROR",
    errorId: n,
    cpiNumber: n,
    beamNumber: randInt(1, 64),
    errorCode: randInt(1, 9),
    timestamp,
  }),
  stmSp: (n, timestamp) => ({
    messageType: "DEMO_STM_SP",
    cpiNumber: Math.floor(n / 16),
    beamNumber: randInt(1, 64),
    pulseNumber: n % 16,
    timestamp,
    syncStatus: n % 10 === 0 ? "RESYNC" : "SYNCED",
  }),
};

function buildDemoPayload(channel, sequence, payloadSize) {
  const build = MESSAGE_BUILDERS[channel.id];
  if (!build) throw new Error(`No DEMO message format for channel ${channel.id}.`);
  const message = {
    demo: true,
    notice: "DEMO TEST PACKET - not Radar core traffic",
    channel: channel.id,
    sequence,
    ...build(sequence, new Date().toISOString()),
  };
  let text = JSON.stringify(message);
  const padding = payloadSize - Buffer.byteLength(text);
  if (padding > 0) {
    message.padding = "#".repeat(Math.max(0, padding - Buffer.byteLength(',"padding":""')));
    text = JSON.stringify(message);
  }
  return Buffer.from(text, "utf8");
}

class DemoMulticastSender {
  constructor(runtimeConfig) {
    if (runtimeConfig.mode !== "DEMO")
      throw new Error("The demo multicast sender is only available in DEMO mode.");
    this.runtimeConfig = runtimeConfig;
    this.senders = new Map();
  }

  status() {
    const now = Date.now();
    const channels = Object.fromEntries(
      [...this.senders].map(([id, sender]) => {
        const elapsed = Math.max((now - sender.startedAt) / 1000, 0.001);
        return [
          id,
          {
            status: sender.error ? "error" : "sending",
            error: sender.error,
            packetsSent: sender.sequence,
            packetsPerSecond: Number((sender.sequence / elapsed).toFixed(2)),
            intervalMs: sender.intervalMs,
          },
        ];
      }),
    );
    return {
      running: this.senders.size > 0,
      totalPacketsSent: Object.values(channels).reduce((sum, item) => sum + item.packetsSent, 0),
      totalPacketsPerSecond: Number(
        Object.values(channels).reduce((sum, item) => sum + item.packetsPerSecond, 0).toFixed(2),
      ),
      channels,
    };
  }

  openSocket(channel) {
    return new Promise((resolve, reject) => {
      const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
      const fail = (error) => {
        try {
          socket.close();
        } catch {
          // already closed
        }
        reject(error);
      };
      socket.once("error", fail);
      socket.bind(0, () => {
        try {
          socket.setMulticastInterface(channel.interfaceAddress);
          socket.setMulticastTTL(1);
          socket.setMulticastLoopback(true);
        } catch (error) {
          fail(error);
          return;
        }
        socket.removeListener("error", fail);
        resolve(socket);
      });
    });
  }

  // Resolves only after every requested socket is bound and ready to send.
  async start(streamIds, { intervalMs = 250, payloadSize = 0 } = {}) {
    if (!Number.isInteger(intervalMs) || intervalMs < 10 || intervalMs > 60000)
      throw new RangeError("Demo packet interval must be 10 to 60000 ms.");
    if (!Number.isInteger(payloadSize) || payloadSize < 0 || payloadSize > 1400)
      throw new RangeError("Demo payload size must be 0 to 1400 bytes.");
    for (const id of streamIds)
      if (!this.runtimeConfig.streamConfig[id]) throw new Error(`Unknown stream: ${id}`);
    const entries = await Promise.all(
      streamIds.map(async (id) => {
        const channel = this.runtimeConfig.streamConfig[id];
        if (channel.configurationError)
          return [id, { status: "error", error: channel.configurationError }];
        if (this.senders.has(id)) return [id, { status: "running" }];
        try {
          const socket = await this.openSocket(channel);
          const sender = {
            socket,
            sequence: 0,
            intervalMs,
            error: null,
            startedAt: Date.now(),
            timer: null,
          };
          socket.on("error", (error) => {
            sender.error = error.message;
          });
          sender.timer = setInterval(() => {
            if (sender.error) return;
            const payload = buildDemoPayload(channel, sender.sequence + 1, payloadSize);
            socket.send(payload, channel.port, channel.multicastAddress, (error) => {
              if (error) sender.error = error.message;
              else sender.sequence += 1;
            });
          }, intervalMs);
          this.senders.set(id, sender);
          return [id, { status: "running" }];
        } catch (error) {
          return [id, { status: "error", error: error.message }];
        }
      }),
    );
    return Object.fromEntries(entries);
  }
  stopOne(id) {
    const sender = this.senders.get(id);
    if (!sender) return;
    clearInterval(sender.timer);
    try {
      sender.socket.close();
    } catch {
      // socket already closed
    }
    this.senders.delete(id);
  }

  stop(streamIds) {
    [...(streamIds || this.senders.keys())].forEach((id) => this.stopOne(id));
  }
}

module.exports = { DemoMulticastSender, DEMO_PREFIX, buildDemoPayload };
