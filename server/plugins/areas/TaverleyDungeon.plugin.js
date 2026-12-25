/**
 * Shared Taverley Dungeon key doors, Velrak's canonical dusty-key hand-out and the suits of
 * armour guarding the Cauldron of Thunder's prison door.
 *
 * The key doors are as rsprox 5fbe0e5802594c26bc370ccee2875537 (rev 243) has them: the jail key used on Velrak's cell
 * (t655), Open from inside it (t693-694) and Open on the dusty gate (t775-776). Each is walked through and shuts behind
 * the player (PASS_THROUGH_GATES in objects/Doors.plugin.js). Not recorded: the other cell, taken to be the same loc's
 * same door, and the gate from the dragons' side.
 */
const { hasKey, ownsStoredKey } = require("../items/KeyAvailability");
const { toldLately, noteRefusal } = require("../world/GuardRefusals");
const { createTalks } = require("../world/ScopedTalks");
const DOORS = [
  { id: 'DOOR_99', key: 'JAIL_KEY', tile: [2931, 9690, 0], inside: [2931, 9689, 0], freeExit: true, unlocks: 'You unlock the door.' },
  { id: 'DOOR_99', key: 'JAIL_KEY', tile: [2931, 9694, 0], inside: [2931, 9695, 0], freeExit: true, unlocks: 'You unlock the door.' },
  { id: 'GATE_57', key: 'DUSTY_KEY', tile: [2924, 9803, 0], inside: [2923, 9803, 0], freeExit: false, unlocks: 'You unlock the gate.' },
];
const LOCKS_BEHIND_MESSAGE = 'The door locks shut behind you.';
/**
 * Live (rsprox 3250 rev 233, 3279 rev 234): each Open on the prison door while a suit still
 * stands wakes the suit nearest the player instead of opening it - the suit loc is removed,
 * Suit of armour (5043) appears on its tile and attacks. "Suddenly the suit of armour comes to
 * life!" was sent for the first suit only. The door opens once no suit is left standing.
 * Neither the captures nor the Wiki tie it to a Druidic Ritual stage.
 */
const CAULDRON_PRISON_DOORS = [
  { id: 'PRISON_DOOR_4', tile: [2889, 9830, 0] },
  { id: 'PRISON_DOOR_3', tile: [2889, 9831, 0] },
];
/**
 * Each suit's stand, and the tile in front of it it steps out to before going for the player
 * (rsprox 3250: 9829 walks north to 9830, 9832 south to 9831, then east). The core's one-step
 * pursuit would aim at the blocked floor beside the alcove instead, and give up.
 */
const CAULDRON_SUITS = [
  { tile: [2887, 9829, 0], stepOut: [2887, 9830, 0] },
  { tile: [2887, 9832, 0], stepOut: [2887, 9831, 0] },
];
const CAULDRON_SUIT_TILES = CAULDRON_SUITS.map(suit => suit.tile);
const SUIT_AWAKENS_MESSAGE = 'Suddenly the suit of armour comes to life!';
/**
 * Live suits were still awake 167 and 267 ticks after waking (1702, 3279); when an unkilled
 * suit goes back is not captured, so it stands down after this long without a fight.
 */
const SUIT_AWAKE_MIN_TICKS = 300;
const SUIT_IDLE_TICKS = 10;
const SUIT_WANDER_RADIUS = 3;
/** How long a suit gets to step out before it goes for the player anyway. */
const SUIT_STEP_OUT_TICKS = 3;
/** Tile key -> the awake suit NPC; its loc is gone until the NPC dies or stands down. */
const awakeSuits = new Map();
const VELRAK_PAGE = 'Velrak the explorer';
/** The transcript's words -> live's (5fbe0e58 t660, t664). His chat heads are in quests/data/chathead-animations.json. */
const VELRAK_LINES = new Map([
  ["Thank you for rescuing me! It isn't very comfy in this cell.", "Thank you for rescuing me! It isn't very comfy in this cell!"],
]);
const VELRAK_OPTIONS = new Map([['Do I get a reward for freeing you?', 'Do I get a reward?']]);
const DUSTY_KEY_RECEIPT = 'sM-0Hv';

