const dgram = require("dgram");
const { EventEmitter } = require("events");

const ERROR_MESSAGES = {
  EADDRINUSE: "UDP port is already in use by another process.",
  EADDRNOTAVAIL: "The network interface or multicast address is not available.",
  ENODEV: "No network device found for the configured interface.",
  EACCES: "Permission denied while opening the UDP socket.",
  EINVAL: "Invalid multicast address or interface.",
  ENOENT: "Multicast membership failed: network interface is missing.",
};

function describeSocketError(error, phase) {
  const reason = ERROR_MESSAGES[error.code];
  const prefix = phase ? `${phase}: ` : "";
  return reason
    ? `${prefix}${reason} (${error.code})`
    : `${prefix}${error.message}`;
}

class MulticastListener extends EventEmitter {
  constructor(streamId, config) {
    super();
    this.streamId = streamId;
    this.config = config;
    this.socket = null;
    this.closed = false;
    this.socketClosed = false;
    this.membershipJoined = false;
    this.started = false;
  }

  start() {
    if (this.socket)
      return Promise.reject(new Error("Listener has already been started."));
    this.closed = false;

    return new Promise((resolve, reject) => {
      let socket;
      try {
        socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
      } catch (error) {
        reject(new Error(describeSocketError(error, "Socket creation failed")));
        return;
      }
      this.socket = socket;
      socket.on("message", (payload, remoteInfo) => {
        if (!this.closed)
          this.emit("packet", { payload, receivedAt: new Date(), remoteInfo });
      });
      socket.on("close", () => {
        this.socketClosed = true;
        this.emit("closed");
      });
      socket.on("error", (error) => {
        const wrapped = new Error(
          describeSocketError(error, this.started ? "Socket error" : "Bind failed"),
          { cause: error },
        );
        if (!this.started) reject(wrapped);
        else this.emit("error", wrapped);
      });
      socket.bind(this.config.port, () => {
        try {
          socket.addMembership(
            this.config.multicastAddress,
            this.config.interfaceAddress,
          );
          this.membershipJoined = true;
          this.started = true;
          this.emit("started");
          resolve();
        } catch (error) {
          reject(
            new Error(describeSocketError(error, "Multicast membership failed"), {
              cause: error,
            }),
          );
        }
      });
    });
  }

  async stop() {
    this.closed = true;
    this.started = false;
    const socket = this.socket;
    if (!socket) return;

    let membershipError;
    if (this.membershipJoined) {
      try {
        socket.dropMembership(
          this.config.multicastAddress,
          this.config.interfaceAddress,
        );
      } catch (error) {
        membershipError = error;
      }
      this.membershipJoined = false;
    }

    if (!this.socketClosed) {
      const closed = new Promise((resolve) => socket.once("close", resolve));
      try {
        socket.close();
        await closed;
      } catch (error) {
        if (error.code !== "ERR_SOCKET_DGRAM_NOT_RUNNING") throw error;
        this.socketClosed = true;
      }
    }

    this.socket = null;
    if (membershipError)
      throw new Error(
        `Could not leave multicast group: ${membershipError.message}`,
        { cause: membershipError },
      );
  }
}

module.exports = MulticastListener;
