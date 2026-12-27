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

function drawDiagonalAccent(doc, startX, startY, width, height, color, thickness = 20) {
  // Draw diagonal cyan accent bars
  doc.fillColor(`#${color}`).opacity(0.4);
  doc.polygon([startX, startY], [startX + thickness, startY], [startX + thickness + width, startY + height], [startX + width, startY + height]);
  doc.fill();
  doc.opacity(1);
}

function drawRadarIllustration(doc, x, y, size, colors) {
  // Draw radar scanning circles
  doc.strokeColor(`#${colors.cyan}`).lineWidth(1).opacity(0.6);
  for (let i = 0; i < 5; i++) {
    const radius = (size / 10) * (i + 1);
    doc.circle(x + size / 2, y + size / 2, radius).stroke();
  }

  // Draw crosshairs
  doc.moveTo(x + size / 2, y).lineTo(x + size / 2, y + size).stroke();
  doc.moveTo(x, y + size / 2).lineTo(x + size, y + size / 2).stroke();

  // Draw radar scanning beam (cyan wedge)
  doc.fillColor(`#${colors.cyan}`).opacity(0.3);
  const beamSize = size / 2;
  const angle1 = Math.PI / 4; // 45 degrees
  const angle2 = Math.PI / 2.5; // 72 degrees
  const centerX = x + size / 2;
  const centerY = y + size / 2;

  doc.polygon(
    [centerX, centerY],
    [centerX + Math.cos(angle1) * beamSize, centerY + Math.sin(angle1) * beamSize],
    [centerX + Math.cos(angle2) * beamSize, centerY + Math.sin(angle2) * beamSize]
  );
  doc.fill();

  // Draw tracking points (green dots)
  doc.fillColor("#00FF00").opacity(0.8);
  const points = [
    [centerX + Math.cos(Math.PI / 3) * (size * 0.3), centerY + Math.sin(Math.PI / 3) * (size * 0.3)],
    [centerX + Math.cos(Math.PI / 5) * (size * 0.25), centerY + Math.sin(Math.PI / 5) * (size * 0.25)],
    [centerX + Math.cos(Math.PI / 2.2) * (size * 0.35), centerY + Math.sin(Math.PI / 2.2) * (size * 0.35)],
    [centerX + Math.cos(Math.PI * 0.6) * (size * 0.2), centerY + Math.sin(Math.PI * 0.6) * (size * 0.2)],
  ];
  for (const [px, py] of points) {
    doc.circle(px, py, 4).fill();
  }

  doc.opacity(1);
}

