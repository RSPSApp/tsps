"use strict";

/**
 * Goat hunting on Wyrmscraig (Wiki: Goat hunting, Goat Pit, Wyrmscraig Goat, Geoff). Take spikes from the supply,
 * line the pit, drive goats into it with a cattleprod, Telekinetic Grab or Dark Lure, then clear them out one a tick.
 *
 * The pit is every player's own: a multiloc on goat_pit_state, in varp 5706 beside the spikes, the number of goats
 * and whether Geoff has introduced himself. The goats are everybody's.
 *
 * The Wiki has the levels, capacities, experience, loot and some of the lines. "#10149" below is a rev 243 recording by
 * dkmako, as they describe it in that issue, tick by tick: the supplies, the lining, 6 goats prodded in and 23 dragged in
 * with Telekinetic Grab, 29 cleared, the goats' homes and Geoff's first talk. The rest is read off videos, frame by frame
 * (video id and time):
 * - Prod (#10149; -vwOJXV4JOE 4:10 and 6:33, wc0hPraqFVs 2:43 to 2:53): the goat runs, two tiles a tick from the tick
 *   after the prod, to the middle tile of the pit's side, screams a tick after it gets there, leaps in the tick after,
 *   and is counted two ticks later. A goat one or two rows beside the pit goes in as well.
 * - Spells (#10149; M6AFjSvRW3U 6:36 to 7:14, -vwOJXV4JOE 7:01 to 9:00): when the line from the goat to the caster
 *   crosses the pit, the goat is dragged to the side nearest to it, 30 client cycles a tile, and leaps a tick after it
 *   gets there. That is judged when the spell lands, so a pit lined while it is on its way will do.
 * - A pit without sharp spikes: the goat goes to the edge, turns to the pit and stops there (#10149, prodded).
 * - A goat on its way goes in and counts, also when the pit has filled up or its spikes have been broken meanwhile
 *   (-vwOJXV4JOE 7:41 to 8:08: 25 goats in a pit for 24).
 * - "BAAAAAH!", "Baaaaaaaaaaa!" and "Baaaa?" come only some of the time.
 * - Clearing (#10149; wc0hPraqFVs 2:03 to 2:14): the first goat on the click's own tick, breaking the spikes, then one a
 *   tick.
 *
 * Ours, as nothing shows them: how far a prod carries (five tiles: of the two goats in #10149 that missed the pit one ran
 * five and one four, both up to ground they can't cross), what a spell does to a goat that has no pit before it (it comes
 * up to five tiles closer), a full pit and Dark Lure doing as an unlined pit and Telekinetic Grab do, the line for having
 * no spikes, and Inspect on a lined pit without goats (the same line with 0).
 * Jagex's design post spoke of a failure rate of "roughly 15% at Level 60 Hunter". Nothing since the release shows
 * a well-aimed goat refusing, so there is none here.
 */
const C = require("./Context.Hunter"), { H } = C;
const { actionExperience } = require("../SkillActions");
const Grab = require("../TelekineticGrab");

const ATTRIBUTE = "hunter:goat-pit";
const LEVEL = 60;
const QUEST = "sheep_herder";
const PIT = 62343; // goat_pit
const VARBIT = { spikes: 15724, goats: 15725, state: 15726, introduced: 15727 };
const STATE = { empty: 0, lined: 1, one: 2, some: 3, full: 4 };
const MAX_COUNT = 63; // goat_pit_inpit is six bits

/** The pit's middle tile. It is three tiles wide, so the goats leap from two tiles off. */
const CENTRE = { x: 2572, y: 2195 };
const HALF_WIDTH = 1.5;
const EDGE = 2;

/** Wiki, Goat Pit: how many goats it holds, by Hunter level. */
const CAPACITY = [[93, 24], [85, 22], [77, 20], [69, 18], [0, 16]];
const DRIVE_XP = { prod: 20, spell: 10 };
const FUR_CHANCE = 1 / 4;
const PET_BASE = 40000;

