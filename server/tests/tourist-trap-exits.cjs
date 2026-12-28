// Shared by tourist-trap-exits-*.test.cjs: every talk and scene of The Tourist Trap, and every way out of one.
//
// Each talk is played once undisturbed, then again for each of its steps (a line or menu waiting for an answer, or a tick
// of a scene) with one exit at that step. Ours, as no public recording shows a player leaving any of them: the player is
// let go, nothing more happens to one who is elsewhere, and the quest goes on to where the undisturbed talk ends.
//
// Every step of every talk with every exit takes a quarter of an hour, so a plain run leaves each talk by each exit at two
// of its steps, others for each exit; TOURIST_TRAP_EXITS=all plays them all.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const tt = require("./tourist-trap-harness.cjs");
const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const { h, setup, enter, where, train, letGo, walk, LEAVING, useOnLoc, useOnItem, useOnNpc, clickLoc } = tt;

const EVERY_STEP = process.env.TOURIST_TRAP_EXITS === "all";
const LUMBRIDGE = [3222, 3218, 0], FULL = 28, SETTLE = 14, MAX_STEPS = 120;
const CELLS = new Set(["3285,3034,0", "3290,9435,0"]);
const GUARD = 4667, SPADE = "SPADE";
const DESERT = ["DESERT_SHIRT", "DESERT_ROBE", "DESERT_BOOTS"], MATERIALS = ["TECHNICAL_PLANS", "HAMMER", "BRONZE_BAR"];
const QUEST_ITEMS = [...DESERT, ...MATERIALS, "SLAVE_SHIRT", "SLAVE_ROBE", "SLAVE_BOOTS", "METAL_KEY", "BEDABIN_KEY", "SAILING_BOOK",
  "PROTOTYPE_DART_TIP", "PROTOTYPE_DART", "BRONZE_DART", "FEATHER", "TENTI_PINEAPPLE", "BARREL", "ANA_IN_A_BARREL", "WROUGHT_IRON_KEY", "COINS", "ROCK_4"];
const AGREED = { "the-tourist-trap:driver-agreed": true };
const SIAD_DONE = { "the-tourist-trap:searched-bookcase": true, "the-tourist-trap:distracted-siad": true };
const SHABIM = [3172, 3026, 0], AT_SLAVE = [3302, 3028, 0], AT_CAVE = [3279, 9415, 0], OFFICE = [3291, 3031, 1], ANVIL = [3171, 3047, 0];
const CART = [3302, 9417, 0], EAST = [3319, 9431, 0], BY_ANA = [3302, 9465, 0], LIFT = [3292, 9424, 0], WINCH = [3280, 3018, 0], WAGON = [3286, 3022, 0];
const PASS = tt.PASS, TENT = [3169, 3045, 0], IN_TENT = [3169, 3046, 0], CELL_GATE = [3292, 9435, 0];
const talkTo = (npc, tile) => ({ cast: [[npc, tile]], open: (f) => h.talk(f, f.npcs[0]) });
const click = (at, id, tile, option = 2) => ({ at, open: (f) => clickLoc(f, id, tile, option) });
const YARD = [3276, 3022, 0], AT_WINDOW = [3284, 3034, 0];
const withAna = { robes: true, items: ["ANA_IN_A_BARREL"] };
const PICK = ["Yeah, okay, let's give it a go.", "Yeah, I'll give it another go.", "Yes, I'll trade."];
const JOKES = ["Nice cart.", "One wagon wheel says to the other, 'I'll see you around'.", "'One good turn deserves another'", "Fired... no, shot perhaps!",
  "In for a penny in for a pound.", "Well, you see, it's like this..."];

/**
 * name -> how it is begun; `picks` answer its menus; `roll` is what Math.random gives. Without its items it goes no further
 * than stage `without`; `needs` are those items, where not all the quest's.
 */
