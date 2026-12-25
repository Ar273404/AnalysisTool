function decodeRrmMsgHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    throw new Error("RRM MsgHeader requires at least 16 bytes.");
  }
  return {
    uMsgCount: buffer.readUInt16BE(0),
    uSrcId: buffer.readUInt8(2),
    uDestId: buffer.readUInt8(3),
    uHour: buffer.readUInt8(4),
    uMin: buffer.readUInt8(5),
    uMsgLen: buffer.readUInt16BE(6),
    uMilliSecond: buffer.readUInt16BE(8),
    uSecond: buffer.readUInt8(10),
    uReserved: buffer.readUInt8(11),
    uCmdReqId: buffer.readUInt16BE(12),
    uMsgUniqueId: buffer.readUInt16BE(14),
  };
}

module.exports = { decodeRrmMsgHeader };
