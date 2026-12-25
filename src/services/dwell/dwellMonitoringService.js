/**
 * Unified Monitoring Service
 * Handles both DEMO and LIVE packet reception and processing
 */

import { getDwellById } from "../../config/dwellConfig.js";
import demoPacketGenerator from "./demoPacketGenerator.js";

class DwellMonitoringService {
  constructor() {
    this.mode = null; // "DEMO" or "LIVE"
    this.isRunning = false;
    this.listeners = new Map();
    this.selectedDwellIds = new Set();
    this.dwellStatus = new Map();
    this.lastPackets = new Map();
    this.packetCount = 0;
  }

  /**
   * Register event listener
   */
  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
  }

  /**
   * Unregister event listener
   */
  off(event, callback) {
    if (this.listeners.has(event)) {
      const callbacks = this.listeners.get(event);
      const index = callbacks.indexOf(callback);
      if (index > -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  /**
   * Emit event to listeners
   */
  _emit(event, data) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`[Monitoring] Error in ${event} listener:`, error);
        }
      });
    }
  }

  /**
   * Set selected Dwell IDs
   */
  setSelectedDwellIds(dwellIds) {
    this.selectedDwellIds = new Set(dwellIds.filter(id => id !== null));
  }

  /**
   * Process a received packet (from DEMO or LIVE source)
   */
  processPacket(buffer) {
    if (!this.isRunning) return;

    try {
      // Decode packet
      const decoded = this._decodePacket(buffer);
      if (!decoded) return;

      const dwellId = decoded.uDwellType;
      const dwell = getDwellById(dwellId);

      if (!dwell) {
        console.warn(`[Monitoring] Unknown Dwell ID: ${dwellId}`);
        return;
      }

      // Update status
      this.dwellStatus.set(dwellId, {
        isReceiving: true,
        lastPacketTime: new Date().toISOString(),
        playStatus: decoded.uDwellPlayedStatus,
      });

      // Store latest packet
      this.lastPackets.set(dwellId, decoded);
      this.packetCount++;

      // Emit packet received event
      this._emit("packet-received", {
        dwell,
        decoded,
        timestamp: new Date().toISOString(),
      });

      // If this Dwell is selected, emit update
      if (this.selectedDwellIds.has(dwellId)) {
        this._emit("dwell-updated", {
          dwell,
          decoded,
          timestamp: new Date().toISOString(),
        });
      }
    } catch (error) {
      console.error("[Monitoring] Error processing packet:", error);
    }
  }

  /**
   * Decode packet buffer to structure
   */
  _decodePacket(buffer) {
    if (buffer.byteLength < 212) return null;

    const view = new Uint8Array(buffer);

    const readUint16LE = (offset) => {
      return view[offset] | (view[offset + 1] << 8);
    };

    const readUint32LE = (offset) => {
      return (view[offset] | (view[offset + 1] << 8) | (view[offset + 2] << 16) | (view[offset + 3] << 24)) >>> 0;
    };

    const readFloat32LE = (offset) => {
      return new DataView(buffer, offset, 4).getFloat32(0, true);
    };

    return {
      uDwellType: readUint16LE(18),
      uDwellPlayedStatus: view[101],
      uPositionNo: view[16],
      uFenceNo: view[17],
      uSectorNo: readUint16LE(178),
      fAzimuth: readFloat32LE(104),
      fElevation: readFloat32LE(108),
      uRelsTm: readUint32LE(152),
      uDedlin: readUint32LE(156),
      fDwellDurtnMiliSec: readFloat32LE(180),
      fSIRDb: readFloat32LE(204),
      uStmExecutionTm: readUint32LE(160),
      uOperationalFreq: view[38],
      auNoOfPulses: [view[62]],
      auNoOfFillPulses: [view[63]],
      auPrtInRngeCells: [readUint32LE(64)],
      auPulseWidthInRangeCells: [readUint32LE(68)],
      auNoOfRangeCells: [readUint32LE(72)],
    };
  }

  /**
   * Start monitoring in DEMO mode
   */
  startDemo(dwellIds) {
    if (this.isRunning) {
      this.stop();
    }

    this.mode = "DEMO";
    this.isRunning = true;
    this.packetCount = 0;
    this.dwellStatus.clear();
    this.lastPackets.clear();
    this.setSelectedDwellIds(dwellIds);

    this._emit("mode-changed", { mode: "DEMO" });

    demoPacketGenerator.start(dwellIds, (packet) => {
      this.processPacket(packet);
    });
  }

  /**
   * Stop monitoring
   */
  stop() {
    if (!this.isRunning) return;

    this.isRunning = false;

    if (this.mode === "DEMO") {
      demoPacketGenerator.stop();
    }

    this._emit("stopped", {
      mode: this.mode,
      packetCount: this.packetCount,
    });

    this.mode = null;
  }

  /**
   * Get current mode
   */
  getMode() {
    return this.mode;
  }

  /**
   * Get Dwell status
   */
  getStatus(dwellId) {
    return this.dwellStatus.get(dwellId);
  }

  /**
   * Get latest packet for Dwell
   */
  getLastPacket(dwellId) {
    return this.lastPackets.get(dwellId);
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      isRunning: this.isRunning,
      mode: this.mode,
      packetCount: this.packetCount,
      receivingDwellCount: this.dwellStatus.size,
    };
  }
}

export const dwellMonitoringService = new DwellMonitoringService();
export default dwellMonitoringService;
