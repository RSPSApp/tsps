/**
 * A Legacy Duel's fight (Battle.DuelArena.js with `own`), as captured (rsprox 1591-1604, sixteen duels):
 * - the unranked duels' arena, HUD and count, fought by the players as they are: nothing is lent or put aside, and
 *   hits give experience. Who stands on which side is random; two who can't move stand side by side in the middle;
 * - what the options take off goes into the inventory. The second screen (cache script 6193) lists what else happens
 *   first: "Boosted stats will be restored." with No Drinks and "Existing prayers will be stopped." with No Prayer,
 *   and otherwise "No options apply.", so another duel keeps both;
 * - the end: both hear "<winner> has won!" and the time left goes to 0, a tick after Hitpoints 0 when somebody falls
 *   (1591 t610, 1600 t424). A tick later each has "Legacy Duel wins: N Legacy Duel losses: M" and the winner the jingle; 17 ticks on, and every 17 after, whoever is still there is told
 *   they may leave. Somebody who quits is out at once and hears only their own record;
 * - each comes back to within two tiles of where they stood when the duel began.
 * Not captured: starting below full Hitpoints or Prayer (restored here), somebody leaving before the count is done (it
 * stops there), the time running out and a lost connection.
 */
const Dragonfire = require("../../combat/DragonfireProtection");
const WindowItems = require("../../interface/WindowItems");
const Common = require("./Common.DuelArena");
const Rules = require("./LegacyRules.DuelArena");
const Scoreboard = require("./Scoreboard.DuelArena");

const DIVINE_STATE = "potions:divine:state";

/** What the options take off goes into the inventory, and what the second screen lists is done. */
function prepare(player, mask) {
  const { CombatSpecial, PrayerHandler, Skill, BonusManager, WeaponInterfaceManager, Flag } = Common.core;
  const worn = player.getEquipment();
  for (const slot of Rules.slotsTakenOff(player, mask)) worn.switchItems(player.getInventory(), worn.getItems()[slot].clone(), false, false);
  worn.refreshItems();
  player.getInventory().refreshItems();
  WeaponInterfaceManager.assign(player);
  BonusManager.update(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  player.setSpecialActivated(false);
  CombatSpecial.updateBar(player);
  player.setHasVengeance(false);
  player.getCombat().getTeleblockTimer().stop();
  player.getCombat().getPrayerBlockTimer().stop();
  if (Rules.has(mask, "NO_PRAYER")) PrayerHandler.deactivatePrayers(player);
  const noDrinks = Rules.has(mask, "NO_POTIONS");
  if (noDrinks) {
    // The Wiki (Duel Arena, 7 November 2013): antifire goes too. A divine potion would only raise the levels again.
    Dragonfire.clearDragonfireProtection(player);
    player.setAttribute(DIVINE_STATE, null);
  }
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) {
    const rest = skills.getRestingLevel(skill);
    if (skills.getCurrentLevel(skill) < rest || noDrinks && skills.getCurrentLevel(skill) > rest) skills.setCurrentLevels(skill, rest);
  }
  player.setRunEnergy(100);
  player.getPacketSender().sendRunEnergy();
}

/** A tile within two of `home` that a step or two from it reaches, or `home`. */
function near([x, y]) {
  const { RegionManager } = Common.core;
  const within = Common.data.legacy.returnWithin;
  const tiles = [];
  for (let dx = -within; dx <= within; dx++) {
    for (let dy = -within; dy <= within; dy++) if (RegionManager.canMove(x, y, x + dx, y + dy, 0, 1, 1, null)) tiles.push([x + dx, y + dy]);
  }
  return tiles.length > 0 ? tiles[Math.floor(Math.random() * tiles.length)] : [x, y];
}

function record(player) {
  Common.chat(player, Common.CHAT.TRADE, Common.message("legacyRecord", {
    wins: Common.number(player, Scoreboard.WINS_ATTRIBUTE), losses: Common.number(player, Scoreboard.LOSSES_ATTRIBUTE),
  }));
}

/**
 * What the player still has on the ground of the arena copy goes with them, before the copy does. The Wiki of the old
 * arena (Duel Arena, "Outcome"): "Any Ranged weapons that fell to the ground were automatically returned to the owner."
 */
function takeFromGround(player, area) {
  const { ItemOnGroundManager } = Common.core;
  const lying = ItemOnGroundManager.ownedBy(player.getUsername()).filter((stack) => stack.getPrivateArea() === area);
  for (const stack of lying) ItemOnGroundManager.deregister(stack);
  WindowItems.hold(player, lying.map((stack) => stack.getItem().clone()));
  // What there was no room for: on the ground outside, or at the next login.
  if (!player.isLeavingWorld()) Common.api.emitCustomEvent("window-items:return", { player });
}

/** Who won. The quitter, on their way out, isn't told. */
function tellResult(fight, byDeath) {
  const { winner, quitter, players } = fight;
  for (const player of players) {
    if (player === quitter || player.hasLeftWorld()) continue;
    player.sendMessage(Common.message("won", { name: winner.getDisplayName() }));
    if (fight.inArena().includes(player)) fight.sendTime(player);
  }
  if (byDeath && !winner.hasLeftWorld()) winner.sendMessage(Common.message("over"));
}

/**
 * The kind of fight a duel with `mask` is. `on` hears what the duel's own state needs: `begun()`, `decided(loser)`, with
 * nobody when it is drawn, and `left(player)`.
 */
function mode(mask, on) {
  let overAt = null;
  const still = Rules.has(mask, "NO_MOVEMENT");
  return {
    own: true,
    still,
    label: "Legacy",
    mayForfeit: () => !Rules.has(mask, "NO_FORFEIT"),
    arrive: (_fight, player) => prepare(player, mask),
    spawn: (fight, player) => (still ? Common.data.legacy.still[fight.sides.get(player)] : fight.side(player).spawn),
    begun: () => on.begun(),
    /** The result: settled at once, and told in the order the captures have it. */
    record(fight, winner, loser, byDeath) {
      on.decided(loser);
      const told = byDeath ? 1 : 0;
      overAt = fight.elapsed + told;
      fight.timeLeft = 0;
      if (told) Common.later(told, () => tellResult(fight, byDeath));
      else tellResult(fight, byDeath);
      Common.later(told + 1, () => {
        for (const player of [winner, loser]) if (player && !player.hasLeftWorld()) record(player);
        if (winner.hasLeftWorld()) return;
        const sender = winner.getPacketSender();
        sender.sendSong(Common.data.music.silence);
        sender.sendJingle(Common.data.jingles.win);
      });
    },
    drawn: () => on.decided(null),
    died() {},
    /** Each tick after the end: the reminder that they may go. */
    after(fight) {
      const since = fight.elapsed - overAt - 1;
      if (overAt == null || since <= 0 || since % Common.data.legacy.leaveHint !== 0) return;
      for (const player of fight.inArena()) {
        player.sendMessage(Common.message(player === fight.winner ? "winnerMayLeave" : "loserMayLeave"));
      }
    },
    /** Out: their levels, Hitpoints and Prayer are back, as a death leaves them, and what they had on the ground. */
    left(fight, player) {
      player.resetAttributes();
      takeFromGround(player, fight.area);
      on.left(player);
    },
    exit: (fight, player) => near(fight.exits.get(player)),
  };
}

module.exports = { mode, near };
