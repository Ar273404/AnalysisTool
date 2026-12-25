import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pptxgen from "pptxgenjs";
import { presentationSlides } from "../src/presentation/presentationData.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..");
const outputDirectory = path.join(projectRoot, "docs", "presentation", "output");
const screenshotRoot = path.join(projectRoot, "docs", "presentation", "screenshots");
const outputPath = path.join(outputDirectory, "Report_Analysis_Tool_Overview.pptx");

const colors = {
  navy: "07162F",
  blue: "0F4C81",
  cyan: "22D3EE",
  cyanDark: "0891B2",
  ink: "0F172A",
  muted: "52627A",
  line: "C7DBE7",
  soft: "F2F8FC",
  white: "FFFFFF",
  green: "059669",
  greenSoft: "ECFDF5",
  amber: "D97706",
  amberSoft: "FFFBEB",
  purple: "7C3AED",
  purpleSoft: "F5F3FF",
};

const pptx = new pptxgen();
pptx.layout = "LAYOUT_WIDE";
pptx.author = "Engineering Analysis Suite";
pptx.company = "Engineering Analysis Suite";
pptx.subject = "Report Analysis Tool technical overview";
pptx.title = "Report Analysis Tool Overview";
pptx.lang = "en-IN";
pptx.theme = {
  headFontFace: "Aptos Display",
  bodyFontFace: "Aptos",
  lang: "en-IN",
};
pptx.defineLayout({ name: "WIDE", width: 13.333, height: 7.5 });
pptx.layout = "WIDE";

function addText(slide, text, x, y, w, h, options = {}) {
  slide.addText(text, {
    x,
    y,
    w,
    h,
    margin: 0,
    fontFace: "Aptos",
    fontSize: 16,
    color: colors.ink,
    breakLine: false,
    fit: "shrink",
    valign: "mid",
    ...options,
  });
}

function addFooter(slide, number) {
  slide.addShape(pptx.ShapeType.line, {
    x: 0.6, y: 7.02, w: 12.1, h: 0,
    line: { color: colors.line, width: 1 },
  });
  addText(slide, "REPORT ANALYSIS TOOL", 0.62, 7.08, 3.2, 0.18, {
    fontSize: 8, color: colors.muted, bold: true, charSpacing: 1.4,
  });
  addText(slide, `${String(number).padStart(2, "0")} / ${String(presentationSlides.length).padStart(2, "0")}`, 11.45, 7.06, 1.25, 0.2, {
    fontSize: 9, color: colors.blue, bold: true, align: "right",
  });
}

function addHeading(slide, slideData) {
  addText(slide, slideData.eyebrow.toUpperCase(), 0.65, 0.48, 7.9, 0.22, {
    fontSize: 10, color: colors.cyanDark, bold: true, charSpacing: 1.5,
  });
  addText(slide, slideData.title, 0.65, 0.78, 11.9, slideData.status ? 0.58 : 0.68, {
    fontSize: 27, color: colors.navy, bold: true, valign: "top",
  });
  if (slideData.status) {
    const statusWidth = Math.min(2.5, Math.max(1.4, slideData.status.length * 0.105));
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 12.72 - statusWidth, y: 0.76, w: statusWidth, h: 0.34,
      rectRadius: 0.12,
      fill: { color: slideData.status === "Implemented" ? colors.greenSoft : slideData.status === "Planned" ? colors.purpleSoft : colors.amberSoft },
      line: { color: slideData.status === "Implemented" ? colors.green : slideData.status === "Planned" ? colors.purple : colors.amber, width: 1 },
    });
    addText(slide, slideData.status.toUpperCase(), 12.78 - statusWidth, 0.81, statusWidth - 0.12, 0.19, {
      fontSize: 8, bold: true, align: "center",
      color: slideData.status === "Implemented" ? colors.green : slideData.status === "Planned" ? colors.purple : colors.amber,
    });
  }
  if (slideData.summary) {
    addText(slide, slideData.summary, 0.65, 1.48, 12.0, 0.65, {
      fontSize: 13.5, color: colors.muted, valign: "top", breakLine: false,
    });
  }
}

function addBullets(slide, bullets, x, y, w, h, fontSize = 14) {
  if (!bullets?.length) return;
  const runs = bullets.map((bullet) => ({
    text: bullet,
    options: { bullet: { indent: 14 }, hanging: 4, breakLine: true, paraSpaceAfterPt: 10 },
  }));
  addText(slide, runs, x, y, w, h, {
    fontSize, color: "314B63", valign: "top", breakLine: false,
  });
}

function addCardGrid(slide, cards) {
  const columns = cards.length > 6 ? 4 : 3;
  const rows = Math.ceil(cards.length / columns);
  const gap = 0.18;
  const width = (12.05 - gap * (columns - 1)) / columns;
  const height = (4.55 - gap * (rows - 1)) / rows;
  cards.forEach(([title, detail], index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = 0.65 + column * (width + gap);
    const y = 2.25 + row * (height + gap);
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: width, h: height,
      fill: { color: colors.white },
      line: { color: colors.line, width: 1 },
      shadow: { type: "outer", color: "9FB8CA", opacity: 0.15, blur: 1.5, angle: 45, distance: 1 },
    });
    slide.addShape(pptx.ShapeType.rect, {
      x, y, w: 0.07, h: height,
      fill: { color: index % 2 ? colors.cyan : "2563EB" },
      line: { color: index % 2 ? colors.cyan : "2563EB", transparency: 100 },
    });
    addText(slide, String(index + 1).padStart(2, "0"), x + width - 0.48, y + 0.18, 0.28, 0.3, {
      fontSize: 15, color: "9BCBDD", bold: true, align: "right",
    });
    addText(slide, title, x + 0.23, y + 0.23, width - 0.62, 0.35, {
      fontSize: 15, color: colors.blue, bold: true, valign: "top",
    });
    addText(slide, detail, x + 0.23, y + 0.72, width - 0.46, height - 0.9, {
      fontSize: 11.5, color: colors.muted, valign: "top",
    });
  });
}

