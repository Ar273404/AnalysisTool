/**
 * RRM Dwell Packet Configuration
 *
 * This file contains configurable settings for RRM multicast packet reception.
 * Currently set to DEMO mode with provisional values.
 *
 * To switch to LIVE mode with actual RRM configuration:
 * - Update DEMO_MODE to false
 * - Replace multicast group, port, interface with actual RRM values
 * - Verify packet structure size and byte order from actual RRM sender
 */

// ============================================================================
// MODE CONFIGURATION
// ============================================================================

/** Set to true for demo/test mode, false for actual RRM multicast reception */
export const DEMO_MODE = true;

// ============================================================================
// MULTICAST CONFIGURATION (DEMO VALUES - PROVISIONAL)
// ============================================================================

export const MULTICAST_CONFIG = {
  // Multicast group IP address
  // DEMO: 239.192.1.1 (private multicast range)
  // LIVE: Will be replaced with actual RRM multicast group
  groupIp: "239.192.1.1",

  // UDP destination port
  // DEMO: 12345 (provisional)
  // LIVE: Will be replaced with actual RRM port
  port: 12345,

  // Network interface for binding (optional)
  // DEMO: null (use default)
  // LIVE: May specify specific interface IP
  interfaceIp: null,

  // Multicast TTL (time to live)
  // DEMO: 1 (local network only)
  // LIVE: May vary based on RRM configuration
  ttl: 1,

  // Channel name for integration with DataReader
  channelId: "dwellPlayedStatus",
};

// ============================================================================
// PACKET STRUCTURE CONFIGURATION (DEMO/PROVISIONAL)
// ============================================================================

/**
 * SMsgHeader structure definition (DEMO/PROVISIONAL)
 *
 * Actual RRM SMsgHeader must be verified.
 * Current assumption: 16 bytes total
 *
 * Field layout (assumed, needs confirmation):
 * - Offset 0-1: Hours (u_int8_t)
 * - Offset 1-2: Minutes (u_int8_t)
 * - Offset 2-3: Reserved/Padding (u_int16_t)
 * - Offset 4-7: Destination (u_int32_t)
 * - Offset 8-11: Message ID (u_int32_t)
 * - Offset 12-15: Source (u_int32_t)
 */
export const SMSG_HEADER_CONFIG = {
  // Total header size (confirmed as 16 bytes)
  size: 16,

  // Field offsets within header (DEMO assumptions, needs verification)
  fields: {
    hours: { offset: 0, size: 1, type: "uint8" },
    minutes: { offset: 1, size: 1, type: "uint8" },
    destination: { offset: 4, size: 4, type: "uint32" },
    messageId: { offset: 8, size: 4, type: "uint32" },
    source: { offset: 12, size: 4, type: "uint32" },
  },
};

/**
 * SDwellRequest packet structure configuration
 *
 * This defines the packet layout for RRM Dwell Played Status packets.
 *
 * CALCULATION METHOD:
 * - Based on C struct definition with MAX_NO_OF_BURSTS_IN_A_DWELL = 1
 * - Assumes standard struct packing (4-byte alignment)
 * - Excludes pointer fields (ptLeft, ptRight) which are not transmitted
 * - Provisional size: 212 bytes (calculated, needs verification)
 *
 * BYTE ORDER: Little-endian (assumed, needs verification)
 * STRUCTURE PACKING: Default/4-byte alignment (assumed, needs verification)
 */
