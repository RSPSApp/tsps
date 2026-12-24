/**
 * Dorgesh-Kaan's wire machine, "Grab" on the wire (loc dorgesh_wire_machine_spool, 2716,5274).
 *
 * Wiki, Wire machine (oldid=15410406): 44 Thieving; one cave goblin wire, two with the elite Lumbridge & Draynor
 * Diary, and 22 Thieving experience; the skilling success chart 50-250; the wire is back after 8 ticks, 10 ticks a
 * wire in all; a failure costs 5 hitpoints, which can kill, and stuns. Cave goblin wire (oldid=15430162): the stun
 * takes 4 seconds.
 *
 * Ours, as I found no recording on rsprox.net or rsprox.com: the hand's animation, the stalls' level line, the full
 * inventory's line, the failure's line after the Wiki's "catch your hand in the mechanism", pickpocketing's stun sound
 * and graphic, 4 seconds as 7 ticks, the wire staying on a failure, and a second wire that doesn't fit landing under
 * the player, as from the city's chests.
 */
const LEVEL = 44;
const EXPERIENCE = 22;
const CHART = Object.freeze({ low: 50, high: 250 });
const RESPAWN_TICKS = 8;
const DAMAGE = 5;
const STUN_TICKS = 7;
const STUN_GRAPHIC = 245;

/** Players with a hand in the machine: another click doesn't start a second grab. */
const grabbing = new WeakSet();

function successChance(level) {
  return Math.min(1, (1 + Math.floor(CHART.low * (99 - level) / 98 + CHART.high * (level - 1) / 98 + 0.5)) / 256);
}

function grab(api, { player, object, objectId }) {
  const { core } = api;
  if (objectId !== core.CacheDefinitions.getLocId("dorgesh_wire_machine_spool") || !object) return false;
  if (grabbing.has(player) || player.getTimers().has(core.TimerKey.STUN)) return;
  if (player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) < LEVEL) {
    return void player.sendMessage(`You need a Thieving level of at least ${LEVEL} to do this.`);
  }
  if (player.getInventory().getFreeSlots() < 1) return void player.sendMessage("You haven't got room to hold that.");
  grabbing.add(player);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickuptable")));
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      this.stop();
      finish(api, player, object);
    }

    stop() {
      super.stop();
      grabbing.delete(player);
    }
  })(1));
}

/** A tick after the click. Nothing for a player who is gone, or whose wire somebody else took in that tick. */
function finish(api, player, spool) {
  const { core } = api;
  if (!player.isRegistered() || player.getHitpoints() < 1) return;
  if (!core.MapObjects.stillStands(player, spool.getId(), spool.getLocation(), spool)) return;
  const picked = { player, success: Math.random() < successChance(player.getSkillManager().getCurrentLevel(core.Skill.THIEVING)) };
  api.emitCustomEvent("thieving:roll", picked);
  if (!picked.success) return caught(core, player);
  const empty = new core.GameObject(core.CacheDefinitions.getLocId("dorgesh_wire_machine_spool_empty"),
    spool.getLocation().clone(), spool.getType(), spool.getFace(), spool.getPrivateArea?.() ?? null);
  core.TaskManager.submit(new core.TimedObjectReplacementTask(spool, empty, RESPAWN_TICKS, true));
  const elite = { player, diary: "lumbridge", tier: "elite", complete: false };
  api.emitCustomEvent("diary:is-complete", elite);
  const wire = core.CacheDefinitions.getObjId("dorgesh_wire");
  for (let left = elite.complete === true ? 2 : 1; left > 0; left--) {
    if (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(wire, 1);
    else core.ItemOnGroundManager.registerLocation(player, new core.Item(wire, 1), player.getLocation().clone());
  }
  player.getSkillManager().addExperiences(core.Skill.THIEVING, EXPERIENCE);
}

function caught(core, player) {
  player.sendMessage("You catch your hand in the mechanism.");
  core.Sounds.sendSound(player, core.Sound.THIEVING_STUNNED);
  core.CombatFactory.stunTicks(player, STUN_TICKS, true, { graphic: new core.Graphic(STUN_GRAPHIC, 0, 124), message: false });
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(DAMAGE, core.HitMask.RED)]);
}

module.exports = function attach(api) {
  api.onObjectInteraction("Wire", { Grab: grab.bind(null, api) });
};
module.exports._test = { successChance };
