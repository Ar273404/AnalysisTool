class SMsgHeader {
  constructor(hours, minutes, destination, messageId, source) {
    this.hours = hours;
    this.minutes = minutes;
    this.destination = destination;
    this.messageId = messageId;
    this.source = source;
  }

  static decode(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
      return new SMsgHeader(null, null, null, null, null);
    }

    const hours = buffer.readUInt8(0);
    const minutes = buffer.readUInt8(1);
    const destination = buffer.readUInt8(2);
    const messageId = buffer.readUInt16LE(4);
    const source = buffer.readUInt8(6);

    return new SMsgHeader(hours, minutes, destination, messageId, source);
  }

  static fromObject(obj) {
    return new SMsgHeader(
      obj.hours || 0,
      obj.minutes || 0,
      obj.destination || 0,
      obj.messageId || 0,
      obj.source || 0,
    );
  }

  toObject() {
    return {
      hours: this.hours,
      minutes: this.minutes,
      destination: this.destination,
      messageId: this.messageId,
      source: this.source,
    };
  }
}

module.exports = SMsgHeader;
