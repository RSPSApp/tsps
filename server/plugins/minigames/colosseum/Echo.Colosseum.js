"use strict";

/**
 * Raging Echoes' Echo Sol Heredit (Wiki: Sol Heredit (Echo), Raging Echoes League/Echo bosses and echo equipment).
 * A Raging Echoes character carrying the Varlamore echo orb (a guaranteed drop of completing the Colosseum, see
 * EchoOrbs.LeagueMode's `colosseum:victory-drops`) is asked at the tunnel "Fight the Raging Echo of Sol Heredit?"
 * (`echo-boss:entry`); Yes skips the waves and begins the boss fight at once (`echo-boss:start`). The fight is the
 * normal one with the Wiki's three differences, in SolHeredit.Colosseum: pools every 3 ticks from the landing, healing
 * totems after each phase change (17 HP each), and the crystals' beams lining up with the player. Its stats are
 * data/league-5-echo-profiles.json's; the loot is wave 12's plus the Echo equipment (data/league-5-echo-equipment.json).
 *
 * Ours (the Wiki has no more and no recording shows the Echo): how many totems, where, and when they first heal;
 * no Glory, wave count, scoreboard or "Complete Wave 12" task for an Echo run; the Echo model is the normal Sol's.
 */
const Shared = require("./Shared.Colosseum");

const BOSS = "sol-heredit";

/** echo-boss:start { player, boss, handled }: Yes to the tunnel's question. */
function start(request) {
  if (request.boss !== BOSS || request.handled) return;
  request.handled = true;
  const { player } = request;
  if (require("./Run.Colosseum").runOf(player)) return;
  const claim = { player, boss: BOSS, token: null };
  Shared.api().emitCustomEvent("echo-boss:claim", claim);
  if (!claim.token) return;
  require("./Lobby.Colosseum").enterArena(player, { echoToken: claim.token });
}

function validate(player, token) {
  const request = { player, boss: BOSS, token, valid: false };
  Shared.api().emitCustomEvent("echo-boss:validate", request);
  return request.valid === true;
}

/** Dresses the landed Sol as the Echo; false when the session refuses (no orb any more, the run ends). */
function configure(run, npc) {
  const request = { player: run.player, boss: BOSS, role: "boss", npc, token: run.echoToken, configured: false, timeFromNow: true };
  Shared.api().emitCustomEvent("echo-boss:configure", request);
  return request.configured === true;
}

/** The session is over (a run ended, or Sol fell): the token is let go. */
function release(run) {
  if (!run.echoToken) return;
  Shared.api().emitCustomEvent("echo-boss:release", { player: run.player, token: run.echoToken });
  run.echoToken = null;
}

/**
 * Sol has fallen in an Echo run: the session credits it (kill count, task credit, equipment) and the equipment goes
 * into the rewards chest with wave 12's loot. `queueReward` is how Loot.EchoBosses hands its drops over.
 */
function complete(run) {
  const sol = run.solFight?.npc;
  const items = [];
  const request = {
    player: run.player, boss: BOSS, token: run.echoToken, npcs: sol ? [sol] : [], completed: false,
    queueReward: (rewards) => items.push(...rewards),
  };
  Shared.api().emitCustomEvent("echo-boss:completed", request);
  return { credited: request.completed === true, items };
}

module.exports = function registerEchoSol(api) {
  Shared.bind(api);
  api.onCustomEvent("echo-boss:start", start);
};
Object.assign(module.exports, { BOSS, validate, configure, release, complete });