function at(location, [x, y, z]) {
  return (location?.getX?.() ?? location?.x) === x
    && (location?.getY?.() ?? location?.y) === y
    && (location?.getZ?.() ?? location?.z) === z;
}

const locationOf = event => event.location ?? event.object?.getLocation?.();

function doorAt(core, event) {
  return DOORS.find(door => event.objectId === core.ObjectIdentifiers[door.id] && at(locationOf(event), door.tile));
}

/** The door whose open leaf was clicked: it stands inside for the two ticks another player's opening lasts, with an Open of its own. */
function openLeafAt(core, event) {
  if (event.objectId !== core.ObjectIdentifiers.GATE) return undefined;
  return DOORS.find(door => at(locationOf(event), door.inside));
}

/** Whether the player is on the inner side of a cell's door: its doorway, or a tile beside the open leaf. */
function leavesCell(door, player) {
  const [, doorY] = door.tile, [, insideY] = door.inside;
  return door.freeExit && (player.getLocation().getY() - doorY) * (insideY - doorY) > 0;
}

/** Out of a cell without a key; false for a door that needs one from where the player stands. */
function letOut(door, player) {
  if (!leavesCell(door, player)) return false;
  player.sendMessage(LOCKS_BEHIND_MESSAGE);
  return true;
}

function unlock(api, door, player) {
  player.sendMessage(door.unlocks);
  // `taverley-dungeon:key-door` { player, key }: a locked door opened with its key (a league's "Unlock a gate
  // in Taverley Dungeon using the Dusty Key"); key is the identifier, "DUSTY_KEY".
  api.emitCustomEvent('taverley-dungeon:key-door', { player, key: door.key });
}

function checkDoorKey(api, event) {
  const core = api.core;
  if (event.handled) return;
  const leaf = openLeafAt(core, event);
  // Through another player's opening as through the door: out of a cell, or with the key.
  if (leaf && (leavesCell(leaf, event.player) || hasKey(api, event.player, core.ItemIdentifiers[leaf.key]))) return;
  const door = leaf ?? doorAt(core, event);
  if (!door || letOut(door, event.player)) return;
  if (hasKey(api, event.player, core.ItemIdentifiers[door.key])) return unlock(api, door, event.player);
  event.player.sendMessage('The door is locked.');
  event.handled = true;
}

/** A key used on its door is answered before the tick's movement, as Open is, so they step through on that tick. */
function routeKey(api, event) {
  const door = event.itemId === undefined ? undefined : doorAt(api.core, event);
  if (door && event.itemId === api.core.ItemIdentifiers[door.key]) event.operateBeforeMovement = true;
}

/** The pass-through gates open on `door:open` without asking checkDoorKey. */
function useKey(api, event) {
  const door = doorAt(api.core, event);
  if (!door || event.itemId !== api.core.ItemIdentifiers[door.key]) return;
  if (!letOut(door, event.player)) unlock(api, door, event.player);
  const request = { ...event, handled: false };
  api.emitCustomEvent('door:open', request);
  if (request.handled) event.handled = true;
}

function isVelrak(core, event) {
  return event.npcId === core.NpcIdentifiers.VELRAK_THE_EXPLORER
    && event.pages?.some(({ page }) => page === VELRAK_PAGE);
}

function answerVelrak(api, event) {
  const core = api.core;
  if (!isVelrak(core, event)) return null;
  const held = event.player.getInventory().contains(core.ItemIdentifiers.DUSTY_KEY)
    || ownsStoredKey(api, event.player, core.ItemIdentifiers.DUSTY_KEY);
  if (event.text === 'Without having a dusty key in the inventory:') return !held;
  if (event.text === 'With a dusty key in the inventory:') return held;
  return null;
}

/** His Talk-to, with an owner. */
function talkToVelrak(core, talks, event) {
  if (event.npcId === core.NpcIdentifiers.VELRAK_THE_EXPLORER) talks.play(event);
}

function wordVelrak(event) {
  if (event.playing?.page === VELRAK_PAGE) event.text = VELRAK_LINES.get(event.text) ?? event.text;
}

