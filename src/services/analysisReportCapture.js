export function radarTrackCapture({ tracks, fileName, rangeUnit, units, metadata, selected = false, demo = false }) {
  return {
    module: "analysis-tools",
    operation: selected ? "Selected radar track extraction" : "Radar track extraction",
    description: `${selected ? "Saved" : "Loaded"} ${tracks.length} radar tracks from ${fileName || "the current dataset"}.`,
    mode: demo ? "DEMO" : "LIVE",
    inputFiles: fileName ? [fileName] : [],
    configuration: {
      rangeUnit,
      units,
      metadata,
      ...(selected ? { selectedTrackIds: tracks.map((track) => track.trackId) } : {}),
    },
    data: { tracks },
  };
}

export function analysisPlotCapture({ mode, results, dataset, selectedPlotOptions, selectedTrackIds, offset, gpsFileName, radarFileName, radarUnits, radarMetadata, demo }) {
  return {
    module: "analysis-tools",
    operation: mode === "GPS_ONLY"
      ? "GPS analysis plots"
      : mode === "RADAR_ONLY"
        ? "Radar track analysis plots"
        : "Combined GPS and radar analysis plots",
    description: `${results.length} plot(s) generated from the currently available selected datasets.`,
    mode: mode !== "GPS_ONLY" && demo ? "DEMO" : "LIVE",
    inputFiles: [gpsFileName, radarFileName].filter(Boolean),
    configuration: { mode, selectedPlotOptions, selectedTrackIds, offset, radarUnits, radarMetadata },
    data: {
      sourceData: { gpsRecords: dataset.gpsRecords, radarTracks: dataset.radarTracks },
      plots: results.map((result) => ({
        id: result.reportPlotId || result.id,
        plotType: result.id,
        title: result.title,
        description: result.description || "",
        xAxisLabel: result.xAxisLabel,
        yAxisLabel: result.yAxisLabel,
        source: result.source,
        tracks: result.tracks || [],
        recordCount: (result.points || []).length,
        statistics: result.statistics || {},
        points: (result.points || []).map((point) => ({
          x: point.rawX ?? point.x,
          y: point.rawY ?? point.y,
          label: point.timestamp || point.trackId || "",
        })),
        chartData: result.chartData || [],
      })),
    },
  };
}
