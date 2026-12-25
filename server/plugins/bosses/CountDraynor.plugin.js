// OSRS rsprox 105381 and 105341 (the current game), 3275 and 1710: the coffin raises the Count;
// the stairs alone never start combat.
const Banks = require("./Banks.Bosses");
const PlayerHitSounds = require("../combat/PlayerHitSounds.plugin");
let pluginApi;
const encounters = new WeakMap();
const countStates = new WeakMap();
/** The tick from which a player's feet can burn again. */
const nextBurns = new WeakMap();
const ATTR_PENDING_INSTANCE = "count_draynor:pending_instance";
// Mod Ash (Count Draynor wiki page): Hitpoints and drained levels return a point every 5 ticks.
const RESTORE_TICKS = 5;
// The same source: garlic takes 10 Attack, 10 Strength, 40 Defence and 10 Hitpoints, each one
// again as soon as it is full, while the player is attacking. Indices of the NPC's stats.
const GARLIC_DRAINS = [{ stat: 0, levels: 10 }, { stat: 1, levels: 10 }, { stat: 2, levels: 40 }];
const GARLIC_HITPOINTS = 10;
const GARLIC_MESSAGE = "The vampyre seems to be weakened by the garlic you're carrying.";
const SEALED_MESSAGE = "The coffin is sealed shut.";
const OCCUPIED_MESSAGE = "You should probably deal with the vampyre!";
/** The invisible loc standing in for the coffin while the rising Count's model holds it. */
const RISING_COFFIN_LOC = 26209;
// rsprox 105381, 105341, 105337: stepping on candles burns two ticks later, and at most once in
// eight, so standing on them burns every eight ticks. No damage.
const BURN_DELAY = 2;
const BURN_INTERVAL = 8;
const BURN_MESSAGE = "The candles on the floor burn your feet!";
const BURN_YELPS = ["Eeek!", "Gah!", "Ow!", "Oooch!"];
const CRYPT = { minX: 3072, maxX: 3084, minY: 9766, maxY: 9779, z: 0 };
// rsprox 3275, 1710: the lid opens 2 ticks after the player reaches the coffin. The coffin
// handler here runs the tick after arrival (measured over the agent MCP), so 1 tick lands on 2.
const OPEN_DELAY = 1;

function later(key, ticks, action) {
  const { TaskManager, CountdownTask } = pluginApi.core;
  TaskManager.submit(new CountdownTask(key, ticks, action));
}

function climbManorStairs(request) {
  if (request.handled) return;
  const { ObjectIdentifiers: O, Location } = pluginApi.core;
  if (request.objectId !== O.STAIRS_11 && request.objectId !== O.STAIRS_12) return;
  const entering = request.objectId === O.STAIRS_11;
  if (entering) request.player.setAttribute(ATTR_PENDING_INSTANCE, true);
  // rsprox 105381, 105341, 1710: the two-wide stairs keep the column climbed from, and put
  // the player down clear of the candles.
  const column = Math.min(1, Math.max(0, request.player.getLocation().getX() - (entering ? 3115 : 3077)));
  // Staircases are walked; live plays no climb animation (bug report 2026-12-05). The custom
  // event carries no object, so Ladders cannot tell these are stairs: say so.
  pluginApi.emitCustomEvent(entering ? "ladders:climbDown" : "ladders:climbUp", {
    player: request.player,
    destination: entering ? new Location(3077 + column, 9771, 0) : new Location(3115 + column, 3356, 0),
    animate: false,
  });
  request.handled = true;
}

/** "count-draynor:arriving" { player }: a teleport into the crypt gets its own instance too. */
function arriving({ player }) {
  player.setAttribute(ATTR_PENDING_INSTANCE, true);
}

/** Ours: a death in the crypt leaves the grave at the top of its stairs, in the manor. */
function graveOutside(request) {
  if (encounters.has(request.player)) request.tile = { x: 3115, y: 3356, z: 0 };
}

function cryptBoundary() {
  return new pluginApi.core.Boundary(CRYPT.minX, CRYPT.maxX, CRYPT.minY, CRYPT.maxY, CRYPT.z);
}

function onCandles(tile) {
  const { MapObjects, ObjectIdentifiers: O } = pluginApi.core;
  return Boolean(MapObjects.get(O.CANDLES_9, tile, null) || MapObjects.get(O.CANDLES_10, tile, null));
}

