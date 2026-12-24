// Tests that need the shipped world (world.json: PvpMode off) whatever a worktree's gitignored
// world.local.json says. PvP mode hands out the locked prayers and pays blood money, so a
// recording or a prayer test must not follow a local PvP world. Require this before
// PluginManager.loadFromDirectory; it keeps every other world setting as configured.
const WorldDefinition = require("../../dist/game/definition/WorldDefinition");

const readWorldConfig = WorldDefinition.readWorldConfig;
WorldDefinition.readWorldConfig = function readWorldConfigWithoutPvpMode(...args) {
  const config = readWorldConfig(...args);
  if (config.disabledPlugins !== undefined) {
    const disabled = Array.isArray(config.disabledPlugins) ? config.disabledPlugins : [];
    if (disabled.some((name) => String(name).toLowerCase() === "pvpmode")) return config;
    return { ...config, disabledPlugins: [...disabled, "PvpMode"] };
  }
  return { ...config, plugins: { ...(config.plugins ?? {}), PvpMode: false } };
};
