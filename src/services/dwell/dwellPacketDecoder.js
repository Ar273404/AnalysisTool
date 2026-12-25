/**
 * RRM Dwell Packet Decoder
 *
 * Decodes binary RRM Dwell Played Status packets according to the
 * configured packet structure layout.
 *
 * DEMO MODE: Decodes provisionally configured packet structure
 * LIVE MODE: Will decode actual RRM packet structure once verified
 */

import { SDWELL_REQUEST_CONFIG, BYTE_ORDER, DEMO_MODE } from "../../config/rrmPacketConfig";

/**
 * Parse a uint value from a byte buffer with configurable byte order
 */
function readUintBE(buffer, offset, bytes) {
  let value = 0;
  for (let i = 0; i < bytes; i++) {
    value = (value << 8) | buffer[offset + i];
  }
  return value;
}

function readUintLE(buffer, offset, bytes) {
  let value = 0;
  for (let i = bytes - 1; i >= 0; i--) {
    value = (value << 8) | buffer[offset + i];
  }
  return value;
}

/**
 * Read unsigned integer from buffer (8, 16, or 32-bit)
 */
function readUint(buffer, offset, bytes, littleEndian = true) {
  if (littleEndian) {
    return readUintLE(buffer, offset, bytes);
  } else {
    return readUintBE(buffer, offset, bytes);
  }
}

/**
 * Read signed integer from buffer
 */
function readInt(buffer, offset, bytes, littleEndian = true) {
  const unsigned = readUint(buffer, offset, bytes, littleEndian);
  const signBit = 1 << (bytes * 8 - 1);
  if (unsigned & signBit) {
    return unsigned - (1 << (bytes * 8));
  }
  return unsigned;
}

/**
 * Read 32-bit IEEE 754 float from buffer
 */
function readFloat32(buffer, offset, littleEndian = true) {
  const bytes = new Uint8Array(buffer, offset, 4);
  const view = new DataView(new ArrayBuffer(4));
  for (let i = 0; i < 4; i++) {
    view.setUint8(i, bytes[i]);
  }
  return view.getFloat32(0, littleEndian);
}

/**
 * Decode a single field from the packet buffer
 */
function decodeField(buffer, fieldConfig, littleEndian = true) {
  const { offset, size, type, arrayLen, bitfield } = fieldConfig;

  // Validate offset and size
  if (offset + size > buffer.length) {
    return null; // Not enough data
  }

  switch (type) {
    case "uint8": {
      return buffer[offset];
    }

    case "uint16": {
      return readUint(buffer, offset, 2, littleEndian);
    }

    case "uint32": {
      return readUint(buffer, offset, 4, littleEndian);
    }

    case "int8": {
      return readInt(buffer, offset, 1, littleEndian);
    }

    case "int16": {
      return readInt(buffer, offset, 2, littleEndian);
    }

    case "int32": {
      return readInt(buffer, offset, 4, littleEndian);
    }

    case "float32": {
      return readFloat32(buffer, offset, littleEndian);
    }

    case "uint8_array": {
      const result = [];
      for (let i = 0; i < arrayLen; i++) {
        result.push(buffer[offset + i]);
      }
      return result;
    }

    case "uint16_array": {
      const result = [];
      for (let i = 0; i < arrayLen; i++) {
        result.push(readUint(buffer, offset + i * 2, 2, littleEndian));
      }
      return result;
    }

    case "uint32_array": {
      const result = [];
      for (let i = 0; i < arrayLen; i++) {
        result.push(readUint(buffer, offset + i * 4, 4, littleEndian));
      }
      return result;
    }

    case "header": {
      // SMsgHeader: return the bytes as-is for now
      return buffer.slice(offset, offset + size);
    }

    default:
      return null;
  }
}

/**
 * Decode a complete SDwellRequest packet
 *
 * @param {Buffer|Uint8Array} buffer - The raw packet data
 * @returns {Object} Decoded packet data or null if invalid
 */
export function decodeDwellPacket(buffer) {
  if (!buffer || buffer.length < SDWELL_REQUEST_CONFIG.size) {
    console.warn(
      `[DEMO Packet Decoder] Invalid packet size. Expected ${SDWELL_REQUEST_CONFIG.size} bytes, got ${buffer?.length}`,
      DEMO_MODE ? "(DEMO MODE)" : ""
    );
    return null;
  }

  const littleEndian = BYTE_ORDER === "little-endian";
  const decoded = {
    isValid: true,
    decodedAt: new Date().toISOString(),
    mode: DEMO_MODE ? "DEMO" : "LIVE",
  };

  // Decode all fields
  for (const [fieldName, fieldConfig] of Object.entries(SDWELL_REQUEST_CONFIG.fields)) {
    try {
      const value = decodeField(buffer, fieldConfig, littleEndian);
      decoded[fieldName] = value;
    } catch (error) {
      console.error(`[Packet Decoder] Error decoding field ${fieldName}:`, error.message);
      decoded[fieldName] = null;
    }
  }

  return decoded;
}