function burn(player) {
  if (player.isRegistered?.() === false || !cryptBoundary().inside(player.getLocation())) return;
  player.sendMessage(BURN_MESSAGE);
  player.forceChat(BURN_YELPS[pluginApi.core.Misc.getRandom(BURN_YELPS.length - 1)]);
  PlayerHitSounds.playOwnHurtSound(player);
}

function burnFeet(player) {
  const tick = pluginApi.core.World.getProcessCycle();
  if (tick < (nextBurns.get(player) ?? 0) || !onCandles(player.getLocation())) return;
  nextBurns.set(player, tick + BURN_INTERVAL);
  later(null, BURN_DELAY, () => burn(player));
}

/** The basement while no fight holds the player: only the candles. */
function createCrypt() {
  const { Area } = pluginApi.core;
  return new (class DraynorCrypt extends Area {
    process(mobile) {
      if (mobile.isPlayer()) burnFeet(mobile);
    }
  })([cryptBoundary()]);
}

function applyDrains(npc, state) {
  const stats = state.baseStats.map((level, stat) => level - (state.drained[stat] ?? 0));
  npc.setCombatOverride(state.drained.some(Boolean) ? { stats } : null);
}

function weakenWithGarlic(player, npc, state) {
  const { ItemIdentifiers: I } = pluginApi.core;
  if (player.getInventory().getAmount(I.GARLIC) <= 0) return;
  // The same source: magic counts only when autocast.
  const combat = player.getCombat();
  const cast = combat.getCastSpell?.();
  if (cast && cast !== combat.getAutocastSpell?.()) return;
  let lowered = false;
  for (const { stat, levels } of GARLIC_DRAINS) {
    if (state.drained[stat]) continue;
    state.drained[stat] = Math.min(levels, state.baseStats[stat]);
    if (stat === 0) player.sendMessage(GARLIC_MESSAGE);
    lowered = true;
  }
  if (lowered) applyDrains(npc, state);
  // Silent: no capture shows a hitsplat for it.
  if (npc.getHitpoints() === npc.getMaxHitpoints()) npc.setHitpoints(Math.max(1, npc.getHitpoints() - GARLIC_HITPOINTS));
}

function restore(npc, state) {
  npc.heal(1);
  if (!state.drained.some(Boolean)) return;
  state.drained = state.drained.map((levels) => Math.max(0, (levels ?? 0) - 1));
  applyDrains(npc, state);
}

function processCount(player, npc) {
  const state = countStates.get(npc);
  if (!state || npc.getHitpoints() <= 0) return;
  const tick = pluginApi.core.World.getProcessCycle();
  if (tick >= state.nextRestore) {
    restore(npc, state);
    state.nextRestore = tick + RESTORE_TICKS;
  }
  if (player.getCombat().getTarget() === npc) weakenWithGarlic(player, npc, state);
}

function createEncounter(player) {
  const { PrivateArea } = pluginApi.core;
  return new (class CountDraynorArea extends PrivateArea {
    constructor() {
      super([cryptBoundary()]);
      this.owner = player;
      this.npc = null;
    }
    process(mobile) {
      if (mobile === this.owner) burnFeet(mobile);
      else if (mobile === this.npc) processCount(this.owner, mobile);
    }
    canAttack(attacker, target) {
      return (attacker === this.owner && target === this.npc) ||
        (attacker === this.npc && target === this.owner) ? null : false;
    }
    postLeave(mobile, logout) {
      if (mobile === this.owner) encounters.delete(this.owner);
      super.postLeave(mobile, logout);
    }
    destroy() {
      if (this.isDestroyed() || this.destroying) return;
      this.destroying = true;
      for (const entity of [...this.entities]) {
        if (entity !== this.owner) pluginApi.removeNpc(entity);
      }
      super.destroy();
    }
  })();
}

function coffinObject(source, id) {
  return new pluginApi.core.GameObject(id, source.getLocation().clone(), source.getType(), source.getFace(), null);
}

/** rsprox 105381, 105337: a message box, not a game message. */
function sealedBox(player) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = pluginApi.core;
  player.getDialogueManager().startDialogues(
    new DialogueChainBuilder().add(new StatementDialogue(0, SEALED_MESSAGE)).add(new EndDialogue(1)));
}

