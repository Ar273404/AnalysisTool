const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");

function timestampParts(date = new Date()) {
  const stamp = date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "");
  return {
    date: stamp.slice(0, 8),
    time: stamp.slice(9, 15),
    iso: date.toISOString(),
  };
}

function uniqueBaseName(baseName, outputDirectory) {
  let candidate = baseName;
  let suffix = 1;
  while (
    fs.existsSync(path.join(outputDirectory, `${candidate}.bin`)) ||
    fs.existsSync(path.join(outputDirectory, `${candidate}.pdf`)) ||
    fs.existsSync(path.join(outputDirectory, `${candidate}.json`))
  ) {
    candidate = `${baseName}_${String(suffix).padStart(3, "0")}`;
    suffix += 1;
  }
  return candidate;
}

class StreamStorage extends EventEmitter {
  constructor(streamId, config, format, outputDirectory) {
    super();
    fs.mkdirSync(outputDirectory, { recursive: true });
    this.outputDirectory = outputDirectory;
    const now = timestampParts();
    this.streamId = streamId;
    this.config = config;
    this.format = format === "pdf" ? "pdf" : "bin";
    this.startTime = now.iso;
    this.lastPacketTime = null;
    this.packetCount = 0;
    this.totalBytes = 0;
    this.baseName = uniqueBaseName(
      `${config.name.replace(/[^A-Za-z0-9_]+/g, "_")}_${now.date}_${now.time}`,
      outputDirectory,
    );
    this.binFile = `${this.baseName}.bin`;
    this.pdfFile = `${this.baseName}.pdf`;
    this.binPath = path.join(outputDirectory, this.binFile);
    this.pdfPath = path.join(outputDirectory, this.pdfFile);
    this.stream =
      this.format === "bin" ? fs.createWriteStream(this.binPath) : null;
    this.writeError = null;
    if (this.stream) {
      this.stream.on("error", (error) => this.reportWriteError(error));
    }
    this.pdf = this.format === "pdf" ? this.createPdf() : null;
  }

  reportWriteError(error) {
    this.writeError = error;
    this.emit("writeError", error);
  }

  createPdf() {
    const PDFDocument = require("pdfkit");
    const pdf = new PDFDocument({ margin: 48 });
    this.pdfOutput = fs.createWriteStream(this.pdfPath);
    pdf.pipe(this.pdfOutput);
    pdf.on("error", (error) => this.reportWriteError(error));
    this.pdfOutput.on("error", (error) => this.reportWriteError(error));
    pdf.fontSize(18).text(`${this.config.name} packet log`);
    pdf
      .moveDown()
      .fontSize(10)
      .text(
        `Source: ${this.config.source}    Destination: ${this.config.destination}`,
      );
    pdf.text(`Start time: ${this.startTime}`);
    pdf.moveDown();
    return pdf;
  }

  write(packet, receivedAt = new Date()) {
    if (this.writeError) throw this.writeError;
    const timestamp = BigInt(receivedAt.getTime());
    const header = Buffer.alloc(12);
    header.writeBigInt64BE(timestamp, 0);
    header.writeUInt32BE(packet.length, 8);
    if (this.stream) this.stream.write(Buffer.concat([header, packet]));
    if (this.pdf) {
      this.pdf
        .fontSize(8)
        .text(`${receivedAt.toISOString()} | ${packet.length} bytes`);
      this.pdf.fontSize(7).text(packet.toString("hex"), { width: 500 });
      this.pdf.moveDown(0.5);
    }
    this.packetCount += 1;
    this.totalBytes += packet.length;
    this.lastPacketTime = receivedAt.toISOString();
  }

  async close() {
    const stopTime = new Date().toISOString();
    await new Promise((resolve, reject) => {
      if (!this.stream) return resolve();
      if (this.writeError) return reject(this.writeError);
      this.stream.once("error", reject);
      this.stream.end(resolve);
    });
    if (this.pdf) {
      this.pdf.fontSize(10).moveDown().text(`Packets: ${this.packetCount}`);
      this.pdf.text(`Total bytes: ${this.totalBytes}`);
      const completed = new Promise((resolve, reject) => {
        if (this.writeError) {
          reject(this.writeError);
          return;
        }
        this.pdfOutput.once("finish", resolve);
        this.pdfOutput.once("error", reject);
      });
      this.pdf.end();
      await completed;
    }
    const metadata = {
      stream: this.streamId,
      source: this.config.source,
      destination: this.config.destination,
      multicastAddress: this.config.multicastAddress || null,
      port: this.config.port || null,
      startTime: this.startTime,
      stopTime,
      packetCount: this.packetCount,
      totalBytes: this.totalBytes,
      binFile: this.format === "bin" ? this.binFile : null,
      pdfFile: this.format === "pdf" ? this.pdfFile : null,
    };
    const metadataFile = `${this.baseName}.json`;
    await fs.promises.writeFile(
      path.join(this.outputDirectory, metadataFile),
      JSON.stringify(metadata, null, 2),
      "utf8",
    );
    return metadata;
  }
}

module.exports = { StreamStorage };