function wordVelraksMenu(event) {
  if (event.playing?.page !== VELRAK_PAGE) return;
  event.options = event.options.map(option => ({ ...option, text: VELRAK_OPTIONS.get(option.text) ?? option.text }));
}

function giveDustyKey(api, event) {
  const core = api.core;
  if (event.kind !== 'message' || event.stepId !== DUSTY_KEY_RECEIPT || !isVelrak(core, event)) return;
  event.handled = true;
  const inventory = event.player.getInventory();
  const key = core.ItemIdentifiers.DUSTY_KEY;
  const before = inventory.getAmount(key);
  if (before > 0 || ownsStoredKey(api, event.player, key)) {
    event.end = true;
    return;
  }
  if (inventory.getFreeSlots() < 1) {
    inventory.full();
    event.end = true;
    return;
  }
  inventory.adds(key, 1);
  if (inventory.getAmount(key) !== before + 1) {
    event.end = true;
    return;
  }
  event.box = { items: [key] };
}

function tileKey([x, y, z]) {
  return `${x},${y},${z}`;
}

function isCauldronPrisonDoor(core, event) {
  const location = event.location ?? event.object?.getLocation?.();
  return CAULDRON_PRISON_DOORS.some(door =>
    event.objectId === core.ObjectIdentifiers[door.id] && at(location, door.tile));
}

function standingSuit(core, tile) {
  if (awakeSuits.has(tileKey(tile))) return null;
  return core.MapObjects.get(core.ObjectIdentifiers.SUIT_OF_ARMOUR_2, new core.Location(...tile), null) ?? null;
}

function nearestStandingSuit(core, player) {
  const from = player.getLocation();
  let nearest = null;
  for (const tile of CAULDRON_SUIT_TILES) {
    const object = standingSuit(core, tile);
    if (!object) continue;
    const distance = from.getDistance(object.getLocation());
    if (!nearest || distance < nearest.distance) nearest = { tile, object, distance };
  }
  return nearest;
}

function restoreSuit(core, key, object) {
  awakeSuits.delete(key);
  core.ObjectManager.register(new core.GameObject(object.getId(), object.getLocation().clone(),
    object.getType(), object.getFace(), null), true);
}

function suitHasStoodDown(npc, ticks) {
  if (ticks < SUIT_AWAKE_MIN_TICKS || npc.isDyingFunction()) return false;
  const combat = npc.getCombat();
  return !combat.getTarget() && combat.ticksSinceAttacked() >= SUIT_IDLE_TICKS;
}

/** Puts the suit back once its NPC is gone (killed or removed), or after it stands down. */
function watchSuit(api, key, object, npc) {
  const { core } = api;
  let ticks = 0;
  const task = new core.Task(1, `taverley-suit:${key}`);
  task.execute = () => {
    ticks++;
    if (npc.isRegistered() && !suitHasStoodDown(npc, ticks)) return;
    task.stop();
    if (npc.isRegistered()) api.removeNpc(npc);
    restoreSuit(core, key, object);
  };
  core.TaskManager.submit(task);
}

/** The suit steps out of its alcove, then goes for the player. */
function stepOutAndAttack(core, npc, tile, player) {
  const { stepOut } = CAULDRON_SUITS.find(suit => tileKey(suit.tile) === tileKey(tile));
  npc.getMovementQueue().addFirstStep(new core.Location(...stepOut));
  let ticks = 0;
  const task = new core.Task(1, npc);
  task.execute = () => {
    const out = at(npc.getLocation(), stepOut);
    if (!out && ++ticks < SUIT_STEP_OUT_TICKS) return;
    task.stop();
    if (npc.isRegistered() && player.isRegistered()) npc.getCombat().attack(player);
  };
  core.TaskManager.submit(task);
}

