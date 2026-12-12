const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");
const { parsePacket } = require("./multicast/packetParser");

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
    [".bin", ".pdf", ".json", ".csv", ".txt"].some((extension) =>
      fs.existsSync(path.join(outputDirectory, `${candidate}${extension}`)),
    )
  ) {
    candidate = `${baseName}_${String(suffix).padStart(3, "0")}`;
    suffix += 1;
  }
  return candidate;
}

function csvValue(value) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

class StreamStorage extends EventEmitter {
  constructor(streamId, config, format, outputDirectory) {
    super();
    fs.mkdirSync(outputDirectory, { recursive: true });
    this.outputDirectory = outputDirectory;
    this.streamId = streamId;
    this.config = config;
    this.format = format === "pdf" ? "pdf" : "bin";
    const now = timestampParts();
    this.startTime = now.iso;
    this.lastPacketTime = null;
    this.packetCount = 0;
    this.totalBytes = 0;
    this.averagePacketSize = 0;
    this.baseName = uniqueBaseName(
      `${config.name.replace(/[^A-Za-z0-9_]+/g, "_")}_${now.date}_${now.time}`,
      outputDirectory,
    );
    this.files = {
      bin: `${this.baseName}.bin`,
      csv: `${this.baseName}.csv`,
      json: `${this.baseName}.json`,
      txt: `${this.baseName}.txt`,
      binMeta: `${this.baseName}.bin.meta.json`,
      pdf: this.format === "pdf" ? `${this.baseName}.pdf` : null,
    };
    this.binPath = path.join(outputDirectory, this.files.bin);
    this.csvPath = path.join(outputDirectory, this.files.csv);
    this.jsonPath = path.join(outputDirectory, this.files.json);
    this.txtPath = path.join(outputDirectory, this.files.txt);
    this.binMetaPath = path.join(outputDirectory, this.files.binMeta);
    this.binOffset = 0;
    this.pdfPath = this.files.pdf
      ? path.join(outputDirectory, this.files.pdf)
      : null;
    this.stream = fs.createWriteStream(this.binPath);
    this.csvStream = fs.createWriteStream(this.csvPath);
    this.jsonStream = fs.createWriteStream(this.jsonPath);
    this.txtStream = fs.createWriteStream(this.txtPath);
    this.binMetaStream = fs.createWriteStream(this.binMetaPath);
    this.writeError = null;
    [
      this.stream,
      this.csvStream,
      this.jsonStream,
      this.txtStream,
      this.binMetaStream,
    ].forEach((stream) =>
      stream.on("error", (error) => this.reportWriteError(error)),
    );
    this.csvStream.write(
      "timestampUtc,channel,sourceSystem,destinationSystem,sourceIp,sourcePort,destinationMulticastIp,destinationPort,sequenceNumber,packetSizeBytes,status,decodedMessage,rawHex\n",
    );
    this.jsonStream.write(
      `${JSON.stringify({
        metadata: {
          stream: streamId,
          channel: config.name,
          sourceSystem: config.source,
          destinationSystem: config.destination,
          multicastAddress: config.multicastAddress || null,
          port: config.port || null,
          interfaceAddress: config.interfaceAddress || null,
          startTime: this.startTime,
          packetFormat: "unknown; raw bytes preserved",
        },
      }).slice(0, -1)},"records":[`,
    );
    this.binMetaStream.write(
      `${JSON.stringify({
        description:
          "Packet boundaries for the sibling .bin file: each packet occupies bytes [offset, offset+length).",
        stream: streamId,
        channel: config.name,
        mode: config.mode,
        multicastAddress: config.multicastAddress || null,
        port: config.port || null,
        startTime: this.startTime,
      }).slice(0, -1)},"packets":[`,
    );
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

  write(packet, receivedAt = new Date(), transport = {}) {
    if (this.writeError) throw this.writeError;
    if (!Buffer.isBuffer(packet))
      throw new TypeError("Received packet payload must be a Buffer.");
    const timestamp = receivedAt.toISOString();
    const rawHex = packet.toString("hex");
    const remoteInfo = transport.remoteInfo || {};
    const parsed = parsePacket(packet, this.config.mode);
    const record = {
      timestamp,
      channel: this.config.name,
      mode: this.config.mode,
      sourceSystem: this.config.source,
      destinationSystem: this.config.destination,
      sourceIp: remoteInfo.address || null,
      sourcePort: remoteInfo.port || null,
      destinationMulticastIp: this.config.multicastAddress || null,
      destinationPort: this.config.port || null,
      sequenceNumber: parsed.sequenceNumber,
      packetSizeBytes: packet.length,
      status: parsed.parserStatus,
      decodedMessage: parsed.decodedMessage,
      rawHex,
    };
    this.stream.write(packet);
    if (this.packetCount) this.binMetaStream.write(",\n");
    this.binMetaStream.write(
      JSON.stringify({
        index: this.packetCount,
        timestamp,
        offset: this.binOffset,
        length: packet.length,
      }),
    );
    this.binOffset += packet.length;
    this.csvStream.write(
      [
        record.timestamp,
        record.channel,
        record.sourceSystem,
        record.destinationSystem,
        record.sourceIp,
        record.sourcePort,
        record.destinationMulticastIp,
        record.destinationPort,
        record.sequenceNumber,
        record.packetSizeBytes,
        record.status,
        record.decodedMessage,
        record.rawHex,
      ]
        .map(csvValue)
        .join(",") + "\n",
    );
    if (this.packetCount) this.jsonStream.write(",\n");
    this.jsonStream.write(JSON.stringify(record));
    const printableHex = rawHex.match(/.{1,2}/g)?.join(" ") || "(empty packet)";
    this.txtStream.write(
      `${timestamp} | ${record.channel} | ${record.sourceIp || "unknown"}:${record.sourcePort || "?"} -> ${record.destinationMulticastIp || "unknown"}:${record.destinationPort || "?"} | ${packet.length} bytes | ${record.status}\n${printableHex}\n\n`,
    );
    if (this.pdf) {
      this.pdf.fontSize(8).text(`${timestamp} | ${packet.length} bytes`);
      this.pdf.fontSize(7).text(rawHex, { width: 500 });
      this.pdf.moveDown(0.5);
    }
    this.packetCount += 1;
    this.totalBytes += packet.length;
    this.averagePacketSize = this.totalBytes / this.packetCount;
    this.lastPacketTime = timestamp;
  }

  async close() {
    const stopTime = new Date().toISOString();
    const finishStream = (stream, ending = "") =>
      new Promise((resolve, reject) => {
        if (this.writeError) {
          reject(this.writeError);
          return;
        }
        stream.once("error", reject);
        stream.end(ending, resolve);
      });
    await Promise.all([
      finishStream(this.stream),
      finishStream(this.csvStream),
      finishStream(
        this.jsonStream,
        `],"packetCount":${this.packetCount},"totalBytes":${this.totalBytes},"averagePacketSize":${this.averagePacketSize},"stopTime":${JSON.stringify(stopTime)}}`,
      ),
      finishStream(this.txtStream),
      finishStream(
        this.binMetaStream,
        `],"packetCount":${this.packetCount},"totalBytes":${this.totalBytes},"stopTime":${JSON.stringify(stopTime)}}`,
      ),
    ]);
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
    return {
      stream: this.streamId,
      source: this.config.source,
      destination: this.config.destination,
      multicastAddress: this.config.multicastAddress || null,
      port: this.config.port || null,
      interfaceAddress: this.config.interfaceAddress || null,
      startTime: this.startTime,
      stopTime,
      packetCount: this.packetCount,
      totalBytes: this.totalBytes,
      averagePacketSize: this.averagePacketSize,
      files: this.files,
    };
  }
}

module.exports = { StreamStorage };