function drawImageBasedCoverPage(doc, config, pageWidth, pageHeight, colors) {
  try {
    // Draw background cover image - fit to landscape page dimensions
    if (config.coverImagePath) {
      // Cover image is 1365×865px (landscape aspect ratio ~1.578)
      // A4 Landscape is 842×595 points
      // Maintain aspect ratio by fitting to width (842pt), height will be ~533pt
      const imageAspectRatio = 1365 / 865; // ~1.578
      const imageHeight = pageWidth / imageAspectRatio;

      // Center image vertically if there's extra space
      const yOffset = (pageHeight - imageHeight) / 2;
      doc.image(config.coverImagePath, 0, yOffset, { width: pageWidth, height: imageHeight });
    }

    // Text field positions mapped from cover image pixel coordinates to PDF points
    // Cover image is 1365×865px. White input boxes are located at:
    // Title: ~x:1005, y:220, w:320, h:35
    // Prepared By: ~x:1005, y:310, w:320, h:35
    // Report Date: ~x:1005, y:400, w:320, h:35
    // Organization: ~x:1005, y:490, w:320, h:35
    // Description: ~x:1005, y:570, w:320, h:100

    // Scale from image pixels (1365×865) to PDF points (842×533 approximately)
    const imageWidthPx = 1365;
    const imageHeightPx = 865;
    const scaledImageWidth = pageWidth;
    const scaledImageHeight = pageWidth / (imageWidthPx / imageHeightPx);

    const scaleX = scaledImageWidth / imageWidthPx;
    const scaleY = scaledImageHeight / imageHeightPx;
    const yImageOffset = (pageHeight - scaledImageHeight) / 2;

    const fields = [
      {
        label: "Report Title",
        value: config.title || "",
        x: Math.round(1005 * scaleX),
        y: Math.round(220 * scaleY + yImageOffset),
        width: Math.round(320 * scaleX),
        height: Math.round(35 * scaleY),
        fontSize: 10,
        maxLines: 2,
      },
      {
        label: "Prepared By",
        value: config.author || config.preparedBy || "",
        x: Math.round(1005 * scaleX),
        y: Math.round(310 * scaleY + yImageOffset),
        width: Math.round(320 * scaleX),
        height: Math.round(35 * scaleY),
        fontSize: 9,
        maxLines: 1,
      },
      {
        label: "Report Date",
        value: config.date || "",
        x: Math.round(1005 * scaleX),
        y: Math.round(400 * scaleY + yImageOffset),
        width: Math.round(320 * scaleX),
        height: Math.round(35 * scaleY),
        fontSize: 9,
        maxLines: 1,
      },
      {
        label: "Organization / Department",
        value: config.organization || "",
        x: Math.round(1005 * scaleX),
        y: Math.round(490 * scaleY + yImageOffset),
        width: Math.round(320 * scaleX),
        height: Math.round(35 * scaleY),
        fontSize: 9,
        maxLines: 1,
      },
      {
        label: "Description (Optional)",
        value: config.description || "",
        x: Math.round(1005 * scaleX),
        y: Math.round(570 * scaleY + yImageOffset),
        width: Math.round(320 * scaleX),
        height: Math.round(100 * scaleY),
        fontSize: 8,
        maxLines: 4,
      },
    ];

    // Render text overlay for each field
    for (const field of fields) {
      if (!field.value) continue;

      doc.font("Helvetica").fontSize(field.fontSize).fillColor("#1a1a1a").opacity(1);

      const textValue = String(field.value);
      const lines_array = textValue.split("\n");

      // Calculate total text height for vertical centering
      let totalHeight = 0;
      const renderedLines = [];

      for (let lineIdx = 0; lineIdx < lines_array.length && renderedLines.length < field.maxLines; lineIdx++) {
        const line = lines_array[lineIdx];
        const lineCharLimit = Math.floor(field.width / (field.fontSize * 0.55));
        const wrappedLines = line.length > lineCharLimit
          ? line.match(new RegExp(`.{1,${lineCharLimit}}(?:\\s|$)`, 'g')) || [line]
          : [line];

        for (const wrappedLine of wrappedLines) {
          if (renderedLines.length >= field.maxLines) break;

          const lineHeight = doc.heightOfString(wrappedLine, { width: field.width - 8 });
          totalHeight += lineHeight;
          renderedLines.push({ text: wrappedLine, height: lineHeight });
        }
      }

      // Add line spacing height
      totalHeight += Math.max(0, renderedLines.length - 1) * 1;

      // Vertically center text within the field, with top padding
      let yOffset = field.y + Math.max(2, (field.height - totalHeight) / 2);

      for (const lineObj of renderedLines) {
        doc.text(lineObj.text, field.x + 4, yOffset, {
          width: field.width - 8,
          align: "left",
          lineGap: 1,
        });

        yOffset += lineObj.height + 1;
      }
    }
  } catch (error) {
    console.warn("Error rendering image-based cover page:", error.message);
  }
}

function drawModuleStrip(doc, y, width, colors) {
  // Draw module feature strip with icons
  const stripHeight = 50;
  const modules = [
    { label: "Radar Track\nAnalysis", icon: "⟳" },
    { label: "GPS\nAnalysis", icon: "⊕" },
    { label: "ADS-B\nAnalysis", icon: "✈" },
    { label: "Utility Tool\nMonitoring", icon: "≡" },
  ];

  // Draw strip background with cyan border
  doc.strokeColor(`#${colors.cyan}`).lineWidth(2).opacity(0.5);
  doc.rect(60, y, width - 120, stripHeight).stroke();
  doc.opacity(1);

  const moduleWidth = (width - 120) / modules.length;
  let currentX = 60;

  for (let i = 0; i < modules.length; i++) {
    const module = modules[i];

    // Draw icon
    doc.font("Helvetica-Bold").fontSize(16).fillColor(`#${colors.cyan}`);
    doc.text(module.icon, currentX + 10, y + 8, { width: 30 });

    // Draw label
    doc.font("Helvetica").fontSize(8).fillColor("#FFFFFF");
    doc.text(module.label, currentX + 45, y + 12, { width: moduleWidth - 55, align: "left" });

    // Draw vertical separator (except for last module)
    if (i < modules.length - 1) {
      doc.strokeColor(`#${colors.cyan}`).lineWidth(1).opacity(0.5);
      doc.moveTo(currentX + moduleWidth, y).lineTo(currentX + moduleWidth, y + stripHeight).stroke();
    }

    currentX += moduleWidth;
  }
}

