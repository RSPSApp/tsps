// The shipped world starts a new account on Tutorial Island: until it leaves, nothing there kills it, and skipping the
// island ("account:skip-onboarding") moves it to the world's spawn. A test that logs in new characters somewhere else
// loads its plugins with this. world.local.json often turns the island off, so without this such a test passes on one
// machine and fails on another.
if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./isolated-plugin-runtime.cjs")("mainland");
const path = require("node:path");

/** Loads every plugin, in a world where a new account starts on the mainland, whatever world.local.json says. */
module.exports = function loadPluginsWithoutTutorialIsland() {
  const WorldDefinition = require("../../dist/game/definition/WorldDefinition");
  const { PluginManager } = require("../../dist/plugins/PluginManager");
  const read = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => {
    const world = read(...args) ?? {};
    // The older disabledPlugins list wins over `plugins`, so a world that has one gets the island there.
    if (world.disabledPlugins !== undefined) {
      const disabled = Array.isArray(world.disabledPlugins) ? world.disabledPlugins : [];
      if (disabled.some((name) => String(name).toLowerCase() === "tutorialisland")) return world;
      return { ...world, disabledPlugins: [...disabled, "TutorialIsland"] };
    }
    return { ...world, plugins: { ...(world.plugins ?? {}), TutorialIsland: false } };
  };
  try {
    PluginManager.loadFromDirectory(path.resolve(__dirname, "../../plugins"));
  } finally {
    WorldDefinition.readWorldConfig = read;
  }
};
