import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const require = createRequire(import.meta.url);
const ReportWorkspaceService = require("./reportWorkspaceService.js");
const JSZip = require("jszip");
const PNG = require("png-js");

function pdfPageStreams(buffer) {
  const raw = buffer.toString("latin1");
  const objects = new Map([...raw.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)]
    .map((match) => [match[1], match[2]]));
  return [...objects.values()].filter((object) => /\/Type \/Page\b/.test(object)).map((page) => {
    const ref = page.match(/\/Contents (\d+) 0 R/);
    if (!ref) throw new Error("Missing PDF page content.");
    const content = objects.get(ref[1]);
    const stream = content.match(/stream\n([\s\S]*?)\nendstream/);
    if (!stream) throw new Error("Missing PDF content stream.");
    return zlib.inflateSync(Buffer.from(stream[1], "latin1")).toString("latin1");
  });
}

function pdfPages(buffer) {
  return pdfPageStreams(buffer).map((decoded) =>
    [...decoded.matchAll(/\[([^\]]*)\]\s*TJ/g)]
      .map((item) => [...item[1].matchAll(/<([0-9a-f]+)>/gi)]
        .map((part) => Buffer.from(part[1], "hex").toString("latin1")).join(""))
      .join(" "));
}

function pdfImagePlacements(buffer) {
  return pdfPageStreams(buffer).flatMap((stream, page) =>
    [...stream.matchAll(/([-\d.]+) 0 0 ([-\d.]+) ([-\d.]+) ([-\d.]+) cm\s+\/I\d+ Do/g)]
      .map((match) => ({
        page, width: Number(match[1]), height: -Number(match[2]),
        x: Number(match[3]), bottom: Number(match[4]),
      })));
}

function pdfRgbImages(buffer) {
  const pdf = buffer.toString("latin1");
  const images = [];
  let position = 0;
  while ((position = pdf.indexOf("/Subtype /Image", position)) !== -1) {
    const stream = pdf.indexOf("stream\n", position);
    const header = pdf.slice(position, stream);
    const length = Number(header.match(/\/Length\s+(\d+)/)?.[1]);
    if (header.includes("/DeviceRGB")) images.push(zlib.inflateSync(buffer.subarray(stream + 7, stream + 7 + length)));
    position = stream + 7 + length;
  }
  return images;
}

async function pngRgb(buffer) {
  const decoded = await new Promise((resolve) => new PNG(buffer).decode(resolve));
  const rgb = Buffer.alloc(decoded.length / 4 * 3);
  for (let source = 0, target = 0; source < decoded.length; source += 4) {
    rgb[target++] = decoded[source];
    rgb[target++] = decoded[source + 1];
    rgb[target++] = decoded[source + 2];
  }
  return rgb;
}

async function pptSlides(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
  return Promise.all(names.map(async (name) => {
    const xml = await zip.file(name).async("string");
    return [...xml.matchAll(/<a:t>(.*?)<\/a:t>/g)].map((item) => item[1]).join(" ");
  }));
}

async function pptImagePlacements(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const files = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
  const placements = await Promise.all(files.map(async (name, page) => {
    const xml = await zip.file(name).async("string");
    return [...xml.matchAll(/<p:pic>[\s\S]*?<a:xfrm[^>]*>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/>[\s\S]*?<a:ext cx="(\d+)" cy="(\d+)"\/>[\s\S]*?<\/p:pic>/g)]
      .map((match) => ({ page, x: Number(match[1]) / 914400, y: Number(match[2]) / 914400,
        width: Number(match[3]) / 914400, height: Number(match[4]) / 914400 }));
  }));
  return placements.flat();
}

