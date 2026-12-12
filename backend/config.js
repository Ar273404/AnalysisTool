const fs = require("fs");
const path = require("path");
const { loadMulticastConfig } = require("./multicast/multicastConfigService");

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

  const multicast = loadMulticastConfig({
    ...options,
    appDirectory,
    userDataDirectory,
  });

  const configuredOutput = process.env.DATA_READER_OUTPUT_DIR || "DataReader";
  const outputDirectory = path.isAbsolute(configuredOutput)
    ? path.resolve(configuredOutput)
    : path.resolve(userDataDirectory, configuredOutput);
  const configuredPort =
    options.port !== undefined
      ? Number(options.port)
      : Number(process.env.DATA_READER_API_PORT || 47831);

  if (
    !Number.isInteger(configuredPort) ||
    configuredPort < (options.allowEphemeralPort ? 0 : 1) ||
    configuredPort > 65535
  ) {
    throw new Error("DATA_READER_API_PORT must be a valid TCP port.");
  }

  return {
    streamConfig: multicast.channels,
    mode: multicast.mode,
    configPath: multicast.configPath,
    interfaces: multicast.interfaces,
    outputDirectory,
    port: configuredPort,
    userDataDirectory,
  };
}

function validateStreamConfig(streamId, runtimeConfig) {
  const config = runtimeConfig.streamConfig[streamId];
  if (!config) throw new Error(`Unknown stream: ${streamId}`);
  if (config.configurationError)
    throw new Error(`${config.name}: ${config.configurationError}`);
  return config;
}

module.exports = { loadRuntimeConfig, validateStreamConfig };
