const { DEMO_PREFIX } = require("./demoMulticastSender");

// Only the DEMO test format is parsed. No Radar core (RDP, MBP, SP, RRM, STM)
// packet definition is available, so every other payload is kept as raw bytes.
function parsePacket(payload, mode) {
  const notAvailable = {
    parserStatus: "Not Available",
    sequenceNumber: null,
    decodedMessage: null,
  };
  if (mode !== "DEMO" || payload[0] !== 0x7b) return notAvailable;
  try {
    const message = JSON.parse(payload.toString("utf8"));
    if (
      message?.demo !== true ||
      typeof message.messageType !== "string" ||
      !message.messageType.startsWith(DEMO_PREFIX) ||
      !Number.isInteger(message.sequence)
    )
      return notAvailable;
    const { demo, notice, channel, sequence, padding, ...fields } = message;
    return {
      parserStatus: "DEMO format",
      sequenceNumber: sequence,
      decodedMessage: `[DEMO] ${Object.entries(fields)
        .map(([key, value]) => `${key}=${value}`)
        .join(" ")}`,
    };
  } catch {
    return notAvailable;
  }
}

module.exports = { parsePacket };
