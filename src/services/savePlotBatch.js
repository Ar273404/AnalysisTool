export async function savePlotBatch(plots, savePlot) {
  const saved = [];
  const failed = [];
  for (const plot of plots) {
    try {
      await savePlot(plot);
      saved.push(plot);
    } catch (error) {
      failed.push({ plot, error: error.message });
    }
  }
  return { saved, failed };
}
