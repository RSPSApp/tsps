const Commands = require("./Commands.Replays");
const Recordings = require("./Recordings.Replays");

module.exports = {
  name: "Replays",
  description: "Records what players see, to watch again in the game client: ::record and ::replays for every player, and the recorder behind the agent MCP's replay tools.",
  register(api) {
    api.onCustomEvent("http:request", require("./Http.Replays").personal);
    api.onServerStartup(Recordings.startCleanup);
    api.onPlayerLogin(Recordings.playerJoined);
    api.onPlayerProcess((event) => {
      Recordings.playerMoved(event);
      Commands.tick(event);
    });
    api.onPlayerLogout(Recordings.playerLeft);
    api.onServerShutdown(Recordings.stopAll);
    api.registerCommand("record", (event) => Commands.record(api.core, event), api.core.PlayerRights.NONE, "Record what you see: start [seconds] [hide], or stop");
    api.registerCommand("replays", Commands.replays, api.core.PlayerRights.NONE, "Open the replays you recorded");
  },
};