const PUSH_TILES = 5;
/** How far off a spell on an NPC is cast from (NPCOptionPacketListener). */
const CAST_RANGE = 10;
/** A caster further off than this by the time the spell lands has gone. */
const PULL_RANGE = 15;
const STUCK_TICKS = 10;
const RESPAWN_TICKS = 9; // #10149: 29 of 29
/** Counted in #10149 and the videos: 8 of 15 prods, 5 of 11 leaps after one, 10 of 37 spells. */
const SHOUT_CHANCE = { prod: 1 / 2, leap: 1 / 2, spell: 1 / 4 };
const DRAG_CYCLES = 30; // a tile
const LINE_TICKS = 2;
const LEAP_AFTER = 1; // a tick after the goat is seen standing at the edge
const LEAP_TICKS = 2;
/** -vwOJXV4JOE 4:02: Telekinetic Grab "is a five tick cycle". */
const CAST_TICKS = 5;

/**
 * rsprox.net 1858 (rev 227, ticks 33510, 33875 and 34006, on implings): Dark Lure lands when Telekinetic Grab would, 46
 * client cycles after the cast and 10 more a tile. Its hit and the sound of it go out with the cast, that much later.
 */
const DARK_LURE = 15303;
const DARK_LURE_HIT = { graphic: 1884, height: 124, radius: 10 };
/**
 * #10149: a prodded goat leaps with 14461 (goat_hunting_jump_death), one dragged by Telekinetic Grab with 14463
 * (goat_hunting_telegrab_death). Dark Lure's is 14463 in Jagex's clip of the launch ("Wyrmscraig Launches July 29! (19)" on
 * the Wiki). 14450 is the player's: cattleprod_walkmerge, with a cattleprod in the hand.
 */
const SEQ = { prod: 14450, leap: 14461, draggedLeap: 14463, line: 14474, take: 832, sort: 827 };
const SOUND = { bleat: 12037, scream: 12042, lined: 12044, lureCast: 5059, lureHit: 5031, pickup: 2582 };
const ALL_OPTIONS = 0x1f;

const TEXT = {
  quest: "You must complete the Sheep Herder quest to use the Wyrmscraig Goat Pit.",
  noSpikes: "You need some wooden spikes to line the pit.", // ours
  lined: "You line the pit with wooden spikes.",
  replace: "You need to replace the spikes in the pit.",
  filled: "The pit is now filled with goats.",
  tooFull: "The pit is too full to hold another goat.",
  sorting: "You start sorting through the goat remains, breaking the spikes in the process.",
  cleared: "There are no more goat remains in the pit.",
  nothing: "There are no goat remains in the pit.",
  someoneElse: "Someone else is currently moving that goat!",
  unarmed: "You should use a cattleprod if you want to prod the goats.",
  wrongWeapon: "You don't think your current weapon would work as a cattleprod.",
  cattleprod: "You take a cattleprod.",
  haveCattleprod: "You don't feel like you need another cattleprod.",
  noSpace: "You don't have enough space to sort through the goat remains.",
  howMany: "How many sets of spikes would you like to take?",
  noRoomForCattleprod: "You don't have room to take a cattleprod.",
};

/**
 * Goats on the move: npc -> { player, npc, to, refused, xp, leap, due, leaping } for the ones bound for the pit, `refused`
 * when it wouldn't take them as they set off; { push, left } for the others; `until` the tick a dragged one gets there; `stuck`.
 */
const drives = new Map();
/** Spells on their way: { player, npc, due }. */
const flights = new Set();
/** The tick a player may next cast on a goat, and the cast they clicked before it. */
const nextCast = new Map();
const waiting = new Map();

// --- The player's pit

function pit(player) {
  let state = player.getAttribute(ATTRIBUTE);
  if (!state || typeof state !== "object" || Array.isArray(state)) player.setAttribute(ATTRIBUTE, state = {});
  return state;
}

const goatsIn = (player) => pit(player).goats | 0;

/** Boosts count for neither the capacity nor the experience (Wiki). */
function baseLevel(player) {
  return Math.max(LEVEL, Math.min(99, player.getSkillManager().getMaxLevel(H.core.Skill.HUNTER)));
}