function wakeSuit(api, event) {
  const { core } = api;
  if (event.handled || !isCauldronPrisonDoor(core, event)) return;
  const { player } = event;
  // The suits and their locs are the shared world's; an instanced copy opens normally.
  if (player.getPrivateArea?.()) return;
  const suit = nearestStandingSuit(core, player);
  if (!suit) return;
  const [x, y, z] = suit.tile;
  // rsprox 1702: an awake suit wanders a few tiles from its stand.
  const npc = api.spawnNpc({ id: core.NpcIdentifiers.SUIT_OF_ARMOUR, x, y, z, wanderRadius: SUIT_WANDER_RADIUS });
  if (!npc) return;
  event.handled = true;
  npc.__skipDefaultRespawn = true;
  if (awakeSuits.size === 0) player.sendMessage(SUIT_AWAKENS_MESSAGE);
  const key = tileKey(suit.tile);
  awakeSuits.set(key, npc);
  core.ObjectManager.deregister(suit.object, true);
  stepOutAndAttack(core, npc, suit.tile, player);
  watchSuit(api, key, suit.object, npc);
}

/** Slieve's refusal, recorded in ordinary worlds (rsprox 911612 t3228, 920215 t2653, 923786 t741): all on one tick. */
const SLIEVE_MESSAGE = 'Slieve wants you to stick to your Slayer assignments.';
const SLIEVE_LINE = "Hey, go and train somewhere else! I'm not having people mess with my dragons unless a Slayer Master's told them to do it.";
const SLIEVE_EXPRESSION = 'chatang3';
const SLIEVE_GUARD_KEY = 'taverley-black-dragons';

/** Slieve's upper black-dragon lair, including both baby groups; ground-floor dragons are public. */
function createBlackDragonArea(api) {
  const { Area, Boundary, CacheDefinitions, DialogueChainBuilder, NpcDialogue, NpcIdentifiers } = api.core;
  class BlackDragonLair extends Area {
    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      const name = (npc.getCurrentDefinition?.() ?? npc.getDefinition())?.getName();
      if (name !== "Black dragon" && name !== "Baby black dragon") return false;
      if (!this.getBoundaries().some(boundary => boundary.inside(npc.getLocation()))) return false;
      const request = { player, npc, onTask: false };
      api.emitCustomEvent("slayer:on-task", request);
      return !request.onTask;
    }

    canAttack(attacker, target) {
      if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
      if (!this.refusesOffTask(attacker, target)) return null;
      // He answers an attack of the player's own, a click or a swing back at a dragon that hit them (all three
      // recordings); a permission probe about any other target stays silent.
      const cycle = api.core.World.getProcessCycle();
      if (attacker.getCombat().getTarget() === target && !toldLately(attacker, SLIEVE_GUARD_KEY, cycle)) {
        noteRefusal(attacker, SLIEVE_GUARD_KEY, cycle);
        attacker.sendMessage(SLIEVE_MESSAGE);
        attacker.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
          new NpcDialogue(0, NpcIdentifiers.SLIEVE, SLIEVE_LINE, 'Slieve', CacheDefinitions.getSeqId(SLIEVE_EXPRESSION))));
      }
      return false;
    }
  }
  return new BlackDragonLair([new Boundary(2752, 2880, 9792, 9855, 1)]);
}

module.exports = {
  name: 'TaverleyDungeon',
  description: 'Taverley Dungeon\'s key doors, dusty key, animated suits of armour and Slieve\'s task-only black-dragon lair.',
  members: true,
  register(api) {
    api.registerArea(createBlackDragonArea(api));
    api.onCustomEvent('door:toggle', checkDoorKey.bind(null, api));
    api.onCustomEvent('door:toggle', wakeSuit.bind(null, api));
    api.onItemOnObject(useKey.bind(null, api), { noted: false });
    api.onObjectRoute(routeKey.bind(null, api));
    api.onNpcDialogueCondition(answerVelrak.bind(null, api));
    api.onCustomEvent('npc-dialogue:line', wordVelrak);
    api.onCustomEvent('npc-dialogue:menu', wordVelraksMenu);
    // Velrak's talk ends for a player who dies, teleports or is moved away, or whose chat another box takes (ours: no
    // public recording continues it).
    const talks = createTalks(api, [VELRAK_PAGE]);
    talks.listen('npc-dialogue:action', giveDustyKey.bind(null, api));
    talks.holdAll();
    api.onNpcInteraction(talkToVelrak.bind(null, api.core, talks));
  },
  _test: { awakeSuits, createBlackDragonArea },
};
