import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { DemoMulticastSender } = require("./demoMulticastSender");

const channel = (interfaceAddress) => ({
  id: "track",
  multicastAddress: "239.255.10.1",
  port: 50101,
  interfaceAddress,
});

describe("DemoMulticastSender startup", () => {
  it("reports an error and opens no sender when the multicast interface cannot be used", async () => {
    const sender = new DemoMulticastSender({
      mode: "DEMO",
      streamConfig: { track: channel("203.0.113.77") },
    });
    const result = await sender.start(["track"], { intervalMs: 50 });
    expect(result.track.status).toBe("error");
    expect(sender.status().running).toBe(false);
  });

  it("reports running only after the socket is ready, and stops cleanly", async () => {
    const sender = new DemoMulticastSender({
      mode: "DEMO",
      streamConfig: { track: channel("127.0.0.1") },
    });
    const result = await sender.start(["track"], { intervalMs: 20 });
    expect(result.track.status).toBe("running");
    expect(sender.status().running).toBe(true);
    sender.stop();
    expect(sender.status().running).toBe(false);
  });
});
