import { afterEach, beforeEach, describe, expect, it } from "vitest";
import dgram from "node:dgram";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const RrmLiveService = require("./rrmLiveService");
const ReportWorkspaceService = require("./reportWorkspaceService");
const { decodeRrmMsgHeader } = require("./multicast/rrmMsgHeader");

describe("RRM LIVE capture", () => {
  let directory;
  let receiver;
  let sender;

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "rrm-live-test-"));
  });

  afterEach(async () => {
    if (receiver?.session) await receiver.stop();
    if (sender) sender.close();
    await fs.rm(directory, { recursive: true, force: true });
    receiver = undefined;
    sender = undefined;
  });

  it("decodes the supplied big-endian header definition without assuming it is present in a datagram", () => {
    const header = Buffer.from("123456780c223456789a2bcddeff1357", "hex");
    expect(decodeRrmMsgHeader(header)).toEqual({
      uMsgCount: 0x1234, uSrcId: 0x56, uDestId: 0x78, uHour: 12, uMin: 34,
      uMsgLen: 0x3456, uMilliSecond: 0x789a, uSecond: 43, uReserved: 0xcd,
      uCmdReqId: 0xdeff, uMsgUniqueId: 0x1357,
    });
    expect(() => decodeRrmMsgHeader(Buffer.alloc(15))).toThrow("16 bytes");
  });

  it("receives multicast bytes and saves timestamped raw history as a LIVE report source", async () => {
    const workspace = new ReportWorkspaceService({ userDataDirectory: directory, outputDirectory: directory });
    await workspace.initialize();
    const probe = dgram.createSocket("udp4");
    await new Promise((resolve) => probe.bind(0, "127.0.0.1", resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    receiver = new RrmLiveService(workspace, {
      interfaceAddress: "127.0.0.1", port, group: "239.255.91.91",
      interfaces: () => [{ address: "127.0.0.1", internal: false }],
    });
    await receiver.start([16], { saveRawPackets: true });
    sender = dgram.createSocket("udp4");
    await new Promise((resolve) => sender.bind(0, "127.0.0.1", resolve));
    sender.setMulticastInterface("127.0.0.1");
    sender.setMulticastLoopback(true);
    const packet = Buffer.from("001122aaff", "hex");
    await new Promise((resolve, reject) =>
      sender.send(packet, port, "239.255.91.91", (error) => error ? reject(error) : resolve()),
    );
    const deadline = Date.now() + 5000;
    while (!receiver.status().packetCount && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(receiver.status().packetCount).toBe(1);
    const result = await receiver.stop();
    const [operation] = await workspace.getOperations([result.operation.id]);
    const history = (await fs.readFile(operation.data.rawPacketHistoryPath, "utf8")).trim().split("\n").map(JSON.parse);
    expect(operation.mode).toBe("LIVE");
    expect(operation.data.packetCount).toBe(1);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ rawHex: "001122aaff", size: 5, sourceAddress: "127.0.0.1" });
    expect(Number.isNaN(Date.parse(history[0].timestamp))).toBe(false);
    expect(receiver.status().running).toBe(false);

    await receiver.start([16]);
    await new Promise((resolve, reject) =>
      sender.send(packet, port, "239.255.91.91", (error) => error ? reject(error) : resolve()),
    );
    const secondDeadline = Date.now() + 5000;
    while (!receiver.status().packetCount && Date.now() < secondDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(receiver.status().packetCount).toBe(1);
    expect(receiver.status().validPacketCount).toBeNull();
    expect(receiver.status().invalidPacketCount).toBeNull();
    receiver.fail(receiver.session, new Error("simulated storage failure"));
    const incomplete = await receiver.stop();
    const [failedOperation] = await workspace.getOperations([incomplete.operation.id]);
    expect(incomplete.warning).toContain("simulated storage failure");
    expect(failedOperation.status).toBe("incomplete");
    expect(failedOperation.warnings.join(" ")).toContain("data may be incomplete");
    expect(failedOperation.data.rawPacketHistoryPath).toBeUndefined();
    expect(failedOperation.data.packetCount).toBe(1);
  });

  it("rejects startup without a confirmed local Ethernet address", async () => {
    receiver = new RrmLiveService({ rootDirectory: directory }, { interfaceAddress: "192.0.2.1", interfaces: () => [] });
    await expect(receiver.start([16])).rejects.toThrow("Ethernet interface");
    await expect(receiver.start([16], { group: "127.0.0.1" })).rejects.toThrow("multicast");
    await expect(receiver.start([16], { port: 0 })).rejects.toThrow("UDP port");
  });
});
