// DeadmanMode is opt-in (DeadmanMode:enabled) and claims the process-wide "deadman" profile. Require this before
// PluginManager.loadFromDirectory to run a test as a permanent Deadman world, keeping every other world setting.
const WorldDefinition = require("../../dist/game/definition/WorldDefinition");

const readWorldConfig = WorldDefinition.readWorldConfig;
WorldDefinition.readWorldConfig = function readWorldConfigAsDeadman() {
  const config = readWorldConfig();
  return { ...config, pluginConfig: { ...(config.pluginConfig ?? {}), "DeadmanMode:enabled": true } };
};
