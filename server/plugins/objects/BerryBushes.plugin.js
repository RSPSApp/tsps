/**
 * Wild redberry and cadava bushes (south-east of Varrock, Land's End):
 * https://oldschool.runescape.wiki/w/Redberry_bush_(wild),
 * https://oldschool.runescape.wiki/w/Cadava_bush_(wild)
 *
 * Each bush holds 2 berries. "Pick-from" takes one and steps the bush down a stage
 * (2 berries -> 1 berry -> empty); 200 ticks after a pick another berry grows back, one
 * stage at a time, until the bush is full again. An empty bush says "There are no berries
 * on this bush at the moment."
 *
 * As captured (rsprox recording 75, fai_varrock_redberrybush_2): the player faces the bush
 * and plays picking_low on the tick they arrive; a tick later come the berry and synth
 * sound 2581, with no chat message. A full inventory gets "Your inventory is too full to
 * pick the berries from the bush." instead.
 *
 * The farming-patch bushes share these names but not these ids, so their picks fall through.
 *
 * Romeo & Juliet's tailored cadava bush (fai_varrock_cadavabush_tailored 33183, 3264,3366) is one
 * bush per player: a multiloc on varbit cadavabush (6530), 0 two berries, 1 one, 2 none. A pick
 * plays like a wild bush's and steps the varbit (the user's capture Romeo&Juliet.bin ticks 922-927);
 * an empty one says "There are no berries on this bush. Maybe you should try another bush."
 * (rsprox.net recording 1001334). The quest fills it again ("berry-bushes:fill-tailored") as
 * the Apothecary asks for berries (Romeo&Juliet.bin tick 1074).
 * Ours: no recording shows its regrowth; it takes the wild bushes' REGROW_TICKS per berry
 * (1001334 shows it full again about 180 ticks after its last pick).
 */
const PICK_ANIMATION_NAME = "picking_low";
const REGROW_TICKS = 200;
const EMPTY_MESSAGE = "There are no berries on this bush at the moment.";
const FULL_INVENTORY_MESSAGE = "Your inventory is too full to pick the berries from the bush.";
const TAILORED_BUSH_ID = 33183;
const TAILORED_VARBIT = 6530;
const TAILORED_EMPTY_MESSAGE = "There are no berries on this bush. Maybe you should try another bush.";
/** Berries picked from the player's tailored bush (0-2), and the wall-clock time of the latest pick. */
const TAILORED_PICKED = "berry-bushes:tailored-cadava-picked";
const TAILORED_PICKED_AT = "berry-bushes:tailored-cadava-picked-at";
const TICK_MS = 600;

let core;
let TaskManager;
let bushes;
let pickAnimation;
/** Tile key -> { original, current, generation }, for bushes that are not full. */
const bushStates = new Map();
/** Tiles with a pick under way this tick, so one berry is not picked twice. */
const picking = new Set();

function tileKey(location) {
  return `${location.getX()},${location.getY()},${location.getZ()}`;
}

/** Bush name -> { stages: [2 berries, 1 berry, empty] loc ids, item }. */
function bushesByName() {
  const { ObjectIdentifiers, ItemIdentifiers } = core;
  bushes ??= new Map([
    ["Redberry bush", {
      stages: [ObjectIdentifiers.REDBERRY_BUSH_12, ObjectIdentifiers.REDBERRY_BUSH_13, ObjectIdentifiers.REDBERRY_BUSH_14],
      item: ItemIdentifiers.REDBERRIES,
    }],
    ["Cadava bush", {
      stages: [ObjectIdentifiers.CADAVA_BUSH, ObjectIdentifiers.CADAVA_BUSH_2, ObjectIdentifiers.CADAVA_BUSH_3],
      item: ItemIdentifiers.CADAVA_BERRIES,
    }],
  ]);
  return bushes;
}

/**
 * Runs `action` after `ticks`. Each task gets its own key: an unkeyed task matches any
 * TaskManager.cancelTasks(undefined), which would silently stop a bush's regrow.
 */
function later(ticks, action) {
  TaskManager.submit(new core.CountdownTask({}, ticks, action));
}

function stageOf(bush, object) {
  const id = object?.getId?.();
  return bush.stages.indexOf(id);
}

function bushFor(event) {
  const name = event.definition?.getName?.() ?? event.object?.getDefinition?.()?.getName?.();
  const bush = bushesByName().get(name);
  const stage = bush ? stageOf(bush, event.object) : -1;
  return stage < 0 ? null : { bush, stage };
}

/** Swaps the bush on the map for the given stage; the full stage restores the map's own loc. */
function setStage(state, bush, stage) {
  const { GameObject, ObjectManager } = core;
  const current = state.current;
  const next = stage === 0 ? state.original
    : new GameObject(bush.stages[stage], current.getLocation().clone(), current.getType(), current.getFace(), current.getPrivateArea());
  ObjectManager.deregister(current, true);
  ObjectManager.register(next, true);
  state.current = next;
}

/** One berry grows back REGROW_TICKS after the latest pick, then one more every REGROW_TICKS. */
function scheduleRegrow(key, state, bush) {
  const generation = ++state.generation;
  later(REGROW_TICKS, () => regrow(key, generation, bush));
}

function regrow(key, generation, bush) {
  const state = bushStates.get(key);
  // A newer pick restarted the timer.
  if (!state || state.generation !== generation) return;
  const stage = Math.max(0, stageOf(bush, state.current) - 1);
  setStage(state, bush, stage);
  if (stage === 0) bushStates.delete(key);
  else scheduleRegrow(key, state, bush);
}

