const feeds = [require("./FreezeTimer.entry"), require("./PoisonTimer.entry"), require("./VengeanceTimer.entry")];

const normalize = name => name.toLowerCase().replace(/[^a-z0-9]/g, "");

module.exports = {
  name: "Timers",
  description: "Sends freeze, poison and vengeance updates to Timers.",
  register(api) {
    const world = api.core.WorldDefinition.readWorldConfig();
    // Older worlds disabled individual feeds by filename or display name.
    const disabled = new Set((world.disabledPlugins ?? Object.keys(world.plugins ?? {})
      .filter(name => world.plugins[name] === false)).map(normalize));
    for (const feed of feeds) {
      if (!disabled.has(normalize(feed.name))) feed.register(api);
    }
  },
};