export const SDWELL_REQUEST_CONFIG = {
  // Provisional total packet size (excluding message header)
  // Calculated as: Header (16) + Payload (196) = 212 bytes
  // This is a provisional calculation; actual size must be verified
  size: 212,

  // Note: Header is part of the packet, offset starts at 0
  // SMsgHeader occupies bytes 0-15

  // Field definitions with their offsets and types
  // IMPORTANT: These offsets are PROVISIONAL and need verification
  // against actual RRM packet capture and C struct layout
  fields: {
    // Message header
    tCmdHeader: { offset: 0, size: 16, type: "header" },

    // Position and Fence (after header at offset 16)
    uPositionNo: { offset: 16, size: 1, type: "uint8" },
    uFenceNo: { offset: 17, size: 1, type: "uint8" },

    // Dwell Type (key for Dwell identification)
    uDwellType: { offset: 18, size: 2, type: "uint16" },

    uDwellRqstIdntfr: { offset: 20, size: 4, type: "uint32" },
    uPrty: { offset: 24, size: 4, type: "uint32" },

    uDwellGroup: { offset: 28, size: 1, type: "uint8" },
    uNbOfDwellsInGroup: { offset: 29, size: 1, type: "uint8" },
    uTxBeamType: { offset: 30, size: 1, type: "uint8" },
    uRxBeamType: { offset: 31, size: 1, type: "uint8" },

    auTransmitFreq: { offset: 32, size: 6, type: "uint8_array" },
    uOperationalFreq: { offset: 38, size: 1, type: "uint8" },
    uTimingType: { offset: 39, size: 1, type: "uint8" },

    aBurstId: { offset: 40, size: 1, type: "uint8_array", arrayLen: 1 },
    auBiteEnabled: { offset: 41, size: 1, type: "uint8_array", arrayLen: 1 },

    uSlbEnabled: { offset: 42, size: 1, type: "uint8" },
    uNbOfBursts: { offset: 43, size: 1, type: "uint8" },
    uVelocityMetrPerSec: { offset: 44, size: 1, type: "uint8" },
    uDirection: { offset: 45, size: 1, type: "uint8" },
    uRingOrRadial: { offset: 46, size: 1, type: "uint8" },
    uCalibFrequency: { offset: 47, size: 1, type: "uint8" },
    uMessageNb: { offset: 48, size: 1, type: "uint8" },
    uFieldOrOperationalBite: { offset: 49, size: 1, type: "uint8" },

    uAgrId: { offset: 50, size: 2, type: "uint16" },
    uNoOfBites: { offset: 52, size: 1, type: "uint8" },
    uBiteid: { offset: 53, size: 1, type: "uint8" },

    auProcessingStartRangeCell: { offset: 54, size: 2, type: "uint16_array", arrayLen: 1 },
    auProcessingEndRangeCell: { offset: 56, size: 2, type: "uint16_array", arrayLen: 1 },

    uTargetRangeInMetrs: { offset: 58, size: 4, type: "uint32" },

    auNoOfPulses: { offset: 62, size: 1, type: "uint8_array", arrayLen: 1 },
    auNoOfFillPulses: { offset: 63, size: 1, type: "uint8_array", arrayLen: 1 },

    auPrtInRngeCells: { offset: 64, size: 4, type: "uint32_array", arrayLen: 1 },
    auPulseWidthInRangeCells: { offset: 68, size: 4, type: "uint32_array", arrayLen: 1 },
    auNoOfRangeCells: { offset: 72, size: 4, type: "uint32_array", arrayLen: 1 },

    auBite1RangeInMetrs: { offset: 76, size: 4, type: "uint32_array", arrayLen: 1 },
    auBite2RangeInMetrs: { offset: 80, size: 4, type: "uint32_array", arrayLen: 1 },

    auDoppler1: { offset: 84, size: 4, type: "uint32_array", arrayLen: 1 },
    auDoppler2: { offset: 88, size: 4, type: "uint32_array", arrayLen: 1 },

    auGatedProcStartRangeCell: { offset: 92, size: 4, type: "uint32_array", arrayLen: 1 },
    auGatedProcEndRangeCell: { offset: 96, size: 4, type: "uint32_array", arrayLen: 1 },

    uScheduleStatus: { offset: 100, size: 1, type: "uint8" },
    uDwellPlayedStatus: { offset: 101, size: 1, type: "uint8" },
    uLjfEnableDjfOjaFlag: { offset: 102, size: 1, type: "uint8" },
    uRangeResolutionFlag: { offset: 103, size: 1, type: "uint8" },

    fAzimuth: { offset: 104, size: 4, type: "float32" },
    fElevation: { offset: 108, size: 4, type: "float32" },
    fPaInDeg: { offset: 112, size: 4, type: "float32" },
    fPbInDeg: { offset: 116, size: 4, type: "float32" },
    fPaDja: { offset: 120, size: 4, type: "float32" },
    fPbDja: { offset: 124, size: 4, type: "float32" },

    uMtiAgcPulses: { offset: 128, size: 2, type: "uint16" },
    uNlfmlfm: { offset: 130, size: 2, type: "uint16" },
    uStcLaw: { offset: 132, size: 2, type: "uint16" },
    uStcStartingAttenuation: { offset: 134, size: 2, type: "uint16" },

    uStcStartingRange: { offset: 136, size: 4, type: "uint32" },
    uStcOffset: { offset: 140, size: 4, type: "uint32" },

    fCurrentStmLoad: { offset: 144, size: 4, type: "float32" },
    fBorSghtWhnPlyd: { offset: 148, size: 4, type: "float32" },

    uRelsTm: { offset: 152, size: 4, type: "uint32" },
    uDedlin: { offset: 156, size: 4, type: "uint32" },
    uStmExecutionTm: { offset: 160, size: 4, type: "uint32" },
    uStmCurrntTm: { offset: 164, size: 4, type: "uint32" },

    uWaveformNo: { offset: 168, size: 4, type: "uint32" },
    uTrackId: { offset: 172, size: 4, type: "uint32" },

    uRdpDwellRqstId: { offset: 176, size: 2, type: "uint16" },
    uSectorNo: { offset: 178, size: 2, type: "uint16" },

    fDwellDurtnMiliSec: { offset: 180, size: 4, type: "float32" },
    uLastUpdateTime: { offset: 184, size: 4, type: "uint32" },

    uTransmissionMode: { offset: 188, size: 1, type: "uint8" },
    uInhibited: { offset: 189, size: 1, type: "uint8" },
    uSearchInhibited: { offset: 190, size: 1, type: "uint8" },
    uOprtnFcsMcs: { offset: 191, size: 1, type: "uint8" },
    uFenceDisabled: { offset: 192, size: 1, type: "uint8" },

    // Bit-packed fields (combined into one byte for demo purposes)
    uGatedProcEnable: { offset: 193, size: 1, type: "uint8", bitfield: { bits: 4, shift: 0 } },
    uAcpEnabled: { offset: 193, size: 1, type: "uint8", bitfield: { bits: 2, shift: 4 } },
    uBurnThroughEnabled: { offset: 193, size: 1, type: "uint8", bitfield: { bits: 2, shift: 6 } },

    uSlcEnabled: { offset: 194, size: 1, type: "uint8", bitfield: { bits: 2, shift: 0 } },
    u1stGuardStatus: { offset: 194, size: 1, type: "uint8", bitfield: { bits: 2, shift: 2 } },
    u2ndGuardStatus: { offset: 194, size: 1, type: "uint8", bitfield: { bits: 2, shift: 4 } },
    u3rdGuardStatus: { offset: 194, size: 1, type: "uint8", bitfield: { bits: 2, shift: 6 } },

    uMtiEnabled: { offset: 195, size: 1, type: "uint8" },

    fRelativeDelay: { offset: 196, size: 4, type: "float32" },
    fFilteredRelativeDelay: { offset: 200, size: 4, type: "float32" },
    fSIRDb: { offset: 204, size: 4, type: "float32" },

    uPreviousDwellId: { offset: 208, size: 4, type: "uint32" },
    // Note: ptLeft and ptRight are pointers and NOT transmitted
  },
};