const TALKS = {
  start: {
    "Irena's start": { at: PASS, stage: 0, ...talkTo(6233, [3303, 3113, 0]), picks: ["What's the matter?", "Yes."] },
    "the captain": { at: tt.GATE, stage: 1, ...talkTo(4635, [3273, 3029, 0]), picks: ["Wow! A real captain!", "I'd love to work for a tough guy like you!",
      "Can't I do something for a strong Captain like you?", "Sorry Sir, I don't think I can do that.", "It's a funny captain who can't fight his own battles!"] },
    "the slave's first talk": { without: 7, at: AT_SLAVE, stage: 5, items: DESERT, ...talkTo(4632, [3303, 3028, 0]), roll: 0, picks: ["I've just arrived.", "Oh yes, that sounds interesting.",
      "What's that then?", "I can try to undo them for you.", "It's funny you should say that...", ...PICK] },
    "the slave's lock": { without: 7, at: AT_SLAVE, stage: 6, items: DESERT, ...talkTo(4632, [3303, 3028, 0]), roll: 0.999, picks: PICK },
    "the slave's trade": { at: AT_SLAVE, stage: 7, items: DESERT, ...talkTo(4632, [3303, 3028, 0]), picks: PICK },
    "the guard who sees it": { at: AT_SLAVE, stage: 6, items: DESERT, cast: [[4632, [3303, 3028, 0]], [4660, [3300, 3028, 0]]], open: (f) => h.talk(f, f.npcs[0]), roll: 0.999, picks: PICK, jailed: true },
    "the mine's doors, first": { stage: 8, robes: true, ...click([3302, 3035, 0], 2676, [3302, 3036], 1) },
    "the mine's doors, out": { stage: 9, robes: true, ...click([3278, 9427, 0], 2690, [3278, 9426], 1) },
    "the prison mine's gate": { stage: 9, coins: 0, items: Array(15).fill("ROCK_4"), ...click(CELL_GATE, 2685, [3292, 9435], 1) },
  },
  office: {
    "the cave guard's wish": { at: AT_CAVE, stage: 9, robes: true, ...talkTo(4663, [3279, 9416, 0]), picks: ["I'd like to mine in a different area.", "Yes sir, you're quite right sir.", "Yes sir, we understand each other perfectly."] },
    "Al Shabim's deal": { at: SHABIM, stage: 10, ...talkTo(4637, [3173, 3026, 0]), picks: ["I am looking for a pineapple.", "Yes, I'm interested."] },
    "Al Shabim's other key": { at: SHABIM, stage: 11, ...talkTo(4637, [3173, 3026, 0]), picks: ["I've lost the key!"] },
    "the bookcase": { stage: 11, robes: true, items: ["BEDABIN_KEY"], ...click([3285, 3032, 1], 2678, [3284, 3032]) },
    "Captain Siad": { at: OFFICE, stage: 11, robes: true, items: ["BEDABIN_KEY"], attributes: { "the-tourist-trap:searched-bookcase": true }, ...talkTo(15049, [3292, 3031, 1]),
      picks: ["I wanted to have a chat?", "You seem to have a lot of books!", "So, you're interested in sailing?", "I could tell by the cut of your jib."] },
    "Siad's chest": { stage: 11, robes: true, items: ["BEDABIN_KEY"], attributes: SIAD_DONE, ...click([3292, 3032, 1], 2677, [3292, 3033], 1) },
    "Al Shabim and the plans": { at: SHABIM, stage: 12, items: MATERIALS, feathers: 50, ...talkTo(4637, [3173, 3026, 0]), picks: ["Yes, I'm very interested.", "Yes, I'm kind of curious."] },
    "the tent, in": { stage: 13, items: MATERIALS, feathers: 50, ...click(TENT, 2700, [3169, 3046], 1) },
    "the tent, out": { stage: 13, items: MATERIALS, feathers: 50, ...click(IN_TENT, 2700, [3169, 3046], 1) },
    "the anvil": { at: ANVIL, stage: 13, items: MATERIALS, roll: 0, picks: ["Yes. I'd like to try."], open: (f) => useOnLoc(f, "BRONZE_BAR", 2672, [3171, 3048]) },
    "the feathers": { at: ANVIL, stage: 14, items: ["PROTOTYPE_DART_TIP"], feathers: 30, roll: 0, open: (f) => useOnItem(f, "FEATHER", "PROTOTYPE_DART_TIP") },
    "the hand-in": { at: SHABIM, stage: 15, items: ["PROTOTYPE_DART", "TECHNICAL_PLANS", "BEDABIN_KEY"], ...talkTo(4637, [3173, 3026, 0]), picks: ["I am looking for a pineapple."] },
    "Al Shabim's other pineapple": { at: SHABIM, stage: 16, ...talkTo(4637, [3173, 3026, 0]), picks: ["I am looking for a pineapple."] },
    "the pineapple": { at: AT_CAVE, stage: 16, robes: true, items: ["TENTI_PINEAPPLE"], ...talkTo(4663, [3279, 9416, 0]) },
  },
  ana: {
    "the cave, in": { stage: 17, robes: true, ...click([3279, 9414, 0], 2698, [3281, 9414], 1) },
    "the cave, out": { stage: 17, robes: true, ...click([3286, 9415, 0], 2699, [3283, 9414], 1) },
    "the empty barrel": { stage: 17, robes: true, ...click(CART, 2681, [3303, 9418]), picks: ["Yeah, cool!"] },
    "the mine cart, in": { rides: 45, stage: 17, robes: true, ...click(CART, 2684, [3303, 9417]), picks: ["Yes, of course."] },
    "the mine cart, a fall": { stage: 17, robes: true, roll: 0, ...click(CART, 2684, [3303, 9417]), picks: ["Yes, of course."] },
    "the mine cart, back": { rides: 45, stage: 18, robes: true, ...click(EAST, 2684, [3318, 9430]), picks: ["Yes, of course."] },
    "Ana into her barrel": { at: BY_ANA, stage: 18, robes: true, items: ["BARREL"], cast: [[6230, [3302, 9466, 0]]], open: (f) => useOnNpc(f, "BARREL", f.npcs[0]) },
    "Ana dropped": { at: [3318, 9431, 0], stage: 19, robes: true, items: ["ANA_IN_A_BARREL"], drops: true, open: async (f) => {
      const id = h.core.ItemIdentifiers.ANA_IN_A_BARREL;
      await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(id), itemId: id, option: "Drop" }]);
      h.tick(f);
    } },
    "Ana on the mine cart": { at: EAST, stage: 19, robes: true, items: ["ANA_IN_A_BARREL"], open: (f) => useOnLoc(f, "ANA_IN_A_BARREL", 2684, [3318, 9430]) },
    "finding Ana": { stage: 20, robes: true, ...click(CART, 2681, [3303, 9418]) },
    "the lift": { at: LIFT, stage: 21, robes: true, items: ["ANA_IN_A_BARREL"], picks: ["Yes please.", "I said you were very gregarious!"], open: (f) => useOnLoc(f, "ANA_IN_A_BARREL", 18951, [3292, 9423]) },
  },
  out: {
    "the winch": { stage: 22, robes: true, ...click(WINCH, 18888, [3279, 3017]) },
    "Ana by the winch": { stage: 23, robes: true, ...click(WINCH, 18963, [3278, 3017]) },
    "loading the wooden cart": { at: WAGON, stage: 24, robes: true, items: ["ANA_IN_A_BARREL"], open: (f) => useOnLoc(f, "ANA_IN_A_BARREL", 2682, [3287, 3023]) },
    "the driver and a riot": { at: WAGON, stage: 25, robes: true, ...talkTo(4653, [3287, 3022, 0]), picks: [...JOKES, "Prison riot in ten minutes, get your cart out of here!", "You can't leave me here, I'll get killed!"] },
    "the driver's bribe": { at: WAGON, stage: 25, robes: true, coins: 150, ...talkTo(4653, [3287, 3022, 0]), picks: [...JOKES, "There's ten gold in it for you if you leave now - no questions asked.", "A hundred it is!"] },
    "the ride": { stage: 25, robes: true, attributes: AGREED, ...click(WAGON, 2682, [3287, 3023]), picks: ["Yes, I'll get on."] },
    "Irena's end": { at: PASS, stage: 26, items: ["ANA_IN_A_BARREL"], needs: ["ANA_IN_A_BARREL"], cast: [[6233, [3303, 3113, 0]], [6234, [3304, 3113, 0]], [6231, [3305, 3112, 0]]],
      // Once she is out of the barrel, Ana has the key; after it, the parent the map has for the happy Irena.
      open: (f) => h.talk(f, f.npcs[h.stage(f) >= 27 ? 1 : f.player.getAttribute("the-tourist-trap:ana-freed") === true ? 2 : 0]), picks: ["Fletching.", "Fletching"] },
  },
  camp: {
    "the arrest for a weapon": { at: YARD, stage: 5, open: armed },
    "the arrest at the gate": { stage: 9, robes: true, ...click([3274, 3028, 0], 2674, [3273, 3028], 1) },
    "the window, bent": { stage: 5, ...click(AT_WINDOW, 2679, [3283, 3034], 1) },
    "the window, through": { at: AT_WINDOW, stage: 5, open: through },
    "the rock": { stage: 5, ...click([3282, 3037, 0], 18871, [3281, 3037]) },
    "the rock, a slip": { stage: 5, roll: 0, ...click([3282, 3037, 0], 18871, [3281, 3037]) },
    "the rock, back down": { stage: 5, ...click([3280, 3037, 0], 18871, [3281, 3037]) },
    "the cliff": { stage: 5, ...click([3279, 3037, 0], 18923, [3278, 3037], 1) },
    "the cliff, a slip": { stage: 5, roll: 0, ...click([3279, 3037, 0], 18923, [3278, 3037], 1) },
    "the drop": { stage: 5, ...click([3273, 3038, 0], 18924, [3273, 3039], 1) },
    "the lift, empty": { stage: 18, robes: true, ...click(LIFT, 18951, [3292, 9423]), picks: ["What is this thing?", "Ok, thanks."] },
    "the winch, empty": { stage: 23, robes: true, ...click(WINCH, 18888, [3279, 3017]) },
    "the mine's doors with Ana": { stage: 19, ...withAna, ...click([3278, 9427, 0], 2690, [3278, 9426], 1) },
    "the gate with Ana": { stage: 24, ...withAna, ...click([3274, 3028, 0], 2674, [3273, 3028], 1) },
    "the window with Ana": { at: AT_WINDOW, stage: 24, ...withAna, open: through },
    "a teleport with Ana": { at: [3318, 9431, 0], stage: 19, ...withAna, open: (f) => { if (tt.has(f, "ANA_IN_A_BARREL")) EXITS["a teleport tablet"].prepare(f); return tt.has(f, "ANA_IN_A_BARREL") && EXITS["a teleport tablet"].leave(f); } },
    "Ana into her barrel again": { at: BY_ANA, stage: 18, robes: true, items: ["BARREL"], attributes: { "the-tourist-trap:ana-taken-back": true }, cast: [[6230, [3302, 9466, 0]]], open: (f) => useOnNpc(f, "BARREL", f.npcs[0]) },
  },
};
/** Bends the bars, if they are not yet, and goes through. */
async function through(f) {
  if (f.player.getPacketSender().getVarbit(2801) === 0) {
    await clickLoc(f, 2679, [3283, 3034]);
    h.ticks(f, 9);
  }
  return clickLoc(f, 2679, [3283, 3034]);
}

