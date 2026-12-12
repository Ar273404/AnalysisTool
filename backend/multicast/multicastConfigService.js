const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

const MODES = ["DEMO", "LIVE"];
const REQUIRED_STREAM_IDS = [
  "track",
  "plot",
  "detection",
  "dwellPlayedStatus",
  "dwellRequest",
  "spSyncError",
  "stmSp",
];

function isMulticastAddress(address) {
  if (typeof address !== "string" || net.isIP(address) !== 4) return false;
  const firstOctet = Number(address.split(".")[0]);
  return firstOctet >= 224 && firstOctet <= 239;
}

function listIpv4Interfaces() {
  return Object.entries(os.networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses || [])
      .filter((entry) => entry.family === "IPv4" || entry.family === 4)
      .map((entry) => ({ name, address: entry.address, internal: entry.internal })),
  );
}

function resolveConfigPath(options = {}) {
  if (options.multicastConfigPath) return path.resolve(options.multicastConfigPath);
  if (process.env.DATA_READER_MULTICAST_CONFIG)
    return path.resolve(process.env.DATA_READER_MULTICAST_CONFIG);
  const bundled = path.join(options.appDirectory, "config", "multicast-config.json");
  if (options.isPackaged) {
    const userCopy = path.join(
      options.userDataDirectory,
      "config",
      "multicast-config.json",
    );
    if (fs.existsSync(userCopy)) return userCopy;
  }
  return bundled;
}

function validateChannel(channel, interfaces) {
  if (!channel.enabled) return "Channel is disabled in the multicast configuration.";
  if (!channel.multicastGroup || channel.port === null || channel.port === undefined || channel.port === "")
    return "Multicast IP and UDP port are not configured.";
  if (!isMulticastAddress(channel.multicastGroup))
    return `Invalid multicast IP address: ${channel.multicastGroup}.`;
  if (!Number.isInteger(channel.port) || channel.port < 1 || channel.port > 65535)
    return `UDP port must be an integer from 1 to 65535 (got ${channel.port}).`;
  if (!channel.networkInterface)
    return "Network interface IPv4 address is not configured.";
  if (net.isIP(channel.networkInterface) !== 4)
    return `Network interface must be an IPv4 address: ${channel.networkInterface}.`;
  if (!interfaces.some((entry) => entry.address === channel.networkInterface))
    return `Network interface ${channel.networkInterface} is not available on this computer.`;
  return null;
}

function loadMulticastConfig(options = {}) {
  const configPath = resolveConfigPath(options);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (error) {
    throw new Error(
      `Multicast configuration could not be read from ${configPath}: ${error.message}`,
      { cause: error },
    );
  }
  const mode = String(
    options.mode || process.env.DATA_READER_MODE || parsed.mode || "",
  ).toUpperCase();
  if (!MODES.includes(mode))
    throw new Error(`Multicast configuration mode must be DEMO or LIVE (got "${mode}").`);
  const rawChannels = parsed?.modes?.[mode]?.channels;
  if (!Array.isArray(rawChannels))
    throw new Error(`Multicast configuration has no channel list for ${mode} mode.`);
  const missing = REQUIRED_STREAM_IDS.filter(
    (id) => !rawChannels.some((channel) => channel.id === id),
  );
  if (missing.length)
    throw new Error(`Multicast configuration is missing channels: ${missing.join(", ")}.`);

  const interfaces = listIpv4Interfaces();
  const channels = {};
  rawChannels.forEach((raw) => {
    channels[raw.id] = {
      id: raw.id,
      channelId: String(raw.channelId ?? ""),
      name: `${raw.name} (${raw.sender} to ${raw.receiver})`,
      channelName: raw.name,
      source: raw.sender,
      destination: raw.receiver,
      multicastAddress: raw.multicastGroup || null,
      port: raw.port ?? null,
      interfaceAddress: raw.networkInterface || null,
      enabled: raw.enabled !== false,
      mode,
      configurationError: validateChannel({ ...raw, enabled: raw.enabled !== false }, interfaces),
    };
  });

  const seen = new Map();
  Object.values(channels).forEach((channel) => {
    if (channel.configurationError) return;
    const key = `${channel.multicastAddress}:${channel.port}`;
    if (seen.has(key)) {
      const other = seen.get(key);
      const message = `Duplicate multicast IP and port ${key} also used by ${other.name}.`;
      channel.configurationError = message;
      other.configurationError = `Duplicate multicast IP and port ${key} also used by ${channel.name}.`;
    } else seen.set(key, channel);
  });

  return { configPath, mode, channels, interfaces };
}

module.exports = {
  MODES,
  isMulticastAddress,
  listIpv4Interfaces,
  loadMulticastConfig,
};
