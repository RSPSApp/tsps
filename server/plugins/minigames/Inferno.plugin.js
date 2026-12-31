// The Inferno: 69 single-player waves under Mor Ul Rek, ending in TzKal-Zuk.
// Rules: https://oldschool.runescape.wiki/w/The_Inferno
//
//   inferno/Waves.Inferno.js     the wave table
//   inferno/Monsters.Inferno.js  combat for each creature
//   inferno/Run.Inferno.js       a run: arena, waves, rocky supports, Jads, rewards
//   inferno/Zuk.Inferno.js       wave 69
//   inferno/Entry.Inferno.js     TzHaar-Ket-Keh's fire cape, the chasm and the exit
//   inferno/CapeExchange.Inferno.js  TzHaar-Ket-Keh's infernal cape gamble for Jal-Nib-Rek
//   inferno/SlayerHelmet.Inferno.js  the TzKal slayer helmet's boosts here and in the Fight Cave, once shown to him
const registerInfernoMonsters = require("./inferno/Monsters.Inferno");
const run = require("./inferno/Run.Inferno");
const combatAchievements = require("./inferno/CombatAchievements.Inferno");
const zuk = require("./inferno/Zuk.Inferno");
const entry = require("./inferno/Entry.Inferno");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");

module.exports = {
  bossFight: (core) => require("./inferno/Facts.Inferno").factsOf(core, { bounds: run.BOUNDS, centre: run.CENTRE, jumpTile: entry.JUMP_TILE, zuk: zuk.FACTS }),
  name: "Inferno",
  description: "Adds the Inferno: entry through the cave, the wave run, Zuk and the supports, saved progress, and a developer ::infernowave command.",
  members: true,
  register(api) {
    const { ObjectIdentifiers: Objects } = api.core;
    const combat = registerInfernoMonsters(api, { tryRevive: run.tryRevive, faceTarget: run.faceTarget });
    run.init(api, combat, zuk);
    zuk.init(api, combat);
    entry.init(api);
    require("./inferno/Replies.Inferno").attach(api);
    api.persistAttribute(run.ATTR_WAVE);
    api.persistAttribute(run.ATTR_SUPPORTS);
    api.persistAttribute(run.ATTR_COMPLETIONS);
    api.persistAttribute(entry.ATTR_SACRIFICED);
    // The run's clock and its best length ride the save: live's resumed run reports "1:59:05", the
    // whole span from its first wave with the pause in it, and a best kept in memory alone turned
    // the first kill after every logout into a "new personal best". The clock is saved as the ticks
    // it has run for plus the epoch it was put away at, never as the cycle it started on: a process
    // cycle restarts at 0 with the server.
    api.persistAttribute(run.ATTR_ELAPSED_TICKS);
    api.persistAttribute(run.ATTR_PAUSED_AT_MS);
    api.persistAttribute(combatAchievements.ATTR_BEST_TICKS);
    api.onNpcDialogueCondition(entry.answerCondition);
    api.onCustomEvent("npc-dialogue:action", entry.handOverCape);
    api.onObjectFirstClick([entry.INFERNO_ENTRANCE, Objects.THE_INFERNO, Objects.THE_INFERNO_2], entry.jumpIn);
    api.onObjectRoute(entry.routeToChasm);
    api.onObjectFirstClick(Objects.CAVE_EXIT_22, entry.exitCave);
    api.onObjectSecondClick(Objects.CAVE_EXIT_22, entry.quickExit);
    api.onPlayerLogin(entry.syncEntrance);
    api.onPlayerLogin(run.resumeRun);
    api.onCustomEvent("welcome-screen:skip", run.skipWelcomeScreen);
    api.onCanLogout(run.holdLogout);
    api.onServerShutdown(entry.shutdown);
    api.onPlayerLogout(entry.fallLogout);
    api.onPlayerLogout(run.runLogout);
    api.onPlayerProcess(run.processRun);
    combatAchievements(api);
    require("./inferno/EscapeCrystal.Inferno")(api);
    require("./inferno/CapeExchange.Inferno")(api);
    require("./inferno/SlayerHelmet.Inferno")(api);
    api.onPlayerBeforeDeath(run.defeatedLine);
    // Before runDeath, which marks the death handled.
    api.onPlayerDeath(entry.fallDeath);
    api.onPlayerDeath(run.runDeath);
    api.onShouldDropItemsOnDeath(run.keepItemsInRun);
    api.onCanTeleport(run.noTeleportOut);
    api.onCanTeleport(entry.noTeleportMidFall);
    api.onCanAttack(run.guardPassives);
    api.onNpcBeforeDeath(run.supportsCollapse);
    api.onCombatHitResolved(zuk.provoke);
    api.onCombatHitResolved(run.hitReaction);
    api.onCustomEvent("slayer:on-task-match", run.onTaskMatch);
    api.onCustomEvent("slayer:task-kill", run.zukSlayerXp);
    api.onCustomEvent("npc-drops:claim", zuk.claimZukDrops);
    api.onCustomEvent("surge-potion:paused", run.pauseSurge);
    api.onCustomEvent("bestiary:encounters", run.describeEncounters);
    api.onCustomEvent("bestiary:encounters", zuk.describeEncounters);
    api.registerCommand("infernowave", run.setNextWave, PlayerRights.DEVELOPER, "Set the next Inferno wave");
  },
};