const held = (f) => f.player.getPacketSender().getVarbit(12393) === 1 || ObstacleRunner.isBusy(f.player);
const waiting = (f) => { const line = h.shown(f); return line && (line.who === "menu" || line.text) ? line : null; };
const carried = (f) => Object.fromEntries(QUEST_ITEMS.map((name) => [name, tt.has(f, name)]).filter(([, n]) => n > 0));
const state = (f) => ({ stage: h.stage(f), ...carried(f), agreed: f.player.getAttribute("the-tourist-trap:driver-agreed") === true });

function begin(t, talk) {
  const { feathers = 0, coins = 0, cast = [] } = talk;
  const f = enter(t, { login: true, stage: talk.stage, at: talk.at, items: talk.items ?? [], robes: talk.robes, attributes: talk.attributes });
  for (const skill of ["SMITHING", "FLETCHING", "MAGIC"]) train(f, skill, 99);
  if (feathers) f.player.getInventory().adds(h.core.ItemIdentifiers.FEATHER, feathers);
  if (coins) f.player.getInventory().adds(h.core.ItemIdentifiers.COINS, coins);
  for (const [id, tile] of cast) h.spawn(f, id, tile).getMovementCoordinator().setRadius(0);
  return f;
}

/** Answers what waits, or lets a tick pass. */
async function answer(f, talk, used) {
  const line = waiting(f);
  if (!line) return h.tick(f);
  if (line.who !== "menu") return h.continueLine(f);
  const options = line.text.split("|");
  const picks = talk.picks ?? [];
  const pick = options.find((option) => picks.includes(option) && !used.has(option)) ?? options.find((option) => picks.includes(option));
  assert.ok(pick, `no answer to ${line.text}`);
  used.add(pick);
  return h.choose(f, pick);
}