function addScreenshot(slide, screenshot, x, y, w, h, caption) {
  const imagePath = screenshot ? path.join(screenshotRoot, screenshot) : null;
  if (imagePath && fs.existsSync(imagePath)) {
    slide.addImage({ path: imagePath, x, y, w, h });
  } else {
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w, h,
      fill: { color: "EAF1F6" },
      line: { color: "9EBACB", width: 1, dash: "dash" },
    });
    addText(slide, "SCREENSHOT PLACEHOLDER", x + 0.3, y + h / 2 - 0.38, w - 0.6, 0.26, {
      fontSize: 14, color: "55758B", bold: true, align: "center",
    });
    addText(slide, screenshot || "No screenshot configured", x + 0.3, y + h / 2 - 0.05, w - 0.6, 0.42, {
      fontSize: 9.5, color: "6F879A", fontFace: "Aptos", align: "center", valign: "top",
    });
  }
  if (caption) {
    addText(slide, caption, x, y + h + 0.08, w, 0.3, {
      fontSize: 9.5, color: colors.muted, italic: true, valign: "top",
    });
  }
}

function addTitleSlide(slide, data, closing = false) {
  slide.background = { color: colors.white };
  if (!closing) {
    addCoverSlide(slide, data);
    return;
  }
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 9.9, y: -1.5, w: 5.2, h: 5.2,
    fill: { color: "E4F7FB", transparency: 20 },
    line: { color: colors.cyan, transparency: 65, width: 1.2 },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: -1.4, y: 5.3, w: 3.8, h: 3.8,
    fill: { color: colors.white, transparency: 100 },
    line: { color: colors.cyan, transparency: 75, width: 1.1 },
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 6.15, y: 0.72, w: 1.02, h: 1.02,
    fill: { color: "E9F8FB", transparency: 0 },
    line: { color: colors.cyan, width: 1.2 },
  });
  addText(slide, "▦", 6.15, 0.79, 1.02, 0.74, {
    fontSize: 33, color: colors.cyan, bold: true, align: "center",
  });
  addText(slide, data.title, 1.0, closing ? 2.15 : 2.0, 11.35, 0.82, {
    fontSize: closing ? 38 : 44, color: colors.navy, bold: true, align: "center",
  });
  addText(slide, data.subtitle, 1.2, 3.0, 10.95, 0.7, {
    fontSize: 22, color: "365A74", align: "center", valign: "top",
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 4.1, y: 3.95, w: 5.15, h: 0,
    line: { color: colors.cyan, width: 2 },
  });
  addText(slide, data.summary, 1.2, 4.2, 10.95, 0.55, {
    fontSize: 12, color: "60788B", align: "center",
  });
  const tagWidth = 1.95;
  const startX = (13.333 - (data.tags.length * tagWidth + (data.tags.length - 1) * 0.15)) / 2;
  data.tags.forEach((tag, index) => {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: startX + index * (tagWidth + 0.15), y: 5.22, w: tagWidth, h: 0.42,
      fill: { color: "F4FBFD", transparency: 0 },
      line: { color: "88C9D8", transparency: 35, width: 0.8 },
    });
    addText(slide, tag, startX + index * (tagWidth + 0.15), 5.28, tagWidth, 0.23, {
      fontSize: 9, color: colors.blue, bold: true, align: "center",
    });
  });
  if (closing) {
    addText(slide, "UNIFIED ENGINEERING ANALYSIS SUITE", 1.2, 6.5, 10.95, 0.3, {
      fontSize: 9, color: "7EC8DA", bold: true, charSpacing: 1.7, align: "center",
    });
  }
}

function addCoverSlide(slide, data) {
  slide.background = { color: colors.white };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 7.5,
    fill: { color: colors.white },
    line: { color: colors.white, transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 7.35, y: 0, w: 5.983, h: 7.5,
    fill: { color: "F3FAFD" },
    line: { color: "F3FAFD", transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 7.5,
    fill: { color: colors.white, transparency: 100 },
    line: { color: colors.white, transparency: 100 },
  });

  for (let index = 0; index < 19; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: index * 0.72, y: 0, w: 0, h: 7.5,
      line: { color: "2C718B", transparency: 91, width: 0.45 },
    });
  }
  for (let index = 0; index < 11; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: 0, y: index * 0.72, w: 13.333, h: 0,
      line: { color: "2C718B", transparency: 91, width: 0.45 },
    });
  }

  const centerX = 10.56;
  const centerY = 3.18;
  [1.95, 3.25, 4.55].forEach((diameter, index) => {
    slide.addShape(pptx.ShapeType.ellipse, {
      x: centerX - diameter / 2,
      y: centerY - diameter / 2,
      w: diameter,
      h: diameter,
      fill: { color: colors.navy, transparency: 100 },
      line: { color: "55CBDC", transparency: index === 2 ? 78 : 72, width: 1 },
    });
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 8.05, y: centerY, w: 5.0, h: 0,
    line: { color: "55CBDC", transparency: 84, width: 0.8 },
  });
  slide.addShape(pptx.ShapeType.line, {
    x: centerX, y: 0.65, w: 0, h: 5.0,
    line: { color: "55CBDC", transparency: 84, width: 0.8 },
  });
  slide.addShape(pptx.ShapeType.arc, {
    x: 8.12, y: 0.73, w: 4.9, h: 4.9,
    adjustPoint: 0.28,
    rotate: 18,
    fill: { color: colors.cyan, transparency: 100 },
    line: { color: colors.cyan, transparency: 35, width: 4.5 },
  });
  [[10.98, 1.78], [11.72, 3.88], [9.67, 4.32]].forEach(([x, y], targetIndex) => {
    slide.addShape(pptx.ShapeType.ellipse, {
      x: x - 0.17, y: y - 0.17, w: 0.34, h: 0.34,
      fill: { color: colors.cyan, transparency: 82 },
      line: { color: colors.cyan, transparency: 75, width: 0.7 },
    });
    slide.addShape(pptx.ShapeType.ellipse, {
      x, y, w: 0.08, h: 0.08,
      fill: { color: targetIndex === 1 ? "DDFBFF" : colors.cyan },
      line: { color: "A5F3FC", transparency: 15, width: 0.5 },
      shadow: { type: "outer", color: colors.cyan, opacity: 0.7, blur: 2, angle: 45, distance: 0 },
    });
  });

  addText(slide, data.suite.toUpperCase(), 0.72, 0.74, 6.2, 0.25, {
    fontSize: 10, color: colors.cyan, bold: true, charSpacing: 2.5,
  });
  addText(slide, data.title, 0.72, 1.38, 7.35, 1.2, {
    fontSize: 39, color: colors.navy, bold: true, valign: "top", breakLine: false,
  });
  addText(slide, data.subtitle, 0.75, 2.72, 6.8, 0.95, {
    fontSize: 20, color: "365A74", valign: "top",
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 0.75, y: 3.98, w: 2.25, h: 0,
    line: { color: colors.cyan, width: 3, beginArrowType: "none", endArrowType: "none" },
  });
  addText(slide, data.eyebrow.toUpperCase(), 0.75, 4.34, 4.8, 0.24, {
    fontSize: 10, color: colors.cyan, bold: true, charSpacing: 2.1,
  });
  addText(slide, data.summary.toUpperCase(), 0.75, 4.72, 6.35, 0.56, {
    fontSize: 12, color: "60788B", charSpacing: 0.8, valign: "top",
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 9.65, y: 5.65, w: 3.05, h: 0.86,
    fill: { color: colors.white, transparency: 0 },
    line: { color: "42AFC5", transparency: 55, width: 0.8 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 9.65, y: 5.65, w: 0.05, h: 0.86,
    fill: { color: colors.cyan }, line: { color: colors.cyan },
  });
  addText(slide, "GPS", 9.87, 5.78, 0.5, 0.2, {
    fontSize: 9, color: colors.cyan, bold: true, charSpacing: 1.5,
  });
  addText(slide, "26.7606 N / 83.3732 E", 9.87, 6.01, 2.52, 0.18, {
    fontSize: 9.5, color: "526F86", fontFace: "Aptos Mono",
  });
  addText(slide, "WGS84 · ENU · UTC", 9.87, 6.23, 2.52, 0.17, {
    fontSize: 9.5, color: "526F86", fontFace: "Aptos Mono",
  });

  slide.addShape(pptx.ShapeType.line, {
    x: 0.72, y: 6.52, w: 11.9, h: 0,
    line: { color: "5B90A8", transparency: 55, width: 0.8 },
  });
  addText(slide, data.presenter, 0.75, 6.76, 3.5, 0.26, {
    fontSize: 11, color: "587084",
  });
  addText(slide, data.organization, 4.42, 6.76, 4.5, 0.26, {
    fontSize: 11, color: "587084", align: "center",
  });
  addText(slide, data.date, 9.15, 6.76, 3.47, 0.26, {
    fontSize: 11, color: "587084", align: "right",
  });
}