describe("ReportWorkspaceService", () => {
  let baseDirectory;
  let workspace;

  beforeEach(async () => {
    baseDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "report-workspace-test-"));
    workspace = new ReportWorkspaceService({
      userDataDirectory: baseDirectory,
      outputDirectory: path.join(baseDirectory, "DataReader"),
    });
    await workspace.initialize();
  });

  afterEach(async () => {
    await fs.rm(baseDirectory, { recursive: true, force: true });
  });

  it("persists selected operations and previews only the requested records", async () => {
    const saved = await workspace.recordOperation({
      module: "analysis-tools",
      operation: "GPS extraction",
      mode: "LIVE",
      data: {
        records: [{ latitude: 26.1, longitude: 83.2 }],
        plots: [{ title: "Trajectory", points: [{ x: 1, y: 2 }] }],
      },
    });

    const catalog = await workspace.listOperations(["analysis-tools"]);
    const preview = await workspace.preview({
      operationIds: [saved.id],
      configuration: { title: "Test report" },
    });

    expect(catalog).toHaveLength(1);
    expect(catalog[0].plotCount).toBe(1);
    expect(preview.operationCount).toBe(1);
    expect(preview.plotCount).toBe(1);
    await expect(
      workspace.preview({ operationIds: ["missing-operation"] }),
    ).rejects.toThrow("no longer exist");
    await expect(
      workspace.recordOperation({
        module: "unknown-module",
        operation: "invalid",
        data: {},
      }),
    ).rejects.toThrow("supported module");
  });

  it("indexes actual Data Reader metadata without loading the binary payload into memory", async () => {
    const dataReaderDirectory = path.join(baseDirectory, "DataReader");
    const fileBase = "Track_20261225_110000";
    await fs.mkdir(dataReaderDirectory, { recursive: true });
    await fs.writeFile(
      path.join(dataReaderDirectory, `${fileBase}.bin`),
      Buffer.from([0, 255, 17, 34]),
    );
    await fs.writeFile(
      path.join(dataReaderDirectory, `${fileBase}.bin.meta.json`),
      JSON.stringify({
        stream: "track",
        channel: "Track",
        mode: "LIVE",
        packetCount: 2,
        totalBytes: 4,
        startTime: "2026-12-25T11:00:00.000Z",
        stopTime: "2026-12-25T11:01:00.000Z",
      }),
    );
    workspace = new ReportWorkspaceService({
      userDataDirectory: baseDirectory,
      outputDirectory: dataReaderDirectory,
    });

    const [recording] = await workspace.listOperations(["data-reader"]);
    const [selected] = await workspace.getOperations([recording.id]);

    expect(recording.recording.packetCount).toBe(2);
    expect(selected.data.recording.fileSize).toBe(4);
    expect(selected.data.recording.packetCount).toBe(2);
  });

  it("filters report previews by selected module sections", async () => {
    const gps = await workspace.recordOperation({
      module: "analysis-tools",
      operation: "GPS data extraction",
      data: { records: [{ latitude: 26.1 }] },
    });
    const radar = await workspace.recordOperation({
      module: "analysis-tools",
      operation: "Radar track extraction",
      data: { tracks: [{ trackId: "A" }] },
    });
    const preview = await workspace.preview({
      operationIds: [gps.id, radar.id],
      configuration: { sections: ["GPS Analysis"] },
    });

    expect(preview.operationCount).toBe(1);
    expect(preview.excludedOperationCount).toBe(1);
    expect(preview.operations[0].operation).toBe("GPS data extraction");
  });

  it.each([
    ["pdf", "%PDF-"],
    ["pptx", "PK"],
  ])("generates a real %s file and deletes only generated output", async (format, signature) => {
    const operation = await workspace.recordOperation({
      module: "utility-tool",
      operation: "Dwell session",
      mode: "DEMO",
      data: {
        dwells: [{
          dwellName: "Search Dwell",
          fields: {
            uDwellType: 16,
            uDwellPlayedStatus: 0,
            auNoOfPulses: [42],
          },
        }],
        plots: [{
          id: "test-plot",
          title: "Test plot",
          xAxisLabel: "Time",
          yAxisLabel: "Value",
          points: [{ x: 0, y: 1 }, { x: 1, y: 2 }],
        }],
      },
    });
    const png = await fs.readFile(path.join(process.cwd(), "src", "images", "Screenshot 2024-07-18 145449.png"));
    await workspace.savePlotImage(operation.id, "test-plot", {
      image: `data:image/png;base64,${png.toString("base64")}`,
      description: "A test image associated with the selected operation.",
      tracks: [],
    });
    const report = await workspace.generate({
      operationIds: [operation.id],
      configuration: {
        name: `Test ${format}`,
        title: "Test report",
        format,
        sections: ["Cover Page", "Executive Summary", "Utility Tool Results"],
      },
    });
    const storedReport = await workspace.resolveReport(report.id);
    const signatureBytes = await fs.readFile(storedReport.outputPath);
    const historyBeforeDelete = await workspace.listReports();

    expect(signatureBytes.subarray(0, signature.length).toString()).toBe(signature);
    expect(report.status).toBe("completed");
    expect(historyBeforeDelete).toHaveLength(1);
    if (format === "pptx") {
      const archive = await JSZip.loadAsync(signatureBytes);
      const files = Object.keys(archive.files);
      const images = await Promise.all(files.filter((file) => /^ppt\/media\/.*\.png$/i.test(file))
        .map((file) => archive.file(file).async("nodebuffer")));
      expect(images.filter((image) => image.equals(png))).toHaveLength(1);
      expect(files.filter((file) => /^ppt\/charts\/.*\.xml$/i.test(file))).toHaveLength(0);
    } else {
      const rgb = await pngRgb(png);
      expect(pdfRgbImages(signatureBytes).filter((image) => image.equals(rgb))).toHaveLength(1);
    }

    await workspace.deleteReport(report.id);
    expect(await workspace.listReports()).toHaveLength(0);
    expect(await workspace.listOperations(["utility-tool"])).toHaveLength(1);
  });

  it("persists independently selected PNGs and reports missing images after restart", async () => {
    const png = await fs.readFile(path.join(process.cwd(), "public", "bharat-electronics-logo-png_seeklogo-304466.png"));
    const operation = await workspace.recordOperation({
      module: "analysis-tools",
      operation: "Radar analysis plots",
      data: { plots: [
        { id: "azimuth", title: "Time vs Azimuth", source: "Radar", tracks: ["TRK-001", "TRK-002"] },
        { id: "elevation", title: "Time vs Elevation", source: "Radar" },
      ] },
    });
    await Promise.all(["azimuth", "elevation"].map((id) => workspace.savePlotImage(operation.id, id, {
      image: `data:image/png;base64,${png.toString("base64")}`,
      description: `Description for ${id}`,
      tracks: ["TRK-001", "TRK-002"],
    })));
    workspace = new ReportWorkspaceService({ userDataDirectory: baseDirectory, outputDirectory: path.join(baseDirectory, "DataReader") });
    const [persisted] = await workspace.getOperations([operation.id]);
    expect(await workspace.plotImage(persisted, persisted.data.plots[0])).toMatchObject({ buffer: png });
    const selection = { [operation.id]: ["elevation"] };
    const preview = await workspace.preview({ operationIds: [operation.id], plotSelections: selection });
    expect(preview.plotCount).toBe(1);
    expect(preview.operations[0].plots[0].description).toBe("Description for elevation");
    await expect(workspace.generate({
      operationIds: [operation.id], plotSelections: selection,
      imageVersions: { [operation.id]: { elevation: "outdated.png" } },
      configuration: { format: "pdf" },
    })).rejects.toThrow("changed after preview");
    const imagePath = workspace.plotImagePath(persisted, persisted.data.plots[1]);
    await fs.rm(imagePath);
    const missing = await workspace.preview({ operationIds: [operation.id], plotSelections: selection });
    expect(missing.warnings.join(" ")).toContain(persisted.data.plots[1].imageName);
    await expect(workspace.generate({
      operationIds: [operation.id], plotSelections: selection, configuration: { format: "pdf" },
    })).rejects.toThrow("elevation");
    await expect(workspace.preview({ operationIds: [operation.id], plotSelections: { [operation.id]: ["unknown"] } }))
      .rejects.toThrow("Invalid plot selection");
  });

  it("deduplicates unchanged images, retains changed versions and applies report-only descriptions", async () => {
    const first = await fs.readFile(path.join(process.cwd(), "public", "bharat-electronics-logo-png_seeklogo-304466.png"));
    const second = await fs.readFile(path.join(process.cwd(), "src", "images", "Screenshot 2024-07-18 145449.png"));
    const operation = await workspace.recordOperation({
      module: "analysis-tools", operation: "Radar analysis",
      data: { plots: [{ id: "unique-plot", plotType: "timeVsAzimuth", title: "Time vs Azimuth", source: "Radar", xAxisLabel: "Time (s)", yAxisLabel: "Azimuth (deg)" }] },
    });
    const save = (image) => workspace.savePlotImage(operation.id, "unique-plot", {
      image: `data:image/png;base64,${image.toString("base64")}`,
      description: "Original description", tracks: ["TRK-001"], recordCount: 2,
    });
    const saved = await save(first);
    expect(saved.plot).toMatchObject({ operationId: operation.id, plotType: "timeVsAzimuth", recordCount: 2, tracks: ["TRK-001"] });
    expect(saved.plot.imageWidth).toBeGreaterThan(0);
    expect(saved.plot.imageHeight).toBeGreaterThan(0);
    expect(saved.plot.imagePath).toContain(`/PlotImages/${operation.id}/`);
    const imagePath = path.join(workspace.rootDirectory, ...saved.plot.imagePath.split("/"));
    expect(await fs.readFile(imagePath)).toEqual(first);
    const repeated = await save(first);
    expect(repeated.unchanged).toBe(true);
    expect(repeated.plot.imageName).toBe(saved.plot.imageName);
    const changed = await save(second);
    expect(changed.unchanged).toBe(false);
    expect(changed.plot.imageName).not.toBe(saved.plot.imageName);
    expect(changed.plot.id).not.toBe(saved.plot.id);
    expect((await workspace.listOperations(["analysis-tools"]))[0].plots).toHaveLength(2);
    expect(await fs.readFile(imagePath)).toEqual(first);
    const selection = { [operation.id]: ["unique-plot"] };
    const descriptions = { [operation.id]: { "unique-plot": "Edited for this report." } };
    const preview = await workspace.preview({ operationIds: [operation.id], plotSelections: selection, plotDescriptions: descriptions });
    expect(preview.operations[0].plots[0].description).toBe("Edited for this report.");
    expect((await workspace.getOperations([operation.id]))[0].data.plots[0].description).toBe("Original description");
    const report = await workspace.generate({ operationIds: [operation.id], plotSelections: selection, plotDescriptions: descriptions, configuration: { format: "pptx" } });
    const stored = await workspace.resolveReport(report.id);
    const zip = await JSZip.loadAsync(await fs.readFile(stored.outputPath));
    const slideFiles = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    const slides = await Promise.all(slideFiles.map((name) => zip.file(name).async("string")));
    expect(slides.some((slide) => slide.includes("Edited for this report."))).toBe(true);
    expect(report.plotDescriptions).toEqual(descriptions);
    await expect(workspace.recordOperation({ module: "analysis-tools", operation: "Duplicates", data: { plots: [{ id: "same" }, { id: "same" }] } }))
      .rejects.toThrow("Duplicate plot IDs");
  });

  it("reads legacy image locations and rejects untrusted image paths", async () => {
    const png = await fs.readFile(path.join(process.cwd(), "public", "bharat-electronics-logo-png_seeklogo-304466.png"));
    const imageName = "11111111-1111-4111-8111-111111111111.png";
    const item = await workspace.recordOperation({
      module: "analysis-tools", operation: "Legacy plot",
      data: { plots: [{ id: "legacy", title: "Legacy", imageName }] },
    });
    const [operation] = await workspace.getOperations([item.id]);
    const legacyPath = workspace.plotImagePath(operation, operation.data.plots[0]);
    await fs.mkdir(path.dirname(legacyPath), { recursive: true });
    await fs.writeFile(legacyPath, png);
    expect((await workspace.plotImage(operation, operation.data.plots[0])).buffer).toEqual(png);
    expect(workspace.plotImagePath(operation, { imageName, imagePath: "../outside.png" })).toBeNull();
  });

  it("lays out selected content dynamically in PDF and PPTX with accurate contents", async () => {
    const png = await fs.readFile(path.join(process.cwd(), "src", "images", "Screenshot 2024-07-18 145449.png"));
    const radar = await workspace.recordOperation({
      module: "analysis-tools", operation: "Radar track analysis plots", description: "Two recorded radar tracks.",
      configuration: { mode: "RADAR_ONLY" },
      data: { tracks: [{ id: "TRK-001" }, { id: "TRK-002" }], plots: Array.from({ length: 4 }, (_, index) => ({
        id: `radar-${index}`, title: `Radar graph ${index + 1}`, source: "Radar", tracks: ["TRK-001", "TRK-002"],
      })) },
    });
    for (let index = 0; index < 4; index += 1) {
      await workspace.savePlotImage(radar.id, `radar-${index}`, {
        image: `data:image/png;base64,${png.toString("base64")}`,
        description: `Recorded radar graph ${index + 1}.`, tracks: ["TRK-001", "TRK-002"],
      });
    }
    const gps = await workspace.recordOperation({
      module: "analysis-tools", operation: "GPS extraction", description: "GPS data available.",
      data: { records: [{ latitude: 26.1 }] },
    });
    const combined = await workspace.recordOperation({
      module: "analysis-tools", operation: "Combined GPS and radar analysis",
      configuration: { mode: "GPS_RADAR_COMBINED" }, data: { records: [{ source: "both" }] },
    });
    const scenarios = [
      { ids: [radar.id], sections: ["Radar Track Analysis"], expected: ["Radar graph 1", "Radar graph 4"], absent: ["GPS extraction", "Combined GPS and radar analysis"] },
      { ids: [gps.id], sections: ["GPS Analysis", "Tables and Statistics"], expected: ["GPS extraction", "latitude"], absent: ["Radar graph 1"] },
      { ids: [combined.id], sections: ["Combined GPS and Radar Analysis"], expected: ["Combined GPS and radar analysis"], absent: ["GPS extraction"] },
      { ids: [radar.id, gps.id], sections: ["Analysis Tools Results"], expected: ["Radar graph 4", "GPS extraction"], absent: ["Combined GPS and radar analysis"] },
      { ids: [gps.id], sections: ["GPS Analysis"], expected: ["GPS extraction"], absent: ["Radar graph 1"] },
      { ids: [radar.id], sections: ["Executive Summary", "Tables and Statistics"], expected: ["Executive Summary", "Tables and Statistics"], absent: ["Radar graph 1"] },
    ];
    for (const format of ["pdf", "pptx"]) {
      for (const scenario of scenarios) {
        const report = await workspace.generate({
          operationIds: scenario.ids,
          configuration: { format, sections: scenario.sections, includeToc: true, includeExecutiveSummary: true },
        });
        const file = await workspace.resolveReport(report.id);
        const bytes = await fs.readFile(file.outputPath);
        const pages = format === "pdf" ? pdfPages(bytes) : await pptSlides(bytes);
        const text = pages.join(" ");
        expect(pages.length).toBeLessThan(8);
        expect(pages.every((page) => page.replace(/Engineering Report\s*·\s*\d+/g, "").trim().length > 0)).toBe(true);
        for (const expected of scenario.expected) expect(text).toContain(expected);
        for (const absent of scenario.absent) expect(text).not.toContain(absent);
        expect(text).not.toContain("Packet statistics were not present");
        expect(pages[0]).toContain("Contents");
        const tocSections = scenario.sections.filter((section) => ["Executive Summary", "Tables and Statistics"].includes(section));
        for (const title of tocSections) {
          const target = pages.findIndex((page, index) => index > 0 && page.includes(title));
          expect(target).toBeGreaterThan(0);
          expect(pages[0]).toMatch(new RegExp(`${title}\\s+${target + 1}`));
        }
        if (scenario.ids.length === 1 && scenario.ids[0] === radar.id && scenario.sections.includes("Radar Track Analysis")) {
          if (format === "pdf") {
            const placements = pdfImagePlacements(bytes);
            expect(placements).toHaveLength(4);
            const rgb = await pngRgb(png);
            expect(pdfRgbImages(bytes).filter((image) => image.equals(rgb))).toHaveLength(4);
            expect(pages[0]).toMatch(/Radar track analysis plots\s+2/);
            for (const [index, image] of placements.entries()) {
              expect(image.width).toBeCloseTo(595.28 - 108, 1);
              expect(image.height / image.width).toBeCloseTo(473 / 856, 5);
              expect(image.x).toBeGreaterThanOrEqual(54);
              expect(image.x + image.width).toBeLessThanOrEqual(595.28 - 54);
              expect(image.bottom - image.height).toBeGreaterThanOrEqual(54);
              expect(image.bottom).toBeLessThanOrEqual(841.89 - 54);
              expect(pages[image.page]).toContain(`Radar graph ${index + 1}`);
              expect(pages[image.page]).toContain(`Recorded radar graph ${index + 1}`);
              if (index && placements[index - 1].page === image.page) {
                expect(image.bottom - image.height).toBeGreaterThan(placements[index - 1].bottom);
              }
            }
          }
          if (format === "pptx") {
            const placements = await pptImagePlacements(bytes);
            expect(placements).toHaveLength(4);
            for (const [index, image] of placements.entries()) {
              expect(image.width).toBeGreaterThan(8);
              expect(image.height / image.width).toBeCloseTo(473 / 856, 5);
              expect(image.x).toBeGreaterThanOrEqual(0.7);
              expect(image.x + image.width).toBeLessThanOrEqual(12.6);
              expect(image.y + image.height).toBeLessThanOrEqual(6.95);
              expect(pages[image.page]).toContain(`Radar graph ${index + 1}`);
              expect(pages[image.page]).toContain(`Recorded radar graph ${index + 1}`);
            }
            const zip = await JSZip.loadAsync(bytes);
            const media = await Promise.all(Object.keys(zip.files).filter((name) => /^ppt\/media\/.*\.png$/i.test(name))
              .map((name) => zip.file(name).async("nodebuffer")));
            expect(media.filter((image) => image.equals(png)).length).toBeGreaterThan(0);
          }
        }
      }
    }
    const gpsOnly = await workspace.preview({
      operationIds: [gps.id, combined.id],
      configuration: { sections: ["GPS Analysis"] },
    });
    expect(gpsOnly.operations.map((item) => item.id)).toEqual([gps.id]);
    const [persisted] = await workspace.getOperations([radar.id]);
    await fs.rm(workspace.plotImagePath(persisted, persisted.data.plots[0]));
    const summaryOnly = {
      operationIds: [radar.id],
      configuration: { format: "pdf", sections: ["Executive Summary", "Tables and Statistics"] },
    };
    expect((await workspace.preview(summaryOnly)).warnings).toEqual([]);
    expect((await workspace.generate(summaryOnly)).status).toBe("completed");
  });

  it("keeps square plots and long descriptions within Letter page margins", async () => {
    const png = await fs.readFile(path.join(process.cwd(), "public", "bharat-electronics-logo-png_seeklogo-304466.png"));
    const operation = await workspace.recordOperation({
      module: "analysis-tools", operation: "Combined GPS and radar plots",
      configuration: { mode: "GPS_RADAR_COMBINED" },
      data: { plots: [
        { id: "gps", title: "GPS plot", source: "GPS", tracks: ["GPS-1"] },
        { id: "combined", title: "Combined plot", source: "GPS and Radar", tracks: ["TRK-001"] },
      ] },
    });
    for (const id of ["gps", "combined"]) {
      await workspace.savePlotImage(operation.id, id, {
        image: `data:image/png;base64,${png.toString("base64")}`,
        description: `${"Measured observations ".repeat(88)}END_${id}`,
      });
    }
    const report = await workspace.generate({
      operationIds: [operation.id],
      configuration: { format: "pdf", pageSize: "Letter", sections: ["Combined GPS and Radar Analysis"], includeToc: true },
    });
    const bytes = await fs.readFile((await workspace.resolveReport(report.id)).outputPath);
    const pages = pdfPages(bytes);
    const placements = pdfImagePlacements(bytes);
    expect(placements).toHaveLength(2);
    expect(placements[0].page).not.toBe(placements[1].page);
    for (const [index, image] of placements.entries()) {
      expect(image.width).toBeGreaterThan(300);
      expect(image.width).toBeLessThanOrEqual(612 - 108);
      expect(image.height).toBeCloseTo(image.width, 4);
      expect(image.x).toBeGreaterThanOrEqual(54);
      expect(image.x + image.width).toBeLessThanOrEqual(612 - 54);
      expect(image.bottom - image.height).toBeGreaterThanOrEqual(54);
      expect(image.bottom).toBeLessThanOrEqual(792 - 54);
      expect(pages[image.page]).toContain(index ? "Combined plot" : "GPS plot");
      expect(pages[image.page]).toContain(index ? "END_combined" : "END_gps");
    }
    const headingPage = pages.findIndex((page) => page.includes("Combined GPS and radar plots") && !page.includes("Contents"));
    expect(headingPage).toBeGreaterThan(0);
    expect(pages[0]).toContain(`Combined GPS and radar plots ${headingPage + 1}`);

    const ppt = await workspace.generate({
      operationIds: [operation.id],
      configuration: { format: "pptx", sections: ["Combined GPS and Radar Analysis"], includeToc: true },
    });
    const pptBytes = await fs.readFile((await workspace.resolveReport(ppt.id)).outputPath);
    const pptPages = await pptSlides(pptBytes);
    const pptImages = await pptImagePlacements(pptBytes);
    expect(pptImages).toHaveLength(2);
    for (const [index, image] of pptImages.entries()) {
      expect(image.width).toBeCloseTo(image.height, 4);
      expect(image.x).toBeGreaterThanOrEqual(0.7);
      expect(image.x + image.width).toBeLessThanOrEqual(12.6);
      expect(image.y + image.height).toBeLessThanOrEqual(6.95);
      expect(pptPages[image.page]).toContain(index ? "END_combined" : "END_gps");
    }
  });

  it("paginates long table data and repeated titles without clipping or incorrect contents references", async () => {
    const ids = [];
    for (let index = 0; index < 22; index += 1) {
      const saved = await workspace.recordOperation({
        module: "analysis-tools", operation: index === 21 ? "Final radar operation" : "Radar operation",
        data: { details: index === 21 ? `START ${"measurement ".repeat(110)} END` : `Record ${index}` },
      });
      ids.push(saved.id);
    }
    for (const format of ["pdf", "pptx"]) {
      const report = await workspace.generate({
        operationIds: ids,
        configuration: { format, includeToc: true, sections: ["Radar Track Analysis", "Tables and Statistics"] },
      });
      const file = await workspace.resolveReport(report.id);
      const bytes = await fs.readFile(file.outputPath);
      const pages = format === "pdf" ? pdfPages(bytes) : await pptSlides(bytes);
      const text = pages.join(" ");
      expect(text).toContain("START");
      expect(text).toContain("END");
      expect(pages.every((page) => page.replace(/Engineering Report\s*·\s*\d+/g, "").trim())).toBeTruthy();
      const lastToc = pages.reduce((last, page, index) => page.includes("Contents") ? index : last, -1);
      const target = pages.findIndex((page, index) => index > lastToc && page.includes("Final radar operation"));
      expect(target).toBeGreaterThan(lastToc);
      const tocText = pages.slice(0, lastToc + 1).join(" ");
      expect(tocText).toMatch(new RegExp(`Final radar operation\\s+${target + 1}`));
    }
  });

  it("preserves long cover descriptions and keeps contents page references accurate", async () => {
    const operation = await workspace.recordOperation({
      module: "analysis-tools", operation: "GPS extraction", data: { records: [{ latitude: 26 }] },
    });
    for (const format of ["pdf", "pptx"]) {
      const report = await workspace.generate({
        operationIds: [operation.id],
        configuration: {
          format, title: "Long report", includeToc: true,
          description: `BEGIN ${"description ".repeat(230)} FINISH`,
          sections: ["Cover Page", "GPS Analysis"],
        },
      });
      const { outputPath } = await workspace.resolveReport(report.id);
      const bytes = await fs.readFile(outputPath);
      const pages = format === "pdf" ? pdfPages(bytes) : await pptSlides(bytes);
      const tocIndex = pages.findIndex((page) => page.includes("Contents"));
      const bodyIndex = pages.findIndex((page, index) => index > tocIndex && page.includes("GPS extraction"));
      expect(pages.join(" ")).toContain("BEGIN");
      expect(pages.join(" ")).toContain("FINISH");
      expect(tocIndex).toBeGreaterThan(0);
      expect(bodyIndex).toBeGreaterThan(tocIndex);
      expect(pages[tocIndex]).toMatch(new RegExp(`GPS extraction\\s+${bodyIndex + 1}`));
      expect(pages.every((page) => page.replace(/Engineering Report\s*·\s*\d+/g, "").trim())).toBeTruthy();
    }
  });

  it.each(["pdf", "pptx"])("renders the default cover logos independently without distortion in %s", async (format) => {
    const belPath = path.join(process.cwd(), "public", "bharat-electronics-logo-png_seeklogo-304466.png");
    const drdoPath = path.join(process.cwd(), "public", "drdo-official-seeklogo.png");
    const previousBel = process.env.REPORT_BEL_LOGO_PATH;
    const previousDrdo = process.env.REPORT_DRDO_LOGO_PATH;
    try {
      delete process.env.REPORT_BEL_LOGO_PATH;
      delete process.env.REPORT_DRDO_LOGO_PATH;
      workspace = new ReportWorkspaceService({ userDataDirectory: baseDirectory, outputDirectory: path.join(baseDirectory, "DataReader") });
    } finally {
      if (previousBel === undefined) delete process.env.REPORT_BEL_LOGO_PATH;
      else process.env.REPORT_BEL_LOGO_PATH = previousBel;
      if (previousDrdo === undefined) delete process.env.REPORT_DRDO_LOGO_PATH;
      else process.env.REPORT_DRDO_LOGO_PATH = previousDrdo;
    }
    await workspace.initialize();
    expect(workspace.coverLogos.bel.path).toBe(belPath);
    expect(workspace.coverLogos.drdo.path).toBe(drdoPath);
    const operation = await workspace.recordOperation({ module: "analysis-tools", operation: "GPS extraction", data: { records: [{ latitude: 26 }] } });
    const images = await Promise.all([belPath, drdoPath].map(async (file) => new PNG(await fs.readFile(file))));
    for (const [bel, drdo] of [[true, false], [false, true], [true, true]]) {
      const report = await workspace.generate({
        operationIds: [operation.id],
        configuration: {
          format, title: "Test engineering report", author: "Test author", organization: "Test department",
          date: "2026-03-01", description: "Test description", includeLogo: true,
          includeBelLogo: bel, includeDrdoLogo: drdo, sections: ["Cover Page"], includeToc: false,
        },
      });
      expect(report.warnings).toEqual([]);
      const bytes = await fs.readFile((await workspace.resolveReport(report.id)).outputPath);
      const pages = format === "pdf" ? pdfPages(bytes) : await pptSlides(bytes);
      const placements = format === "pdf" ? pdfImagePlacements(bytes) : await pptImagePlacements(bytes);
      expect(pages[0]).toContain("Test engineering report");
      expect(pages[0]).toContain("Test author");
      expect(pages[0]).toContain("Test department");
      expect(pages[0]).toContain("Test description");
      const expected = [bel && images[0], drdo && images[1]].filter(Boolean);
      expect(placements).toHaveLength(expected.length);
      placements.forEach((placement, index) => {
        expect(placement.page).toBe(0);
        expect(placement.width / placement.height).toBeCloseTo(expected[index].width / expected[index].height, 3);
      });
    }
  }, 20000);

  it("uses packaged logo assets and honors configured path overrides", async () => {
    const appDirectory = path.join(baseDirectory, "app");
    const dist = path.join(appDirectory, "dist");
    const belName = "bharat-electronics-logo-png_seeklogo-304466.png";
    const drdoName = "drdo-official-seeklogo.png";
    await fs.mkdir(dist, { recursive: true });
    await fs.copyFile(path.join(process.cwd(), "public", belName), path.join(dist, belName));
    await fs.copyFile(path.join(process.cwd(), "public", drdoName), path.join(dist, drdoName));
    const override = path.join(baseDirectory, "custom-bel.png");
    await fs.copyFile(path.join(dist, belName), override);
    const previousBel = process.env.REPORT_BEL_LOGO_PATH;
    const previousDrdo = process.env.REPORT_DRDO_LOGO_PATH;
    try {
      process.env.REPORT_BEL_LOGO_PATH = override;
      delete process.env.REPORT_DRDO_LOGO_PATH;
      workspace = new ReportWorkspaceService({
        userDataDirectory: baseDirectory, outputDirectory: path.join(baseDirectory, "DataReader"),
        appDirectory, isPackaged: true,
      });
    } finally {
      if (previousBel === undefined) delete process.env.REPORT_BEL_LOGO_PATH;
      else process.env.REPORT_BEL_LOGO_PATH = previousBel;
      if (previousDrdo === undefined) delete process.env.REPORT_DRDO_LOGO_PATH;
      else process.env.REPORT_DRDO_LOGO_PATH = previousDrdo;
    }
    await workspace.initialize();
    expect(workspace.coverLogos.bel.path).toBe(override);
    expect(workspace.coverLogos.drdo.path).toBe(path.join(dist, drdoName));
  });

  it("warns when a requested logo is unavailable without blocking report generation", async () => {
    workspace.coverLogos.bel.path = null;
    workspace.coverLogos.bel.error = "REPORT_BEL_LOGO_PATH is not configured.";
    const operation = await workspace.recordOperation({ module: "utility-tool", operation: "Analysis", data: {} });
    const report = await workspace.generate({
      operationIds: [operation.id],
      configuration: { format: "pdf", sections: ["Cover Page"], includeLogo: true, includeBelLogo: true, includeDrdoLogo: false },
    });
    expect(report.status).toBe("completed");
    expect(report.warnings.join(" ")).toContain("REPORT_BEL_LOGO_PATH is not configured");
    expect((await workspace.listReports()).some((item) => item.id === report.id)).toBe(true);
  });
});