/** Plays on until nothing has waited or been held for a while; `visit(step)` comes before each step and may end it with true. */
async function playOut(f, talk, visit = () => false, from = 0) {
  const used = new Set();
  let idle = 0, steps = from;
  for (; steps < MAX_STEPS && idle < SETTLE; steps++) {
    if (await visit(steps)) return steps;
    idle = waiting(f) || held(f) ? 0 : idle + 1;
    await answer(f, talk, used);
  }
  return steps - SETTLE;
}

const press = (f, widgetId, more = {}) => f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1, ...more }]);
const give = (f, name, amount = 1) => f.player.getInventory().adds(h.core.ItemIdentifiers[name], amount);
const move = (dx) => (f) => { const [x, y] = where(f); return walk(f, [x + dx, y]); };
/** A guard beside the player and a weapon in hand: he calls out on his next look, and jails them nine ticks later. */
function armed(f) {
  const { Equipment, Item, ItemIdentifiers } = h.core;
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers.BRONZE_DAGGER, 1));
  const [x, y, z] = where(f);
  f.guard = h.spawn(f, GUARD, [x, y, z]);
  f.guard.getMovementCoordinator().setRadius(0);
}
function disarmed(f) {
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(-1, 0));
  h.core.World.getNpcs().remove(f.guard);
}
/** What a full pack had no room for lies at the player's feet. */
function pickUp(f) {
  for (const name of QUEST_ITEMS) {
    const lying = h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), h.core.ItemIdentifiers[name], f.player.getLocation(), null);
    if (!lying) continue;
    give(f, name, lying.getItem().getAmount());
    h.core.ItemOnGroundManager.deregister(lying);
  }
}
/**
 * One exit each. `away`: whoever is gone keeps what they had then, and no more. `loses`: the quest's items are lost with
 * it, so it is not played on. `goesOn`: the talk is, right after the exit. `early`: it comes before the talk, by as many ticks.
 */