function drawCombinedCoverAndToc(doc, config, sections, pageWidth, pageHeight, colors) {
  // Combines cover image and table of contents on a single A4 portrait page
  // Upper 60%: Cover design
  // Lower 40%: Table of Contents

  const coverHeightPercent = 0.60;
  const tocHeightPercent = 0.40;
  const coverHeight = pageHeight * coverHeightPercent;
  const tocHeight = pageHeight * tocHeightPercent;
  const tocStartY = coverHeight;

  try {
    // ===== UPPER SECTION: COVER =====
    if (config.coverImagePath) {
      // Scale cover image to fit upper section
      // Cover image is 1365×865px
      const imageAspectRatio = 1365 / 865;

      // Calculate scaled dimensions to fit cover section
      let scaledWidth = pageWidth;
      let scaledHeight = pageWidth / imageAspectRatio;

      // If image is too tall for cover section, scale by height instead
      if (scaledHeight > coverHeight) {
        scaledHeight = coverHeight;
        scaledWidth = scaledHeight * imageAspectRatio;
      }

      // Center image horizontally in cover section
      const xOffset = (pageWidth - scaledWidth) / 2;
      doc.image(config.coverImagePath, xOffset, 0, { width: scaledWidth, height: scaledHeight });

      // Calculate text field scaling factors
      const imageWidthPx = 1365;
      const imageHeightPx = 865;
      const scaleX = scaledWidth / imageWidthPx;
      const scaleY = scaledHeight / imageHeightPx;

      // Render text fields on cover
      const fields = [
        {
          value: config.title || "",
          x: Math.round(1005 * scaleX + xOffset),
          y: Math.round(220 * scaleY),
          width: Math.round(320 * scaleX),
          height: Math.round(35 * scaleY),
          fontSize: 9,
          maxLines: 2,
        },
        {
          value: config.author || config.preparedBy || "",
          x: Math.round(1005 * scaleX + xOffset),
          y: Math.round(310 * scaleY),
          width: Math.round(320 * scaleX),
          height: Math.round(35 * scaleY),
          fontSize: 8,
          maxLines: 1,
        },
        {
          value: config.date || "",
          x: Math.round(1005 * scaleX + xOffset),
          y: Math.round(400 * scaleY),
          width: Math.round(320 * scaleX),
          height: Math.round(35 * scaleY),
          fontSize: 8,
          maxLines: 1,
        },
        {
          value: config.organization || "",
          x: Math.round(1005 * scaleX + xOffset),
          y: Math.round(490 * scaleY),
          width: Math.round(320 * scaleX),
          height: Math.round(35 * scaleY),
          fontSize: 8,
          maxLines: 1,
        },
        {
          value: config.description || "",
          x: Math.round(1005 * scaleX + xOffset),
          y: Math.round(570 * scaleY),
          width: Math.round(320 * scaleX),
          height: Math.round(100 * scaleY),
          fontSize: 7,
          maxLines: 3,
        },
      ];

      // Render text overlays with proper vertical centering
      for (const field of fields) {
        if (!field.value) continue;

        doc.font("Helvetica").fontSize(field.fontSize).fillColor("#1a1a1a").opacity(1);

        const textValue = String(field.value);
        const lines_array = textValue.split("\n");

        // Calculate total text height for vertical centering
        let totalHeight = 0;
        const renderedLines = [];

        for (let lineIdx = 0; lineIdx < lines_array.length && renderedLines.length < field.maxLines; lineIdx++) {
          const line = lines_array[lineIdx];
          const lineCharLimit = Math.floor(field.width / (field.fontSize * 0.55));
          const wrappedLines = line.length > lineCharLimit
            ? line.match(new RegExp(`.{1,${lineCharLimit}}(?:\\s|$)`, 'g')) || [line]
            : [line];

          for (const wrappedLine of wrappedLines) {
            if (renderedLines.length >= field.maxLines) break;

            const lineHeight = doc.heightOfString(wrappedLine, { width: field.width - 6 });
            totalHeight += lineHeight;
            renderedLines.push({ text: wrappedLine, height: lineHeight });
          }
        }

        // Add line spacing height
        totalHeight += Math.max(0, renderedLines.length - 1) * 1;

        // Vertically center text within the field
        let yOffset = field.y + Math.max(2, (field.height - totalHeight) / 2);

        for (const lineObj of renderedLines) {
          doc.text(lineObj.text, field.x + 3, yOffset, {
            width: field.width - 6,
            align: "left",
            lineGap: 1,
          });

          yOffset += lineObj.height + 1;
        }
      }
    }

    // ===== LOWER SECTION: TABLE OF CONTENTS =====
    if (sections && sections.length > 0) {
      const tocLeftMargin = 54;
      const tocWidth = pageWidth - 108;
      const tocTopMargin = tocStartY + 12;

      // TOC heading
      doc.font("Helvetica-Bold").fontSize(13).fillColor(`#${colors.navy}`);
      doc.text("TABLE OF CONTENTS", tocLeftMargin, tocTopMargin, { width: tocWidth });

      // Underline
      doc.strokeColor(`#${colors.cyan}`).lineWidth(1.5);
      doc.moveTo(tocLeftMargin, tocTopMargin + 18).lineTo(tocLeftMargin + tocWidth, tocTopMargin + 18).stroke();

      let y = tocTopMargin + 28;
      const tocBottomMargin = pageHeight - 20;
      const lineHeight = 14;

      for (const section of sections) {
        if (!section.title) continue;
        if (y > tocBottomMargin - lineHeight) break; // No more space

        const pageNum = section.pageNumber || "—";
        const pageStr = String(pageNum);

        // Calculate available space for dots
        doc.font("Helvetica").fontSize(8);
        const titleWidth = doc.widthOfString(section.title.substring(0, 40));
        const pageWidth2 = doc.widthOfString(pageStr);
        const dotsWidth = tocWidth - titleWidth - pageWidth2 - 10;
        const dotCount = Math.max(2, Math.floor(dotsWidth / 2));

        // Draw title
        doc.fillColor(`#${colors.navy}`);
        doc.text(section.title.substring(0, 50), tocLeftMargin, y, { width: tocWidth - pageWidth2 - 20 });

        // Draw dots
        doc.fillColor(`#${colors.muted}`);
        const dots = ".".repeat(dotCount);
        doc.text(dots, tocLeftMargin + titleWidth + 5, y, { width: dotsWidth - 5 });

        // Draw page number
        doc.fillColor(`#${colors.navy}`);
        doc.text(pageStr, tocLeftMargin + tocWidth - 20, y, { width: 20, align: "right" });

        y += lineHeight;
      }
    }
  } catch (error) {
    console.warn("Error rendering combined cover and TOC:", error.message);
  }
}