function capacity(player) {
  const level = baseLevel(player);
  return CAPACITY.find(([from]) => level >= from)[1];
}

/** Wiki: 100 a goat at 60, 3 more a level up to 80 and 1 more a level from there, 179 at 99. */
function clearXp(player) {
  const level = baseLevel(player);
  return 100 + 3 * (Math.min(level, 80) - LEVEL) + Math.max(0, level - 80);
}

function look(player) {
  const goats = goatsIn(player);
  if (goats === 0) return pit(player).spikes ? STATE.lined : STATE.empty;
  if (goats >= capacity(player)) return STATE.full;
  return goats === 1 ? STATE.one : STATE.some;
}

function sync(player) {
  const state = pit(player), sender = player.getPacketSender();
  sender.sendVarbit(VARBIT.spikes, state.spikes ? 1 : 0);
  sender.sendVarbit(VARBIT.goats, Math.min(MAX_COUNT, goatsIn(player)));
  sender.sendVarbit(VARBIT.state, look(player));
  sender.sendVarbit(VARBIT.introduced, state.introduced ? 1 : 0);
}

function change(player, values) {
  Object.assign(pit(player), values);
  sync(player);
}

/** "player:world-input": a click on something in the world takes the place of a cast that waits; one in the inventory doesn't. */
function clicked({ player, packet }) {
  const inInventory = packet.type === "inventory_action" || packet.type === "widget_target" || packet.target?.kind === "inventory";
  const examine = packet.type === "ground_item_action" && packet.option?.toLowerCase() === "examine";
  if (!inInventory && !examine) waiting.delete(player);
}

function questDone(player) {
  if (C.questComplete(player, QUEST)) return true;
  player.sendMessage(TEXT.quest);
  return false;
}

/** #10149: the pit's and the goats' sounds go to the player alone. */
const synth = (player, soundId) => player.getPacketSender().sendSound(soundId, 1, 0);

const allowed = (player) => questDone(player) && C.requireLevel(player, LEVEL);

function box(player, dialogue) {
  player.getDialogueManager().startDialogues(new H.core.DialogueChainBuilder().add(dialogue));
}

// --- The supplies beside Geoff

/** #10149: the item, the line and the sound come on the animation's own tick. */
function take(player, id, amount, text) {
  C.cancel(player);
  player.performAnimation(new H.core.Animation(SEQ.take));
  player.getInventory().adds(id, amount);
  synth(player, SOUND.pickup);
  player.sendMessage(text);
}

function giveSpikes(player, amount) {
  const inventory = player.getInventory(), count = Math.min(amount, inventory.getFreeSlots());
  if (count <= 0) return void inventory.full();
  take(player, H.core.ItemIdentifiers.WOODEN_SPIKES, count,
    count === 1 ? "You take a set of wooden spikes." : `You take ${count} sets of wooden spikes.`);
}

function takeSpikes(amount, { player }) {
  if (questDone(player)) giveSpikes(player, amount);
  return true;
}

