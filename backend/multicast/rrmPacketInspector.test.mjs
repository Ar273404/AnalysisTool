import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { inspectRrmPacket } = require("./rrmPacketInspector");

describe("RRM packet inspection", () => {
  it("uses only explicitly supplied header location and ID checks", () => {
    const hex = "aa 12 34 56 78 0c 22 34 56 78 9a 2b cd de ff 13 57";
    const raw = inspectRrmPacket({ hex });
    expect(raw).toMatchObject({ status: "unverified", payloadLength: 17, header: null, checks: [], requiredFields: null });
    const result = inspectRrmPacket({
      hex, expectedLength: 17, headerOffset: 1,
      expectedHeader: { uSrcId: 0x56, uCmdReqId: 1 },
    });
    expect(result.header.uMsgCount).toBe(0x1234);
    expect(result.checks).toEqual([
      { field: "payloadLength", expected: 17, actual: 17, matches: true },
      { field: "uSrcId", expected: 0x56, actual: 0x56, matches: true },
      { field: "uCmdReqId", expected: 1, actual: 0xdeff, matches: false },
    ]);
    expect(result.status).toBe("unverified");
  });

  it("rejects malformed bytes, incomplete headers and IDs without a header offset", () => {
    expect(() => inspectRrmPacket({ hex: "123" })).toThrow("byte pairs");
    expect(() => inspectRrmPacket({ hex: "00gg" })).toThrow("byte pairs");
    expect(() => inspectRrmPacket({ hex: "00", headerOffset: 0 })).toThrow("beyond");
    expect(() => inspectRrmPacket({ hex: "00", expectedHeader: { uSrcId: 1 } })).toThrow("header offset");
    expect(() => inspectRrmPacket({ hex: "00", expectedHeader: { uSrcId: 256 } })).toThrow("Invalid");
  });
});
