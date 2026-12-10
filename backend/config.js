const fs = require("fs");
const net = require("net");
const path = require("path");

const STREAMS = {
  track: {
    name: "Track",
    source: "RDP",
    destination: "DWS",
    addressVariable: "TRACK_MULTICAST_ADDRESS",
    portVariable: "TRACK_MULTICAST_PORT",
  },
  plot: {
    name: "Plot",
    source: "MBP",
    destination: "RDP",
    addressVariable: "PLOT_MULTICAST_ADDRESS",
    portVariable: "PLOT_MULTICAST_PORT",
  },
  detection: {
    name: "Detection",
    source: "SP",
    destination: "MBP",
    addressVariable: "DETECTION_MULTICAST_ADDRESS",
    portVariable: "DETECTION_MULTICAST_PORT",
  },
  dwellPlayedStatus: {
    name: "Dwell Played Status",
    source: "RRM",
    destination: "DEBUG",
    addressVariable: "DWELL_PLAYED_MULTICAST_ADDRESS",
    portVariable: "DWELL_PLAYED_MULTICAST_PORT",
  },
  dwellRequest: {
    name: "Dwell Request",
    source: "RDP",
    destination: "RRM",
    addressVariable: "DWELL_REQUEST_MULTICAST_ADDRESS",
    portVariable: "DWELL_REQUEST_MULTICAST_PORT",
  },
  spSyncError: {
    name: "SP Sync Error",
    source: "SP",
    destination: "DEBUG",
    addressVariable: "SP_SYNC_MULTICAST_ADDRESS",
    portVariable: "SP_SYNC_MULTICAST_PORT",
  },
  stmSp: {
    name: "STM_SP",
    source: "STM",
    destination: "SP",
    addressVariable: "STM_SP_MULTICAST_ADDRESS",
    portVariable: "STM_SP_MULTICAST_PORT",
  },
};

function isMulticastAddress(address) {
  if (net.isIP(address) !== 4) return false;
  const firstOctet = Number(address.split(".")[0]);
  return firstOctet >= 224 && firstOctet <= 239;
}

function loadRuntimeConfig(options = {}) {
  const userDataDirectory = path.resolve(
    options.userDataDirectory ||
      process.env.DATA_READER_USER_DATA_DIR ||
      process.cwd(),
  );
  const appDirectory = path.resolve(options.appDirectory || process.cwd());
  const envPath =
    options.envPath ||
    process.env.DATA_READER_ENV_PATH ||
    path.join(options.isPackaged ? userDataDirectory : appDirectory, ".env");

  if (fs.existsSync(envPath)) {
    require("dotenv").config({ path: envPath });
  }

  const streamConfig = Object.fromEntries(
    Object.entries(STREAMS).map(([id, stream]) => [
      id,
      {
        name: stream.name,
        source: stream.source,
        destination: stream.destination,
        multicastAddress: process.env[stream.addressVariable],
        port: process.env[stream.portVariable]
          ? Number(process.env[stream.portVariable])
          : 0,
      },
    ]),
  );

  const configuredOutput = process.env.DATA_READER_OUTPUT_DIR || "DataReader";
  const outputDirectory = path.isAbsolute(configuredOutput)
    ? path.resolve(configuredOutput)
    : path.resolve(userDataDirectory, configuredOutput);
  const configuredPort =
    options.port !== undefined
      ? Number(options.port)
      : Number(process.env.DATA_READER_API_PORT || 47831);
  const testMode =
    String(process.env.DATA_READER_TEST_MODE).toLowerCase() === "true";

  if (
    !Number.isInteger(configuredPort) ||
    configuredPort < (options.allowEphemeralPort ? 0 : 1) ||
    configuredPort > 65535
  ) {
    throw new Error("DATA_READER_API_PORT must be a valid TCP port.");
  }

  return {
    streamConfig,
    outputDirectory,
    port: configuredPort,
    testMode,
    userDataDirectory,
  };
}

function validateStreamConfig(streamId, runtimeConfig) {
  const config = runtimeConfig.streamConfig[streamId];
  if (!config) throw new Error(`Unknown stream: ${streamId}`);
  if (runtimeConfig.testMode) return config;
  if (!config.multicastAddress || !config.port) {
    throw new Error(`Multicast configuration missing for ${config.name}.`);
  }
  if (!isMulticastAddress(config.multicastAddress)) {
    throw new Error(`Invalid multicast IP for ${config.name}.`);
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error(`Invalid UDP port for ${config.name}.`);
  }
  return config;
}

module.exports = { loadRuntimeConfig, validateStreamConfig };