function addIntroductionSlide(slide, data, slideNumber) {
  slide.background = { color: "071426" };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 7.5,
    fill: { color: "071426" }, line: { color: "071426", transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 8.05, y: 0, w: 5.283, h: 7.5,
    fill: { color: "121F2C" }, line: { color: "121F2C", transparency: 100 },
  });
  for (let index = 0; index < 19; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: index * 0.72, y: 0, w: 0, h: 7.5,
      line: { color: "2C718B", transparency: 93, width: 0.4 },
    });
  }
  for (let index = 0; index < 11; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: 0, y: index * 0.72, w: 13.333, h: 0,
      line: { color: "2C718B", transparency: 93, width: 0.4 },
    });
  }
  [1.5, 2.7, 3.9].forEach((diameter, index) => {
    slide.addShape(pptx.ShapeType.ellipse, {
      x: 11.85 - diameter / 2, y: 0.58 - diameter / 2 + 0.15, w: diameter, h: diameter,
      fill: { color: colors.navy, transparency: 100 },
      line: { color: colors.cyan, transparency: 87 - index * 3, width: 0.8 },
    });
  });

  addText(slide, data.eyebrow.toUpperCase(), 0.68, 0.42, 4.8, 0.23, {
    fontSize: 9.5, color: colors.cyan, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.68, 0.75, 7.4, 0.48, {
    fontSize: 29, color: colors.white, bold: true,
  });
  addText(slide, data.subtitle, 0.7, 1.27, 6.5, 0.3, {
    fontSize: 15.5, color: "B9E8F1",
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 0.68, y: 1.84, w: 12.0, h: 0,
    line: { color: "4E91AA", transparency: 64, width: 0.8 },
  });
  addText(slide, data.summary, 0.7, 2.08, 5.75, 0.93, {
    fontSize: 12.5, color: "B6CCDC", valign: "top",
  });
  addText(slide, data.description, 6.82, 2.08, 5.75, 0.93, {
    fontSize: 12.5, color: "B6CCDC", valign: "top",
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 0.68, y: 3.23, w: 12.0, h: 0,
    line: { color: "4E91AA", transparency: 64, width: 0.8 },
  });

  const iconLabels = ["DA", "DV", "DM", "EX"];
  data.capabilities.forEach(([title, detail], index) => {
    const x = 0.68 + index * 3.02;
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y: 3.58, w: 2.78, h: 2.32,
      fill: { color: index % 2 ? "0B2236" : "102B42" },
      line: { color: "318FAA", transparency: 35, width: 0.9 },
      shadow: { type: "outer", color: "000000", opacity: 0.18, blur: 1.5, angle: 45, distance: 1 },
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.19, y: 3.78, w: 0.55, h: 0.55,
      fill: { color: "164C5D", transparency: 15 },
      line: { color: "67E8F9", transparency: 45, width: 0.7 },
    });
    addText(slide, iconLabels[index], x + 0.19, 3.94, 0.55, 0.19, {
      fontSize: 9, color: colors.cyan, bold: true, align: "center",
    });
    addText(slide, `0${index + 1}`, x + 2.12, 3.79, 0.4, 0.18, {
      fontSize: 8.5, color: "3E91A6", bold: true, align: "right",
    });
    addText(slide, title, x + 0.2, 4.58, 2.36, 0.46, {
      fontSize: 13.5, color: "F1FBFF", bold: true, valign: "top",
    });
    addText(slide, detail, x + 0.2, 5.13, 2.36, 0.55, {
      fontSize: 10, color: "91AEC2", valign: "top",
    });
  });

  addText(slide, data.note, 0.7, 6.2, 11.95, 0.25, {
    fontSize: 8.5, color: "7194AA", italic: true,
  });
  addFooter(slide, slideNumber);
}

