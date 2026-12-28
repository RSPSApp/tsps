"use strict";

/**
 * The Maggot King's corpse: Open-stomach or Take-eggs, as the Wiki's Loot mechanics section has it.
 *
 * The engine's death roll is suppressed (Instance.claimBossDrops), so the choice reads the generated
 * table itself: open-stomach rolls npc-drops.json's `maggot_king_2`, take-eggs rolls
 * `maggot_king` (the same table the old death roll used). Harvested loot goes into the pack, with
 * overflow at the player's feet for three hours (Wiki, 15 July 2026 update). The boss respawns shortly
 * after the corpse is used; it does not respawn while the corpse is waiting.
 *
 * Take-eggs' no-loot line is the Wiki's "The eggs pop as you try to take them."
 */
const Common = require("./Common.MaggotKing");
const Instance = require("./Instance.MaggotKing");

/** The generated tables keyed by the NPCs the importer maps them to. */
const OPEN_STOMACH_NPC = "MAGGOT_KING_CORPSE";
const TAKE_EGGS_NPC = "MAGGOT_KING";
/** Wiki (15 July 2026): Maggot King overflow remains for three hours. 0.6 s a tick. */
const OVERFLOW_TICKS = 3 * 60 * 60 * 10 / 6;
const NOTHING_LINE = "The eggs pop as you try to take them.";
/** picking_low: the player's animation as the corpse is used, on the click (live: 7 of 7). */
const PICKING_ANIMATION = 2282;
/**
 * Live: the loot (drop lines, inventory, sound) lands two ticks after the picking animation (7 of 7 kills; the
 * animation itself is on the click, or one tick after it when the player had to step first).
 */
const LOOT_DELAY_TICKS = 2;
/** The busy varbit goes on this many ticks after the click. */
const BUSY_DELAY_TICKS = 1;
/** araxxor_death_loot_player_01: the sound that goes with the loot, on the loot tick (live: 7 of 7 kills). */
const LOOT_SOUND = 9485;

let api = null;
let core = null;

function sessionOf(npc) {
  return npc?.__maggotKingCorpse ?? null;
}

/** The corpse this interaction belongs to: the lair's live session, unclaimed, same player. */
function validCorpse(npc, player) {
  const session = sessionOf(npc);
  return !!session && !session.ended && session.player === player && session.corpse === npc
    && !session.corpseClaimed;
}

/** Rolls the corpse's own generated table; `boss` makes the corpse's uniques take the boss multiplier. */
function roll(player, npcKey, boss = false) {
  const request = {
    player,
    npcId: core.NpcIdentifiers[npcKey],
    drops: [],
    source: "Maggot King",
  };
  if (boss) request.boss = true;
  api.emitCustomEvent("npc-drops:roll-table", request);
  return request.drops;
}

/**
 * Puts the harvested loot in the pack, or at the player's feet when it will not fit. When the player is leaving the
 * world or the lair (`leaving`), the lair copy is about to be destroyed with everything on its floor, so the overflow
 * goes to the exit tile outside, in no private area, where the player comes back to it.
 */
function give(player, drops, leaving = false) {
  const location = leaving ? Common.loc(Common.data.outside) : player.getLocation();
  const manager = api.getItemOnGroundManager();
  const area = leaving ? null : player.getPrivateArea?.() ?? null;
  const inventory = player.getInventory();
  api.emitCustomEvent("npc-drops:report", { player, npcId: core.NpcIdentifiers.MAGGOT_KING, drops });
  for (const drop of drops) {
    if (!Number.isInteger(drop?.itemId) || !(drop.amount > 0)) continue;
    const noteId = core.ItemDefinition.forId(drop.itemId).getNoteId();
    const itemId = drop.noted && noteId >= 0 && core.ItemDefinition.forId(noteId).isNoted() ? noteId : drop.itemId;
    const stackable = core.ItemDefinition.forId(itemId).isStackable();
    const item = new core.Item(itemId, drop.amount);
    // A stack already at the cap accepts only the room left; the remainder must reach the floor.
    const accepted = Math.max(0, Math.min(drop.amount, inventory.getAddableAmount(item)));
    if (accepted > 0) inventory.adds(itemId, accepted);
    const overflow = drop.amount - accepted;
    if (overflow <= 0) continue;
    if (!location) continue;
    const options = { ...drop.ground, despawnDelay: OVERFLOW_TICKS };
    if (stackable) {
      manager.registerLocation(player, new core.Item(itemId, overflow), location, area, options);
    } else {
      for (let index = 0; index < overflow; index++) {
        manager.registerLocation(player, new core.Item(itemId, 1), location, area, options);
      }
    }
  }
  inventory.refreshItems();
}

