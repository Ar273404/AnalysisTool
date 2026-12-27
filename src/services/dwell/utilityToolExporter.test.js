import { describe, it, expect } from "vitest";
import {
  createDwellParametersTable,
  createPacketHistoryTable,
  createMonitoringSessionData,
  formatTableValue,
  validateSessionData,
} from "./utilityToolExporter.js";

describe("Utility Tool Exporter", () => {
  describe("createDwellParametersTable", () => {
    it("should create an empty table from empty input", () => {
      const result = createDwellParametersTable([], []);
      expect(result.columns).toEqual([]);
      expect(result.rows).toEqual([]);
    });

    it("should create a table with all columns and rows from packet history", () => {
      const packets = [
        {
          timestamp: "2026-12-26T05:00:04.279Z",
          dwellId: 80,
          dwellName: "Track Request Dwell",
          playStatus: "Played",
          azimuth: 304.71319580078125,
        },
        {
          timestamp: "2026-12-26T05:00:05.284Z",
          dwellId: 83,
          dwellName: "New Born Track Dwell",
          playStatus: "Abort",
          azimuth: 236.1641082763672,
        },
      ];

      const columns = [
        { key: "timestamp", label: "Received" },
        { key: "dwellId", label: "Dwell ID" },
        { key: "dwellName", label: "Dwell Name" },
        { key: "playStatus", label: "Play Status" },
        { key: "azimuth", label: "Azimuth" },
      ];

      const result = createDwellParametersTable(packets, columns);

      expect(result.columns).toEqual(columns);
      expect(result.rows).toHaveLength(2);
      expect(result.rows[0].dwellId).toBe("80");
      expect(result.rows[0].playStatus).toBe("Played");
      expect(result.rows[1].playStatus).toBe("Abort");
    });

    it("should handle missing values as N/A", () => {
      const packets = [
        {
          timestamp: "2026-12-26T05:00:04.279Z",
          dwellId: 80,
          dwellName: "Track Request Dwell",
        },
      ];

      const columns = [
        { key: "timestamp", label: "Received" },
        { key: "dwellId", label: "Dwell ID" },
        { key: "dwellName", label: "Dwell Name" },
        { key: "missingField", label: "Missing" },
      ];

      const result = createDwellParametersTable(packets, columns);

      expect(result.rows[0].missingField).toBe("N/A");
    });
  });

  describe("createPacketHistoryTable", () => {
    it("should create an empty table from empty input", () => {
      const result = createPacketHistoryTable([]);
      expect(result.columns).toEqual([]);
      expect(result.rows).toEqual([]);
    });

    it("should extract all unique columns from packet history", () => {
      const packets = [
        { timestamp: "2026-12-26T05:00:04.279Z", dwellId: 80, azimuth: 304.71 },
        { timestamp: "2026-12-26T05:00:05.284Z", dwellId: 83, elevation: 236.16 },
      ];

      const result = createPacketHistoryTable(packets);

      const columnKeys = result.columns.map((c) => c.key);
      expect(columnKeys).toContain("timestamp");
      expect(columnKeys).toContain("dwellId");
      expect(columnKeys).toContain("azimuth");
      expect(columnKeys).toContain("elevation");
    });

    it("should maintain column order preference", () => {
      const packets = [
        {
          dwellId: 80,
          timestamp: "2026-12-26T05:00:04.279Z",
          playStatus: "Played",
          dwellName: "Track",
        },
      ];

      const result = createPacketHistoryTable(packets);

      const columnKeys = result.columns.map((c) => c.key);
      const timestampIdx = columnKeys.indexOf("timestamp");
      const dwellIdIdx = columnKeys.indexOf("dwellId");
      const dwellNameIdx = columnKeys.indexOf("dwellName");
      const playStatusIdx = columnKeys.indexOf("playStatus");

      // timestamp should come before dwellId
      expect(timestampIdx).toBeLessThan(dwellIdIdx);
      // dwellId before dwellName
      expect(dwellIdIdx).toBeLessThan(dwellNameIdx);
      // dwellName before playStatus
      expect(dwellNameIdx).toBeLessThan(playStatusIdx);
    });

    it("should include all records without truncation", () => {
      const packets = Array.from({ length: 100 }, (_, i) => ({
        timestamp: `2026-12-26T05:00:${String(i).padStart(2, "0")}.000Z`,
        dwellId: 80 + i,
        dwellName: `Dwell ${i}`,
      }));

      const result = createPacketHistoryTable(packets);

      expect(result.rows).toHaveLength(100);
    });
  });

  describe("formatTableValue", () => {
    it("should format null and undefined as N/A", () => {
      expect(formatTableValue(null)).toBe("N/A");
      expect(formatTableValue(undefined)).toBe("N/A");
      expect(formatTableValue("")).toBe("N/A");
    });

    it("should format numbers as strings", () => {
      expect(formatTableValue(123)).toBe("123");
      expect(formatTableValue(123.456)).toBe("123.456");
      expect(formatTableValue(0)).toBe("0");
    });

    it("should format booleans appropriately", () => {
      expect(formatTableValue(true)).toBe("Yes");
      expect(formatTableValue(false)).toBe("No");
    });

    it("should format arrays as comma-separated values", () => {
      expect(formatTableValue([1, 2, 3])).toBe("1, 2, 3");
      expect(formatTableValue(["a", "b", "c"])).toBe("a, b, c");
      expect(formatTableValue([null, 1, "test"])).toBe("N/A, 1, test");
    });

    it("should handle strings without modification", () => {
      expect(formatTableValue("test")).toBe("test");
      expect(formatTableValue("Played")).toBe("Played");
    });
  });

  describe("createMonitoringSessionData", () => {
    it("should return null for invalid operation", () => {
      expect(createMonitoringSessionData(null)).toBeNull();
      expect(createMonitoringSessionData({})).toBeNull();
    });

    it("should extract complete session data from operation", () => {
      const operation = {
        operation: "Signal and PRI monitoring session",
        module: "utility-tool",
        mode: "DEMO",
        createdAt: "2026-12-26T05:00:00.000Z",
        description: "Test session",
        data: {
          startTime: "2026-12-26T05:00:00.000Z",
          stopTime: "2026-12-26T05:00:30.000Z",
          packetCount: 50,
          receivingDwellCount: 5,
          dwells: [{ dwellId: 80, dwellName: "Test" }],
          packetHistory: [
            { timestamp: "2026-12-26T05:00:04.279Z", dwellId: 80 },
            { timestamp: "2026-12-26T05:00:05.284Z", dwellId: 83 },
          ],
          configuration: {
            selectedDwells: [{ id: 80, name: "Track Request Dwell" }],
          },
        },
      };

      const result = createMonitoringSessionData(operation);

      expect(result.sessionInfo.operation).toBe("Signal and PRI monitoring session");
      expect(result.sessionInfo.mode).toBe("DEMO");
      expect(result.statistics.packetCount).toBe(50);
      expect(result.statistics.packetHistoryCount).toBe(2);
      expect(result.dwellParameters.rows).toHaveLength(2);
      expect(result.packetHistory.rows).toHaveLength(2);
    });

    it("should include all packet history records without truncation", () => {
      const packetHistory = Array.from({ length: 1000 }, (_, i) => ({
        timestamp: `2026-12-26T05:00:${String(i % 60).padStart(2, "0")}.000Z`,
        dwellId: 80 + (i % 10),
        playStatus: i % 2 === 0 ? "Played" : "Abort",
      }));

      const operation = {
        module: "utility-tool",
        operation: "Test",
        data: {
          startTime: "2026-12-26T05:00:00.000Z",
          stopTime: "2026-12-26T05:00:30.000Z",
          packetCount: 1000,
          receivingDwellCount: 10,
          dwells: [],
          packetHistory,
        },
      };

      const result = createMonitoringSessionData(operation);

      expect(result.statistics.packetHistoryCount).toBe(1000);
      expect(result.packetHistory.rows).toHaveLength(1000);
    });
  });

  describe("validateSessionData", () => {
    it("should return valid when counts match", () => {
      const savedData = {
        statistics: {
          packetHistoryCount: 10,
          dwellRecordCount: 10,
        },
      };

      const exportedData = {
        packetHistory: { rows: Array(10).fill({}) },
        dwellParameters: { rows: Array(10).fill({}), columns: [{ key: "id" }] },
      };

      const result = validateSessionData(savedData, exportedData);

      expect(result.valid).toBe(true);
      expect(result.issues).toHaveLength(0);
    });

    it("should detect packet history count mismatch", () => {
      const savedData = {
        statistics: { packetHistoryCount: 100, dwellRecordCount: 10 },
      };

      const exportedData = {
        packetHistory: { rows: Array(50).fill({}) },
        dwellParameters: { rows: Array(10).fill({}), columns: [{ key: "id" }] },
      };

      const result = validateSessionData(savedData, exportedData);

      expect(result.valid).toBe(false);
      expect(result.issues.some((i) => i.includes("Packet history count mismatch"))).toBe(true);
    });

    it("should detect dwell record count mismatch", () => {
      const savedData = {
        statistics: { packetHistoryCount: 10, dwellRecordCount: 10 },
      };

      const exportedData = {
        packetHistory: { rows: Array(10).fill({}) },
        dwellParameters: { rows: Array(5).fill({}), columns: [{ key: "id" }] },
      };

      const result = validateSessionData(savedData, exportedData);

      expect(result.valid).toBe(false);
      expect(result.issues.some((i) => i.includes("Dwell record count mismatch"))).toBe(true);
    });

    it("should detect missing columns", () => {
      const savedData = {
        statistics: { packetHistoryCount: 10, dwellRecordCount: 10 },
      };

      const exportedData = {
        packetHistory: { rows: Array(10).fill({}), columns: [] },
        dwellParameters: { rows: Array(10).fill({}), columns: [] },
      };

      const result = validateSessionData(savedData, exportedData);

      expect(result.valid).toBe(false);
      expect(result.issues.length).toBeGreaterThan(0);
    });
  });
});
