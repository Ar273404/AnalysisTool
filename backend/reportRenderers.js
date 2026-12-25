const fs = require("fs");
const PDFDocument = require("pdfkit");
const PptxGenJS = require("pptxgenjs");

function lines(text, limit) {
  const result = [];
  for (const paragraph of String(text).split("\n")) {
    let remaining = paragraph.trim();
    if (!remaining) {
      result.push("");
      continue;
    }
    while (remaining.length > limit) {
      const space = remaining.lastIndexOf(" ", limit);
      const end = space > limit / 3 ? space : limit;
      result.push(remaining.slice(0, end));
      remaining = remaining.slice(end).trimStart();
    }
    result.push(remaining);
  }
  return result;
}

function plotMetadata(plot) {
  return `Source: ${plot.source || "not specified"} · Tracks: ${plot.tracks.join(", ") || "not applicable"}${plot.recordCount === null ? "" : ` · Records: ${plot.recordCount}`} · ${plot.xAxisLabel} / ${plot.yAxisLabel}`;
}

function includeCover(config) {
  return !Array.isArray(config.sections) || config.sections.includes("Cover Page");
}

async function renderPdf(outputPath, config, sections, colors) {
  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: config.pageSize === "Letter" ? "LETTER" : "A4",
      margin: 54, bufferPages: true, autoFirstPage: false,
      info: { Title: config.title, Author: config.author || "Engineering Analysis Suite", Subject: config.description },
    });
    const stream = fs.createWriteStream(outputPath, { flags: "wx" });
    doc.on("error", reject);
    stream.on("error", reject);
    stream.on("finish", resolve);
    doc.pipe(stream);
    try {
      const references = new Map();
      const contentsPages = [];
      let y = 0;
      let page = 0;
      let width = 0;
      let bottom = 0;
      const newPage = () => {
        doc.addPage();
        page += 1;
        width = doc.page.width - 108;
        bottom = doc.page.height - 54;
        y = 54;
      };
      const ensure = (height) => {
        if (!page || y + height > bottom) newPage();
      };
      const heightOf = (text, font, size, w) => {
        doc.font(font).fontSize(size);
        return doc.heightOfString(String(text), { width: w });
      };
      const text = (value, x, top, w, font, size, color) => {
        doc.font(font).fontSize(size).fillColor(`#${color}`).text(String(value), x, top, { width: w });
      };
      if (includeCover(config)) {
        newPage();
        doc.rect(0, 0, doc.page.width, doc.page.height).fill(`#${colors.navy}`);
        const independentLogos = config.includeBelLogo !== undefined || config.includeDrdoLogo !== undefined;
        if (config.includeLogo && independentLogos && config.includeBelLogo && config.belLogoPath) {
          doc.image(config.belLogoPath, 54, 45, { fit: [95, 55], align: "left", valign: "center" });
        }
        if (config.includeLogo && independentLogos && config.includeDrdoLogo && config.drdoLogoPath) {
          doc.image(config.drdoLogoPath, doc.page.width - 149, 45, { fit: [95, 55], align: "right", valign: "center" });
        }
        if (config.includeLogo && !independentLogos && config.logoPath && fs.existsSync(config.logoPath)) {
          doc.image(config.logoPath, doc.page.width - 155, 56, { fit: [95, 48], align: "right" });
        }
        text("ENGINEERING REPORT", 60, 130, width - 12, "Helvetica-Bold", 11, colors.cyan);
        text(config.title, 60, 160, width - 12, "Helvetica-Bold", 30, colors.white);
        let top = 160 + heightOf(config.title, "Helvetica-Bold", 30, width - 12) + 28;
        let coverPage = true;
        const coverLine = (line) => {
          const height = heightOf(line || " ", "Helvetica", 11, width - 12) + 5;
          if (top + height > bottom) {
            newPage();
            coverPage = false;
            top = 54;
          }
          text(line || " ", 60, top, width - 12, "Helvetica", 11, coverPage ? "D9E2EC" : colors.ink);
          top += height;
        };
        for (const [label, value] of [["Prepared By", config.author], ["Organization / Department", config.organization], ["Report Date", config.date]]) {
          if (value) lines(`${label}: ${value}`, 65).forEach(coverLine);
        }
        if (config.description) {
          top += 12;
          lines(`Description: ${config.description}`, 65).forEach(coverLine);
        }
        y = bottom;
      }
      if (config.includeToc && sections.length) {
        let contentsPage;
        let top;
        const addContentsPage = () => {
          newPage();
          contentsPage = { page: page - 1, items: [] };
          contentsPages.push(contentsPage);
          top = 88;
        };
        addContentsPage();
        for (const section of sections) {
          const height = heightOf(section.title, "Helvetica", 10, width - 48) + 8;
          if (top + height > bottom) addContentsPage();
          contentsPage.items.push({ section, top });
          top += height;
        }
        y = bottom;
      }
      const paragraph = (value) => {
        const wrapped = lines(value, 95);
        for (const line of wrapped) {
          const height = heightOf(line || " ", "Helvetica", 10, width) + 2;
          ensure(height + 3);
          text(line || " ", 54, y, width, "Helvetica", 10, colors.ink);
          y += height;
        }
        y += 5;
      };
      const heading = (section) => {
        const { title } = section;
        const wrapped = lines(title, 55);
        ensure(1);
        const titleHeight = heightOf(wrapped.join("\n"), "Helvetica-Bold", 16, width);
        const height = titleHeight + 10;
        ensure(height + 20);
        references.set(section, page);
        text(wrapped.join("\n"), 54, y, width, "Helvetica-Bold", 16, colors.navy);
        y += titleHeight;
        doc.strokeColor(`#${colors.cyan}`).lineWidth(1).moveTo(54, y).lineTo(54 + width, y).stroke();
        y += 9;
      };
      const tableRow = (label, value) => {
        const left = lines(label, 27);
        const right = lines(value, 53);
        const count = Math.max(left.length, right.length);
        for (let offset = 0; offset < count; offset += 30) {
          const l = left.slice(offset, offset + 30).join("\n");
          const r = right.slice(offset, offset + 30).join("\n");
          const h = Math.max(heightOf(l || " ", "Helvetica-Bold", 9, width * 0.32 - 12),
            heightOf(r || " ", "Helvetica", 9, width * 0.68 - 12)) + 12;
          ensure(h);
          doc.rect(54, y, width, h).fill(`#${colors.soft}`);
          text(l, 60, y + 6, width * 0.32 - 12, "Helvetica-Bold", 9, colors.navy);
          text(r, 54 + width * 0.32, y + 6, width * 0.68 - 6, "Helvetica", 9, colors.ink);
          y += h + 2;
        }
      };
      const plotSize = (plot, w, maxHeight) => {
        const scale = Math.min(w / plot.image.width, maxHeight / plot.image.height);
        return { w: plot.image.width * scale, h: plot.image.height * scale };
      };
      const renderPlot = (plot) => {
        const title = lines(plot.title, 58).join("\n");
        const description = lines(plot.description, 88).join("\n");
        const meta = lines(plotMetadata(plot), 82).join("\n");
        const titleHeight = heightOf(title, "Helvetica-Bold", 11, width);
        const descriptionHeight = description ? heightOf(description, "Helvetica", 9, width) : 0;
        const metadataHeight = heightOf(meta, "Helvetica", 8, width);
        const textHeight = titleHeight + descriptionHeight + metadataHeight + 20;
        const maxImageHeight = bottom - 54 - textHeight - 8;
        if (maxImageHeight <= 0) throw new Error(`Plot ${plot.id} description is too long to keep with its image.`);
        const image = plotSize(plot, width, maxImageHeight);
        const height = textHeight + image.h;
        ensure(height + 8);
        let top = y;
        text(title, 54, top, width, "Helvetica-Bold", 11, colors.navy);
        top += titleHeight + 3;
        if (description) text(description, 54, top, width, "Helvetica", 9, colors.ink);
        top += descriptionHeight + 5;
        doc.image(plot.image.buffer, 54 + (width - image.w) / 2, top,
          { width: image.w, height: image.h });
        top += image.h + 4;
        text(meta, 54, top, width, "Helvetica", 8, colors.muted);
        y += height + 8;
      };
      for (const section of sections) {
        heading(section);
        for (const value of section.paragraphs || []) paragraph(value);
        for (const table of section.tables || []) {
          paragraph(table.title);
          for (const [label, value] of table.rows) tableRow(label, value);
          y += 6;
        }
        for (const plot of section.plots || []) renderPlot(plot);
        y += 6;
      }
      contentsPages.forEach(({ page: index, items }, batch) => {
        doc.switchToPage(index);
        const title = batch ? "Contents (continued)" : "Contents";
        text(title, 54, 54, width, "Helvetica-Bold", 18, colors.navy);
        items.forEach(({ section, top }) => {
          const reference = references.get(section);
          text(section.title, 54, top, width - 48, "Helvetica", 10, colors.ink);
          text(String(reference), 54 + width - 35, top, 35, "Helvetica", 10, colors.ink);
        });
      });
      const range = doc.bufferedPageRange();
      for (let index = 0; index < range.count; index += 1) {
        doc.switchToPage(index);
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        doc.font("Helvetica").fontSize(8).fillColor(`#${colors.muted}`)
          .text(`${config.name} · ${index + 1}`, 54, doc.page.height - 34,
            { width: doc.page.width - 108, align: "right", lineBreak: false });
        doc.page.margins.bottom = bottomMargin;
      }
      doc.end();
    } catch (error) {
      doc.destroy();
      stream.destroy();
      reject(error);
    }
  });
}