/**
 * The corpse plays npc_maggot_king_death_03 (13938, delay 60) as it is claimed and is removed
 * four ticks later; the boss returns six ticks after its removal (live: 7 of 7 kills).
 */
function finish(session, npc) {
  session.corpseClaimed = true;
  npc.performAnimation(new (core.Animation)(Common.data.combat.animations.corpse, 60));
  Common.later(Instance.RELOAD_DELAY_TICKS, () => {
    if (session.ended || session.corpse !== npc) return;
    session.removeCorpse();
    session.scheduleRespawn(session.corpseRespawn ?? Instance.CORPSE_RESPAWN_TICKS);
  });
}

function claim(event, npcKey, boss, { emptyLine = null } = {}) {
  const { player, npc } = event ?? {};
  if (!player || !npc || !validCorpse(npc, player)) return false;
  const session = sessionOf(npc);
  const drops = roll(player, npcKey, boss);
  // The kill's Deadman sigil comes with the harvest, whichever it is.
  api.emitCustomEvent("sigils:kill-drops", { player, npc, npcId: core.NpcIdentifiers.MAGGOT_KING, drops });
  player.performAnimation(new core.Animation(PICKING_ANIMATION));
  // The harvest is this roll, so pets, clue capacity, ironman rules and the collection log read it
  // here; the kill itself was already counted by Combat Achievements (countKill: false).
  // Live: the client's busy varbit is on from the tick after the click until the loot tick (7 of 7 off on the loot
  // tick; on at the click in 3 and a tick after it in 4).
  const deliver = (leaving = false) => {
    if (session.pendingLoot !== deliver) return;
    session.pendingLoot = null;
    const online = player.isRegistered();
    api.emitCustomEvent("npc-drops:roll", { player, npc, npcId: core.NpcIdentifiers.MAGGOT_KING, drops, countKill: false });
    api.emitCustomEvent("npc-drops:finalize", { player, drops });
    api.emitCustomEvent("sigils:dropped", { drops });
    if (online) {
      player.getPacketSender().sendVarbit(Common.BUSY_VARBIT, 0);
      player.getPacketSender().sendSound(LOOT_SOUND, 1, 0);
    }
    give(player, drops, leaving === true);
    if (online && emptyLine && drops.length === 0) player.sendMessage(emptyLine);
  };
  // A logout or shutdown before the loot tick delivers it from the session (Instance.closeOnLeave, Recovery.shutdown),
  // so the roll, the pack and the collection log are not lost with the corpse.
  session.pendingLoot = deliver;
  Common.later(BUSY_DELAY_TICKS, () => {
    if (session.pendingLoot === deliver && player.isRegistered()) player.getPacketSender().sendVarbit(Common.BUSY_VARBIT, 1);
  });
  Common.later(LOOT_DELAY_TICKS, () => deliver());
  finish(session, npc);
  return true;
}

function openStomach(event) {
  return claim(event, OPEN_STOMACH_NPC, true);
}

function takeEggs(event) {
  return claim(event, TAKE_EGGS_NPC, false, { emptyLine: NOTHING_LINE });
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.onNpcInteraction("Maggot King Corpse", {
    "Open-stomach": openStomach,
    "Take-eggs": takeEggs,
  });
}

module.exports = {
  attach,
  openStomach,
  takeEggs,
  OPEN_STOMACH_NPC,
  TAKE_EGGS_NPC,
  OVERFLOW_TICKS,
  NOTHING_LINE,
  PICKING_ANIMATION,
  LOOT_DELAY_TICKS,
  LOOT_SOUND,
  _test: { roll, give, validCorpse },
};