function openCoffin({ player, object }) {
  const complete = { player, key: "vampyre_slayer", complete: null };
  const started = { player, key: "vampyre_slayer", started: null };
  pluginApi.emitCustomEvent("quest:is-complete", complete);
  pluginApi.emitCustomEvent("quest:is-started", started);
  if (complete.complete || !started.started) {
    sealedBox(player);
    return true;
  }
  if (encounters.has(player)) {
    player.sendMessage(OCCUPIED_MESSAGE);
    return true;
  }
  const { ObjectIdentifiers: O, NpcIdentifiers: N, Animation } = pluginApi.core;
  const area = createEncounter(player);
  encounters.set(player, area);
  area.enter(player);
  const display = (id) => player.getPacketSender().sendObject(coffinObject(object, id));
  // No player animation; every later step keeps its captured gap from the lid.
  later(area, OPEN_DELAY, () => { if (!area.isDestroyed()) display(O.COFFIN_9); });
  later(area, OPEN_DELAY + 4, () => {
    if (area.isDestroyed()) return;
    // rsprox 105381, 105341: the rising Count's model holds the coffin and its lid.
    display(RISING_COFFIN_LOC);
    area.npc = pluginApi.spawnNpc({ id: N.COUNT_DRAYNOR_2, x: 3077, y: 9775, z: 0, owner: player, ownerOnly: true });
    area.add(area.npc);
    area.npc.performAnimation(new Animation(3114));
  });
  later(area, OPEN_DELAY + 9, () => {
    if (area.isDestroyed()) return;
    if (area.npc) pluginApi.removeNpc(area.npc);
    area.npc = pluginApi.spawnNpc({ id: N.COUNT_DRAYNOR, x: 3078, y: 9774, z: 0, owner: player, ownerOnly: true });
    area.add(area.npc);
    area.npc.performAnimation(new Animation(3115));
    countStates.set(area.npc, {
      baseStats: [...area.npc.getCurrentDefinition().getStats()],
      drained: [0, 0, 0],
      nextRestore: pluginApi.core.World.getProcessCycle() + RESTORE_TICKS,
    });
    // The coffin is closed again as he stands clear of it.
    display(O.COFFIN_46);
  });
  // The risen Count holds 3115 for its spawn tick and first swings on the next one.
  later(area, OPEN_DELAY + 10, () => {
    if (!area.isDestroyed() && area.npc?.isRegistered?.() !== false) area.npc?.getCombat().attack(player);
  });
  return true;
}

function garlicDamage(player, damage) {
  const target = player.getCombat?.().getTarget?.();
  if (!countStates.has(target)) return damage;
  return player.getInventory().getAmount(pluginApi.core.ItemIdentifiers.GARLIC) > 0 ? damage + 1 : damage;
}

function countDied({ npc }) {
  if (!countStates.has(npc)) return;
  npc.__skipDefaultRespawn = true;
  // The owner stays in the basement and can leave by its ordinary staircase.
}

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  npcIds.add(pluginApi.core.NpcIdentifiers.COUNT_DRAYNOR);
}

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: "Count Draynor",
  restingStyle: "melee",
  bank: Banks.DRAYNOR_VILLAGE,
  lair: CRYPT,
  // The quest's fight: staked, he does not rise again.
  quest: "Vampyre Slayer",
  calledBy: { object: "Coffin", option: "Open" },
  entrance: { object: "Stairs", tile: [3115, 3356, 0], options: { public: "Climb-down" } },
  exit: { object: "Stairs", option: "Climb-up" },
};

module.exports = {
  bossFight,
  name: "CountDraynor",
  description: "Count Draynor's coffin fight: the coffin raises him, with regeneration, garlic weakness and his hit modifiers, and the candles of his crypt.",
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    pluginApi = api;
    api.onCustomEvent("ladders:climb", climbManorStairs);
    api.onCustomEvent("count-draynor:arriving", arriving);
    api.onCustomEvent("gravestones:grave-location", graveOutside);
    api.onObjectFirstClick(api.core.ObjectIdentifiers.COFFIN_46, openCoffin);
    api.registerArea(createCrypt());
    api.registerMeleeHitModifier(garlicDamage);
    api.registerRangedHitModifier(garlicDamage);
    api.registerMagicHitModifier(garlicDamage);
    api.onNpcDeath(countDied);
  },
  _test: { arriving, ATTR_PENDING_INSTANCE },
};
