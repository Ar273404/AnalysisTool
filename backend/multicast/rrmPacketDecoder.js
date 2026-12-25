const SMsgHeader = require("./smsgHeader");

const MAX_NO_OF_BURSTS_IN_A_DWELL = 1;

const PARAMETER_MAPPINGS = {
  dwellType: { field: "uDwellType", offset: 20, type: "uint16", displayName: "Dwell Type" },
  dwellPlayedStatus: { field: "uDwellPlayedStatus", offset: 138, type: "uint8", displayName: "Dwell Play Status" },
  positionNo: { field: "uPositionNo", offset: 16, type: "uint8", displayName: "Position Number" },
  fenceNo: { field: "uFenceNo", offset: 17, type: "uint8", displayName: "Fence Number" },
  sectorNo: { field: "uSectorNo", offset: 162, type: "uint16", displayName: "Sector Number" },
  azimuth: { field: "fAzimuth", offset: 142, type: "float", displayName: "Azimuth" },
  elevation: { field: "fElevation", offset: 146, type: "float", displayName: "Elevation" },
  releaseTime: { field: "uRelsTm", offset: 156, type: "uint32", displayName: "Release Time" },
  deadline: { field: "uDedlin", offset: 160, type: "uint32", displayName: "Deadline" },
  dwellDuration: { field: "fDwellDurtnMiliSec", offset: 164, type: "float", displayName: "Dwell Duration" },
  sir: { field: "fSIRDb", offset: 181, type: "float", displayName: "SIR" },
  stmExecutionTime: { field: "uStmExecutionTm", offset: 158, type: "uint32", displayName: "STM Execution Time" },
  operationalFreq: { field: "uOperationalFreq", offset: 109, type: "uint8", displayName: "Operational Frequency" },
  numPulses: { field: "auNoOfPulses[0]", offset: 127, type: "uint8", displayName: "Number of Pulses" },
  numFillPulses: { field: "auNoOfFillPulses[0]", offset: 128, type: "uint8", displayName: "Number of Fill Pulses" },
  prt: { field: "auPrtInRngeCells[0]", offset: 129, type: "uint32", displayName: "PRT" },
  pulseWidth: { field: "auPulseWidthInRangeCells[0]", offset: 133, type: "uint32", displayName: "Pulse Width" },
  numRangeCells: { field: "auNoOfRangeCells[0]", offset: 137, type: "uint32", displayName: "Number of Range Cells" },
};

class RRMPacketDecoder {
  static decodeDwellPlayedStatus(payload) {
    if (!Buffer.isBuffer(payload) || payload.length < 190) {
      return { parserStatus: "Invalid packet", decodedMessage: null, fields: {} };
    }

    try {
      const msgHeader = SMsgHeader.decode(payload.slice(0, 16));

      const fields = {};
      const dwellType = this.readUInt16(payload, 20);

      fields.dwellType = dwellType;
      fields.dwellPlayedStatus = this.readUInt8(payload, 138);
      fields.positionNo = this.readUInt8(payload, 16);
      fields.fenceNo = this.readUInt8(payload, 17);
      fields.sectorNo = this.readUInt16(payload, 162);
      fields.azimuth = this.readFloat(payload, 142);
      fields.elevation = this.readFloat(payload, 146);
      fields.releaseTime = this.readUInt32(payload, 156);
      fields.deadline = this.readUInt32(payload, 160);
      fields.dwellDuration = this.readFloat(payload, 164);
      fields.sir = this.readFloat(payload, 181);
      fields.stmExecutionTime = this.readUInt32(payload, 158);
      fields.operationalFreq = this.readUInt8(payload, 109);
      fields.numPulses = this.readUInt8(payload, 127);
      fields.numFillPulses = this.readUInt8(payload, 128);
      fields.prt = this.readUInt32(payload, 129);
      fields.pulseWidth = this.readUInt32(payload, 133);
      fields.numRangeCells = this.readUInt32(payload, 137);

      const statusText = fields.dwellPlayedStatus === 0 ? "Played" : fields.dwellPlayedStatus === 1 ? "Abort" : "Unknown";

      return {
        parserStatus: "RRM Dwell Played Status",
        sequenceNumber: null,
        decodedMessage: `Dwell Type: ${dwellType}, Status: ${statusText}`,
        msgHeader,
        dwellType,
        statusText,
        fields,
        receivedAt: Date.now(),
      };
    } catch (error) {
      return {
        parserStatus: "Decode error",
        decodedMessage: error.message,
        fields: {},
      };
    }
  }

  static readUInt8(buffer, offset) {
    if (offset + 1 > buffer.length) return null;
    return buffer.readUInt8(offset);
  }

  static readUInt16(buffer, offset) {
    if (offset + 2 > buffer.length) return null;
    return buffer.readUInt16LE(offset);
  }

  static readUInt32(buffer, offset) {
    if (offset + 4 > buffer.length) return null;
    return buffer.readUInt32LE(offset);
  }

  static readFloat(buffer, offset) {
    if (offset + 4 > buffer.length) return null;
    return buffer.readFloatLE(offset);
  }

  static getParameterName(fieldName) {
    const mapping = PARAMETER_MAPPINGS[fieldName];
    return mapping ? mapping.displayName : fieldName;
  }

  static getAllParameters(fields) {
    const result = {};
    Object.entries(PARAMETER_MAPPINGS).forEach(([key, mapping]) => {
      if (fields.hasOwnProperty(key)) {
        result[mapping.displayName] = {
          value: fields[key],
          field: mapping.field,
        };
      }
    });
    return result;
  }
}

module.exports = RRMPacketDecoder;
