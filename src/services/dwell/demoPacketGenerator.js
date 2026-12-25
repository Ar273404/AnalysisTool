/**
 * Demo Packet Generator
 * Generates realistic demo RRM Dwell packets for testing and demonstration
 */

import { getDwellById } from "../../config/dwellConfig.js";

class DemoPacketGenerator {
  constructor() {
    this.isGenerating = false;
    this.intervalId = null;
    this.selectedDwellIds = [];
    this.currentDwellIndex = 0;
    this.packetCallback = null;
    this.generatedCount = 0;
  }

  /**
   * Start generating demo packets
   * @param {number[]} dwellIds - Selected Dwell IDs to generate packets for
   * @param {Function} onPacket - Callback function when packet is generated
   * @param {number} intervalMs - Interval between packets (default 1000ms)
   */
  start(dwellIds, onPacket, intervalMs = 1000) {
    if (this.isGenerating) {
      console.warn("[Demo Generator] Already generating packets");
      return;
    }

    this.selectedDwellIds = [...dwellIds];
    this.packetCallback = onPacket;
    this.isGenerating = true;
    this.currentDwellIndex = 0;
    this.generatedCount = 0;

    if (this.selectedDwellIds.length === 0) {
      console.warn("[Demo Generator] No Dwells selected");
      return;
    }

    // Generate first packet immediately
    this._generateAndSend();

    // Then continue at interval
    this.intervalId = setInterval(() => {
      if (this.isGenerating) {
        this._generateAndSend();
      }
    }, intervalMs);
  }

  /**
   * Stop generating packets
   */
  stop() {
    this.isGenerating = false;
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  /**
   * Generate and send a single packet
   */
  _generateAndSend() {
    if (!this.isGenerating || this.selectedDwellIds.length === 0) return;

    // Get next Dwell ID in rotation
    const dwellId = this.selectedDwellIds[this.currentDwellIndex];
    this.currentDwellIndex = (this.currentDwellIndex + 1) % this.selectedDwellIds.length;

    // Generate packet
    const packet = this._generatePacket(dwellId);

    // Send via callback
    if (this.packetCallback) {
      this.packetCallback(packet);
    }

    this.generatedCount++;
  }

  /**
   * Generate a demo packet for a specific Dwell
   */
  _generatePacket(dwellId) {
    const buffer = new ArrayBuffer(212);
    const view = new Uint8Array(buffer);

    // Helper functions
    const writeUint16LE = (offset, value) => {
      view[offset] = value & 0xff;
      view[offset + 1] = (value >> 8) & 0xff;
    };

    const writeUint32LE = (offset, value) => {
      view[offset] = value & 0xff;
      view[offset + 1] = (value >> 8) & 0xff;
      view[offset + 2] = (value >> 16) & 0xff;
      view[offset + 3] = (value >> 24) & 0xff;
    };

    const writeFloat32LE = (offset, value) => {
      const dataView = new DataView(buffer, offset, 4);
      dataView.setFloat32(0, value, true);
    };

    // Write Dwell Type (offset 18)
    writeUint16LE(18, dwellId);

    // Write Position Number (offset 16)
    view[16] = Math.floor(Math.random() * 16) + 1;

    // Write Fence Number (offset 17)
    view[17] = Math.floor(Math.random() * 8);

    // Write Sector Number (offset 178)
    writeUint16LE(178, Math.floor(Math.random() * 360));

    // Write Azimuth (offset 104, float)
    writeFloat32LE(104, Math.random() * 360);

    // Write Elevation (offset 108, float)
    writeFloat32LE(108, (Math.random() - 0.5) * 180);

    // Write Release Time (offset 152)
    writeUint32LE(152, Math.floor(Math.random() * 2000) + 100);

    // Write Deadline (offset 156)
    writeUint32LE(156, Math.floor(Math.random() * 3000) + 500);

    // Write Dwell Duration (offset 180, float)
    writeFloat32LE(180, Math.random() * 500 + 50);

    // Write SIR (offset 204, float)
    writeFloat32LE(204, Math.random() * 60 - 20);

    // Write STM Execution Time (offset 160)
    writeUint32LE(160, Math.floor(Math.random() * 500) + 10);

    // Write Operational Frequency (offset 38)
    view[38] = Math.floor(Math.random() * 256);

    // Write Number of Pulses (offset 62)
    view[62] = Math.floor(Math.random() * 190) + 10;

    // Write Number of Fill Pulses (offset 63)
    view[63] = Math.floor(Math.random() * 50);

    // Write PRT (offset 64)
    writeUint32LE(64, Math.floor(Math.random() * 1000) + 100);

    // Write Pulse Width (offset 68)
    writeUint32LE(68, Math.floor(Math.random() * 500) + 10);

    // Write Number of Range Cells (offset 72)
    writeUint32LE(72, Math.floor(Math.random() * 2000) + 100);

    // Write Dwell Play Status (offset 101) - 80% Played, 20% Abort
    view[101] = Math.random() > 0.8 ? 1 : 0;

    return buffer;
  }

  /**
   * Get generation statistics
   */
  getStats() {
    return {
      isGenerating: this.isGenerating,
      packetsGenerated: this.generatedCount,
      selectedDwellCount: this.selectedDwellIds.length,
    };
  }

  /**
   * Reset statistics
   */
  reset() {
    this.generatedCount = 0;
    this.currentDwellIndex = 0;
  }
}

export const demoPacketGenerator = new DemoPacketGenerator();
export default demoPacketGenerator;