function addObjectivesSlide(slide, data, slideNumber) {
  slide.background = { color: "071426" };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 7.5,
    fill: { color: "071426" }, line: { color: "071426", transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 7.6, y: 0, w: 5.733, h: 7.5,
    fill: { color: "121F2C" }, line: { color: "121F2C", transparency: 100 },
  });
  for (let index = 0; index < 19; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: index * 0.72, y: 0, w: 0, h: 7.5,
      line: { color: "2C718B", transparency: 94, width: 0.4 },
    });
  }
  for (let index = 0; index < 11; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: 0, y: index * 0.72, w: 13.333, h: 0,
      line: { color: "2C718B", transparency: 94, width: 0.4 },
    });
  }

  addText(slide, data.eyebrow.toUpperCase(), 0.68, 0.43, 4.8, 0.22, {
    fontSize: 9.5, color: colors.cyan, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.68, 0.76, 9.6, 0.5, {
    fontSize: 28, color: colors.white, bold: true,
  });
  addText(slide, data.subtitle, 0.7, 1.33, 9.4, 0.26, {
    fontSize: 13, color: "9FC1D5",
  });

  const iconLabels = ["UP", "DV", "DM", "DR", "EA", "RG"];
  data.objectives.forEach(([title, detail], index) => {
    const column = index % 3;
    const row = Math.floor(index / 3);
    const x = 0.68 + column * 4.18;
    const y = 2.0 + row * 2.35;
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: 3.88, h: 2.05,
      fill: { color: index % 2 ? "0B2236" : "102B42" },
      line: { color: "318FAA", transparency: 38, width: 0.9 },
      shadow: { type: "outer", color: "000000", opacity: 0.16, blur: 1.5, angle: 45, distance: 1 },
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.2, y: y + 0.2, w: 0.58, h: 0.58,
      fill: { color: "164C5D", transparency: 15 },
      line: { color: "67E8F9", transparency: 45, width: 0.7 },
    });
    addText(slide, iconLabels[index], x + 0.2, y + 0.38, 0.58, 0.18, {
      fontSize: 8.5, color: colors.cyan, bold: true, align: "center",
    });
    addText(slide, `0${index + 1}`, x + 3.23, y + 0.23, 0.42, 0.18, {
      fontSize: 8.5, color: "3F879E", bold: true, align: "right",
    });
    addText(slide, title, x + 0.2, y + 0.99, 3.45, 0.34, {
      fontSize: 14.5, color: "F1FBFF", bold: true,
    });
    addText(slide, detail, x + 0.2, y + 1.39, 3.45, 0.48, {
      fontSize: 10.2, color: "91AEC2", valign: "top",
    });
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 10.05, y: 6.35, w: 2.6, h: 0.35,
    fill: { color: "60430C", transparency: 70 },
    line: { color: "FBBF24", transparency: 60, width: 0.6 },
  });
  addText(slide, "REPORT OUTPUT UNDER DEVELOPMENT", 10.12, 6.44, 2.46, 0.15, {
    fontSize: 7.2, color: "FCD34D", bold: true, align: "center",
  });
  addFooter(slide, slideNumber);
}

function addApplicationOverviewSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 7.5,
    fill: { color: colors.white }, line: { color: colors.white, transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 7.5, y: 0, w: 5.833, h: 7.5,
    fill: { color: "F3FAFD" }, line: { color: "F3FAFD", transparency: 100 },
  });
  for (let index = 0; index < 19; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: index * 0.72, y: 0, w: 0, h: 7.5,
      line: { color: "2C718B", transparency: 94, width: 0.4 },
    });
  }
  for (let index = 0; index < 11; index += 1) {
    slide.addShape(pptx.ShapeType.line, {
      x: 0, y: index * 0.72, w: 13.333, h: 0,
      line: { color: "2C718B", transparency: 94, width: 0.4 },
    });
  }
  addText(slide, data.eyebrow.toUpperCase(), 0.68, 0.4, 4.8, 0.22, {
    fontSize: 9.5, color: colors.cyan, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.68, 0.72, 7.5, 0.48, {
    fontSize: 28, color: colors.navy, bold: true,
  });
  addText(slide, data.summary, 0.7, 1.25, 9.5, 0.3, {
    fontSize: 12.5, color: "60788B",
  });

  const center = { x: 5.25, y: 2.75, w: 2.83, h: 1.78 };
  const positions = [
    [0.72, 1.72], [4.92, 1.63], [9.12, 1.72],
    [0.42, 4.15], [9.42, 4.15],
    [2.2, 5.55], [7.4, 5.55],
  ];
  const centers = positions.map(([x, y]) => [x + 1.5, y + 0.63]);
  centers.forEach(([x, y], index) => {
    const startX = 6.665;
    const startY = 3.64;
    slide.addShape(pptx.ShapeType.line, {
      x: Math.min(startX, x), y: Math.min(startY, y),
      w: Math.abs(x - startX), h: Math.abs(y - startY),
      flipH: x < startX, flipV: y < startY,
      line: { color: "43CBE2", transparency: 52, width: 1, dash: "dash" },
    });
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: center.x, y: center.y, w: center.w, h: center.h,
    fill: { color: colors.white },
    line: { color: "67D1DF", transparency: 10, width: 1.2 },
    shadow: { type: "outer", color: "9FB8CA", opacity: 0.16, blur: 1.5, angle: 45, distance: 1 },
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 6.38, y: 2.98, w: 0.58, h: 0.48,
    fill: { color: "E1F7FB" }, line: { color: colors.cyan, transparency: 35, width: 0.7 },
  });
  addText(slide, "APP", 6.38, 3.14, 0.58, 0.16, {
    fontSize: 7.5, color: colors.cyan, bold: true, align: "center",
  });
  addText(slide, "ENGINEERING ANALYSIS SUITE", 5.48, 3.55, 2.37, 0.18, {
    fontSize: 6.8, color: "79BED2", bold: true, charSpacing: 1.1, align: "center",
  });
  addText(slide, "REPORT ANALYSIS TOOL", 5.4, 3.83, 2.53, 0.31, {
    fontSize: 14.5, color: colors.navy, bold: true, align: "center",
  });
  addText(slide, "RADAR · GPS · VISUALIZATION · MONITORING", 5.48, 4.2, 2.37, 0.16, {
    fontSize: 6.5, color: "60788B", align: "center",
  });

  const statusPalette = {
    Implemented: [colors.greenSoft, colors.green],
    "Under development": [colors.amberSoft, colors.amber],
    Planned: [colors.purpleSoft, colors.purple],
  };
  const iconLabels = ["HM", "AT", "DR", "RG", "UT", "SC", "PG"];
  data.modules.forEach((module, index) => {
    const [x, y] = positions[index];
    const [statusFill, statusColor] = statusPalette[module.status];
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: 3.0, h: 1.27,
      fill: { color: colors.white }, line: { color: "B8D6E3", transparency: 15, width: 0.8 },
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.16, y: y + 0.15, w: 0.43, h: 0.4,
      fill: { color: "E1F7FB" }, line: { color: "67C6D5", transparency: 35, width: 0.6 },
    });
    addText(slide, iconLabels[index], x + 0.16, y + 0.28, 0.43, 0.15, {
      fontSize: 7.2, color: colors.cyan, bold: true, align: "center",
    });
    const statusWidth = module.status === "Under development" ? 1.28 : 0.9;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 2.82 - statusWidth, y: y + 0.17, w: statusWidth, h: 0.26,
      fill: { color: statusFill }, line: { color: statusColor, transparency: 25, width: 0.5 },
    });
    addText(slide, module.status.toUpperCase(), x + 2.84 - statusWidth, y + 0.24, statusWidth - 0.04, 0.1, {
      fontSize: 5.7, color: statusColor, bold: true, align: "center",
    });
    addText(slide, module.name, x + 0.16, y + 0.61, 2.65, 0.22, {
      fontSize: 13, color: colors.blue, bold: true,
    });
    addText(slide, module.detail, x + 0.16, y + 0.88, 2.65, 0.27, {
      fontSize: 9, color: "60788B", valign: "top",
    });
  });
  addText(slide, "DATA / 07", 4.0, 4.82, 0.76, 0.16, {
    fontSize: 6.5, color: "4A8BA0", fontFace: "Aptos Mono",
  });
  addText(slide, "26.7606° N", 8.2, 4.95, 0.88, 0.16, {
    fontSize: 6.5, color: "4A8BA0", fontFace: "Aptos Mono",
  });
  addFooter(slide, slideNumber);
}

function addIntroObjectivesSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 7.5,
    fill: { color: colors.white }, line: { color: colors.white, transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 7.75, y: 0, w: 5.583, h: 7.5,
    fill: { color: "F3FAFD" }, line: { color: "F3FAFD", transparency: 100 },
  });
  addText(slide, data.eyebrow.toUpperCase(), 0.68, 0.4, 4.8, 0.22, {
    fontSize: 9.5, color: colors.cyan, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.68, 0.74, 6.5, 0.48, { fontSize: 28, color: colors.navy, bold: true });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.68, y: 1.55, w: 5.25, h: 5.25,
    fill: { color: colors.white }, line: { color: "B8D6E3", transparency: 15, width: 0.8 },
  });
  addText(slide, "REPORT ANALYSIS TOOL", 0.94, 1.82, 4.75, 0.26, {
    fontSize: 13, color: colors.blue, bold: true,
  });
  const text = [data.summary, ...data.paragraphs].join("\n\n");
  addText(slide, text, 0.94, 2.22, 4.72, 3.9, {
    fontSize: 12, color: "526D83", valign: "top", breakLine: false,
  });
  addText(slide, data.note, 0.94, 6.25, 4.72, 0.34, {
    fontSize: 8.8, color: "72899B", italic: true, valign: "top",
  });

  addText(slide, "OBJECTIVES", 6.27, 1.6, 4.8, 0.22, {
    fontSize: 9.2, color: colors.cyan, bold: true, charSpacing: 1.4,
  });
  data.objectives.forEach(([title, detail], index) => {
    const y = 1.98 + index * 0.78;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 6.27, y, w: 0.43, h: 0.4,
      fill: { color: "E1F7FB" },
      line: { color: "42BFD4", transparency: 35, width: 0.6 },
    });
    addText(slide, String(index + 1).padStart(2, "0"), 6.27, y + 0.13, 0.43, 0.14, {
      fontSize: 7.1, color: colors.cyanDark, bold: true, align: "center",
    });
    addText(slide, title, 6.85, y, 5.62, 0.24, {
      fontSize: 11.5, color: colors.blue, bold: true,
    });
    addText(slide, detail, 6.85, y + 0.29, 5.62, 0.39, {
      fontSize: 9, color: "60788B", valign: "top",
    });
    slide.addShape(pptx.ShapeType.line, {
      x: 6.85, y: y + 0.7, w: 5.62, h: 0,
      line: { color: "D7E7EF", transparency: 10, width: 0.5 },
    });
  });
  addFooter(slide, slideNumber);
}

function addUserBenefitsSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 7.5,
    fill: { color: colors.white }, line: { color: colors.white, transparency: 100 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 7.55, y: 0, w: 5.783, h: 7.5,
    fill: { color: "F3FAFD" }, line: { color: "F3FAFD", transparency: 100 },
  });
  addText(slide, data.eyebrow.toUpperCase(), 0.68, 0.4, 4.8, 0.22, {
    fontSize: 9.5, color: colors.cyan, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.68, 0.74, 7.4, 0.48, { fontSize: 28, color: colors.navy, bold: true });
  addText(slide, data.subtitle, 0.7, 1.3, 7.4, 0.25, { fontSize: 12.5, color: "526F86" });

  const iconLabels = ["1W", "EA", "CV", "CI", "RR", "OW"];
  data.benefits.forEach(([title, detail], index) => {
    const column = index % 3;
    const row = Math.floor(index / 3);
    const x = 0.68 + column * 4.17;
    const y = 1.92 + row * 2.35;
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: 3.88, h: 2.02,
      fill: { color: index % 2 ? "F0FAFD" : colors.white },
      line: { color: "B8D6E3", transparency: 15, width: 0.9 },
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.2, y: y + 0.2, w: 0.58, h: 0.55,
      fill: { color: "E1F7FB", transparency: 0 },
      line: { color: "42BFD4", transparency: 35, width: 0.7 },
    });
    addText(slide, iconLabels[index], x + 0.2, y + 0.38, 0.58, 0.17, {
      fontSize: 8, color: colors.cyan, bold: true, align: "center",
    });
    addText(slide, `0${index + 1}`, x + 3.23, y + 0.23, 0.42, 0.18, {
      fontSize: 8.5, color: "3F879E", bold: true, align: "right",
    });
    addText(slide, title, x + 0.2, y + 0.95, 3.42, 0.31, {
      fontSize: 13.5, color: colors.blue, bold: true,
    });
    addText(slide, detail, x + 0.2, y + 1.37, 3.42, 0.45, {
      fontSize: 10.2, color: "5D7589", valign: "top",
    });
  });
  addFooter(slide, slideNumber);
}

function addHomeDashboardSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  addText(slide, data.eyebrow.toUpperCase(), 0.62, 0.38, 4.8, 0.22, {
    fontSize: 9.5, color: colors.cyanDark, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.62, 0.7, 7.5, 0.48, {
    fontSize: 27, color: colors.navy, bold: true,
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 0.62, y: 1.26, w: 12.05, h: 0,
    line: { color: "C7DBE7", width: 0.8 },
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.62, y: 1.48, w: 4.05, h: 4.95,
    fill: { color: colors.white }, line: { color: "C7DBE7", width: 0.8 },
  });
  addText(slide, data.summary, 0.88, 1.7, 3.95, 0.76, {
    fontSize: 15, color: colors.muted, valign: "top",
  });
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.88, y: 3.3, w: 3.5, h: 2.0,
    fill: { color: "F3FAFD" }, line: { color: "C7DBE7", width: 0.7 },
  });
  addText(slide, "MAIN NAVIGATION", 1.08, 3.58, 3.05, 0.3, {
    fontSize: 19, color: colors.blue, bold: true,
  });
  addText(slide, "Home · Analysis Tools · Data Reader · Report Generation · Utility Tool · Summary Control · Plot Generation", 1.08, 4.02, 3.05, 0.95, {
    fontSize: 14.5, color: colors.muted, valign: "top",
  });

  addScreenshot(slide, data.screenshot, 4.92, 1.48, 7.75, 4.95, data.caption);
  addFooter(slide, slideNumber);
}

function addHomeDashboardDetailsSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  addText(slide, data.eyebrow.toUpperCase(), 0.62, 0.38, 4.8, 0.22, {
    fontSize: 10.5, color: colors.cyanDark, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.62, 0.72, 8.4, 0.48, {
    fontSize: 30, color: colors.navy, bold: true,
  });
  addText(slide, data.summary, 0.65, 1.32, 12.0, 0.5, {
    fontSize: 16, color: colors.muted, valign: "top",
  });
  addText(slide, "DASHBOARD COMPONENTS", 0.65, 2.02, 3.4, 0.3, {
    fontSize: 21, color: colors.blue, bold: true,
  });
  data.components.forEach(([title, detail], index) => {
    const y = 2.5 + index * 0.82;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.65, y, w: 0.5, h: 0.48,
      fill: { color: "E1F7FB" }, line: { color: "42BFD4", width: 0.6 },
    });
    addText(slide, String(index + 1).padStart(2, "0"), 0.65, y + 0.15, 0.5, 0.17, {
      fontSize: 10, color: colors.cyanDark, bold: true, align: "center",
    });
    addText(slide, title, 1.35, y - 0.01, 5.2, 0.28, {
      fontSize: 17, color: colors.blue, bold: true,
    });
    addText(slide, detail, 1.35, y + 0.31, 5.2, 0.38, {
      fontSize: 12.5, color: colors.muted, valign: "top",
    });
  });
  addText(slide, "WORKING PROCESS", 7.0, 2.02, 3.2, 0.3, {
    fontSize: 21, color: colors.blue, bold: true,
  });
  data.steps.forEach((step, index) => {
    const y = 2.48 + index * 0.58;
    slide.addShape(pptx.ShapeType.ellipse, {
      x: 7.0, y, w: 0.34, h: 0.34,
      fill: { color: "E1F7FB" }, line: { color: "42BFD4", width: 0.5 },
    });
    addText(slide, String(index + 1), 7.0, y + 0.1, 0.34, 0.12, {
      fontSize: 9, color: colors.cyanDark, bold: true, align: "center",
    });
    addText(slide, step, 7.5, y, 5.0, 0.34, {
      fontSize: 15, color: colors.muted,
    });
  });
  addText(slide, "KEY FEATURES", 7.0, 6.0, 2.2, 0.28, {
    fontSize: 19, color: colors.blue, bold: true,
  });
  addText(slide, data.features.join("   •   "), 7.0, 6.36, 5.5, 0.42, {
    fontSize: 11.5, color: colors.muted, valign: "top",
  });
  addFooter(slide, slideNumber);
}

function addAnalysisOverviewSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  addText(slide, data.eyebrow.toUpperCase(), 0.62, 0.38, 4.8, 0.22, {
    fontSize: 9.5, color: colors.cyanDark, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.62, 0.72, 7.2, 0.48, {
    fontSize: 27, color: colors.navy, bold: true,
  });
  addText(slide, data.summary, 0.65, 1.34, 4.72, 0.72, {
    fontSize: 11, color: colors.muted, valign: "top",
  });
  addText(slide, "MAIN FUNCTIONS", 0.65, 2.16, 2.2, 0.2, {
    fontSize: 8.8, color: colors.blue, bold: true,
  });
  data.functions.forEach(([title, detail], index) => {
    const y = 2.46 + index * 0.59;
    slide.addShape(pptx.ShapeType.ellipse, {
      x: 0.65, y, w: 0.24, h: 0.24,
      fill: { color: "E1F7FB" }, line: { color: "42BFD4", width: 0.5 },
    });
    addText(slide, String(index + 1).padStart(2, "0"), 0.65, y + 0.06, 0.24, 0.1, {
      fontSize: 5.8, color: colors.cyanDark, bold: true, align: "center",
    });
    addText(slide, title, 0.98, y - 0.01, 4.2, 0.19, {
      fontSize: 10.5, color: colors.blue, bold: true,
    });
    addText(slide, detail, 0.98, y + 0.2, 4.22, 0.33, {
      fontSize: 8.5, color: colors.muted, valign: "top",
    });
  });
  data.parameterNotes.forEach(([title, detail], index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = 0.65 + column * 2.37;
    const y = 6.08 + row * 0.42;
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: 2.2, h: 0.36,
      fill: { color: "F6FBFD" }, line: { color: "C7DBE7", width: 0.6 },
    });
    addText(slide, `${title}: ${detail}`, x + 0.08, y + 0.06, 2.04, 0.25, {
      fontSize: 7.2, color: colors.muted, valign: "top",
    });
  });
  const screenshot = data.screenshots[0];
  addScreenshot(slide, screenshot.path, 5.58, 1.34, 7.1, 5.42, screenshot.description);
  addFooter(slide, slideNumber);
}

function addAnalysisProcessingSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  addText(slide, data.eyebrow.toUpperCase(), 0.62, 0.38, 5.0, 0.22, {
    fontSize: 9.5, color: colors.cyanDark, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.62, 0.72, 8.0, 0.48, {
    fontSize: 27, color: colors.navy, bold: true,
  });
  addText(slide, data.summary, 0.65, 1.3, 11.8, 0.38, {
    fontSize: 10, color: colors.muted, valign: "top",
  });
  const sections = [
    [0.62, "GPS ANALYSIS WORKFLOW", data.gpsSteps],
    [3.15, "RADAR ANALYSIS WORKFLOW", data.radarSteps],
  ];
  sections.forEach(([x, heading, steps]) => {
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y: 1.86, w: 2.3, h: 4.62,
      fill: { color: colors.white }, line: { color: "C7DBE7", width: 0.7 },
    });
    addText(slide, heading, x + 0.16, 2.06, 1.98, 0.25, {
      fontSize: 8.3, color: colors.blue, bold: true,
    });
    steps.forEach((step, index) => {
      const y = 2.47 + index * 0.46;
      slide.addShape(pptx.ShapeType.ellipse, {
        x: x + 0.14, y, w: 0.2, h: 0.2,
        fill: { color: "E1F7FB" }, line: { color: "42BFD4", width: 0.4 },
      });
      addText(slide, String(index + 1), x + 0.14, y + 0.05, 0.2, 0.08, {
        fontSize: 5.5, color: colors.cyanDark, bold: true, align: "center",
      });
      addText(slide, step, x + 0.4, y - 0.01, 1.73, 0.37, {
        fontSize: 6.4, color: colors.muted, valign: "top",
      });
    });
  });
  const screenshot = data.screenshots[1];
  addScreenshot(slide, screenshot.path, 5.72, 1.86, 6.96, 4.62, screenshot.description);
  addText(slide, `Available Radar fields: ${data.radarParameters}`, 0.65, 6.6, 12.0, 0.32, {
    fontSize: 7.2, color: colors.muted, valign: "top",
  });
  addFooter(slide, slideNumber);
}

function addAnalysisVisualizationSlide(slide, data, slideNumber) {
  slide.background = { color: colors.white };
  addText(slide, data.eyebrow.toUpperCase(), 0.62, 0.38, 5.0, 0.22, {
    fontSize: 9.5, color: colors.cyanDark, bold: true, charSpacing: 1.7,
  });
  addText(slide, data.title, 0.62, 0.72, 8.0, 0.48, {
    fontSize: 27, color: colors.navy, bold: true,
  });
  addText(slide, data.summary, 0.65, 1.3, 11.8, 0.34, {
    fontSize: 10, color: colors.muted,
  });
  data.plotGroups.forEach(([title, detail], index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = 0.62 + column * 2.35;
    const y = 1.88 + row * 1.42;
    slide.addShape(pptx.ShapeType.roundRect, {
      x, y, w: 2.15, h: 1.2,
      fill: { color: colors.white }, line: { color: "C7DBE7", width: 0.7 },
    });
    addText(slide, title, x + 0.15, y + 0.16, 1.85, 0.22, {
      fontSize: 9.2, color: colors.blue, bold: true,
    });
    addText(slide, detail, x + 0.15, y + 0.48, 1.85, 0.56, {
      fontSize: 7.1, color: colors.muted, valign: "top",
    });
  });
  addText(slide, "KEY BENEFITS", 0.62, 4.9, 2.0, 0.2, {
    fontSize: 8.8, color: colors.blue, bold: true,
  });
  data.benefits.forEach((benefit, index) => {
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.62, y: 5.25 + index * 0.28, w: 0.05, h: 0.15,
      fill: { color: colors.cyan }, line: { color: colors.cyan },
    });
    addText(slide, benefit, 0.78, 5.2 + index * 0.28, 4.48, 0.2, {
      fontSize: 7.2, color: colors.muted,
    });
  });
  const screenshot = data.screenshots[2];
  addScreenshot(slide, screenshot.path, 5.42, 1.86, 7.26, 4.98, screenshot.description);
  addFooter(slide, slideNumber);
}

