const dgram = require("dgram");
const { EventEmitter } = require("events");

class MulticastReceiver extends EventEmitter {
  constructor(streamId, config, testMode = false) {
    super();
    this.streamId = streamId;
    this.config = config;
    this.testMode = testMode;
    this.socket = null;
    this.timer = null;
    this.closed = false;
    this.socketClosed = false;
    this.membershipJoined = false;
    this.started = false;
  }

  start() {
    if (this.socket || this.timer) {
      return Promise.reject(new Error("Receiver has already been started."));
    }
    this.closed = false;

    if (this.testMode) {
      this.timer = setInterval(
        () => this.emit("packet", Buffer.from(`test packet ${Date.now()}`)),
        250,
      );
      this.started = true;
      this.emit("started");
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const socket = dgram.createSocket("udp4");
      this.socket = socket;
      socket.on("message", (packet) => {
        if (!this.closed) this.emit("packet", packet);
      });
      socket.on("close", () => {
        this.socketClosed = true;
        this.emit("closed");
      });
      socket.on("error", (error) => {
        this.emit("error", error);
        if (!this.started) reject(error);
      });
      socket.bind(this.config.port, () => {
        try {
          socket.addMembership(this.config.multicastAddress);
          this.membershipJoined = true;
          this.started = true;
          this.emit("started");
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  async stop() {
    this.closed = true;
    this.started = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.emit("closed");
    }

    const socket = this.socket;
    if (!socket) return;

    let membershipError;
    if (this.membershipJoined) {
      try {
        socket.dropMembership(this.config.multicastAddress);
        this.membershipJoined = false;
      } catch (error) {
        membershipError = error;
      }
    }

    if (!this.socketClosed) {
      let markClosed;
      const closed = new Promise((resolve) => {
        markClosed = resolve;
        socket.once("close", resolve);
      });
      try {
        socket.close();
      } catch (error) {
        if (error.code === "ERR_SOCKET_DGRAM_NOT_RUNNING") {
          this.socketClosed = true;
          markClosed();
        } else {
          throw error;
        }
      }
      await closed;
    }

    this.socket = null;
    if (membershipError) {
      throw new Error(`Could not leave multicast group: ${membershipError.message}`, {
        cause: membershipError,
      });
    }
  }
}

module.exports = MulticastReceiver;
