const { EventEmitter } = require("events");

class DwellProcessor extends EventEmitter {
  constructor(dwellRegistry) {
    super();
    this.dwellRegistry = dwellRegistry;
    this.dwellStatus = new Map();
    this.lastDwellPackets = new Map();
    this.selectedDwells = new Set();
    this.initializeDwellStatus();
  }

  initializeDwellStatus() {
    const allDwells = this.dwellRegistry.getAllDwells();
    allDwells.forEach((dwell) => {
      this.dwellStatus.set(dwell.id, {
        id: dwell.id,
        name: dwell.name,
        selected: false,
        receiving: false,
        playStatus: null,
        lastUpdated: null,
        lastError: null,
      });
    });
  }

  selectDwell(dwellId) {
    if (this.dwellStatus.has(dwellId)) {
      const status = this.dwellStatus.get(dwellId);
      status.selected = true;
      this.selectedDwells.add(dwellId);
      this.emit("dwellSelected", { dwellId, status });
    }
  }

  deselectDwell(dwellId) {
    if (this.dwellStatus.has(dwellId)) {
      const status = this.dwellStatus.get(dwellId);
      status.selected = false;
      this.selectedDwells.delete(dwellId);
      this.emit("dwellDeselected", { dwellId });
    }
  }

  setSelectedDwells(dwellIds) {
    this.selectedDwells.clear();
    this.dwellStatus.forEach((status) => {
      status.selected = false;
    });
    if (Array.isArray(dwellIds)) {
      dwellIds.forEach((id) => {
        if (this.dwellStatus.has(id)) {
          const status = this.dwellStatus.get(id);
          status.selected = true;
          this.selectedDwells.add(id);
        }
      });
    }
    this.emit("selectedDwellsChanged", { dwellIds: Array.from(this.selectedDwells) });
  }

  processDwellPacket(dwellType, fields) {
    const dwell = this.dwellRegistry.getDwellById(dwellType);
    if (!dwell) {
      this.emit("unknownDwell", { dwellType, fields });
      return null;
    }

    const status = this.dwellStatus.get(dwellType);
    if (status) {
      status.receiving = true;
      status.lastUpdated = Date.now();
      status.playStatus = fields.dwellPlayedStatus === 0 ? "Played" : fields.dwellPlayedStatus === 1 ? "Abort" : "Unknown";

      this.lastDwellPackets.set(dwellType, { fields, receivedAt: Date.now(), dwellName: dwell.name });

      this.emit("dwellPacketReceived", {
        dwellId: dwellType,
        dwellName: dwell.name,
        status: status.playStatus,
        fields,
        selected: status.selected,
      });

      if (status.selected) {
        this.emit("selectedDwellUpdate", {
          dwellId: dwellType,
          dwellName: dwell.name,
          fields,
          receivedAt: Date.now(),
        });
      }
    }

    return dwell;
  }

  getDwellStatus(dwellId) {
    return this.dwellStatus.get(dwellId) || null;
  }

  getAllDwellStatus() {
    return Array.from(this.dwellStatus.values());
  }

  getLastPacket(dwellId) {
    return this.lastDwellPackets.get(dwellId) || null;
  }

  reset() {
    this.dwellStatus.forEach((status) => {
      status.receiving = false;
      status.playStatus = null;
      status.lastUpdated = null;
      status.lastError = null;
    });
    this.lastDwellPackets.clear();
    this.emit("processorReset");
  }
}

module.exports = DwellProcessor;