function takeSpikesX({ player, object }) {
  if (!questDone(player)) return true;
  player.setEnteredAmountAction({
    execute: (entered) => {
      const amount = Math.floor(Number(entered)) || 0;
      if (amount > 0 && C.active(player) && !player.busy() && C.nearby(player, object)) giveSpikes(player, amount);
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(TEXT.howMany);
  return true;
}

function takeCattleprod({ player }) {
  if (!questDone(player)) return true;
  const id = H.core.ItemIdentifiers.CATTLEPROD, inventory = player.getInventory();
  const refused = C.hasTool(player, id) ? TEXT.haveCattleprod : inventory.getFreeSlots() <= 0 ? TEXT.noRoomForCattleprod : null;
  if (refused) box(player, new H.core.ItemStatementDialogue(0, id, refused));
  else take(player, id, 1, TEXT.cattleprod);
  return true;
}

// --- The pit's options

function line({ player }) {
  if (!allowed(player)) return true;
  const spikes = H.core.ItemIdentifiers.WOODEN_SPIKES;
  if (!player.getInventory().contains(spikes)) {
    player.sendMessage(TEXT.noSpikes);
    return true;
  }
  // #10149: the line comes with the animation, the spikes and their sound two ticks later.
  const begun = C.begin(player, LINE_TICKS, SEQ.line, () => {
    if (look(player) !== STATE.empty || !C.exchange(player, [[spikes, 1]], [])) return;
    change(player, { spikes: true });
    synth(player, SOUND.lined);
  }, null, { reset: false });
  if (begun) player.sendMessage(TEXT.lined);
  return true;
}

/** Wooden spikes used on the pit: the same as Line. */
function use(event) {
  if (event.object?.getId() !== PIT || event.itemId !== H.core.ItemIdentifiers.WOODEN_SPIKES) return;
  if (look(event.player) !== STATE.empty) return;
  event.handled = true;
  line(event);
}

function inspect({ player }) {
  const goats = goatsIn(player), holds = capacity(player), { spikes } = pit(player);
  if (look(player) === STATE.empty) {
    player.sendMessage(`The pit is currently empty and needs lining with spikes. The pit can hold ${holds} goats.`);
  } else {
    player.sendMessage(`The pit contains ${goats} goat remains, out of ${holds}. ${spikes ? "The spikes are still sharp." : "The spikes need replacing."}`);
  }
  return true;
}

function check({ player }) {
  player.sendMessage(TEXT.nothing);
  return true;
}

function clear({ player }) {
  if (C.active(player) && !player.busy()) sortNext(player);
  return true;
}

const sortedOn = new WeakMap(); // player -> the tick they last cleared a goat on

/** The next goat now, unless one was cleared this tick already, and the one after it in a tick. */
function sortNext(player) {
  if (sortedOn.get(player) !== H.tick && !sortOne(player)) return;
  C.begin(player, 1, null, () => sortNext(player), null, { reset: false });
}

/** Clears one goat; returns whether to go on to the next. */
function sortOne(player) {
  const goats = goatsIn(player);
  if (goats <= 0) return false;
  const I = H.core.ItemIdentifiers;
  const loot = [[Math.random() < FUR_CHANCE ? I.WYRMSCRAIG_GOAT_FUR : I.GOAT_HORN, 1]];
  if (!C.catchExchange(player, [], loot)) {
    player.sendMessage(TEXT.noSpace);
    return false;
  }
  if (pit(player).spikes) player.sendMessage(TEXT.sorting);
  sortedOn.set(player, H.tick);
  change(player, { goats: goats - 1, spikes: false });
  player.performAnimation(new H.core.Animation(SEQ.sort));
  synth(player, SOUND.pickup);
  C.xp(player, clearXp(player), "goat", H.core.NpcIdentifiers.WYRMSCRAIG_GOAT, { petBase: PET_BASE });
  if (goats > 1) return true;
  box(player, new H.core.StatementDialogue(0, TEXT.cleared));
  return false;
}

// --- Driving the goats

const isGoat = (npc) => npc?.getId?.() === H.core.NpcIdentifiers.WYRMSCRAIG_GOAT;

/** Whether the player may move this goat now. Their own may be turned round until it is bound for the pit. */
function free(player, npc) {
  if (!C.available(npc)) return false;
  const drive = drives.get(npc);
  if (!drive) return true;
  if (drive.player !== player) player.sendMessage(TEXT.someoneElse);
  return drive.player === player && !drive.to && drive.until === undefined;
}

/** Why the player's pit won't take another goat; null when it will. */
function refusal(player) {
  if (!pit(player).spikes) return TEXT.replace;
  return goatsIn(player) >= capacity(player) ? TEXT.tooFull : null;
}

/** #10149: the sound always, the shout only sometimes. */
function bleat({ player, npc }, soundId, text, chance) {
  synth(player, soundId);
  if (Math.random() < chance) npc.forceChat(text);
}

/** Sends the goat running: `to` a tile beside the pit, or `push`ed a few tiles one way. */
function drive(player, npc, how) {
  // One of theirs, pushed on again, still takes this tick's steps: a prod a tick would hold it where it is.
  if (how.to || !drives.has(npc)) npc.getMovementQueue().reset();
  npc.setScriptedMovement(true);
  npc.getMovementQueue().setScriptedRun(true);
  drives.set(npc, { player, npc, stuck: 0, ...how });
}

/** Drags the goat by a spell: `to` a tile beside the pit, or closer to the caster. It stands there at once; clients see it glide. */
function drag(player, npc, how = {}) {
  const from = npc.getLocation();
  const end = how.to ? new H.core.Location(how.to.x, how.to.y, from.getZ()) : closer(npc, player.getLocation());
  const tiles = C.distance(from, end);
  npc.getMovementQueue().reset();
  npc.setScriptedMovement(true);
  if (tiles > 0) npc.exactMove(end, { endCycles: tiles * DRAG_CYCLES });
  drives.set(npc, { player, npc, stuck: 0, ...how, until: H.tick + tiles });
}

/** Up to PUSH_TILES tiles towards the caster, as far as nothing is in the way, and no further than beside them. */
function closer(npc, to) {
  let at = npc.getLocation();
  for (let i = 0; i < PUSH_TILES && C.distance(at, to) > 1; i++) {
    const next = at.transform(Math.sign(to.getX() - at.getX()), Math.sign(to.getY() - at.getY()));
    if (!npc.getMovementQueue().canWalkTo(next, at)) break;
    at = next;
  }
  return at;
}

function release(npc) {
  if (!drives.delete(npc)) return;
  npc.getMovementQueue().reset();
  npc.getMovementQueue().setScriptedRun(false);
  npc.setScriptedMovement(false);
  if (npc.getEnabledOps() === 0) npc.setEnabledOps(ALL_OPTIONS);
}

/** Straight away from the player; from the same or a diagonal tile, the way the player faces. */
function pushDirection(player, at) {
  const from = player.getLocation();
  const away = [Math.sign(at.getX() - from.getX()), Math.sign(at.getY() - from.getY())];
  if ((away[0] === 0) !== (away[1] === 0)) return away;
  const facing = player.getFacingDirection?.();
  const ahead = [Math.sign(facing?.getX?.() ?? 0), Math.sign(facing?.getY?.() ?? 0)];
  if ((ahead[0] === 0) !== (ahead[1] === 0)) return ahead;
  return away[0] !== 0 ? [away[0], 0] : [0, -1];
}

/** The tile a goat pushed `[dx, dy]` leaps from, or null when the pit isn't in front of it or is too far. */
function edgeAhead(at, [dx, dy]) {
  const edge = { x: CENTRE.x - EDGE * dx, y: CENTRE.y - EDGE * dy };
  const offX = edge.x - at.getX(), offY = edge.y - at.getY();
  const forward = offX * dx + offY * dy, sideways = Math.abs(offX * dy) + Math.abs(offY * dx);
  return forward >= 0 && forward <= PUSH_TILES && sideways <= Math.max(1, forward) ? edge : null;
}

/** The tile a pulled goat leaps from: the middle of the side nearest to it. */
function nearestEdge(at) {
  const dx = at.getX() - CENTRE.x, dy = at.getY() - CENTRE.y;
  return Math.abs(dx) >= Math.abs(dy)
    ? { x: CENTRE.x + EDGE * Math.sign(dx), y: CENTRE.y }
    : { x: CENTRE.x, y: CENTRE.y + EDGE * Math.sign(dy) };
}

/** Whether the straight line between two tiles meets the pit, its corners included. */
function crossesPit(from, to) {
  let enters = 0, leaves = 1;
  for (const [start, end, centre] of [[from.getX(), to.getX(), CENTRE.x], [from.getY(), to.getY(), CENTRE.y]]) {
    const low = centre - HALF_WIDTH - start, high = centre + HALF_WIDTH - start, length = end - start;
    if (length === 0) {
      if (low > 0 || high < 0) return false;
      continue;
    }
    enters = Math.max(enters, Math.min(low / length, high / length));
    leaves = Math.min(leaves, Math.max(low / length, high / length));
  }
  return enters <= leaves;
}

function prod({ player, npc }) {
  if (!isGoat(npc)) return false;
  if (!allowed(player)) return true;
  const weapon = player.getEquipment().getItems()[H.core.Equipment.WEAPON_SLOT]?.getId() ?? -1;
  if (weapon !== H.core.ItemIdentifiers.CATTLEPROD) {
    player.sendMessage(weapon > 0 ? TEXT.wrongWeapon : TEXT.unarmed);
    return true;
  }
  if (!free(player, npc)) return true;
  const at = npc.getLocation(), push = pushDirection(player, at), to = edgeAhead(at, push);
  C.cancel(player);
  player.performAnimation(new H.core.Animation(SEQ.prod));
  bleat({ player, npc }, SOUND.bleat, "BAAAAAH!", SHOUT_CHANCE.prod);
  drive(player, npc, to ? { to, refused: refusal(player) !== null, xp: DRIVE_XP.prod, leap: SEQ.leap } : { push, left: PUSH_TILES });
  return true;
}

// --- The spells

/** Dark Lure on its way: the spell itself sends the caster's part and the projectile. Returns the cycle it lands on. */
function lureVisuals(player, npc, target) {
  const { graphic, height, radius } = DARK_LURE_HIT, landing = Grab.impactCycles(player.getLocation(), target);
  player.getPacketSender().sendSound(SOUND.lureCast, 1, 0);
  npc.performGraphic(H.core.Graphic.delayed(graphic, landing, height));
  H.core.Sounds.playAreaSound({ soundId: SOUND.lureHit, source: npc, x: target.getX(), y: target.getY(), level: target.getZ(), loops: 1, delay: landing, radius });
  return landing;
}

/** Casts in place of what the player is doing here. A cast the game refuses (Dark Lure within its 17 ticks) lets it go on. */
function castNow({ player, consumeRunes }) {
  const action = H.actions.get(player);
  H.actions.delete(player);
  if (consumeRunes()) {
    action?.cancel?.();
    return true;
  }
  if (action) H.actions.set(player, action);
  return false;
}

/** Telekinetic Grab or Dark Lure on a goat. Telekinetic Grab clicked before the last cast is over waits for it. */
function cast(event) {
  const { player, npc, spellId } = event;
  if (!isGoat(npc) || spellId !== Grab.SPELL_ID && spellId !== DARK_LURE) return;
  event.handled = true;
  waiting.delete(player);
  H.core.TaskManager.cancelWalkToTasks(player.getIndex()); // still on the way to another goat, or to anything else
  if (!allowed(player) || !free(player, npc)) return;
  if (spellId === Grab.SPELL_ID && H.tick < (nextCast.get(player) ?? 0)) {
    waiting.set(player, { event, location: player.getLocation().clone() });
    return;
  }
  if (!castNow(event)) return;
  nextCast.set(player, H.tick + CAST_TICKS);
  const target = npc.getLocation().clone();
  player.setPositionToFace(target); // a cast that waited was clicked with the goat elsewhere
  const landing = spellId === Grab.SPELL_ID ? Grab.castVisuals(H.core, player, target) : lureVisuals(player, npc, target);
  flights.add({ player, npc, due: H.tick + Grab.impactTicks(landing) });
}

/** The goat may have wandered off since the click: then the player walks up to it first, as they do for a fresh click. */
function castWaited(event) {
  const { player, npc } = event;
  waiting.delete(player);
  if (!C.available(npc)) return;
  if (player.getLocation().isWithinDistance(npc.getLocation(), CAST_RANGE)) cast(event);
  else player.getMovementQueue().walkToEntity(npc, () => { if (!player.busy()) cast(event); }, CAST_RANGE, true, false, 1);
}

/** The ones that land first: a goat already on its way isn't cast at again. */
function processCasts() {
  for (const flight of flights) {
    if (H.tick < flight.due) continue;
    flights.delete(flight);
    land(flight);
  }
  for (const [player, { event, location }] of waiting) {
    if (!C.active(player) || player.busy() || !player.getLocation().equals(location)) waiting.delete(player);
    else if (H.tick >= (nextCast.get(player) ?? 0)) castWaited(event);
  }
}

/** The spell reaches the goat: it comes towards the caster, into the pit when that lies between them. */
function land({ player, npc }) {
  if (!C.active(player) || C.distance(player.getLocation(), npc.getLocation()) > PULL_RANGE || !free(player, npc)) return;
  const at = npc.getLocation(), from = player.getLocation();
  bleat({ player, npc }, SOUND.bleat, "Baaaa?", SHOUT_CHANCE.spell);
  if (crossesPit(at, from)) drag(player, npc, { to: nearestEdge(at), refused: refusal(player) !== null, xp: DRIVE_XP.spell, leap: SEQ.draggedLeap });
  else drag(player, npc);
}

// --- Every tick

/** The next step from `at`: straight at the edge tile, or round what stands there; null when it can't step. */
function nextStep(state, at) {
  const wanted = state.to ? [Math.sign(state.to.x - at.getX()), Math.sign(state.to.y - at.getY())] : state.push;
  const tries = state.to ? [wanted, [wanted[0], 0], [0, wanted[1]]] : [wanted];
  return tries.find(([dx, dy]) => (dx !== 0 || dy !== 0) && state.npc.getMovementQueue().canWalkTo(at.transform(dx, dy), at)) ?? null;
}

function walk(state) {
  const { npc } = state, queue = npc.getMovementQueue(), start = npc.getLocation();
  queue.reset();
  let at = start, steps = 0;
  while (steps < 2 && state.left !== 0) {
    const step = nextStep(state, at);
    if (!step) break;
    at = at.transform(...step);
    queue.walkStep(at.getX() - start.getX(), at.getY() - start.getY());
    if (state.left) state.left--;
    steps++;
  }
  state.stuck = steps > 0 ? 0 : state.stuck + 1;
}

function processDrive(state) {
  const { player, npc, to } = state;
  if (state.leaping) {
    if (H.tick >= state.due) arrive(state);
    return;
  }
  if (H.tick < state.until) return;
  const at = npc.getLocation();
  if (!to) {
    // A dragged one is there; a running one stops where it can't go on, or after its last tile.
    if (state.until === undefined) walk(state);
    if (state.until !== undefined || state.stuck > 0) release(npc);
    return;
  }
  if (at.getX() !== to.x || at.getY() !== to.y) {
    walk(state);
    if (state.stuck > STUCK_TICKS) release(npc);
    return;
  }
  if (state.due === undefined) {
    npc.setPositionToFace(new H.core.Location(CENTRE.x, CENTRE.y, at.getZ()));
    const refused = state.refused && refusal(player); // the player may have lined it meanwhile
    if (refused) {
      player.sendMessage(refused);
      release(npc);
      return;
    }
    state.due = H.tick + LEAP_AFTER;
    npc.setEnabledOps(0); // #10149, until it is home again
    if (state.until === undefined) bleat(state, SOUND.scream, "Baaaaaaaaaaa!", SHOUT_CHANCE.leap);
  } else if (H.tick >= state.due) {
    state.leaping = true;
    state.due = H.tick + LEAP_TICKS;
    npc.performAnimation(new H.core.Animation(state.leap));
  }
}

/** The goat is in the pit. */
function arrive({ player, npc, xp }) {
  release(npc);
  C.hide(npc, RESPAWN_TICKS);
  // Off the edge tile at once, or it would hold up the next goat.
  npc.moveTo(npc.getSpawnPosition());
  change(player, { goats: goatsIn(player) + 1, trapped: true });
  player.getSkillManager().addExperiences(H.core.Skill.HUNTER, actionExperience(H.api, player, "HUNTER", null, xp));
  if (goatsIn(player) >= capacity(player)) player.sendMessage(TEXT.filled);
}

function process() {
  processCasts();
  for (const state of [...drives.values()]) {
    if (!state.npc.isRegistered()) drives.delete(state.npc);
    else processDrive(state);
  }
}

// --- Geoff

const GEOFF_CONDITIONS = {
  "If the player has never trapped goats before:": (player) => !pit(player).trapped,
  "If the player has trapped goats before first speaking to Geoff:": (player) => pit(player).trapped === true,
  "If the player has not yet completed Sheep Herder:": (player) => !C.questComplete(player, QUEST),
  "If the player has completed Sheep Herder:": (player) => C.questComplete(player, QUEST),
};
/**
 * #10149: he has introduced himself as the player's last line opens, so once they are past the line before it. The other
 * talk isn't in the recording: from its last line. (The lines after a condition are all prepared at once, so not from here.)
 */
const LAST_BEFORE_INTRODUCED = ["Once ye've got goats in t'pit", "Ha! I'm just pullin' yer leg"];
/** The heads' animations in his first talk (#10149), by how each line starts. */
const HEADS = [["Ah, what'm'ah gonna do", 610], ["Is there anything I can do to help?", 588], ["Hrm... ye are an outsider", 555],
  ["I have experience herding sheep", 589], ["Aye? Well, I s'pose", 589], ["How can goats be a problem?", 554],
  ["When there's too bleedin' many", 605], ["As yer can see, on this hill", 591], ["Best plan o' action", 590],
  ["So how does goat herding come into this?", 588], ["You herd the goats into the pit", 589], ["There's a pile o' spikes right 'ere", 589],
  ["The other pile 'ere", 591], ["Telly knee rectric grab? Dark le hure?", 594], ["So I just prod the goats into the pit?", 588],
  ["Aye, but the pit can only hold", 613], ["Once ye've got goats in t'pit", 591], ["So, line the pit with spikes, herd", 568],
  ["Aye, ye could reduce me speech", 615]];

const isGeoff = (npcId) => npcId === H.core.NpcIdentifiers.GEOFF;

function geoffVariant({ player, npcId }) {
  if (!isGeoff(npcId)) return null;
  return pit(player).introduced ? "subsequent-conversations" : "first-interaction";
}

function geoffCondition({ player, npcId, text }) {
  return isGeoff(npcId) ? GEOFF_CONDITIONS[String(text ?? "").trim()]?.(player) ?? null : null;
}

function geoffLine(event) {
  if (!isGeoff(event.npcId)) return;
  const text = String(event.text ?? ""), head = HEADS.find(([start]) => text.startsWith(start));
  if (head) event.expression = head[1];
  if (LAST_BEFORE_INTRODUCED.some((start) => text.startsWith(start))) event.after = () => change(event.player, { introduced: true });
}

/** Transcript: this line is a text box. */
function geoffMessage(event) {
  if (event.kind === "message" && isGeoff(event.npcId)) event.box = { statement: true };
}

// --- The spikes, levels, and coming and going

const refusedAll = new WeakMap(); // player -> the tick of the last Deposit inventory that was told so

/** Wiki, Wooden spikes: they can't be banked. Deposit inventory asks for every slot that isn't locked, and says it once. */
function canBank(event) {
  const { player, item, quiet, bulk } = event;
  if (item?.getId?.() !== H.core.ItemIdentifiers.WOODEN_SPIKES) return;
  event.allow = false;
  if (quiet || bulk && refusedAll.get(player) === H.tick) return;
  if (bulk) refusedAll.set(player, H.tick);
  player.sendMessage("A magical force prevents you from banking this item!");
}

/** A level can make room in a full pit, which then no longer looks full. */
function levelUp({ player, skill }) {
  if (skill === H.core.Skill.HUNTER) sync(player);
}

function login({ player }) {
  sync(player);
}

/** The player's goats and spells go with them; the pit stays as it is. */
function cleanup({ player }) {
  waiting.delete(player);
  nextCast.delete(player);
  for (const flight of flights) if (flight.player === player) flights.delete(flight);
  for (const state of [...drives.values()]) if (state.player === player) release(state.npc);
}

module.exports = {
  ATTRIBUTE, VARBIT, takeSpikes, takeSpikesX, takeCattleprod, line, use, inspect, check, clear, prod, cast, clicked, process,
  capacity, clearXp, crossesPit, nearestEdge, edgeAhead, geoffVariant, geoffCondition, geoffLine, geoffMessage, canBank, levelUp, login,
  cleanup,
};