/**
 * Extract the Dwell Type ID from decoded packet
 * This is the key field for matching with Dwell Registry
 *
 * @param {Object} decodedPacket - Decoded packet from decodeDwellPacket()
 * @returns {number|null} Dwell Type ID or null if not found
 */
export function extractDwellTypeId(decodedPacket) {
  if (!decodedPacket || typeof decodedPacket.uDwellType !== "number") {
    return null;
  }
  return decodedPacket.uDwellType;
}

/**
 * Extract Dwell Play Status from decoded packet
 * 0 = Played, 1 = Abort
 *
 * @param {Object} decodedPacket - Decoded packet
 * @returns {number|null} Status code
 */
export function extractDwellPlayStatus(decodedPacket) {
  if (!decodedPacket || typeof decodedPacket.uDwellPlayedStatus !== "number") {
    return null;
  }
  return decodedPacket.uDwellPlayedStatus;
}

/**
 * Convert raw status value to readable status text
 */
export function formatPlayStatus(statusValue) {
  switch (statusValue) {
    case 0:
      return "Played";
    case 1:
      return "Abort";
    default:
      return `Unknown (${statusValue})`;
  }
}

/**
 * Extract all 18 required parameters from decoded packet
 * Maps C structure fields to display-friendly format
 *
 * @param {Object} decodedPacket - Decoded packet
 * @returns {Object} Parameters formatted for UI display
 */
export function extractRequiredParameters(decodedPacket) {
  if (!decodedPacket) return null;

  return {
    1: decodedPacket.uDwellType,
    2: formatPlayStatus(decodedPacket.uDwellPlayedStatus), // Readable status
    2_raw: decodedPacket.uDwellPlayedStatus, // Keep raw for reference
    3: decodedPacket.uPositionNo,
    4: decodedPacket.uFenceNo,
    5: decodedPacket.uSectorNo,
    6: decodedPacket.fAzimuth,
    7: decodedPacket.fElevation,
    8: decodedPacket.uRelsTm,
    9: decodedPacket.uDedlin,
    10: decodedPacket.fDwellDurtnMiliSec,
    11: decodedPacket.fSIRDb,
    12: decodedPacket.uStmExecutionTm,
    13: decodedPacket.uOperationalFreq,
    14: Array.isArray(decodedPacket.auNoOfPulses) ? decodedPacket.auNoOfPulses[0] : null,
    15: Array.isArray(decodedPacket.auNoOfFillPulses) ? decodedPacket.auNoOfFillPulses[0] : null,
    16: Array.isArray(decodedPacket.auPrtInRngeCells) ? decodedPacket.auPrtInRngeCells[0] : null,
    17: Array.isArray(decodedPacket.auPulseWidthInRangeCells)
      ? decodedPacket.auPulseWidthInRangeCells[0]
      : null,
    18: Array.isArray(decodedPacket.auNoOfRangeCells) ? decodedPacket.auNoOfRangeCells[0] : null,
  };
}

/**
 * Validate decoded packet integrity
 * Check for required fields and reasonable value ranges
 *
 * @param {Object} decodedPacket - Decoded packet
 * @returns {Object} Validation result { isValid, errors, warnings }
 */
export function validateDwellPacket(decodedPacket) {
  const result = {
    isValid: true,
    errors: [],
    warnings: [],
  };

  if (!decodedPacket) {
    result.isValid = false;
    result.errors.push("Packet is null or undefined");
    return result;
  }

  // Check critical fields
  if (typeof decodedPacket.uDwellType !== "number") {
    result.errors.push("Missing or invalid uDwellType field");
    result.isValid = false;
  }

  if (typeof decodedPacket.uDwellPlayedStatus !== "number") {
    result.warnings.push("Missing or invalid uDwellPlayedStatus");
  }

  // Validate Dwell Type value range
  if (typeof decodedPacket.uDwellType === "number") {
    if (decodedPacket.uDwellType < 0 || decodedPacket.uDwellType > 65535) {
      result.warnings.push(`Dwell Type ${decodedPacket.uDwellType} is outside expected range`);
    }
  }

  // Validate Play Status values
  if (typeof decodedPacket.uDwellPlayedStatus === "number") {
    if (![0, 1].includes(decodedPacket.uDwellPlayedStatus)) {
      result.warnings.push(
        `Dwell Play Status ${decodedPacket.uDwellPlayedStatus} is not 0 (Played) or 1 (Abort)`
      );
    }
  }

  // Check for NaN in float fields
  const floatFields = [
    "fAzimuth",
    "fElevation",
    "fPaInDeg",
    "fPbInDeg",
    "fPaDja",
    "fPbDja",
    "fCurrentStmLoad",
    "fBorSghtWhnPlyd",
    "fRelativeDelay",
    "fFilteredRelativeDelay",
    "fSIRDb",
    "fDwellDurtnMiliSec",
  ];

  floatFields.forEach((field) => {
    if (typeof decodedPacket[field] === "number" && isNaN(decodedPacket[field])) {
      result.warnings.push(`Field ${field} contains NaN`);
    }
  });

  return result;
}