const EXITS = {
  "a real death": { away: true, loses: true, leave: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); } },
  "the Varrock Teleport spell": { away: true, prepare: (f) => { give(f, "LAW_RUNE"); give(f, "AIR_RUNE", 3); give(f, "FIRE_RUNE"); },
    leave: (f) => press(f, h.core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId) },
  "a teleport tablet": { away: true, prepare: (f) => give(f, "VARROCK_TELEPORT"), leave: (f) => { const id = h.core.ItemIdentifiers.VARROCK_TELEPORT;
    return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(id), itemId: id, option: "Break" }]); } },
  "logging out": { leave: (f) => LEAVING["logs out"](f), back: (f) => { f.player.getPacketSender().sendInterfaceRemoval(); f.player.setRegistered(true); h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); } },
  "a one-tile walk": { leave: move(-1) },
  "a walk far off": { leave: move(-6) },
  Escape: { leave: (f) => f.connection.dispatch([{ type: "interface_close" }]) },
  "the run orb": { leave: (f) => f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }]) },
  "an emote": { leave: (f) => f.connection.dispatch([{ type: "emote", index: 0, loop: false }]) },
  "a side tab's emote": { leave: (f) => press(f, (216 << 16) | 2, { slot: 2 }) },
  "a line continued elsewhere": { away: true, now: true, leave: async (f, talk) => {
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    if (waiting(f)) await answer(f, talk, new Set());
  } },
  "a full pack": { goesOn: true, leave: (f) => give(f, SPADE, FULL), back: (f) => {
    f.player.getInventory().deleteNumber(h.core.ItemIdentifiers[SPADE], FULL);
    pickUp(f);
  } },
  "a guard's call-out": { guarded: true, goesOn: true, leave: armed, back: disarmed },
  "a guard's call-out under way": { guarded: true, goesOn: true, early: 11, leave: armed, back: disarmed },
  "its items dropped or banked": { goesOn: true, loses: true, leave: (f) => { for (const name of QUEST_ITEMS) f.player.getInventory().deleteNumber(h.core.ItemIdentifiers[name], tt.has(f, name)); } },
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const inCell = (f) => CELLS.has(where(f).join());
const isGuarded = ({ at: [x, y] }) => (x >= 3274 && x <= 3305 && y >= 3014 && y <= 3037) || (x >= 3265 && x <= 3330 && y >= 9405 && y <= 9470);
const calledOut = (f) => f.messages.some(({ text }) => String(text) === "Guard: Hey - you with the weapon!");