presentationSlides.forEach((data, index) => {
  const slide = pptx.addSlide();
  slide.background = { color: colors.white };

  if (data.kind === "title" || data.kind === "conclusion") {
    addTitleSlide(slide, data, data.kind === "conclusion");
    return;
  }

  if (data.kind === "introduction") {
    addIntroductionSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "introduction-objectives") {
    addIntroObjectivesSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "user-benefits") {
    addUserBenefitsSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "objectives") {
    addObjectivesSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "application-overview") {
    addApplicationOverviewSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "home-dashboard") {
    addHomeDashboardSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "home-dashboard-details") {
    addHomeDashboardDetailsSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "analysis-overview") {
    addAnalysisOverviewSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "analysis-processing") {
    addAnalysisProcessingSlide(slide, data, index + 1);
    return;
  }

  if (data.kind === "analysis-visualization") {
    addAnalysisVisualizationSlide(slide, data, index + 1);
    return;
  }

  addHeading(slide, data);

  if (data.kind === "cards") {
    addCardGrid(slide, data.cards);
  } else if (data.kind === "modules") {
    const cards = data.modules.map((module) => [
      `${module.name} — ${module.status}`,
      module.detail,
    ]);
    addCardGrid(slide, cards);
  } else if (data.kind === "workflow") {
    const columns = data.steps.length > 6 ? 4 : data.steps.length;
    const rows = Math.ceil(data.steps.length / columns);
    const gap = 0.16;
    const width = (12.05 - gap * (columns - 1)) / columns;
    const height = rows > 1 ? 1.58 : 2.0;
    data.steps.forEach(([number, title, detail], stepIndex) => {
      const column = stepIndex % columns;
      const row = Math.floor(stepIndex / columns);
      const x = 0.65 + column * (width + gap);
      const y = 2.25 + row * (height + gap);
      slide.addShape(pptx.ShapeType.roundRect, {
        x, y, w: width, h: height,
        fill: { color: colors.white }, line: { color: colors.line, width: 1 },
      });
      slide.addShape(pptx.ShapeType.ellipse, {
        x: x + 0.18, y: y + 0.18, w: 0.38, h: 0.38,
        fill: { color: "DDF7FA" }, line: { color: "8CDBE5", width: 0.7 },
      });
      addText(slide, number, x + 0.18, y + 0.22, 0.38, 0.22, { fontSize: 10, color: colors.cyanDark, bold: true, align: "center" });
      addText(slide, title, x + 0.18, y + 0.7, width - 0.36, 0.32, { fontSize: 13, color: colors.blue, bold: true, valign: "top" });
      addText(slide, detail, x + 0.18, y + 1.06, width - 0.36, height - 1.15, { fontSize: 10.5, color: colors.muted, valign: "top" });
    });
    if (data.formula) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.65, y: 5.65, w: 12.05, h: 0.62,
        fill: { color: "EAF7FB" }, line: { color: "9FD8E5", width: 0.8 },
      });
      addText(slide, data.formula, 0.92, 5.82, 11.5, 0.28, {
        fontSize: 11.5, color: "174B68", fontFace: "Aptos Mono", align: "center",
      });
    } else if (data.note) {
      addText(slide, data.note, 0.65, 5.9, 8.4, 0.5, { fontSize: 10.5, color: colors.muted, italic: true, valign: "top" });
    }
    if (data.screenshot) addScreenshot(slide, data.screenshot, 9.35, 5.67, 3.35, 1.1, null);
  } else if (data.kind === "channels") {
    const rowHeight = 0.56;
    const columns = [0.65, 5.3, 7.3, 10.2];
    const widths = [4.65, 2.0, 2.9, 2.5];
    ["CHANNEL", "SENDER", "TRANSPORT", "RECEIVER"].forEach((label, columnIndex) => {
      slide.addShape(pptx.ShapeType.rect, {
        x: columns[columnIndex], y: 2.3, w: widths[columnIndex], h: 0.42,
        fill: { color: colors.navy }, line: { color: colors.navy },
      });
      addText(slide, label, columns[columnIndex] + 0.14, 2.39, widths[columnIndex] - 0.28, 0.18, {
        fontSize: 9, color: "D8F7FB", bold: true, charSpacing: 1,
      });
    });
    data.channels.forEach(([channel, sender, receiver], rowIndex) => {
      const y = 2.72 + rowIndex * rowHeight;
      [channel, sender, "UDP multicast", receiver].forEach((value, columnIndex) => {
        slide.addShape(pptx.ShapeType.rect, {
          x: columns[columnIndex], y, w: widths[columnIndex], h: rowHeight,
          fill: { color: rowIndex % 2 ? "F7FBFD" : colors.white },
          line: { color: colors.line, width: 0.6 },
        });
        addText(slide, value, columns[columnIndex] + 0.14, y + 0.17, widths[columnIndex] - 0.28, 0.22, {
          fontSize: 10.5, color: columnIndex === 2 ? colors.cyanDark : columnIndex === 0 ? colors.blue : colors.muted,
          bold: columnIndex === 0 || columnIndex === 2,
        });
      });
    });
  } else if (data.kind === "architecture") {
    const coordinates = [
      [0.7, 2.35], [3.15, 2.35], [5.6, 2.35],
      [8.05, 2.35], [10.5, 2.35],
      [3.15, 4.55], [5.6, 4.55], [8.05, 4.55], [5.6, 5.75],
    ];
    data.nodes.forEach(([title, detail], nodeIndex) => {
      const [x, y] = coordinates[nodeIndex];
      slide.addShape(pptx.ShapeType.roundRect, {
        x, y, w: 2.05, h: nodeIndex === 8 ? 0.88 : 1.42,
        fill: { color: nodeIndex === 0 || nodeIndex === 4 || nodeIndex === 5 ? "EAF9FC" : colors.white },
        line: { color: nodeIndex === 0 || nodeIndex === 4 || nodeIndex === 5 ? colors.cyanDark : colors.line, width: 1.2 },
      });
      addText(slide, title, x + 0.14, y + 0.17, 1.77, 0.28, { fontSize: 11.5, color: colors.blue, bold: true, valign: "top" });
      if (nodeIndex !== 8) addText(slide, detail, x + 0.14, y + 0.55, 1.77, 0.65, { fontSize: 8.8, color: colors.muted, valign: "top" });
    });
    [[2.75, 2.98, 0.4], [5.2, 2.98, 0.4], [7.65, 2.98, 0.4], [10.1, 2.98, 0.4], [6.63, 3.78, 0.77], [7.63, 3.98, 0.47]].forEach(([x, y, w], lineIndex) => {
      slide.addShape(lineIndex === 4 ? pptx.ShapeType.lineInv : pptx.ShapeType.chevron, {
        x, y, w, h: 0.26,
        fill: { color: colors.cyan, transparency: lineIndex === 4 ? 100 : 0 },
        line: { color: colors.cyan, width: lineIndex === 4 ? 2 : 0.5 },
      });
    });
  } else if (data.kind === "compare" || data.kind === "status") {
    data.columns.forEach((column, columnIndex) => {
      const x = columnIndex === 0 ? 0.65 : 6.78;
      slide.addShape(pptx.ShapeType.roundRect, {
        x, y: 2.3, w: 5.9, h: 4.3,
        fill: { color: colors.white },
        line: { color: columnIndex === 0 ? colors.cyanDark : "B89AE3", width: 1.4 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x, y: 2.3, w: 5.9, h: 0.08,
        fill: { color: columnIndex === 0 ? colors.cyanDark : colors.purple },
        line: { color: columnIndex === 0 ? colors.cyanDark : colors.purple },
      });
      addText(slide, column.title, x + 0.28, 2.62, 4.25, 0.38, { fontSize: 19, color: colors.blue, bold: true });
      addText(slide, column.status.toUpperCase(), x + 4.45, 2.66, 1.15, 0.22, {
        fontSize: 8, bold: true, color: columnIndex === 0 ? colors.green : colors.purple, align: "right",
      });
      addBullets(slide, column.items, x + 0.3, 3.28, 5.25, 2.95, 12.5);
    });
  } else if (data.kind === "screenshot" || data.kind === "visualization") {
    addBullets(slide, data.bullets, 0.72, 2.28, 5.1, 4.2, 12.5);
    addScreenshot(slide, data.screenshot, 6.15, 2.28, 6.55, 3.95, data.caption);
  } else if (data.kind === "split") {
    addBullets(slide, data.bullets, 0.72, 2.28, 7.55, 4.0, 13.5);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 8.72, y: 2.3, w: 3.98, h: 3.75,
      fill: { color: "F0F9FC" }, line: { color: "9FD8E5", width: 1 },
    });
    addText(slide, "VERIFIED IMPLEMENTATION", 9.05, 2.7, 3.3, 0.28, {
      fontSize: 10, color: colors.cyanDark, bold: true, charSpacing: 1.1, align: "center",
    });
    addText(slide, data.note || "Descriptions reflect the current repository.", 9.08, 3.35, 3.22, 2.0, {
      fontSize: 15, color: colors.muted, align: "center", valign: "mid",
    });
  }

  addFooter(slide, index + 1);
});

fs.mkdirSync(outputDirectory, { recursive: true });
await pptx.writeFile({ fileName: outputPath });
console.log(`Generated ${presentationSlides.length} editable slides: ${outputPath}`);
