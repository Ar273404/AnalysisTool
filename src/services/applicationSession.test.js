import { expect, it, vi } from "vitest";

it("shares datasets in memory, notifies subscribers, and starts empty on a new renderer session", async () => {
  vi.resetModules();
  const session = await import("./applicationSession");
  const datasets = await import("./gps/gpsPlotDatasetService");
  const listener = vi.fn();
  const unsubscribe = session.subscribeSessionDatasets(listener);
  const gps = { records: [{ timestamp: "10:00:00", range: 42 }] };
  datasets.saveGpsPlotDataset(gps);
  datasets.saveRadarPlotDataset([{ trackId: "TRK-001", records: [] }], ["TRK-001"], "m");
  expect(datasets.readGpsPlotDataset()).toEqual(gps);
  expect(datasets.readRadarPlotDataset().selectedTrackIds).toEqual(["TRK-001"]);
  expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();
  datasets.clearGpsPlotDataset();
  expect(listener).toHaveBeenCalledTimes(2);
  vi.resetModules();
  const fresh = await import("./gps/gpsPlotDatasetService");
  expect(fresh.readGpsPlotDataset()).toBeNull();
  expect(fresh.readRadarPlotDataset()).toBeNull();
});
