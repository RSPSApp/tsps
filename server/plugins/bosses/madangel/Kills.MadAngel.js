/**
 * The Mad Angel's death, as captured: 7 ticks into its death animation (npc-combat-defs
 * `deathTicks`) the kill count goes up ("Your Mad Angel kill count is: N.", varp 5712), the
 * fight's length is told against the personal best, the loot drops (NpcDrops, its Wiki table),
 * and the angel lies there; the HUD goes a little later. The corpse stays for its respawn time
 * (Wiki: 26 ticks), then the angel is back on its spot, dormant, to be woken again.
 *
 * Fallen From Grace's angel (rsprox P2 tick 431): the kill count, the drop and the corpse in the
 * same tick, no fight-duration line, and the pew turns back into the climbable one. Its corpse
 * stays (examined at tick 457) and no angel comes back.
 */
const Common = require("./Common.MadAngel");
const Achievements = require("./CombatAchievements.MadAngel");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
const BOSS_NAME = "Mad Angel";
/** Fallen From Grace's corpse lies there for as long as the player's cathedral lasts. */
const QUEST_CORPSE_TICKS = 6000;

function onAngelDeath(event) {
  const session = event.npc?.__madAngel;
  if (!session || !session.fight) return;
  const { npc } = event;
  const fight = session.fight;
  const player = session.player;
  const { death, hud, killCountVarp } = Common.data;
  fight.stop();
  npc.setNpcTransformationId(session.npcs.dead);
  event.remains = { ticks: death.respawnTicks };

  const kills = (Number(player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0) + 1;
  player.setAttribute(Common.KILLS_ATTRIBUTE, kills);
  player.getPacketSender().sendConfig(killCountVarp, kills);
  sendBossKillCount(player, `Your Mad Angel kill count is: <col=ff0000>${kills}</col>.`);
  if (session.variant === "quest") {
    session.defeated = true;
    event.remains = { ticks: QUEST_CORPSE_TICKS };
    session.placeClimbPew();
    Common.later(hud.fadeOutAfterDeathTicks, () => player.isRegistered() && fight.hideHud());
    return;
  }
  const ticks = fight.tick - fight.startTick;
  const best = Number(player.getAttribute(Common.BEST_TICKS_ATTRIBUTE)) || 0;
  if (!best || ticks < best) {
    player.setAttribute(Common.BEST_TICKS_ATTRIBUTE, ticks);
    Common.api.emitCustomEvent("boss:personal-best", { player, boss: BOSS_NAME, ticks });
    player.sendMessage(`Fight duration: <col=ff0000>${Common.formatTicks(ticks)}</col> (new personal best)`);
  } else {
    player.sendMessage(`Fight duration: <col=ff0000>${Common.formatTicks(ticks)}</col>. Personal best: ${Common.formatTicks(best)}`);
  }
  Achievements.killed(session);

  Common.later(hud.fadeOutAfterDeathTicks, () => player.isRegistered() && fight.hideHud());
  // The corpse goes with the respawn; a fresh angel waits on the spot for the next fight.
  Common.later(death.respawnTicks + 1, () => {
    if (session.ended) return;
    session.fight = null;
    session.boss = null;
    session.spawnAngel();
  });
}

function sendKillCount({ player }) {
  const kills = Number(player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0;
  if (kills > 0) player.getPacketSender().sendConfig(Common.data.killCountVarp, kills);
}

module.exports = function attachKills(api) {
  api.persistAttribute(Common.KILLS_ATTRIBUTE);
  api.persistAttribute(Common.BEST_TICKS_ATTRIBUTE);
  api.onNpcDeath(onAngelDeath);
  api.onPlayerLogin(sendKillCount);
};