function renderTableOfContents(doc, sections, pageWidth, colors) {
  // Renders a professional Table of Contents with dotted leaders
  const y0 = 88;
  const pageHeight = 792;
  const bottom = pageHeight - 54;
  const width = pageWidth - 108;
  const leftMargin = 54;

  // TOC heading
  doc.font("Helvetica-Bold").fontSize(18).fillColor(`#${colors.navy}`);
  const tocHeading = "TABLE OF CONTENTS";
  doc.text(tocHeading, leftMargin, y0, { width });

  // Underline
  doc.strokeColor(`#${colors.cyan}`).lineWidth(2);
  doc.moveTo(leftMargin, y0 + 28).lineTo(leftMargin + width, y0 + 28).stroke();

  let y = y0 + 48;
  const lineHeight = 20;
  const dotSpacing = 2;
  const pageNumberWidth = 30;

  for (const section of sections) {
    if (!section.title) continue;

    const pageNum = section.pageNumber || "—";
    const pageStr = String(pageNum);

    // Get width for section title
    doc.font("Helvetica").fontSize(10);
    const titleWidth = doc.widthOfString(section.title.substring(0, 50));
    const pageWidth2 = doc.widthOfString(pageStr);
    const availableWidth = width - titleWidth - pageWidth2 - (dotSpacing * 3);

    // Draw title
    doc.fillColor(`#${colors.navy}`);
    doc.text(section.title, leftMargin, y, { width: width - pageNumberWidth - 20 });

    // Draw dotted leaders
    const dotCount = Math.max(3, Math.floor(availableWidth / dotSpacing));
    const dots = ".".repeat(dotCount);

    doc.fillColor(`#${colors.muted}`);
    doc.fontSize(9);
    doc.text(dots, leftMargin + titleWidth + 5, y, { width: availableWidth });

    // Draw page number (right-aligned)
    doc.fillColor(`#${colors.navy}`);
    doc.fontSize(10);
    doc.text(pageStr, leftMargin + width - pageNumberWidth, y, { width: pageNumberWidth, align: "right" });

    y += lineHeight;

    // Check if we need a new page
    if (y > bottom) {
      doc.addPage();
      y = 54;
    }
  }
}

function drawMetadataBox(doc, x, y, width, height, metadata, colors) {
  // Draw metadata box with cyan border
  doc.strokeColor(`#${colors.cyan}`).lineWidth(2);
  doc.rect(x, y, width, height).stroke();

  const padding = 12;
  const lineHeight = 18;
  let currentY = y + padding;
  const iconSize = 10;
  const labelWidth = width * 0.4;
  const valueWidth = width * 0.5;

  for (const [label, value] of metadata) {
    if (currentY + lineHeight > y + height) break;

    // Draw icon placeholder
    doc.fillColor(`#${colors.cyan}`).opacity(0.6);
    doc.rect(x + padding, currentY + 2, iconSize, iconSize).fill();

    // Draw label
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#FFFFFF").opacity(1);
    doc.text(label, x + padding + iconSize + 8, currentY, { width: labelWidth - iconSize - 8 });

    // Draw colon
    doc.text(":", x + padding + labelWidth - 10, currentY);

    // Draw value
    doc.font("Helvetica").fontSize(9).fillColor("#B8C9D9");
    doc.text(String(value || "Not Available"), x + padding + labelWidth + 5, currentY, {
      width: valueWidth - 10,
    });

    currentY += lineHeight;
  }
}