// ============================================================================
// PARAMETER MAPPING (18 Required Parameters)
// ============================================================================

/**
 * Maps the 18 required parameters from C structure fields to UI display names
 * and specifies the data type and formatting for each
 */
export const PARAMETER_DISPLAY_MAPPING = [
  {
    id: 1,
    fieldName: "uDwellType",
    displayName: "Dwell ID",
    type: "uint16",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 2,
    fieldName: "uDwellPlayedStatus",
    displayName: "Dwell Play Status",
    type: "uint8",
    format: "status",
    statusMap: { 0: "Played", 1: "Abort" },
  },
  {
    id: 3,
    fieldName: "uPositionNo",
    displayName: "Position Number",
    type: "uint8",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 4,
    fieldName: "uFenceNo",
    displayName: "Fence Number",
    type: "uint8",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 5,
    fieldName: "uSectorNo",
    displayName: "Sector Number",
    type: "uint16",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 6,
    fieldName: "fAzimuth",
    displayName: "Azimuth",
    type: "float32",
    format: "decimal",
    decimals: 2,
  },
  {
    id: 7,
    fieldName: "fElevation",
    displayName: "Elevation",
    type: "float32",
    format: "decimal",
    decimals: 2,
  },
  {
    id: 8,
    fieldName: "uRelsTm",
    displayName: "Release Time",
    type: "uint32",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 9,
    fieldName: "uDedlin",
    displayName: "Deadline",
    type: "uint32",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 10,
    fieldName: "fDwellDurtnMiliSec",
    displayName: "Dwell Duration",
    type: "float32",
    format: "decimal",
    decimals: 1,
  },
  {
    id: 11,
    fieldName: "fSIRDb",
    displayName: "SIR",
    type: "float32",
    format: "decimal",
    decimals: 2,
  },
  {
    id: 12,
    fieldName: "uStmExecutionTm",
    displayName: "STM Execution Time",
    type: "uint32",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 13,
    fieldName: "uOperationalFreq",
    displayName: "Operational Frequency",
    type: "uint8",
    format: "decimal",
    decimals: 0,
  },
  {
    id: 14,
    fieldName: "auNoOfPulses[0]",
    displayName: "Number of Pulses",
    type: "uint8",
    format: "decimal",
    decimals: 0,
    arrayIndex: 0,
  },
  {
    id: 15,
    fieldName: "auNoOfFillPulses[0]",
    displayName: "Number of Fill Pulses",
    type: "uint8",
    format: "decimal",
    decimals: 0,
    arrayIndex: 0,
  },
  {
    id: 16,
    fieldName: "auPrtInRngeCells[0]",
    displayName: "PRT",
    type: "uint32",
    format: "decimal",
    decimals: 0,
    arrayIndex: 0,
  },
  {
    id: 17,
    fieldName: "auPulseWidthInRangeCells[0]",
    displayName: "Pulse Width",
    type: "uint32",
    format: "decimal",
    decimals: 0,
    arrayIndex: 0,
  },
  {
    id: 18,
    fieldName: "auNoOfRangeCells[0]",
    displayName: "Number of Range Cells",
    type: "uint32",
    format: "decimal",
    decimals: 0,
    arrayIndex: 0,
  },
];

// ============================================================================
// BYTE ORDER AND ENCODING
// ============================================================================

/** Byte order for multi-byte fields */
export const BYTE_ORDER = "little-endian"; // "little-endian" or "big-endian"

/** Text encoding for string fields (if any) */
export const TEXT_ENCODING = "utf-8";
