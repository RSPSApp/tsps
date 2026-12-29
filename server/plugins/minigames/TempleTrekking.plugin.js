/**
 * Temple Trekking and the Burgh de Rott Ramble (https://oldschool.runescape.wiki/w/Temple_Trekking),
 * from plugins/minigames/data/temple-trekking.json and live captures: escorting a follower
 * between Burgh de Rott and Paterdomus by one of three routes, the events on the way in rooms of
 * their own, and the reward token. Each part lives in ./templetrekking/; docs/temple-trekking.md
 * records what the captures show.
 */
const Common = require("./templetrekking/Common.TempleTrekking");
const Trek = require("./templetrekking/Trek.TempleTrekking");

/** Playable opponents from the same tables that start each encounter. */
function describeEncounters({ npcIds }) {
  for (const event of Object.values(Common.data.events)) {
    if (event.kind !== "combat") continue;
    for (const id of [...event.npcs, ...(event.visible ?? [])]) npcIds.add(id);
  }
  const N = Common.data.npcs;
  for (const id of [N.templetrek_zombie, N.templetrek_tentacle_arm, N.templetrek_tentacle_head]) npcIds.add(id);
}

module.exports = {
  name: "TempleTrekking",
  description: "Adds Temple Trekking and the Burgh de Rott Ramble: escorting a follower between Burgh de Rott and Paterdomus, with events on the way and a reward token.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Common.init(api);
    api.persistAttribute(Common.TOKEN_POINTS_ATTRIBUTE);
    api.persistAttribute(Common.PACK_ATTRIBUTE);
    api.persistAttribute(Common.RETURN_ATTRIBUTE, undefined, { boundToPlace: true });
    Trek.attachTrek(api);
    require("./templetrekking/Followers.TempleTrekking").attachFollowers(api);
    require("./templetrekking/Combat.TempleTrekking").attachCombat(api);
    require("./templetrekking/Bridge.TempleTrekking").attachBridge(api);
    require("./templetrekking/River.TempleTrekking").attachRiver(api);
    require("./templetrekking/Boat.TempleTrekking").attachBoat(api);
    require("./templetrekking/Samaritan.TempleTrekking").attachSamaritan(api);
    require("./templetrekking/Rewards.TempleTrekking").attachRewards(api);
    require("./templetrekking/Commands.TempleTrekking").attachCommands(api);
    require("./templetrekking/Signs.TempleTrekking").attachSigns(api);
  },
};