async function renderPdf(outputPath, config, sections, colors, operations = []) {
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
      let pageWidth = 0;
      let pageHeight = 0;
      const newPage = () => {
        doc.addPage();
        page += 1;
        pageWidth = doc.page.width;
        pageHeight = doc.page.height;
        width = pageWidth - 108;
        bottom = pageHeight - 54;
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
        // Render combined cover + TOC on first page
        if (config.coverImagePath && config.includeToc && sections.length) {
          // Build TOC entries with estimated page numbers
          // Page 1 is cover+TOC, so content starts on page 2
          const tocEntries = [];
          let estimatedPage = 2;

          for (const section of sections) {
            // If we have actual page reference from previous render, use it
            if (references.has(section)) {
              estimatedPage = references.get(section);
            }

            tocEntries.push({
              title: section.title,
              pageNumber: estimatedPage,
            });

            // Estimate next section's page based on plots
            // Each plot typically takes 1-2 pages depending on size
            const plotCount = section.plots ? section.plots.length : 0;
            const tableCount = section.tables ? section.tables.length : 0;
            estimatedPage += Math.max(1, Math.ceil((plotCount * 2 + tableCount * 1.5) / 3));
          }

          drawCombinedCoverAndToc(doc, config, tocEntries, pageWidth, pageHeight, colors);
        } else if (config.coverImagePath) {
          // Image-based cover only (without TOC)
          drawImageBasedCoverPage(doc, config, pageWidth, pageHeight, colors);
        } else {

          // 2. Draw diagonal cyan accents
          doc.fillColor(`#${colors.cyan}`).opacity(0.15);
          // Top-left diagonal
          doc.polygon([0, 0], [150, 0], [0, 200]).fill();
          // Top-right diagonal
          doc.polygon([pageWidth, 0], [pageWidth - 150, 0], [pageWidth, 200]).fill();
          // Bottom-left diagonal
          doc.polygon([0, pageHeight], [150, pageHeight], [0, pageHeight - 200]).fill();
          // Bottom-right diagonal
          doc.polygon([pageWidth, pageHeight], [pageWidth - 150, pageHeight], [pageWidth, pageHeight - 200]).fill();

          // 3. Draw top organization branding section
          doc.opacity(1);
          const logoSize = 50;
          const logoY = 30;

          // BEL logo (left side)
          if (config.includeLogo && config.includeBelLogo && config.belLogoPath) {
            try {
              doc.image(config.belLogoPath, 50, logoY, { fit: [80, logoSize], align: "left", valign: "center" });
            } catch (e) {
              console.warn("BEL logo not available");
            }
          }

          // BEL text branding
          doc.font("Helvetica-Bold").fontSize(10).fillColor("#FFFFFF");
          doc.text("BHARAT ELECTRONICS LIMITED", 145, logoY + 5, { width: 300 });
          doc.font("Helvetica").fontSize(8).fillColor("#B8C9D9");
          doc.text("A Govt. of India Enterprise, Ministry of Defence", 145, logoY + 18, { width: 300 });

          // DRDO logo (right side)
          if (config.includeLogo && config.includeDrdoLogo && config.drdoLogoPath) {
            try {
              doc.image(config.drdoLogoPath, pageWidth - 230, logoY, { fit: [80, logoSize], align: "right", valign: "center" });
            } catch (e) {
              console.warn("DRDO logo not available");
            }
          }

          // DRDO text branding
          doc.font("Helvetica-Bold").fontSize(10).fillColor("#FFFFFF");
          doc.text("DRDO", pageWidth - 220, logoY + 5, { width: 150, align: "right" });
          doc.font("Helvetica").fontSize(8).fillColor("#B8C9D9");
          doc.text("Defence Research &\nDevelopment Organisation", pageWidth - 220, logoY + 15, {
            width: 150,
            align: "right",
          });

          // 4. Main title section (left side)
          const leftSectionX = 50;
          const leftSectionY = 130;
          const leftSectionWidth = 400;

          // "ENGINEERING REPORT" header with cyan color and letter spacing
          doc.font("Helvetica-Bold").fontSize(11).fillColor(`#${colors.cyan}`);
          const headerText = "ENGINEERING REPORT";
          doc.text(headerText, leftSectionX, leftSectionY, {
            width: leftSectionWidth,
            tracking: 3,
          });

          // Main title - USE USER VALUE WITHOUT FALLBACK
          doc.font("Helvetica-Bold").fontSize(36).fillColor("#FFFFFF");
          const mainTitle = config.title || "Engineering Analysis Report";
          const mainTitleHeight = doc.heightOfString(mainTitle, {
            width: leftSectionWidth,
          });
          const titleY = leftSectionY + 25;
          doc.text(mainTitle, leftSectionX, titleY, {
            width: leftSectionWidth,
          });

          // Subtitle - positioned AFTER title height + spacing to prevent overlap
          doc.font("Helvetica").fontSize(14).fillColor("#B8C9D9");
          const subtitle = config.description || "Radar Monitoring and Data Analysis";
          const subtitleY = titleY + mainTitleHeight + 10; // 10pt spacing after title
          const subtitleHeight = doc.heightOfString(subtitle, {
            width: leftSectionWidth,
          });
          doc.text(subtitle, leftSectionX, subtitleY, {
            width: leftSectionWidth,
          });

          // Author and Organization information - positioned after subtitle + spacing
          doc.font("Helvetica").fontSize(10).fillColor("#9AAAC9");
          const authorOrgText = [config.author, config.organization].filter(Boolean).join(" · ");
          const authorY = subtitleY + subtitleHeight + 8; // 8pt spacing after subtitle
          if (authorOrgText) {
            doc.text(authorOrgText, leftSectionX, authorY, {
              width: leftSectionWidth,
            });
          }

          // 5. Module feature strip
          const stripY = leftSectionY + 130;
          drawModuleStrip(doc, stripY, pageWidth - 100, colors);

          // 6. Report metadata box
          const metadataY = stripY + 70;
          const metadataHeight = 180;

          // Extract module list from operations
          const moduleList = Array.isArray(operations)
            ? [...new Set(operations.map((op) => op.module || "").filter(Boolean))]
                .map((m) => m.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase()))
                .join(", ")
            : config.modules || "Not Available";

          // Extract metadata from config and operations
          const metadata = [
            ["Report Date", config.date || new Date().toISOString().slice(0, 10)],
            ["Report ID", `EAR-UT-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-001`],
            ["Source Module", moduleList],
            ["Session ID", Array.isArray(operations) && operations[0]?.sessionId ? operations[0].sessionId : "Not Available"],
            ["Operating Mode", Array.isArray(operations) && operations[0]?.mode ? operations[0].mode : config.mode || "Not Available"],
            ["Start Time", Array.isArray(operations) && operations[0]?.data?.startTime ? operations[0].data.startTime : config.startTime || "Not Available"],
            ["End Time", Array.isArray(operations) && operations[0]?.data?.stopTime ? operations[0].data.stopTime : config.endTime || "Not Available"],
            ["Total Duration", config.duration || "Not Available"],
          ];

          drawMetadataBox(doc, leftSectionX, metadataY, leftSectionWidth, metadataHeight, metadata, colors);

          // 7. Radar illustration (right side)
          const radarX = pageWidth / 2 + 50;
          const radarY = 150;
          const radarSize = 300;

          // Draw subtle background for radar area
          doc.fillColor("#00000000").opacity(0.1);
          doc.rect(radarX - 20, radarY - 20, radarSize + 40, radarSize + 40).fill();

          // Draw radar illustration
          drawRadarIllustration(doc, radarX, radarY, radarSize, colors);
        }

        y = pageHeight - 54;
      }
      // Skip rendering separate TOC if it was already included in combined cover+TOC
      if (config.includeToc && sections.length && !(config.coverImagePath && includeCover(config))) {
        newPage();
        // Build TOC entries with actual page numbers
        const tocEntries = [];
        for (const section of sections) {
          const pageNum = references.has(section) ? references.get(section) : page;
          tocEntries.push({
            title: section.title,
            pageNumber: pageNum,
          });
        }
        // Render professional TOC
        renderTableOfContents(doc, tocEntries, pageWidth, colors);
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
        ensure(height + 20); // Ensure space for heading + underline + spacing
        references.set(section, page);
        text(wrapped.join("\n"), 54, y, width, "Helvetica-Bold", 16, colors.navy);
        y += titleHeight;
        // Add divider line
        doc.strokeColor(`#${colors.cyan}`).lineWidth(1).moveTo(54, y).lineTo(54 + width, y).stroke();
        y += 12; // Spacing after divider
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
      const dataTable = (table) => {
        if (!table.isDataTable || !table.columns || !table.rows) {
          return;
        }

        const columns = table.columns;
        const rows = table.rows;
        const columnCount = columns.length + 1; // +1 for Sr. No.

        if (columnCount === 1 || rows.length === 0) return;

        // Ensure minimum spacing before table
        ensure(12);

        // Add Sr. No. to column list
        const allColumns = [
          { key: "srNo", label: "Sr. No." },
          ...columns
        ];

        // Calculate base column widths based on content (for reference)
        const baseColWidths = allColumns.map((col, idx) => {
          if (idx === 0) return 30; // Sr. No. column
          const headerWidth = doc.font("Helvetica-Bold").fontSize(7).widthOfString(col.label || col.key || "");
          let maxContentWidth = headerWidth;
          for (const row of rows.slice(0, 100)) {
            const cellValue = row[col.key] || "—";
            const cellWidth = doc.font("Helvetica").fontSize(6.5).widthOfString(String(cellValue).slice(0, 50));
            maxContentWidth = Math.max(maxContentWidth, cellWidth);
          }
          return Math.max(headerWidth, maxContentWidth) + 6;
        });

        // Scale columns to use 100% of available width
        const totalBaseWidth = baseColWidths.reduce((a, b) => a + b, 0);
        const finalColWidths = baseColWidths.map((w) => (w / totalBaseWidth) * width);

        // Define column groups for grouped headers
        const columnGroups = table.columnGroups || [];

        // Render title
        doc.font("Helvetica-Bold").fontSize(11).fillColor(`#${colors.navy}`);
        doc.text(`${table.title}`, 54, y, { width });
        y += 16;

        // Render grouped header if available
        if (columnGroups.length > 0) {
          const groupHeaderHeight = 18;
          ensure(groupHeaderHeight);
          let x = 54;
          let colIdx = 0;
          for (const group of columnGroups) {
            const groupWidth = finalColWidths.slice(colIdx, colIdx + group.columns).reduce((a, b) => a + b, 0);
            doc.rect(x, y, groupWidth, groupHeaderHeight).fill(`#${colors.navy}`);
            text(
              group.label,
              x + 2,
              y + 2,
              groupWidth - 4,
              "Helvetica-Bold",
              7,
              colors.white,
            );
            x += groupWidth;
            colIdx += group.columns;
          }
          y += groupHeaderHeight;
        }

        // Render column headers
        const headerHeight = columnGroups.length > 0 ? 20 : 24;
        ensure(headerHeight);
        let x = 54;
        for (let i = 0; i < allColumns.length; i += 1) {
          const bgColor = i === 0 ? "1a3a5c" : colors.navy;
          doc.rect(x, y, finalColWidths[i], headerHeight).fill(`#${bgColor}`);
          text(
            String(allColumns[i].label || allColumns[i].key).slice(0, 25),
            x + 2,
            y + 2,
            finalColWidths[i] - 4,
            "Helvetica-Bold",
            6.5,
            colors.white,
          );
          x += finalColWidths[i];
        }
        y += headerHeight;

        // Render rows
        const rowsPerPage = 14;
        for (let rowIdx = 0; rowIdx < rows.length; rowIdx += rowsPerPage) {
          const rowBatch = rows.slice(rowIdx, Math.min(rowIdx + rowsPerPage, rows.length));
          for (let batchIdx = 0; batchIdx < rowBatch.length; batchIdx += 1) {
            const row = rowBatch[batchIdx];
            const rowHeight = 16;
            ensure(rowHeight);
            x = 54;
            const bgColor = batchIdx % 2 === 0 ? colors.soft : colors.white;

            // Sr. No. column
            doc.rect(x, y, finalColWidths[0], rowHeight).fill(`#${bgColor}`);
            doc.strokeColor(`#${colors.line}`).lineWidth(0.5);
            doc.rect(x, y, finalColWidths[0], rowHeight).stroke();
            text(
              String(rowIdx + batchIdx + 1),
              x + 2,
              y + 1,
              finalColWidths[0] - 4,
              "Helvetica",
              6.5,
              colors.ink,
            );
            x += finalColWidths[0];

            // Data columns
            for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
              const cellValue = row[columns[colIdx].key] || "—";
              const displayValue = String(cellValue).slice(0, 40);
              doc.rect(x, y, finalColWidths[colIdx + 1], rowHeight).fill(`#${bgColor}`);
              doc.strokeColor(`#${colors.line}`).lineWidth(0.5);
              doc.rect(x, y, finalColWidths[colIdx + 1], rowHeight).stroke();
              text(
                displayValue,
                x + 2,
                y + 1,
                finalColWidths[colIdx + 1] - 4,
                "Helvetica",
                6.5,
                colors.ink,
              );
              x += finalColWidths[colIdx + 1];
            }
            y += rowHeight;
          }

          // Handle continuation
          if (rowIdx + rowsPerPage < rows.length) {
            y += 8;
            newPage();

            // Render title on continuation
            doc.font("Helvetica").fontSize(9).fillColor(`#${colors.navy}`);
            doc.text(`${table.title} (Continued)`, 54, y - 2, { width });
            y += 14;

            // Render grouped header again if needed
            if (columnGroups.length > 0) {
              ensure(18);
              let x = 54;
              let colIdx = 0;
              for (const group of columnGroups) {
                const groupWidth = finalColWidths.slice(colIdx, colIdx + group.columns).reduce((a, b) => a + b, 0);
                doc.rect(x, y, groupWidth, 18).fill(`#${colors.navy}`);
                text(group.label, x + 2, y + 2, groupWidth - 4, "Helvetica-Bold", 7, colors.white);
                x += groupWidth;
                colIdx += group.columns;
              }
              y += 18;
            }

            // Re-render headers on continuation
            ensure(headerHeight);
            x = 54;
            for (let i = 0; i < allColumns.length; i += 1) {
              const bgColor = i === 0 ? "1a3a5c" : colors.navy;
              doc.rect(x, y, finalColWidths[i], headerHeight).fill(`#${bgColor}`);
              text(String(allColumns[i].label || allColumns[i].key).slice(0, 25), x + 2, y + 2, finalColWidths[i] - 4, "Helvetica-Bold", 6.5, colors.white);
              x += finalColWidths[i];
            }
            y += headerHeight;
          }
        }

        // Add summary footer if present
        if (table.summary) {
          y += 4;
          const summaryHeight = 20;
          ensure(summaryHeight);
          doc.rect(54, y, width, summaryHeight).fill(`#f0f7ff`);
          doc.strokeColor(`#${colors.navy}`).lineWidth(1);
          doc.rect(54, y, width, summaryHeight).stroke();

          doc.font("Helvetica-Bold").fontSize(8).fillColor(`#${colors.navy}`);
          let summaryX = 60;
          for (const [label, value] of Object.entries(table.summary)) {
            const text_content = `${label}: ${value}`;
            doc.text(text_content, summaryX, y + 3, { width: 150, lineBreak: false });
            summaryX += 160;
          }
          y += summaryHeight + 4;
        }

        y += 12; // Add spacing after table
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
        // Use full available width for plots (already within proper margins)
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
        // Center plot with professional spacing
        const plotX = 54 + (width - image.w) / 2;
        doc.image(plot.image.buffer, plotX, top,
          { width: image.w, height: image.h });
        top += image.h + 4;
        text(meta, 54, top, width, "Helvetica", 8, colors.muted);
        y += height + 8;
      };
      for (const section of sections) {
        heading(section);
        for (const value of section.paragraphs || []) paragraph(value);

        // Render KPI table if present (Executive Summary)
        if (section.kpiTable && Array.isArray(section.kpiTable)) {
          y += 8;
          for (const [label, value] of section.kpiTable) {
            tableRow(label, value);
          }
          y += 6;
        }

        for (const table of section.tables || []) {
          if (table.isDataTable) {
            dataTable(table);
          } else {
            paragraph(table.title);
            for (const [label, value] of table.rows) tableRow(label, value);
            y += 6;
          }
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
  const dataTable = (table) => {
    if (!table.isDataTable || !table.columns || !table.rows) {
      return;
    }

    const columns = table.columns;
    const rows = table.rows;
    const columnCount = columns.length;
    const rowsPerSlide = 8;

    if (columnCount === 0 || rows.length === 0) return;

    // For PPT, limit columns per table
    const maxColumnsPerSlide = 5;
    const columnGroups = [];
    if (columnCount <= maxColumnsPerSlide) {
      columnGroups.push({ columns, rows });
    } else {
      for (let i = 0; i < columns.length; i += maxColumnsPerSlide) {
        columnGroups.push({
          columns: columns.slice(i, i + maxColumnsPerSlide),
          rows,
        });
      }
    }

    for (const group of columnGroups) {
      const cols = group.columns;
      const colWidth = 11.9 / cols.length;
      const headerHeight = 0.3;
      const rowHeight = 0.25;

      for (let rowIdx = 0; rowIdx < rows.length; rowIdx += rowsPerSlide) {
        ensure(headerHeight + (Math.min(rowsPerSlide, rows.length - rowIdx)) * rowHeight + 0.3);

        // Add header
        for (let colIdx = 0; colIdx < cols.length; colIdx += 1) {
          const x = 0.7 + colIdx * colWidth;
          slide.addShape(pptx.ShapeType.rect, {
            x,
            y,
            w: colWidth,
            h: headerHeight,
            fill: { color: colors.navy },
            line: { color: colors.line, width: 1 },
          });
          addText(
            slide,
            String(cols[colIdx].label || cols[colIdx].key).slice(0, 30),
            x + 0.05,
            y + 0.03,
            colWidth - 0.1,
            headerHeight - 0.06,
            8,
            colors.white,
            { bold: true },
          );
        }
        y += headerHeight;

        // Add rows
        const rowBatch = rows.slice(rowIdx, Math.min(rowIdx + rowsPerSlide, rows.length));
        for (let batchIdx = 0; batchIdx < rowBatch.length; batchIdx += 1) {
          const row = rowBatch[batchIdx];
          for (let colIdx = 0; colIdx < cols.length; colIdx += 1) {
            const x = 0.7 + colIdx * colWidth;
            const bgColor = batchIdx % 2 === 0 ? colors.soft : colors.white;
            slide.addShape(pptx.ShapeType.rect, {
              x,
              y,
              w: colWidth,
              h: rowHeight,
              fill: { color: bgColor },
              line: { color: colors.line, width: 1 },
            });
            const cellValue = row[cols[colIdx].key] || "N/A";
            addText(
              slide,
              String(cellValue).slice(0, 40),
              x + 0.05,
              y + 0.03,
              colWidth - 0.1,
              rowHeight - 0.06,
              7,
              colors.ink,
            );
          }
          y += rowHeight;
        }
        y += 0.08;

        if (rowIdx + rowsPerSlide < rows.length) {
          newSlide();
        }
      }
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
      if (table.isDataTable) {
        dataTable(table);
      } else {
        paragraph(table.title);
        for (const [label, value] of table.rows) tableRow(label, value);
        y += 0.08;
      }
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