/** The pick's second tick: the berry, the sound, and the bush one stage emptier. */
function finishPick(player, object, bush) {
  const key = tileKey(object.getLocation());
  picking.delete(key);
  if (!player.isRegistered()) return;
  const state = bushStates.get(key) ?? { original: object, current: object, generation: 0 };
  const stage = stageOf(bush, state.current);
  if (stage < 0 || stage >= bush.stages.length - 1) return;
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage(FULL_INVENTORY_MESSAGE);
    return;
  }
  player.getInventory().adds(bush.item, 1);
  core.Sounds.sendSound(player, core.Sound.PICK);
  bushStates.set(key, state);
  setStage(state, bush, stage + 1);
  scheduleRegrow(key, state, bush);
}

function tailoredPicked(player) {
  return Math.min(2, Math.max(0, Number(player.getAttribute(TAILORED_PICKED) ?? 0) || 0));
}

const REGROW_MS = () => REGROW_TICKS * TICK_MS;

/**
 * At login: the berries grown back while the player was away. TAILORED_PICKED_AT marks the start of the
 * regrow period in progress, so it moves on by every period credited here and a second login doesn't
 * count the same time again.
 */
function tailoredAfterAbsence(player) {
  const picked = tailoredPicked(player);
  if (picked <= 0) return 0;
  const at = Number(player.getAttribute(TAILORED_PICKED_AT) ?? 0) || 0;
  const grown = Math.max(0, Math.floor((Date.now() - at) / REGROW_MS()));
  if (grown > 0 && grown < picked) player.setAttribute(TAILORED_PICKED_AT, at + grown * REGROW_MS());
  return Math.max(0, picked - grown);
}

/** Ticks left in the regrow period that started at TAILORED_PICKED_AT (a full period after a pick). */
function ticksToNextBerry(player) {
  const at = Number(player.getAttribute(TAILORED_PICKED_AT) ?? 0) || 0;
  const left = Math.ceil((at + REGROW_MS() - Date.now()) / TICK_MS);
  return Math.min(REGROW_TICKS, Math.max(1, left));
}

function setTailored(player, picked) {
  player.setAttribute(TAILORED_PICKED, picked);
  player.getPacketSender().sendVarbit(TAILORED_VARBIT, picked);
  const key = (player.__tailoredBushKey ??= {});
  TaskManager.cancelTasks?.(key);
  if (picked > 0) {
    // The next berry when the period in progress ends, then one more every REGROW_TICKS.
    TaskManager.submit(new core.CountdownTask(key, ticksToNextBerry(player), () => {
      if (!player.isRegistered()) return;
      player.setAttribute(TAILORED_PICKED_AT, Date.now());
      setTailored(player, tailoredPicked(player) - 1);
    }));
  }
}

function restoreTailored({ player }) {
  setTailored(player, tailoredAfterAbsence(player));
}

function stopTailored({ player }) {
  TaskManager.cancelTasks?.(player.__tailoredBushKey ??= {});
}

function fillTailored({ player }) {
  setTailored(player, 0);
}

function pickTailored(player, object) {
  const picked = tailoredPicked(player);
  if (picked >= 2) {
    player.sendMessage(TAILORED_EMPTY_MESSAGE);
    return true;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage(FULL_INVENTORY_MESSAGE);
    return true;
  }
  if (player.__tailoredPicking) return true;
  player.__tailoredPicking = true;
  pickAnimation ??= new core.Animation(core.CacheDefinitions.getSeqId(PICK_ANIMATION_NAME) ?? -1);
  player.setPositionToFace(object.getLocation());
  player.performAnimation(pickAnimation);
  later(1, () => {
    player.__tailoredPicking = false;
    if (!player.isRegistered()) return;
    const now = tailoredPicked(player);
    if (now >= 2) return;
    if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage(FULL_INVENTORY_MESSAGE);
      return;
    }
    player.getInventory().adds(core.ItemIdentifiers.CADAVA_BERRIES, 1);
    core.Sounds.sendSound(player, core.Sound.PICK);
    player.setAttribute(TAILORED_PICKED_AT, Date.now());
    setTailored(player, now + 1);
  });
  return true;
}

function pickFromBush(event) {
  if (event.object?.getId?.() === TAILORED_BUSH_ID) return pickTailored(event.player, event.object);
  const found = bushFor(event);
  if (!found) return false;
  const { player, object } = event;
  const { bush, stage } = found;
  if (stage === bush.stages.length - 1) {
    player.sendMessage(EMPTY_MESSAGE);
    return true;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage(FULL_INVENTORY_MESSAGE);
    return true;
  }
  const key = tileKey(object.getLocation());
  if (picking.has(key)) return true;
  picking.add(key);
  pickAnimation ??= new core.Animation(core.CacheDefinitions.getSeqId(PICK_ANIMATION_NAME) ?? -1);
  player.setPositionToFace(object.getLocation());
  player.performAnimation(pickAnimation);
  later(1, () => finishPick(player, object, bush));
  return true;
}

module.exports = {
  name: "BerryBushes",
  description: "Wild redberry and cadava bushes near Varrock: Pick-from takes a berry, and bushes regrow one berry at a time.",
  register(api) {
    core = api.core;
    TaskManager = api.getTaskManager();
    api.onObjectInteraction("Redberry bush", { "Pick-from": pickFromBush });
    api.onObjectInteraction("Cadava bush", { "Pick-from": pickFromBush });
    api.persistAttribute(TAILORED_PICKED, 0);
    api.persistAttribute(TAILORED_PICKED_AT, 0);
    api.onPlayerLogin(restoreTailored);
    api.onPlayerLogout(stopTailored);
    api.onCustomEvent("berry-bushes:fill-tailored", fillTailored);
  },
};

module.exports._test = { pickFromBush, finishPick, bushStates, picking, REGROW_TICKS, TAILORED_PICKED, TAILORED_PICKED_AT, TAILORED_VARBIT, restoreTailored };
