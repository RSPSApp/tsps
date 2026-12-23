// Tests that need some plugins off, whatever a worktree's gitignored world.local.json says. Rewriting that file
// instead would change the world of every test file running at the same time, and a run that is stopped would leave
// the change behind. Call this before PluginManager.loadFromDirectory; every other world setting stays as configured.
const WorldDefinition = require("../../dist/game/definition/WorldDefinition");

/** Turns the named plugins off for the rest of this test file. */
module.exports = function withPluginsOff(...names) {
  const readWorldConfig = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = function readWorldConfigWithPluginsOff(...args) {
    const config = readWorldConfig(...args);
    const off = Object.fromEntries(names.map((name) => [name, false]));
    const world = { ...config, plugins: { ...(config.plugins ?? {}), ...off } };
    // The older disabledPlugins list wins over `plugins`.
    if (Array.isArray(config.disabledPlugins)) world.disabledPlugins = [...config.disabledPlugins, ...names];
    return world;
  };
};
