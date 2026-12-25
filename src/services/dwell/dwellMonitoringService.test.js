import { afterEach, expect, it } from "vitest";
import monitoring from "./dwellMonitoringService";

afterEach(() => monitoring.stop());

it("decodes DEMO values at their actual offsets and clears prior session values", () => {
  monitoring.startDemo([16]);
  const packet = new ArrayBuffer(212);
  const view = new DataView(packet);
  view.setUint16(18, 16, true);
  view.setFloat32(104, 123.5, true);
  view.setUint32(152, 0xf0000000, true);
  monitoring.processPacket(packet);
  expect(monitoring.getLastPacket(16).fAzimuth).toBe(123.5);
  expect(monitoring.getLastPacket(16).uRelsTm).toBe(0xf0000000);
  monitoring.stop();
  monitoring.startDemo([80]);
  expect(monitoring.getLastPacket(16)).toBeUndefined();
});
