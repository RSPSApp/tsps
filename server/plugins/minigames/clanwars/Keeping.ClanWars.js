/**
 * What a player came in with and what a battle does to it. Leaving restores them, and a death resets them
 * (`Player.resetAttributes`), but neither is a way out of a Tele Block or a skull, or a free charge for a ring of recoil.
 */
const C = require("./Common.ClanWars");

/** When the Tele Block a player came in with runs out: player -> performance.now(). */
const blockedOutside = new WeakMap();
/** What the reset at the end of a battle's death takes: player -> as it was when the killing blow landed. */
const beforeReset = new WeakMap();

const teleBlockTimer = (player) => player.getCombat().getTeleblockTimer();
const outsideBlockLeft = (player) => (blockedOutside.get(player) ?? 0) - performance.now();
/** Any other block is the battle's own. One that ended inside (in an arena off the Wilderness) is over for good. */
const blockedFromOutside = (player) => C.core.TeleBlock.isBlocked(player) && outsideBlockLeft(player) > 0;

function arrive(player) { blockedOutside.set(player, performance.now() + teleBlockTimer(player).millisRemaining()); }

function rememberForDeath(player) {
  beforeReset.set(player, {
    skullTimer: player.getSkullTimer(),
    skullType: player.getSkullType(),
    recoilUsed: player.getAttribute(C.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE) ?? 0,
    teleBlocked: blockedFromOutside(player),
  });
}
/** Any other death is not a battle's, and gives nothing back. */
function forgetDeath(player) { beforeReset.delete(player); }
/** After the reset, and again if an error made it run twice. Whether the player's last death was a battle's. */
function giveBackAfterDeath(player) {
  const before = beforeReset.get(player);
  if (!before) return false;
  player.setAttribute(C.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE, before.recoilUsed);
  if (before.skullTimer > 0) {
    player.setSkullType(before.skullType);
    player.setSkullTimer(before.skullTimer);
    player.getUpdateFlag().flag(C.core.Flag.APPEARANCE);
  }
  const left = outsideBlockLeft(player);
  if (before.teleBlocked && left > 0) teleBlockTimer(player).start(Math.ceil(left / 1000));
  return true;
}

/**
 * Back at Ferox restored, as the free-for-all portal does (approved TSPS policy; the Wiki is silent), and with no freeze
 * or Tele Block. Ferox is no safe ground for the Tele Blocked, so on a PvP world a battle's would leave them open to attack.
 * One they came in with runs on, so a battle is no way out of it.
 */
function restore(player) {
  const { TeleBlock, TimerKey } = C.core;
  player.getTimers().cancel(TimerKey.FREEZE);
  player.getTimers().cancel(TimerKey.FREEZE_IMMUNITY);
  if (TeleBlock.isBlocked(player) && !blockedFromOutside(player)) TeleBlock.remove(player);
  C.api.emitCustomEvent("ferox:restore", { player });
}
module.exports = { arrive, rememberForDeath, forgetDeath, giveBackAfterDeath, restore };
