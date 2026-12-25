const { decodeRrmMsgHeader } = require("./rrmMsgHeader");

const HEADER_IDS = {
  uSrcId: 255,
  uDestId: 255,
  uCmdReqId: 65535,
  uMsgUniqueId: 65535,
};

function inspectRrmPacket(input) {
  if (!input || typeof input.hex !== "string") {
    throw new Error("Provide a hexadecimal UDP payload.");
  }
  const hex = input.hex.replace(/\s/g, "");
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error("UDP payload must contain complete hexadecimal byte pairs.");
  }
  if (hex.length > 65507 * 2) throw new Error("UDP payload exceeds the IPv4 maximum.");

  const packet = Buffer.from(hex, "hex");
  const checks = [];
  if (input.expectedLength !== undefined && input.expectedLength !== null) {
    if (!Number.isInteger(input.expectedLength) || input.expectedLength < 0 || input.expectedLength > 65507) {
      throw new Error("Expected payload length must be an integer from 0 to 65507.");
    }
    checks.push({
      field: "payloadLength",
      expected: input.expectedLength,
      actual: packet.length,
      matches: packet.length === input.expectedLength,
    });
  }

  const expectedHeader = input.expectedHeader ?? {};
  if (typeof expectedHeader !== "object" || Array.isArray(expectedHeader)) {
    throw new Error("Expected header IDs must be an object.");
  }
  for (const [field, value] of Object.entries(expectedHeader)) {
    if (!Object.prototype.hasOwnProperty.call(HEADER_IDS, field) || !Number.isInteger(value) || value < 0 || value > HEADER_IDS[field]) {
      throw new Error(`Invalid expected header ID: ${field}.`);
    }
  }
  const hasHeaderOffset = input.headerOffset !== undefined && input.headerOffset !== null;
  if (!hasHeaderOffset && Object.keys(expectedHeader).length) {
    throw new Error("Provide a header offset to compare message IDs.");
  }
  let header = null;
  if (hasHeaderOffset) {
    if (!Number.isInteger(input.headerOffset) || input.headerOffset < 0 || input.headerOffset + 16 > packet.length) {
      throw new Error("The specified 16-byte header extends beyond the payload.");
    }
    header = decodeRrmMsgHeader(packet.subarray(input.headerOffset, input.headerOffset + 16));
    for (const [field, value] of Object.entries(expectedHeader)) {
      checks.push({ field, expected: value, actual: header[field], matches: header[field] === value });
    }
  }
  return {
    status: "unverified",
    payloadLength: packet.length,
    headerOffset: hasHeaderOffset ? input.headerOffset : null,
    header,
    checks,
    requiredFields: null,
    warning: "Manual comparisons only; packet type, header inclusion and Dwell fields are not verified.",
  };
}

module.exports = { inspectRrmPacket };