async function renderPowerPoint(outputPath, config, sections, colors) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = config.author;
  pptx.subject = config.description;
  pptx.title = config.title;
  pptx.company = config.organization;
  pptx.theme = { headFontFace: "Aptos Display", bodyFontFace: "Aptos" };
  let slide;
  let page = 0;
  let y = 0;
  const references = new Map();
  const contentsSlides = [];
  const addText = (target, value, x, top, w, h, size, color, extra = {}) => {
    target.addText(value, { x, y: top, w, h, fontFace: "Aptos", fontSize: size, color,
      margin: 0, breakLine: false, valign: "top", ...extra });
  };
  const newSlide = () => {
    slide = pptx.addSlide();
    page += 1;
    slide.background = { color: colors.white };
    addText(slide, `${config.name} · ${page}`, 0.6, 7.18, 12.1, 0.17, 8, colors.muted, { align: "right" });
    y = 0.48;
  };
  const ensure = (height) => {
    if (!slide || y + height > 6.95) newSlide();
  };
  if (includeCover(config)) {
    newSlide();
    slide.background = { color: colors.navy };
    addText(slide, "ENGINEERING REPORT", 0.9, 1.25, 10.8, 0.35, 12, colors.cyan, { bold: true });
    addText(slide, config.title, 0.9, 1.9, 11.4, 2.4, 30, colors.white, { bold: true, fit: "shrink" });
    addText(slide, [config.author, config.organization, config.date].filter(Boolean).join(" · "), 0.9, 5.85, 11.5, 0.3, 11, "BCCCDC");
    const independentLogos = config.includeBelLogo !== undefined || config.includeDrdoLogo !== undefined;
    const addCoverLogo = (logoPath, x) => {
      const image = new PDFDocument({ autoFirstPage: false }).openImage(logoPath);
      const scale = Math.min(1.7 / image.width, 0.8 / image.height);
      const w = image.width * scale;
      const h = image.height * scale;
      slide.addImage({ path: logoPath, x: x + (1.7 - w) / 2, y: 0.35 + (0.8 - h) / 2, w, h });
    };
    if (config.includeLogo && independentLogos && config.includeBelLogo && config.belLogoPath) {
      addCoverLogo(config.belLogoPath, 0.9);
    }
    if (config.includeLogo && independentLogos && config.includeDrdoLogo && config.drdoLogoPath) {
      addCoverLogo(config.drdoLogoPath, 10.7);
    }
    if (config.includeLogo && !independentLogos && config.logoPath && fs.existsSync(config.logoPath)) {
      slide.addImage({ path: config.logoPath, x: 10.7, y: 0.55, w: 1.7, h: 0.8 });
    }
    if (config.description) {
      const description = lines(config.description, 65);
      let top = 4.5;
      let coverPage = true;
      for (const line of description) {
        if (top + 0.23 > (coverPage ? 5.55 : 6.95)) {
          newSlide();
          coverPage = false;
          top = 0.48;
        }
        addText(slide, line, 0.9, top, 11.4, 0.23, 12, coverPage ? "D9E2EC" : colors.ink);
        top += 0.23;
      }
    }
    y = 7;
  }
  if (config.includeToc && sections.length) {
    let contentsPage;
    let top;
    const addContentsPage = () => {
      newSlide();
      contentsPage = { slide, items: [] };
      contentsSlides.push(contentsPage);
      top = 1.1;
    };
    addContentsPage();
    for (const section of sections) {
      const title = lines(section.title, 65);
      const h = title.length * 0.18 + 0.07;
      if (top + h > 6.95) addContentsPage();
      contentsPage.items.push({ section, title, top, h });
      top += h;
    }
    y = 7;
  }
  const paragraph = (value) => {
    const wrapped = lines(value, 75);
    for (let offset = 0; offset < wrapped.length; offset += 22) {
      const batch = wrapped.slice(offset, offset + 22);
      const h = batch.length * 0.21;
      ensure(h + 0.08);
      addText(slide, batch.join("\n"), 0.7, y, 11.9, h, 11, colors.ink);
      y += h + 0.08;
    }
  };
  const heading = (section) => {
    const { title } = section;
    const wrapped = lines(title, 48);
    const h = wrapped.length * 0.28;
    ensure(h + 0.48);
    references.set(section, page);
    addText(slide, wrapped.join("\n"), 0.7, y, 11.9, h, 16, colors.navy, { bold: true });
    y += h + 0.08;
    slide.addShape(pptx.ShapeType.line, { x: 0.7, y, w: 11.9, h: 0, line: { color: colors.cyan, width: 1 } });
    y += 0.12;
  };
  const tableRow = (label, value) => {
    const left = lines(label, 24);
    const right = lines(value, 56);
    const count = Math.max(left.length, right.length);
    for (let offset = 0; offset < count; offset += 22) {
      const l = left.slice(offset, offset + 22).join("\n");
      const r = right.slice(offset, offset + 22).join("\n");
      const h = Math.max(left.slice(offset, offset + 22).length, right.slice(offset, offset + 22).length) * 0.19 + 0.12;
      ensure(h);
      slide.addShape(pptx.ShapeType.rect, { x: 0.7, y, w: 11.9, h,
        line: { color: colors.line, width: 0.4 }, fill: { color: colors.soft } });
      addText(slide, l, 0.78, y + 0.06, 3.55, h - 0.1, 10, colors.navy, { bold: true });
      addText(slide, r, 4.4, y + 0.06, 8.08, h - 0.1, 10, colors.ink);
      y += h + 0.02;
    }
  };
  const plotSize = (plot, w, maxHeight) => {
    const scale = Math.min(w / plot.image.width, maxHeight / plot.image.height);
    return { w: plot.image.width * scale, h: plot.image.height * scale };
  };
  const renderPlot = (plot) => {
    const cellWidth = 11.9;
    const title = lines(plot.title, 70);
    const description = plot.description ? lines(plot.description, 80) : [];
    const meta = lines(plotMetadata(plot), 90);
    const textHeight = title.length * 0.23 + description.length * 0.19 + meta.length * 0.16 + 0.2;
    const maxImageHeight = Math.min(4.8, 6.39 - textHeight);
    if (maxImageHeight <= 0) throw new Error(`Plot ${plot.id} description is too long to keep with its image.`);
    const image = plotSize(plot, cellWidth, maxImageHeight);
    const height = textHeight + image.h;
    ensure(height + 0.08);
    const x = 0.7;
    let top = y;
    addText(slide, title.join("\n"), x, top, cellWidth, title.length * 0.23, 12, colors.navy, { bold: true });
    top += title.length * 0.23 + 0.03;
    if (description.length) addText(slide, description.join("\n"), x, top, cellWidth, description.length * 0.19, 10, colors.ink);
    top += description.length * 0.19 + 0.05;
    slide.addImage({ data: `image/png;base64,${plot.image.buffer.toString("base64")}`,
      x: x + (cellWidth - image.w) / 2, y: top, w: image.w, h: image.h });
    top += image.h + 0.04;
    addText(slide, meta.join("\n"), x, top, cellWidth, meta.length * 0.16, 8, colors.muted);
    y += height + 0.08;
  };
  for (const section of sections) {
    heading(section);
    for (const value of section.paragraphs || []) paragraph(value);
    for (const table of section.tables || []) {
      paragraph(table.title);
      for (const [label, value] of table.rows) tableRow(label, value);
      y += 0.08;
    }
    for (const plot of section.plots || []) renderPlot(plot);
    y += 0.1;
  }
  contentsSlides.forEach(({ slide: contents, items }, index) => {
    addText(contents, index ? "Contents (continued)" : "Contents", 0.7, 0.55, 11.9, 0.35, 18, colors.navy, { bold: true });
    items.forEach(({ section, title, top, h }) => {
      const reference = references.get(section);
      addText(contents, title.join("\n"), 0.8, top, 10.9, h, 10, colors.ink);
      addText(contents, String(reference), 12, top, 0.4, 0.2, 10, colors.ink, { align: "right" });
    });
  });
  await pptx.writeFile({ fileName: outputPath });
}

module.exports = { renderPdf, renderPowerPoint };
