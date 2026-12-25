const fs = require("fs");
const net = require("net");
const path = require("path");
const { randomUUID } = require("crypto");
const MulticastListener = require("./multicast/multicastListener");
const { isMulticastAddress, listIpv4Interfaces } = require("./multicast/multicastConfigService");

const GROUP = "225.0.0.1";
const PORT = 51355;
const MAX_PENDING_BYTES = 8 * 1024 * 1024;

class RrmLiveService {
  constructor(workspace, options = {}) {
    this.workspace = workspace;
    this.interfaceAddress = options.interfaceAddress || process.env.RRM_INTERFACE_ADDRESS;
    this.group = options.group || GROUP;
    this.port = options.port || PORT;
    this.interfaces = options.interfaces || listIpv4Interfaces;
    this.session = null;
    this.transition = false;
  }

  status() {
    const session = this.session;
    return session ? {
      running: session.running,
      packetCount: session.packetCount,
      lastPacketTime: session.lastPacketTime,
      startTime: session.startTime,
      error: session.error,
      validPacketCount: null,
      invalidPacketCount: null,
      decoderStatus: "unverified",
    } : { running: false, packetCount: 0, validPacketCount: null, invalidPacketCount: null, decoderStatus: "unverified" };
  }

  config() {
    return {
      group: this.group,
      port: this.port,
      interfaceAddress: this.interfaceAddress || "",
      interfaces: this.interfaces().filter((entry) => !entry.internal),
      byteOrder: "Big Endian",
    };
  }

  async start(selectedDwells, settings = {}) {
    if (this.transition || this.session) throw new Error("An RRM LIVE session is already active or awaiting stop.");
    if (!Array.isArray(selectedDwells) || !selectedDwells.length ||
        selectedDwells.some((id) => !Number.isInteger(id))) {
      throw new Error("Select at least one valid Dwell ID.");
    }
    const group = settings.group ?? this.group;
    const port = settings.port ?? this.port;
    const interfaceAddress = settings.interfaceAddress ?? this.interfaceAddress;
    const saveRawPackets = settings.saveRawPackets === true;
    if (!isMulticastAddress(group)) throw new Error("RRM multicast group must be a valid multicast IPv4 address.");
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("RRM UDP port must be an integer from 1 to 65535.");
    if (net.isIP(interfaceAddress) !== 4 ||
        !this.interfaces().some((entry) => entry.address === interfaceAddress && !entry.internal)) {
      throw new Error("Select an available Ethernet interface IPv4 address.");
    }
    this.transition = true;
    let file;
    let receiver;
    let historyPath;
    try {
      if (saveRawPackets) {
        const directory = path.join(this.workspace.rootDirectory, "Metadata", "RRM");
        await fs.promises.mkdir(directory, { recursive: true });
        historyPath = path.join(directory, `${randomUUID()}.ndjson`);
        file = await fs.promises.open(historyPath, "wx");
      }
      receiver = new MulticastListener("rrm-live", {
        multicastAddress: group,
        port,
        interfaceAddress,
      });
      const session = {
        receiver, file, historyPath, selectedDwells: [...new Set(selectedDwells)],
        group, port, interfaceAddress, saveRawPackets,
        startTime: new Date().toISOString(), lastPacketTime: null,
        packetCount: 0, storedPacketCount: 0, pendingBytes: 0, running: false, error: null,
        writeFailed: false,
        writes: Promise.resolve(),
      };
      receiver.on("error", (error) => this.fail(session, error));
      receiver.on("packet", ({ payload, receivedAt, remoteInfo }) => {
        if (!session.running) return;
        const timestamp = receivedAt.toISOString();
        session.packetCount++;
        session.lastPacketTime = timestamp;
        if (!saveRawPackets) return;
        const line = JSON.stringify({
          timestamp, sourceAddress: remoteInfo.address, sourcePort: remoteInfo.port,
          size: payload.length, rawHex: payload.toString("hex"),
        }) + "\n";
        const bytes = Buffer.byteLength(line);
        if (session.pendingBytes + bytes > MAX_PENDING_BYTES) {
          this.fail(session, new Error("RRM packet history cannot keep up with incoming traffic; capture stopped."));
          return;
        }
        session.pendingBytes += bytes;
        session.writes = session.writes.then(async () => {
          if (session.writeFailed) return;
          await file.writeFile(line);
          session.storedPacketCount++;
        }).catch((error) => {
          session.writeFailed = true;
          this.fail(session, error);
        }).finally(() => {
          session.pendingBytes -= bytes;
        });
      });
      session.running = true;
      await receiver.start();
      this.session = session;
      return this.status();
    } catch (error) {
      if (receiver) await receiver.stop();
      if (file) await file.close();
      if (historyPath) await fs.promises.unlink(historyPath).catch((cleanupError) => {
        if (cleanupError.code !== "ENOENT") console.error("Could not remove empty RRM history:", cleanupError);
      });
      throw error;
    } finally {
      this.transition = false;
    }
  }

  fail(session, error) {
    if (session.error) return;
    session.error = error.message;
    session.running = false;
    session.stopReceiver = session.receiver.stop().catch((stopError) => {
      session.error += `; receiver shutdown failed: ${stopError.message}`;
    });
  }

  async stop() {
    if (this.transition) throw new Error("RRM session is changing state. Try again.");
    if (!this.session) throw new Error("No RRM LIVE session is active.");
    this.transition = true;
    const session = this.session;
    session.running = false;
    try {
      if (!session.closed) {
        if (session.stopReceiver) await session.stopReceiver;
        else await session.receiver.stop();
        await session.writes;
        if (session.file) await session.file.close();
        session.closed = true;
      }
      const operation = await this.workspace.recordOperation({
        module: "utility-tool",
        operation: "LIVE RRM monitoring session",
        mode: "LIVE",
        status: session.error ? "incomplete" : "completed",
        description: "Multicast datagrams are unclassified; Dwell decoding is disabled pending sender protocol verification.",
        configuration: { selectedDwellIds: session.selectedDwells, multicastAddress: session.group, port: session.port, interfaceAddress: session.interfaceAddress, saveRawPackets: session.saveRawPackets },
        data: {
          startTime: session.startTime, stopTime: new Date().toISOString(),
          packetCount: session.packetCount, lastPacketTime: session.lastPacketTime,
          ...(session.saveRawPackets ? { storedPacketCount: session.storedPacketCount, rawPacketHistoryPath: session.historyPath } : {}),
        },
        warnings: [
          "Datagrams are not decoded or matched to Dwells because the transmitted layout and message identifiers are unverified.",
          ...(session.error ? [`Monitoring stopped with an error; data may be incomplete: ${session.error}`] : []),
        ],
      });
      this.session = null;
      return { ...this.status(), packetCount: session.packetCount, operation, warning: session.error };
    } finally {
      this.transition = false;
    }
  }
}

module.exports = RrmLiveService;
