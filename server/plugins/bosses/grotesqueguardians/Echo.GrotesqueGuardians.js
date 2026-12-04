/**
 * The Leagues VI Echo of the Grotesque Guardians (Wiki: Grotesque Guardians (Echo)): a League
 * character carrying the Morytania echo orb answers Yes at the Roof Entrance (LeagueMode's
 * EchoOrbs), and goes up to a private roof where Dusk (Echo) is already waiting
 * (EchoFight.GrotesqueGuardians.js). No Slayer task is needed, but 75 Slayer is (the cache's
 * leagues_echo_grotesque_guardians row). As live: the passageway's message box and fade as Yes is
 * chosen, the player on the roof 4 ticks later, the fade lifted 2 ticks after that.
 */
const Common = require("./Common.GrotesqueGuardians");
const Roof = require("./Roof.GrotesqueGuardians");
const { BOSS } = require("./EchoFight.GrotesqueGuardians");

function start(event) {
  if (event.boss !== BOSS || event.handled) return;
  event.handled = true;
  const { player } = event;
  if (Roof.roofOf(player)) return;
  if (player.getAttribute(Common.UNLOCKED_ATTRIBUTE) !== true) { player.sendMessage(Common.message("locked")); return; }
  const level = Common.data.echo.slayerLevel;
  if (player.getSkillManager().getMaxLevel(Common.core.Skill.SLAYER) < level) {
    player.sendMessage(Common.message("echoSlayerLevel", { level }));
    return;
  }
  const claim = { player, boss: BOSS, token: null };
  Common.api.emitCustomEvent("echo-boss:claim", claim);
  if (!claim.token) return;
  goUp(player, claim.token);
}

/** The passageway up: blocked in place under the fade, then onto the roof with Dusk (Echo) there. */
function goUp(player, token) {
  const { moveTicks, closeFadeTicks } = Common.data.echo.travel;
  const movement = player.getMovementQueue?.();
  movement?.setBlockMovement?.(true)?.reset?.();
  const from = player.getLocation().clone?.() ?? player.getLocation();
  Common.box(player, Common.message("goUp"));
  Common.fade(player, true);
  Common.later(moveTicks, () => {
    movement?.setBlockMovement?.(false);
    // Still the same encounter, alive and where they answered: else it is given up.
    const check = { player, boss: BOSS, token, valid: false };
    Common.api.emitCustomEvent("echo-boss:validate", check);
    const at = player.getLocation();
    const stayed = at.getX() === from.getX() && at.getY() === from.getY() && at.getZ() === from.getZ();
    if (!player.isRegistered?.() || !check.valid || !stayed) {
      Common.api.emitCustomEvent("echo-boss:release", { player, token });
      if (player.isRegistered?.()) Common.fade(player, false);
      return;
    }
    Roof.goUp(player, { token });
    Common.fade(player, false);
    Common.later(closeFadeTicks, () => Common.closeFade(player));
  });
}

module.exports = function attach(api) {
  api.onCustomEvent("echo-boss:start", start);
};
Object.assign(module.exports, { start, goUp });