/** Plays `talk` with `exit` at step `n`; calls `wrong(what)` for whatever is not as it should be. */
async function leaveAt(t, talk, exit, n, goal, wrong) {
  const f = begin(t, talk);
  const free = (when) => { try { letGo(f, when); } catch ({ message }) { wrong(message.split("\n")[0]); } };
  exit.prepare?.(f);
  if (exit.early) {
    exit.leave(f);
    for (let i = 0; i < 20 && !calledOut(f); i++) h.tick(f);
    h.ticks(f, n);
    await talk.open(f);
  } else {
    await talk.open(f);
    await playOut(f, talk, (step) => step === n);
  }
  const then = state(f), had = (talk.needs ?? QUEST_ITEMS).some((name) => tt.has(f, name));
  if (!exit.early) await exit.leave(f, talk);
  let gone = exit.now ? then : null;
  const watch = () => {
    const [x, y] = where(f), [fromX, fromY] = talk.at;
    if (exit.away && !gone && Math.max(Math.abs(x - fromX), Math.abs(y - fromY)) > 60 && !held(f)) gone = state(f);
    if (exit.guarded && !gone && inCell(f)) gone = state(f);
    if (exit.guarded && inCell(f) && waiting(f)) wrong(`in the cell: ${waiting(f).text}`);
    return false;
  };
  if (exit.goesOn) await playOut(f, talk, watch);
  else for (let i = 0; i < (talk.rides ?? 30); i++) { watch(); h.tick(f); }
  if (gone && !(exit.loses ? state(f).stage === gone.stage : same(state(f), gone))) wrong(`gone with ${JSON.stringify(gone)}, now ${JSON.stringify(state(f))}`);
  if (exit.now && where(f).join() !== LUMBRIDGE.join()) wrong(`taken to ${where(f)}`);
  free("after it");
  if (exit.loses) {
    if (exit.goesOn && had && !talk.drops && state(f).stage > Math.max(then.stage, talk.without ?? 0)) wrong(`stage ${then.stage} to ${state(f).stage} without its items`);
    return;
  }
  exit.back?.(f);
  for (let i = 0; i < 4 && !same(state(f), goal); i++) {
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.moveTo(new h.core.Location(...talk.at));
    h.ticks(f, 2);
    await talk.open(f);
    await playOut(f, talk);
  }
  if (!same(state(f), goal)) wrong(`played on to ${JSON.stringify(state(f))}, not ${JSON.stringify(goal)}`);
  free("played on");
}

/**
 * Runs `body` with a stand-in for `t` whose actors leave the world as it ends, not with the whole file. The world's cycle,
 * which the tests do not run, frees the slots of the NPCs that left; without it a file this long runs out of them.
 */
async function alone(body) {
  const leaving = [];
  try { return await body({ after: (leave) => leaving.push(leave) }); } finally {
    for (const leave of leaving.reverse()) leave();
    h.core.World.getNpcs().releaseHeldSlots();
  }
}

/** Not the harness's `roll`: a mock keeps every call, and these talks make millions. */
function luck(t, value) {
  const { random } = Math;
  Math.random = () => value;
  t.after(() => { Math.random = random; });
}

/** The steps exit number `index` is played at. */
function stepsFor(index, count) {
  if (EVERY_STEP) return Array.from({ length: count }, (_, n) => n);
  const first = index % count;
  return [...new Set([first, (first + Math.ceil(count / 2)) % count])];
}

/** The tests of one group, for a file each: they run side by side. */
function leaveEverywhere(group) {
  before(setup);
  after(h.teardown);
  for (const [name, talk] of Object.entries(TALKS[group])) {
    test(`${name}: every way out of every step`, async (t) => {
      luck(t, talk.roll ?? 0.9);
      const [steps, goal] = await alone(async (own) => {
        const f = begin(own, talk);
        await talk.open(f);
        const played = await playOut(f, talk);
        return [played, state(f)];
      });
      assert.ok(steps > 0, "it is played");
      const faults = new Map();
      for (const [index, [how, exit]] of Object.entries(EXITS).entries()) {
        if (exit.guarded && !isGuarded(talk)) continue;
        for (const n of stepsFor(index, exit.early ?? steps)) {
          await alone((own) => leaveAt(own, talk, exit, n, goal, (what) => {
            const key = `${how}: ${what}`;
            faults.set(key, [...(faults.get(key) ?? []), n]);
          }));
        }
      }
      assert.deepEqual([...faults].map(([what, at]) => `${what} (step ${at.join(", ")})`), []);
    });
  }
}

module.exports = { TALKS, EXITS, leaveEverywhere };
