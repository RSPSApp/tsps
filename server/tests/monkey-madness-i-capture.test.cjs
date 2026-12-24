// Run after `yarn build`: node --test tests/monkey-madness-i-capture.test.cjs
// Monkey Madness I from the King to the reward against rsprox capture local 1003132: the conversations played
// with real packets, and what the client is sent for them: the quest's variables in the recorded order, the
// recorded item boxes, plaques and landing tiles. The player is supplied next to each NPC (walking, combat,
// the traps and the patrols are not exercised here).
"use strict";
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

h.key = "monkey_madness_i";
const VARBITS = { 121: "narnode", 122: "caranock", 123: "daero", 124: "waydar", 125: "lumdo", 126: "garkor", 127: "zooknock" };
const VARP_MAIN = 365;
const PLAQUE_COLOURS = /^Monkey Madness: Chapter/;
const ITEM = { seal: 4004, orders: 4005, dentures: 4006, bar: 2357, enchanted: 4007, mould: 4020, unstrung: 4022, amulet: 4021,
  talisman: 4023, greegree: 4031, monkey: 4033, sigil: 4035, corpse: 3183 };

before(() => h.setup([[2465, 3494], [2393, 9892], [2649, 4516], [2893, 2727], [2802, 2707], [2802, 2762], [2802, 9145], [2604, 3281], [2945, 3041], [2955, 3024], [2482, 3485]]));
after(() => h.teardown());

/** Plays a conversation to its end, waiting through fades and cutscenes. Returns the lines shown. */
async function play(f, start, picks = [], quiet = 14) {
  const from = f.said.length;
  const queue = [...picks];
  await start();
  for (let idle = 0, i = 0; i < 700 && idle < quiet; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who !== "menu") { await h.continueLine(f); continue; }
    if (!queue.length) break;
    await h.choose(f, queue.shift());
  }
  return f.said.slice(from).map(({ who, text }) => `${who}: ${text}`);
}

function beside(f, id, at) {
  const { Location } = h.core;
  if (at) f.player.moveTo(new Location(...at));
  h.ticks(f, 2);
  const here = f.player.getLocation();
  return h.spawn(f, id, [here.getX(), here.getY() + 1, here.getZ()]);
}

/** Talks to the NPC; it is gone afterwards, so the next one has the tile. */
async function talk(f, id, at, picks, quiet) {
  const npc = beside(f, id, at);
  const lines = await play(f, () => h.talk(f, npc), picks, quiet);
  h.core.World.getNpcs().remove(npc);
  return lines;
}

/** The quest's variables as the client was sent them, only where one changed. */
function variables(f) {
  const last = {};
  const changes = [];
  for (const { name, args: [id, value] } of f.calls) {
    const key = name === "sendVarbit" ? VARBITS[id] : name === "sendConfig" && id === VARP_MAIN ? "main" : null;
    if (!key || (last[key] ?? 0) === value) continue;
    last[key] = value;
    changes.push(`${key} ${value}`);
  }
  return changes;
}

const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const has = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, ...ids) => ids.forEach((id) => f.player.getInventory().adds(id, 1));
const plaques = (f) => f.calls.filter(({ name, args }) => name === "sendString" && PLAQUE_COLOURS.test(args[0])).map(({ args }) => args[0]);

/** Uses the item on the NPC beside the player. */
async function useOn(f, itemId, id) {
  const npc = beside(f, id);
  const inventory = f.player.getInventory();
  const lines = await play(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: inventory.getSlotForItemId(itemId), widgetId: 149 << 16 });
    h.ticks(f, 3);
  });
  h.core.World.getNpcs().remove(npc);
  return lines;
}

async function wear(f, itemId, option) {
  await h.dispatch(f, { type: "inventory_action", widgetId: 3214, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), option, optionIndex: 2 });
  h.ticks(f, 3);
}

/** Awowogei is scenery: his throne is what is talked to. */
async function awowogei(f) {
  return play(f, () => h.clickObject(f, 4771, [2802, 2765]));
}

/** Operates the hangar's panel and slides the pieces back the way they were scrambled. */
async function solvePanel(f) {
  const { neighbours, slide, solvedBoard } = require("../plugins/treasuretrails/trails/Puzzle.TreasureTrails");
  const random = Math.random;
  Math.random = () => 0;
  try {
    h.PM.emitObjectInteraction({ player: f.player, objectId: 4871, clickType: 1, handled: false, location: { x: 2397, y: 9887, z: 0 },
      object: { getId: () => 4871, getLocation: () => new h.core.Location(2397, 9887, 0) }, definition: h.core.ObjectDefinition.forId(4871) });
  } finally {
    Math.random = random;
  }
  const walk = solvedBoard();
  const visited = [walk.indexOf(-1)];
  for (let i = 0; i < 101; i++) {
    const [at] = neighbours(walk.indexOf(-1));
    slide(walk, at);
    visited.push(at);
  }
  const buttonId = h.core.CacheDefinitions.getComponentId("trail_slidepuzzle:pieces");
  for (const slot of visited.slice(0, -1).reverse()) h.PM.emitInterfaceActionClick({ player: f.player, buttonId, action: 0, opId: 1, slot, handled: false });
  h.ticks(f, 45);
}

test("the quest from the King to the reward", async (t) => {
  const f = h.actor(t, { at: [2465, 3494, 0], done: ["grand_tree", "tree_gnome_village"] });
  const p = f.player;

  let lines = await talk(f, 8019, null, ["Yes."]);
  assert.ok(lines.some((line) => line.includes("Narnode hands you a copy of the Royal Seal.")), lines.join("\n"));
  assert.equal(has(f, ITEM.seal), 1);
  assert.deepEqual(plaques(f), ["Monkey Madness: Chapter 1"]);
  assert.deepEqual(variables(f), ["narnode 1", "narnode 2", "main 1", "narnode 3"]);
  assert.ok(f.messages.some(({ text }) => /^You've started a new quest: .*Monkey Madness I/.test(text)), "the start message with mm_main 1");

  p.moveTo(new h.core.Location(2944, 3041, 0));
  h.ticks(f, 2);
  await play(f, () => h.clickObject(f, 2438, [2945, 3041]));
  assert.equal(tile(f)[0], 2945, "the worker lets the player into the shipyard");
  await talk(f, 1460, [2955, 3024, 0]);
  await talk(f, 8019, [2465, 3494, 0]);
  assert.equal(has(f, ITEM.orders), 1);
  assert.deepEqual(variables(f).slice(4), ["main 2", "caranock 1", "caranock 2", "caranock 3", "narnode 4", "narnode 5", "narnode 6", "narnode 7"]);

  lines = await talk(f, 1444, [2482, 3485, 1], ["Leave...", "Who is it?"]);
  assert.deepEqual(tile(f), [2393, 9892, 0], `blindfolded into the hangar: ${lines.slice(-4).join(" | ")}`);
  assert.equal(has(f, ITEM.orders), 0);
  await talk(f, 1444);
  assert.equal(variables(f).at(-1), "daero 5");

  await solvePanel(f);
  assert.equal(variables(f).at(-1), "daero 6", "the gliders unfold once the puzzle is solved");
  assert.deepEqual(tile(f), [2649, 4507, 0]);
  await talk(f, 1444);
  assert.equal(variables(f).at(-1), "daero 7");
  await talk(f, 1446, null, ["Yes"]);
  assert.deepEqual(tile(f), [2893, 2727, 0], "Waydar crashes on Crash Island");
  await talk(f, 1453);
  await talk(f, 1446);
  lines = await talk(f, 1446, null, ["I cannot convince Lumdo to take us to the island..."]);
  assert.deepEqual(variables(f).slice(-5), ["lumdo 1", "lumdo 2", "waydar 1", "main 3", "lumdo 3"], lines.join("\n"));
  assert.deepEqual(plaques(f).at(-1), "Monkey Madness: Chapter 2");
  await talk(f, 1454);
  assert.deepEqual(tile(f), [2802, 2707, 0], "Lumdo rows to the atoll");

  p.moveTo(new h.core.Location(2807, 2785, 0));
  await talk(f, 1434, [2807, 2762, 0], []);
  assert.deepEqual(variables(f).slice(-2), ["garkor 1", "garkor 2"]);
  lines = await talk(f, 7170, [2805, 9143, 0], []);
  assert.deepEqual(variables(f).slice(-5), ["zooknock 1", "zooknock 2", "zooknock 3", "zooknock 4", "zooknock 5"], lines.join("\n"));

  // The amulet's three parts, the gold bar first (#6614).
  for (const id of [ITEM.bar, ITEM.mould, ITEM.dentures]) {
    give(f, id);
    lines = await useOn(f, id, 7170);
    if (id !== ITEM.mould) assert.equal(has(f, id), 0, `${id} handed over: ${lines.join(" | ")}`);
  }
  assert.ok(lines.some((line) => line.includes("the magical monkey dentures")), lines.join("\n"));
  assert.deepEqual([has(f, ITEM.bar), has(f, ITEM.enchanted), has(f, ITEM.mould)], [0, 1, 1]);

  // The greegree opens chapter 3.
  give(f, ITEM.talisman, ITEM.corpse);
  await useOn(f, ITEM.talisman, 7170);
  lines = await useOn(f, ITEM.corpse, 7170);
  assert.equal(p.getInventory().getAmount(ITEM.greegree) + p.getInventory().getAmount(4029), 1, lines.join("\n"));
  assert.deepEqual(variables(f).slice(-2), ["main 4", "zooknock 6"], lines.join("\n"));
  assert.deepEqual(plaques(f).at(-1), "Monkey Madness: Chapter 3");

  const greegree = [ITEM.greegree, 4029].find((id) => has(f, id));
  p.moveTo(new h.core.Location(2807, 2762, 0));
  h.ticks(f, 2);
  if (greegree !== ITEM.greegree) p.getInventory().deleteNumber(greegree, 1), give(f, ITEM.greegree);
  give(f, ITEM.amulet);
  await wear(f, ITEM.greegree, "Hold");
  await wear(f, ITEM.amulet, "Wear");
  assert.equal(p.getEquipment().get(h.core.Equipment.WEAPON_SLOT).getId(), ITEM.greegree);
  lines = await talk(f, 1434, [2807, 2762, 0]);
  assert.equal(variables(f).at(-1), "garkor 4", lines.join("\n"));
  lines = await talk(f, 5257, [2720, 2763, 2]);
  assert.deepEqual(tile(f), [2802, 2762, 0], `Kruk escorts the envoy: ${lines.join(" | ")}`);
  lines = await awowogei(f);
  assert.ok(lines.length > 10, `an audience with Awowogei: ${lines.join(" | ")} ${f.messages.slice(-3).map(m=>m.text)}`);
  lines = await talk(f, 5235, [2606, 3278, 0]);
  assert.deepEqual(tile(f), [2604, 3281, 0], `the Minder cages the monkey: ${lines.join(" | ")}`);
  await talk(f, 5279);
  assert.equal(has(f, ITEM.monkey), 1, "a monkey climbs into the backpack");
  h.core.EquipPacketListener.unequip(p, h.core.Equipment.WEAPON_SLOT);
  h.ticks(f, 3);
  lines = await talk(f, 5235);
  assert.deepEqual(tile(f), [2612, 3284, 0], `the Minder lets the human out: ${lines.join(" | ")}`);
  p.setLocation(new h.core.Location(2802, 2762, 0)); // a teleport would scare the monkey away
  h.ticks(f, 2);
  await wear(f, ITEM.greegree, "Hold");
  lines = await awowogei(f);
  assert.equal(has(f, ITEM.monkey), 0, lines.join("\n"));
  lines = await talk(f, 1434, [2807, 2762, 0]);
  assert.deepEqual(variables(f).slice(-2), ["main 5", "garkor 5"], lines.join("\n"));
  assert.deepEqual(plaques(f).at(-1), "Monkey Madness: Chapter 4");
  h.core.EquipPacketListener.unequip(p, h.core.Equipment.WEAPON_SLOT);
  lines = await talk(f, 1434);
  assert.equal(variables(f).at(-1), "garkor 6", lines.join("\n"));
  assert.equal(has(f, ITEM.sigil), 1);

  f.said.length = 0;
  lines = await play(f, () => wear(f, ITEM.sigil, "Wear"), ["Yes"], 70);
  const demon = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1443 && npc.getOwner?.() === p);
  assert.ok(demon, "the Jungle Demon is unleashed");
  const cast = f.animations.findIndex(({ id }) => id === 714);
  assert.equal(f.animations[cast + 1]?.id, h.core.Animation.DEFAULT_RESET_ANIMATION.getId(), "the teleport's last frame ends in the arena");
  assert.equal(f.animations[cast + 1].tick - f.animations[cast].tick, 10, "as the curtain lifts (rsprox.com 317dacf489ae4a2db13f59e894d3a491, ticks 8751 to 8761)");
  demon.getCombat().addDamage(p, 170);
  demon.appendDeath();
  h.ticks(f, 12);
  assert.equal(variables(f).at(-1), "main 6");
  lines = await talk(f, 1434);
  assert.ok(lines.some((line) => line.includes("Speak to Zooknock")), lines.join("\n"));
  lines = await talk(f, 1442);
  assert.deepEqual(tile(f), [2712, 2777, 0], `Zooknock sends the player out: ${lines.join(" | ")}`);
  p.getInventory().deleteNumber(ITEM.seal, 1);
  lines = await talk(f, 8019, [2465, 3494, 0]);
  assert.deepEqual(variables(f).slice(-3), ["main 7", "main 8", "main 9"], lines.join("\n"));
  assert.deepEqual([has(f, 995), has(f, 1601)], [10000, 3]);
  assert.equal(h.stage(f), 9);
  const scroll = (name) => f.calls.filter((call) => call.name === name);
  const rewards = scroll("sendString").filter(({ args: [, uid] }) => uid >> 16 === 153).map(({ args: [text] }) => text).filter(Boolean);
  assert.deepEqual(rewards.slice(rewards.indexOf("3 Quest Points")),
    ["3 Quest Points", "Access to Ape Atoll", "10,000 Coins", "3 Diamonds", "Access to Daero's Training"], "317dacf4 tick 9350, c083e0bc tick 9760");
  assert.deepEqual(scroll("sendItemOnInterfaces").filter(({ args: [uid] }) => uid >> 16 === 153).map(({ args }) => args.slice(1, 3)), [[ITEM.monkey, 400]]);
  lines = await talk(f, 8019);
  assert.deepEqual([has(f, 995), has(f, 1601)], [10000, 3], `the reward is paid once: ${lines.join(" | ")}`);
});

const ATOLL_STAGE = 7;
const ATTRIBUTE = (name) => `quest.monkey_madness_i.${name}`;
/** A player on the atoll with the speak amulet, as a Karamjan monkey or as a human. */
async function onAtoll(t, at, { monkey = false, items = [], attributes = {}, stage = ATOLL_STAGE } = {}) {
  const f = h.actor(t, { at, stage, items: [...items, ...(monkey ? [ITEM.greegree, ITEM.amulet] : [])], done: [], attributes });
  h.ticks(f, 2);
  if (!monkey) return f;
  await wear(f, ITEM.greegree, "Hold");
  await wear(f, ITEM.amulet, "Wear");
  return f;
}

test("Zooknock asks for exactly what is still missing, whatever comes first", async (t) => {
  const orders = [
    [[ITEM.dentures, "the gold bar and the monkey amulet mould"], [ITEM.mould, "the gold bar"], [ITEM.bar, null]], // as recorded
    [[ITEM.bar, "the monkey amulet mould and something to do with monkey speech"], [ITEM.dentures, "the monkey amulet mould"], [ITEM.mould, null]],
  ];
  for (const order of orders) {
    const f = await onAtoll(t, [2805, 9143, 0], { items: order.map(([id]) => id), attributes: { [ATTRIBUTE("garkor-asked")]: true, [ATTRIBUTE("zooknock-met")]: true } });
    for (const [id, missing] of order) {
      const asked = (await useOn(f, id, 7170)).filter((line) => line.includes("We still need"));
      assert.deepEqual(asked, missing ? [`Zooknock: We still need ${missing}.`] : []);
    }
    assert.deepEqual([has(f, ITEM.enchanted), has(f, ITEM.mould), has(f, ITEM.dentures)], [1, 1, 0]);
  }
});

test("the Elder Guard lets an envoy with Kruk's word in and out, and sends any other monkey to Kruk", async (t) => {
  const f = await onAtoll(t, [2802, 2756, 0], { monkey: true, stage: 8 });
  const guard = h.spawn(f, 5278, [2801, 2757, 0]);
  let lines = await play(f, () => h.talk(f, guard));
  assert.ok(lines.at(-1).includes("Kruk"), lines.join("\n"));
  assert.ok(tile(f)[1] <= 2756, "still outside");
  f.player.setAttribute("monkey-madness-i:kruk-permission", true);
  lines = await play(f, () => h.talk(f, guard));
  assert.equal(tile(f)[1], 2759, `let in: ${lines.join(" | ")}`);
  lines = await play(f, () => h.talk(f, guard));
  assert.ok(lines.some((line) => line.includes("I would like to leave now.")), lines.join("\n"));
  assert.deepEqual(tile(f), [2802, 2756, 0], "let out");
});

test("the Bamboo Gate opens for a monkey and the archers knock a human out", async (t) => {
  const f = await onAtoll(t, [2760, 2780, 0], { monkey: true });
  f.player.moveTo(new h.core.Location(2721, 2765, 0));
  h.ticks(f, 2);
  await play(f, () => h.clickObject(f, 4788, [2721, 2766]));
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [2721, 2767, 0]);
  const human = await onAtoll(t, [2721, 2742, 0]);
  human.player.moveTo(new h.core.Location(2721, 2746, 0));
  const lines = await play(human, async () => h.ticks(human, 2), [], 25);
  assert.ok(lines[0]?.includes("poisoned arrows"), lines.join("\n"));
  assert.ok(lines.some((line) => line.includes("Look - a newcomer.")), lines.join("\n"));
  const [x, y] = tile(human);
  assert.ok(x >= 2764 && x <= 2777 && y >= 2793 && y <= 2804, `in the jail: ${x},${y}`);
  assert.equal(human.player.getAttribute(ATTRIBUTE("jail-count")), 1);
  // The collapse (836) is ended with an empty sequence as the player wakes, so the client stands them up.
  const poses = human.animations.map(({ id }) => id);
  assert.ok(poses.includes(836) && poses.lastIndexOf(-1) > poses.lastIndexOf(836), `the player gets up: ${poses}`);
});

test("the temple's trapdoor opens before it is climbed", async (t) => {
  const f = await onAtoll(t, [2806, 2785, 0], { monkey: true });
  await h.clickObject(f, 4879, [2807, 2785]);
  h.ticks(f, 3);
  assert.deepEqual(tile(f).slice(1), [2785, 0], "opening it goes nowhere");
  await h.clickObject(f, 4880, [2807, 2785]);
  h.ticks(f, 10);
  assert.deepEqual(tile(f), [2807, 9201, 0]);
});

test("the hole under the crate: safe or a third of the current hitpoints", async (t) => {
  for (const [roll, safe] of [[0, true], [0.9999, false]]) {
    const f = await onAtoll(t, [2769, 2766, 0]);
    f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 30).setCurrentLevel(h.core.Skill.HITPOINTS, 30, false);
    const random = Math.random;
    let lines;
    try {
      lines = await play(f, () => h.clickObject(f, 4714, [2769, 2765]), ["Yes, I'm sure."].map((text) => {
        Math.random = () => roll;
        return text;
      }));
    } finally {
      Math.random = random;
    }
    assert.deepEqual(tile(f), [2802, 9167, 0], lines.join("\n"));
    assert.ok(lines.at(-1).includes(safe ? "catlike agility" : "very deep cavern"), lines.join("\n"));
    if (!safe) continue;
    h.ticks(f, 3);
    const [landing, end] = f.animations.slice(-2);
    assert.deepEqual([landing.id, end.id], [1407, h.core.Animation.DEFAULT_RESET_ANIMATION.getId()], "one landing, not a minute of them");
    assert.equal(end.tick - landing.tick, 2, "rsprox.com 317dacf489ae4a2db13f59e894d3a491, ticks 2160 to 2162");
  }
});

test("Narnode's orders wait for room in the pack", async (t) => {
  const f = h.actor(t, { at: [2465, 3494, 0], stage: 2, done: ["grand_tree", "tree_gnome_village"], attributes: { "monkey-madness-i:shipyard-entered": true } });
  f.player.getInventory().adds(ITEM.seal, 1);
  while (f.player.getInventory().getFreeSlots() > 0) give(f, 1963);
  await talk(f, 8019);
  assert.equal(h.stage(f), 2, "the report is not over without the orders");
  f.player.getInventory().deleteNumber(1963, 1);
  await talk(f, 8019);
  assert.deepEqual([h.stage(f), has(f, ITEM.orders)], [3, 1]);
});

test("the shipyard gate lets the player in and out", async (t) => {
  const f = h.actor(t, { at: [2943, 3041, 0], stage: 2, done: ["grand_tree", "tree_gnome_village"], attributes: { "monkey-madness-i:shipyard-entered": true } });
  h.ticks(f, 2);
  await h.clickObject(f, 2438, [2945, 3041]);
  h.ticks(f, 8);
  assert.deepEqual(tile(f), [2945, 3041, 0], "in");
  for (const from of [2947, 2945]) { // from the yard, and from beside the gate
    f.player.moveTo(new h.core.Location(from, 3041, 0));
    h.ticks(f, 2);
    await h.clickObject(f, 2438, [2945, 3041]);
    h.ticks(f, 8);
    assert.deepEqual(tile(f), [2944, 3041, 0], `out from ${from}`);
  }
});

test("the minder introduces himself once, then answers from his menu", async (t) => {
  const f = await onAtoll(t, [2604, 3281, 0], { stage: 8 });
  let lines = await talk(f, 5235);
  assert.ok(lines.some((line) => line.includes("Yes, you wouldn't have.")), lines.join("\n"));
  lines = await talk(f, 5235, null, ["Why have the monkeys been multiplying?"]);
  assert.ok(!lines.some((line) => line.includes("Hello, sir.")), "no second introduction");
  assert.ok(lines.some((line) => line.includes("We just don't know.")), `the usual answer in the quest-time menu: ${lines.join(" | ")}`);
});

test("Muruwoi praises the visitor only after the delivery, and the squad is busy on the atoll", async (t) => {
  let f = await onAtoll(t, [2802, 2762, 0], { monkey: true, stage: 8 });
  assert.ok((await talk(f, 5266)).some((line) => line.includes("Good day, visitor.")));
  f = await onAtoll(t, [2802, 2762, 0], { monkey: true, stage: 8, attributes: { [ATTRIBUTE("monkey-delivered")]: true } });
  assert.ok((await talk(f, 5266)).some((line) => line.includes("Well done on retrieving the captive")));
  for (const id of [7166, 7168]) { // in the tunnel; 1440 and 1441 are the final battle's
    // Each on its own player: the busy line is random, and the log drops a line that repeats the one before it.
    f = await onAtoll(t, [2802, 2762, 0], { monkey: true, stage: 8, attributes: { [ATTRIBUTE("monkey-delivered")]: true } });
    const lines = await talk(f, id);
    assert.ok(lines.some((line) => /Can't you see I'm busy\?|Can't talk now\.|I'm too busy to talk, sorry\./.test(line)), `${id}: ${lines.join(" | ")} ${f.messages.slice(-2).map(({ text }) => text)}`);
  }
});

test("the bamboo ladders say which way the player climbs", async (t) => {
  const f = await onAtoll(t, [2794, 2772, 0], { monkey: true, stage: 8 });
  await h.clickObject(f, 4772, [2794, 2773]);
  h.ticks(f, 6);
  assert.ok(f.messages.some(({ text }) => text === "You climb up the ladder."), f.messages.map(({ text }) => text).join(" | "));
});

test("a posted Monkey Archer shoots from its post and never follows", async (t) => {
  const f = await onAtoll(t, [2757, 2783, 0], { stage: 8 });
  const archer = h.spawn(f, 5274, [2752, 2782, 0]);
  h.ticks(f, 12);
  archer.getCombat().attack(f.player);
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    // The player runs out of its range, into the houses: live, the archer stays put (0 walk updates).
    if (i === 4) f.player.moveTo(new h.core.Location(2766, 2790, 0));
    h.tick(f);
    archer.process(); // the harness turns only the player
    archer.resetUpdating?.();
    seen.add(`${archer.getLocation().getX()},${archer.getLocation().getY()}`);
  }
  assert.deepEqual([...seen], ["2752,2782"]);
});

test("the crying child is a game message, not a box", async (t) => {
  const now = Date.now();
  const f = await onAtoll(t, [2802, 2762, 0], { monkey: true, stage: 8, attributes: {
    [ATTRIBUTE("child-uncle")]: true, [ATTRIBUTE("child-wanted")]: true, [ATTRIBUTE("child-bananas-at")]: now - 600000,
    [ATTRIBUTE("child-toy")]: true, [ATTRIBUTE("child-toy-lost-at")]: now } });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(ITEM.amulet));
  const lines = await talk(f, 5268);
  assert.ok(f.messages.some(({ text }) => text === "The monkey child is too busy crying..."), f.messages.map(({ text }) => text).join(" | "));
  assert.ok(!lines.some((line) => line.includes("too busy crying")), `not in a box: ${lines.join(" | ")}`);
});

test("a lost seal is handed out again without the King asking for help a second time", async (t) => {
  const f = h.actor(t, { at: [2465, 3494, 0], stage: 1, done: ["grand_tree", "tree_gnome_village"] });
  const lines = await talk(f, 8019);
  assert.equal(has(f, ITEM.seal), 1, lines.join(" | "));
  assert.ok(lines.some((line) => line.includes("Narnode hands you a copy of the Royal Seal.")), lines.join(" | "));
  assert.ok(!lines.some((line) => line.startsWith("menu")), `no start question: ${lines.join(" | ")}`);
  assert.equal(h.stage(f), 1);
});

test("the sigil calls nobody from the Wilderness, and keeps the rules of any other teleport", async (t) => {
  const f = await onAtoll(t, [2807, 2762, 0], { stage: 8, items: [ITEM.sigil],
    attributes: { [ATTRIBUTE("sigil-given")]: true, [ATTRIBUTE("chapter4-seen")]: true, [ATTRIBUTE("garkor-asked")]: true } });
  const refused = async (at) => {
    f.player.moveTo(new h.core.Location(...at));
    h.ticks(f, 2);
    f.messages.length = 0;
    const lines = await play(f, () => wear(f, ITEM.sigil, "Wear"), ["Yes"]);
    assert.deepEqual(lines, [], "no question");
    assert.deepEqual(tile(f), at, "and nobody goes anywhere");
    assert.equal(has(f, ITEM.sigil), 1);
    return f.messages.map(({ text }) => text);
  };
  // Wiki (10th squad sigil): its line for trying it anywhere in the Wilderness.
  for (const at of [[3120, 3530, 0], [3120, 3760, 0]]) {
    assert.deepEqual(await refused(at), ["You cannot teleport out of the Wilderness using the sigil."], `at ${at}`);
  }
  // Somewhere teleports are refused, the sigil is too: content's own answer, asked about the battle's room.
  const asked = [];
  h.PM.createApi("sigil-test").onCanTeleport((event) => {
    if (event.player !== f.player) return;
    asked.push([event.destination.getX(), event.destination.getY(), event.destination.getZ()]);
    event.allow = false;
  });
  await refused([2807, 2762, 0]);
  assert.deepEqual(asked, [[2702, 9173, 1]]);
});

const IN_THE_WILDERNESS = "You cannot teleport out of the Wilderness using the sigil.";
const readyForTheSigil = { stage: 8, items: [ITEM.sigil],
  attributes: { [ATTRIBUTE("sigil-given")]: true, [ATTRIBUTE("chapter4-seen")]: true, [ATTRIBUTE("garkor-asked")]: true } };

test("a walk into the Wilderness goes on while the sigil's question is open, and the yes is refused there", async (t) => {
  const f = await onAtoll(t, [2807, 2762, 0], readyForTheSigil);
  f.player.moveTo(new h.core.Location(3100, 3523, 0)); // the ditch's north bank, still outside
  h.ticks(f, 2);
  f.messages.length = 0;
  await send(f, { type: "move", worldX: 3100, worldY: 3540, modifierFlags: 0 });
  await wear(f, ITEM.sigil, "Wear");
  assert.equal(h.shown(f)?.who, "menu", "asked on the bank");
  h.ticks(f, 12);
  const at = tile(f);
  assert.ok(h.core.Wilderness.isGeographicPvp(f.player.getLocation()), `walked on, to ${at}`);
  await h.choose(f, "Yes");
  h.ticks(f, 10);
  assert.deepEqual(f.messages.map(({ text }) => text), [IN_THE_WILDERNESS]);
  assert.equal(h.shown(f), null, "the conversation ends");
  assert.deepEqual(tile(f), at, "and nobody goes anywhere");
});

test("on a PvP world the sigil works outside the Wilderness, and not in it", async (t) => {
  const { Boundary } = require("../dist/game/model/Boundary");
  const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
  const everywhere = [0, 1, 2, 3].map((z) => new Boundary(0, 0x3fff, 0, 0x3fff, z));
  WORLD_ZONE_BOUNDARIES.pvp.push(...everywhere);
  t.after(() => { WORLD_ZONE_BOUNDARIES.pvp.splice(WORLD_ZONE_BOUNDARIES.pvp.indexOf(everywhere[0]), everywhere.length); });
  const f = await onAtoll(t, [2807, 2762, 0], readyForTheSigil);
  assert.ok(h.core.Wilderness.isIn(f.player), "attackable on Ape Atoll");
  await wear(f, ITEM.sigil, "Wear");
  assert.equal(h.shown(f)?.who, "menu");
  assert.deepEqual(f.messages.filter(({ text }) => text === IN_THE_WILDERNESS), []);
  await h.choose(f, "Yes");
  h.ticks(f, 4);
  assert.ok(f.messages.some(({ text }) => text === "The 10th squad sigil begins to shake violently!"));

  const other = await onAtoll(t, [2807, 2762, 0], readyForTheSigil);
  other.player.moveTo(new h.core.Location(3120, 3760, 0));
  h.ticks(other, 2);
  other.messages.length = 0;
  await wear(other, ITEM.sigil, "Wear");
  assert.deepEqual(other.messages.map(({ text }) => text), [IN_THE_WILDERNESS]);
});

test("the Jungle Demon's kill counts when the player falls as it dies", async (t) => {
  const f = await onAtoll(t, [2807, 2762, 0], { stage: 8, items: [ITEM.sigil],
    attributes: { [ATTRIBUTE("sigil-given")]: true, [ATTRIBUTE("chapter4-seen")]: true, [ATTRIBUTE("garkor-asked")]: true } });
  const p = f.player;
  await play(f, () => wear(f, ITEM.sigil, "Wear"), ["Yes"], 70);
  const demon = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1443 && npc.getOwner?.() === p);
  assert.ok(demon, "the Jungle Demon is unleashed");
  demon.getCombat().addDamage(p, 170);
  demon.appendDeath();
  h.tick(f);
  p.setHitpoints(0); // the demon's last hit lands as it dies
  h.ticks(f, 12);
  assert.equal(p.getAttribute(ATTRIBUTE("demon-killed")), true);
});

test("the Jungle Demon's waves fly longer from eight tiles away, and always land after six ticks", async (t) => {
  const f = await onAtoll(t, [2807, 2762, 0], { stage: 8, items: [ITEM.sigil],
    attributes: { [ATTRIBUTE("sigil-given")]: true, [ATTRIBUTE("chapter4-seen")]: true, [ATTRIBUTE("garkor-asked")]: true } });
  await play(f, () => wear(f, ITEM.sigil, "Wear"), ["Yes"], 70);
  const demon = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1443 && npc.getOwner?.() === f.player);
  assert.ok(demon, "the Jungle Demon is unleashed");
  const { Projectile } = require("../dist/game/model/Projectile");
  const shots = [];
  t.mock.method(Projectile, "createProjectile", (...args) => {
    shots.push(args.slice(3, 5));
    return { sendProjectile() {} };
  });
  const impacts = [];
  t.mock.method(f.player, "performGraphic", (graphic) => impacts.push(graphic.getDelay()));
  const south = demon.getLocation();
  // 317dacf4 ticks 8782-9112 at seven tiles, c083e0bc ticks 9260-9494 at eight; the other distances are not recorded.
  for (const [tiles, end] of [[1, 186], [3, 186], [6, 186], [7, 186], [8, 206], [9, 186], [10, 186]]) {
    f.player.moveTo(new h.core.Location(south.getX(), south.getY() - tiles, 1));
    const wave = h.core.CombatFactory.getMethod(demon);
    wave.style = h.core.CombatType.MAGIC;
    wave.start(demon, f.player);
    const [hit] = wave.hits(demon, f.player);
    assert.deepEqual(shots.at(-1), [51, end], `${tiles} tiles`);
    assert.equal(impacts.at(-1), end);
    assert.equal(hit.getDelay(), 6);
  }
});

test("a gorilla guard's punch puts the player in the cell standing again", async (t) => {
  const f = await onAtoll(t, [2768, 2800, 0], { stage: 7 });
  const guard = h.spawn(f, 5247, [2768, 2799, 0]);
  for (let i = 0; i < 40 && !f.animations.some(({ id }) => id === 1379); i++) {
    const at = guard.getLocation();
    f.player.moveTo(new h.core.Location(at.getX(), at.getY() + 1, 0));
    h.tick(f);
  }
  assert.ok(f.animations.some(({ id }) => id === 1379), "the guard's blow throws the player back");
  h.ticks(f, 14);
  const poses = f.animations.map(({ id }) => id);
  assert.ok(poses.lastIndexOf(-1) > poses.lastIndexOf(1379), `the player gets up: ${poses}`);
  const [x, y] = tile(f);
  assert.ok(x >= 2770 && x <= 2777 && y >= 2792 && y <= 2795, `in the cell: ${x},${y}`);
});

test("two squad blows landing on one tick never finish the Jungle Demon", async (t) => {
  const f = await onAtoll(t, [2807, 2762, 0], { stage: 8, items: [ITEM.sigil],
    attributes: { [ATTRIBUTE("sigil-given")]: true, [ATTRIBUTE("chapter4-seen")]: true, [ATTRIBUTE("garkor-asked")]: true } });
  const p = f.player;
  await play(f, () => wear(f, ITEM.sigil, "Wear"), ["Yes"], 70);
  const demon = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1443 && npc.getOwner?.() === p);
  assert.ok(demon, "the Jungle Demon is unleashed");
  const squad = [...h.core.World.getNpcs()].filter((npc) => npc && npc !== demon && npc.getOwner?.() === p);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // every gnome's blow lands
  let revived = 0;
  for (let i = 0; i < 150 && demon.getHitpoints() > 0; i++) {
    if (demon.getHitpoints() > 2) demon.setHitpoints(2);
    p.setHitpoints(99);
    h.tick(f);
    for (const npc of squad) npc.getMovementQueue().process();
    demon.getCombat().getHitQueue().process(h.core.World.processCycle);
    if (demon.getHitpoints() > 2) revived++;
  }
  Math.random = random;
  assert.ok(demon.getHitpoints() > 0, "the squad cannot kill the demon");
  assert.ok(revived > 0, "the squad's last blow heals it");
  h.ticks(f, 5);
  assert.notEqual(p.getAttribute(ATTRIBUTE("demon-killed")), true);
});

test("a guard's punch that kills does not jail the player after the respawn", async (t) => {
  const f = await onAtoll(t, [2768, 2800, 0], { stage: 7 });
  const p = f.player;
  const guard = h.spawn(f, 5247, [2768, 2799, 0]);
  p.setHitpoints(5);
  for (let i = 0; i < 40 && !f.animations.some(({ id }) => id === 1379); i++) {
    const at = guard.getLocation();
    p.moveTo(new h.core.Location(at.getX(), at.getY() + 1, 0));
    h.tick(f);
  }
  assert.ok(f.animations.some(({ id }) => id === 1379), "the guard's blow throws the player back");
  const said = f.said.length;
  for (let i = 0; i < 24; i++) {
    h.tick(f);
    p.getCombat().getHitQueue().process(h.core.World.processCycle);
  }
  const [x, y] = tile(f);
  assert.ok(!(x >= 2770 && x <= 2777 && y >= 2792 && y <= 2795), `not carried into the cell: ${x},${y}`);
  assert.ok(!f.said.slice(said).some(({ text }) => /newcomer/.test(text)), "no jail welcome after the death");
  assert.notEqual(p.getAttribute(ATTRIBUTE("jail-count")), 1);
});

/** Hands Zooknock the items and returns what his spell looked like, from the line before it to the box after it. */
async function castWith(t, f, items, line, box) {
  const lights = [];
  const perform = h.core.Mobile.prototype.performGraphic;
  const mock = t.mock.method(h.core.Mobile.prototype, "performGraphic", function (graphic) {
    if (this.isNpc?.() && this.getId() === 7170) lights.push({ tick: f.tick, id: graphic.getId(), height: graphic.getHeight() });
    return perform.call(this, graphic);
  });
  const from = f.said.length;
  for (const id of items) await useOn(f, id, 7170);
  mock.mock.restore();
  const said = f.said.slice(from);
  const last = said.findIndex(({ text }) => text.includes(line));
  assert.ok(last >= 0 && said[last + 1]?.text.startsWith(box), JSON.stringify(said));
  const sound = f.calls.find(({ tick, name, args }) => name === "sendSoundEffect" && args[0] === 190 && tick > said[last].tick);
  assert.deepEqual(lights.map(({ id, height }) => [id, height]), [[160, 80]], "his light, once");
  assert.equal(lights[0].tick, sound?.tick, "the light comes with the sound");
  // play() continues the line on the tick after it is shown, and the chatbox closes there.
  return lights[0].tick - said[last].tick - 1;
}

// Both spells, in two recordings: the chatbox closes, four ticks pass, then the light, the sound and the box
// (317dacf4 ticks 3186-3190 and 6557-6561, c083e0bc ticks 3393-3397 and 7129-7133). When the items come: below.
test("Zooknock falls silent for four ticks before each spell, then the light, the sound and the item box come together", async (t) => {
  const f = await onAtoll(t, [2805, 9143, 0], { items: [ITEM.dentures, ITEM.mould, ITEM.bar, ITEM.talisman, ITEM.corpse],
    attributes: { [ATTRIBUTE("garkor-asked")]: true, [ATTRIBUTE("zooknock-met")]: true } });
  assert.equal(await castWith(t, f, [ITEM.dentures, ITEM.mould, ITEM.bar], "Now give me a moment.",
    "Zooknock hands you back the gold bar"), 4);
  assert.equal(await castWith(t, f, [ITEM.talisman, ITEM.corpse], "Bear with me human",
    "Zooknock hands you back the talisman"), 4);
  assert.equal(has(f, ITEM.greegree), 1);
});

const VARROCK_TABLET = 8007;
const SPELLS = {
  amulet: { items: [ITEM.dentures, ITEM.mould, ITEM.bar], before: "Now listen closely", line: "Now give me a moment.", gives: [ITEM.enchanted, ITEM.mould], box: "Zooknock hands you back the gold bar" },
  greegree: { items: [ITEM.talisman, ITEM.corpse], before: "Bear with me human", line: "Bear with me human", gives: [ITEM.greegree], box: "Zooknock hands you back the talisman", atEnd: true },
};
const PAUSE = 4;

/** Hands Zooknock everything and continues his last line, so that his pause has just begun; `until`: stops at that line instead. */
async function intoPause(t, { items, line, stage, attributes }, until = null) {
  const f = await onAtoll(t, [2805, 9143, 0], { items: [...items, VARROCK_TABLET], stage,
    attributes: { [ATTRIBUTE("garkor-asked")]: true, [ATTRIBUTE("zooknock-met")]: true, ...attributes } });
  for (const id of items.slice(0, -1)) await useOn(f, id, 7170);
  f.zooknock = beside(f, 7170);
  const last = items.at(-1);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: f.zooknock.getIndex(), itemId: last,
    slot: f.player.getInventory().getSlotForItemId(last), widgetId: 149 << 16 });
  for (let i = 0; i < 40 && !h.shown(f)?.text.includes(until ?? line); i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
  assert.ok(h.shown(f)?.text.includes(until ?? line), `${until ?? line}: ${JSON.stringify(f.said)}`);
  assert.deepEqual(items.map((id) => has(f, id)), items.map(() => 0), "he has taken everything");
  if (!until) {
    await h.continueLine(f);
    assert.equal(h.shown(f), null, "the chatbox is closed");
  }
  return f;
}

/** Leaves the world by `leave`, and comes back as a new player with what was saved on the way out. */
async function relog(t, f, leave) {
  const { World } = h.core;
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  let saved = null;
  const save = f.player.saveLast;
  f.player.saveLast = function () { saved = PlayerSave.fromPlayer(this); return save.call(this); };
  await leave(f);
  for (let i = 0; i < 5 && !f.player.hasLeftWorld(); i++) World.process();
  assert.equal(f.player.hasLeftWorld(), true, "left the world");
  const back = h.actor(t, { at: tile(f), stage: h.stage(f), done: [] });
  JSON.parse(JSON.stringify(saved)); // it is plain data
  saved.applyToPlayer(back.player);
  back.player.onLogin();
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername(), isNewAccount: false });
  h.ticks(back, 3);
  back.zooknock = f.zooknock;
  return back;
}

const got = (f, { gives }) => gives.map((id) => has(f, id));
const once = ({ gives }) => gives.map(() => 1);
const none = ({ gives }) => gives.map(() => 0);
/** What is in the pack while the box is up: the amulet's items, but no greegree yet. */
const withBox = (spell) => (spell.atEnd ? none(spell) : once(spell));
/** The talk, or a new one if a click ended it, is played to its end, and then another: the items are there once. */
async function ending(f, spell, note) {
  if (h.shown(f)?.text.startsWith(spell.box)) await play(f, async () => {});
  else if (spell.atEnd) await play(f, () => h.talk(f, f.zooknock));
  assert.deepEqual(got(f, spell), once(spell), `${note}: at the end`);
  await play(f, () => h.talk(f, f.zooknock));
  assert.deepEqual(got(f, spell), once(spell), `${note}: and never again`);
}
const send = (f, packet) => f.connection.dispatch([packet]);
const CLICKS = {
  walk: (f) => send(f, { type: "move", worldX: 2801, worldY: 9143, modifierFlags: 0 }),
  // Recorded: 317dacf4 tick 6558 and c083e0bc tick 6949.
  talk: (f) => send(f, { type: "npc_option", index: f.zooknock.getIndex(), clickType: 1 }),
  teleport: (f) => {
    const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
    const op = [1, 2, 3, 4, 6, 7].find((n) => /break/i.test(ItemActionPacketListener.resolveInventoryWidgetAction(VARROCK_TABLET, n)?.option ?? ""));
    assert.ok(op, "the tablet's Break");
    return send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op,
      slot: f.player.getInventory().getSlotForItemId(VARROCK_TABLET), itemId: VARROCK_TABLET });
  },
};

for (const [name, spell] of Object.entries(SPELLS)) {
  for (const [click, press] of Object.entries(CLICKS)) {
    test(`a ${click} click during Zooknock's ${name} spell does nothing and the spell still comes on time`, async (t) => {
      // A click after `wait` ticks is read a tick later: 0 to 2 are inside the pause, 3 is the tick the box comes.
      for (let wait = 0; wait < PAUSE; wait++) {
        const f = await intoPause(t, spell);
        const from = tile(f);
        h.ticks(f, wait);
        await press(f);
        for (let tick = wait + 1; tick < PAUSE; tick++) {
          h.tick(f);
          assert.deepEqual([tile(f), got(f, spell), h.shown(f)], [from, spell.gives.map(() => 0), null], `click ${wait}, tick ${tick}`);
        }
        h.tick(f);
        assert.deepEqual(got(f, spell), withBox(spell), `click ${wait}: on the fourth tick`);
        if (wait < PAUSE - 1) {
          assert.ok(h.shown(f)?.text.startsWith(spell.box), `click ${wait}: with the box`);
          h.ticks(f, 6);
          assert.ok(h.shown(f)?.text.startsWith(spell.box), `click ${wait}: which stays: the click is dropped, not kept`);
          assert.deepEqual([tile(f), has(f, VARROCK_TABLET)], [from, 1]);
        } else {
          h.ticks(f, 6);
          // A new talk picks the greegree's up at its box, which opens a second time.
          const again = click === "talk" && spell.atEnd === true;
          assert.equal(h.shown(f)?.text.startsWith(spell.box) ?? false, again, "a click on the box's tick works, and closes it (317dacf4 tick 3190)");
          const boxes = f.calls.filter(({ name, args }) => name === "sendString" && String(args[0]).replace(/<br>/g, " ").startsWith(spell.box));
          assert.equal(boxes.length, again ? 2 : 1);
          if (click === "walk") assert.notDeepEqual(tile(f), from);
          if (click === "teleport") assert.equal(has(f, VARROCK_TABLET), 0);
        }
        assert.deepEqual(got(f, spell), withBox(spell), "given once");
        if (wait < PAUSE - 1 || click === "talk") await ending(f, spell, `click ${wait}`);
        h.core.World.getNpcs().remove(f.zooknock);
      }
    });
  }

  test(`a logout during Zooknock's ${name} spell ${spell.atEnd ? "keeps the offer in the save, for the next talk" : "gives the items before the player is saved"}`, async (t) => {
    const { World } = h.core;
    for (let wait = 0; wait < PAUSE; wait++) {
      const f = await intoPause(t, spell);
      h.ticks(f, wait);
      const back = await relog(t, f, (left) => send(left, { type: "logout" }));
      assert.deepEqual(got(back, spell), withBox(spell), `after ${wait} ticks`);
      if (spell.atEnd) await ending(back, spell, `after ${wait} ticks`);
      World.getNpcs().remove(f.zooknock);
    }
  });

  test(`something else in the chatbox during Zooknock's ${name} spell does not cost the items`, async (t) => {
    const { DialogueChainBuilder, StatementDialogue } = h.core;
    const f = await intoPause(t, spell);
    h.tick(f);
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Something else.")));
    h.ticks(f, PAUSE);
    assert.equal(h.shown(f)?.text, "Something else.", "it keeps the chatbox");
    assert.deepEqual(got(f, spell), withBox(spell));
    await play(f, async () => {});
    await ending(f, spell, "something else");
  });

  test(`a player who dies or walks off before Zooknock's ${name} spell gets it at the next talk`, async (t) => {
    const finish = async (f, how) => {
      const lines = await play(f, () => h.talk(f, f.zooknock));
      assert.ok(lines.some((line) => line.includes(spell.box)), `${how}: ${lines.join(" | ")}`);
      assert.deepEqual(got(f, spell), once(spell), how);
      h.core.World.getNpcs().remove(f.zooknock);
    };
    const dead = await intoPause(t, spell);
    const spot = dead.zooknock.getLocation().clone().add(0, -1);
    dead.player.setHitpoints(0); // the death itself runs: the player comes back elsewhere
    h.ticks(dead, PAUSE + 1);
    assert.deepEqual(got(dead, spell), spell.gives.map(() => 0), "nothing for the dead");
    for (let i = 0; i < 30 && dead.player.getHitpoints() <= 0; i++) h.tick(dead);
    h.ticks(dead, 5);
    assert.equal(dead.player.getMovementQueue().isMovementBlocked(), false, "no hold left behind");
    assert.notDeepEqual(tile(dead), [spot.getX(), spot.getY(), spot.getZ()], "respawned");
    dead.player.moveTo(spot);
    h.ticks(dead, 2);
    await finish(dead, "died");

    const walked = await intoPause(t, spell, spell.before);
    await CLICKS.walk(walked);
    h.ticks(walked, 8);
    assert.equal(h.shown(walked), null, "walking off ends the talk");
    await finish(walked, "walked off");
  });
}

// 317dacf4 ticks 6561 and 6673; c083e0bc ticks 6952 and 7065, 7133 and 7149, 7205 and 7223.
const LATER = { "monkey-madness-i:greegree-exchange": { initial: false } }; // he was asked for another
const GREEGREES = {
  first: { ...SPELLS.greegree, stage: 7 },
  later: { ...SPELLS.greegree, stage: 8, attributes: LATER },
};
const TALK = ["Zooknock hands you back the talisman", "I am afraid", "The range at which", "Furthermore, you will not"];

/** Plays on to the line that starts so. */
async function upTo(f, start) {
  for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith(start); i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
  assert.ok(h.shown(f)?.text.startsWith(start), `${start}: ${JSON.stringify(f.said.slice(-4))}`);
}

test("the first greegree enters the pack on the landing after the cutscene, not with its box", async (t) => {
  const f = await intoPause(t, GREEGREES.first);
  const from = tile(f);
  for (const line of [...TALK, "Understood."]) {
    await upTo(f, line);
    assert.equal(has(f, ITEM.greegree), 0, line);
  }
  await h.continueLine(f);
  for (let i = 0; i < 20 && !has(f, ITEM.greegree); i++) {
    assert.notDeepEqual(tile(f), from, "still in the cutscene");
    h.tick(f);
  }
  assert.deepEqual([has(f, ITEM.greegree), tile(f), h.stage(f)], [1, from, 8]);
  await ending(f, GREEGREES.first, "first");
});

test("a later greegree enters the pack as Zooknock's last line closes, not with its box", async (t) => {
  const f = await intoPause(t, GREEGREES.later);
  for (const line of TALK) {
    await upTo(f, line);
    h.ticks(f, 3);
    assert.equal(has(f, ITEM.greegree), 0, line);
  }
  await h.continueLine(f);
  assert.deepEqual([has(f, ITEM.greegree), h.shown(f)], [1, null], "on the tick the chatbox closes");
  await ending(f, GREEGREES.later, "later");
});

const LEAVE = {
  "walks away": CLICKS.walk,
  teleports: CLICKS.teleport,
  "closes the chatbox": (f) => send(f, { type: "interface_close" }),
  dies: async (f) => {
    f.player.setHitpoints(0);
    for (let i = 0; i < 40 && (i < 2 || f.player.getHitpoints() <= 0); i++) h.tick(f);
  },
  "logs out": (f) => relog(f.t, f, (left) => send(left, { type: "logout" })),
  disconnects: (f) => relog(f.t, f, (left) => left.connection.cleanup("socket_close")),
};
for (const [which, spell] of Object.entries(GREEGREES)) {
  for (const [how, leave] of Object.entries(LEAVE)) {
    test(`a player who ${how} between the ${which} greegree's box and the end of the talk gets it once, at the end of the next`, async (t) => {
      for (const line of TALK) {
        let f = await intoPause(t, spell);
        const { zooknock } = f;
        const spot = f.player.getLocation().clone();
        await upTo(f, line);
        f = (await leave(f)) ?? f;
        h.ticks(f, 10);
        assert.deepEqual([h.shown(f), has(f, ITEM.greegree)], [null, 0], `${line}: the talk is over`);
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
        f.player.moveTo(spot);
        h.ticks(f, 2);
        await h.talk(f, zooknock);
        assert.ok(h.shown(f)?.text.startsWith(spell.box), `${line}: picked up at the box, ${JSON.stringify(h.shown(f))}`);
        await play(f, async () => {});
        assert.deepEqual([has(f, ITEM.greegree), has(f, ITEM.talisman), h.stage(f)], [1, 0, 8], line);
        f.zooknock = zooknock;
        await ending(f, spell, line);
        h.core.World.getNpcs().remove(zooknock);
      }
    });
  }

  test(`the ${which} greegree waits for room when the pack is full at the end of the talk`, async (t) => {
    const f = await intoPause(t, spell);
    await upTo(f, TALK[3]);
    while (f.player.getInventory().getFreeSlots() > 0) give(f, 1963);
    const full = async (note) => {
      assert.equal(has(f, ITEM.greegree), 0, note);
      assert.equal(f.messages.filter(({ text }) => text === "You need a free inventory slot for the greegree.").length, 1, note);
      assert.equal(h.stage(f), 8);
      f.messages.length = 0;
    };
    await play(f, async () => {});
    await full("at the end");
    await play(f, () => h.talk(f, f.zooknock));
    await full("still full at the next talk");
    f.player.getInventory().deleteNumber(1963, 1);
    await ending(f, spell, "with room");
  });
}

test("a logout inside the first greegree's cutscene keeps it for the next talk", async (t) => {
  const f = await intoPause(t, GREEGREES.first);
  const spot = f.player.getLocation().clone();
  await upTo(f, "Well observed.");
  const back = await relog(t, f, (left) => send(left, { type: "logout" }));
  assert.deepEqual([has(back, ITEM.greegree), h.stage(back)], [0, 7]);
  back.player.moveTo(spot);
  h.ticks(back, 2);
  await ending(back, GREEGREES.first, "cutscene");
  assert.equal(h.stage(back), 8);
});

test("an older save that already has its first greegree plays the scene without another", async (t) => {
  const f = await onAtoll(t, [2805, 9143, 0], { items: [ITEM.greegree], attributes: { [ATTRIBUTE("garkor-asked")]: true, [ATTRIBUTE("zooknock-met")]: true,
    "monkey-madness-i:greegree-exchange": { initial: true, talisman: true, remains: ITEM.corpse, talismanCredit: true, remainsCredit: true, committed: true } } });
  f.zooknock = beside(f, 7170);
  await ending(f, GREEGREES.first, "older save");
  assert.equal(h.stage(f), 8);
});

test("a talisman used on Zooknock during the spell stays in the pack", async (t) => {
  // c083e0bc ticks 7132 and 7204.
  for (const spell of Object.values(SPELLS)) {
    const f = await intoPause(t, spell);
    give(f, ITEM.talisman);
    await send(f, { type: "item_on_npc", targetIndex: f.zooknock.getIndex(), itemId: ITEM.talisman,
      slot: f.player.getInventory().getSlotForItemId(ITEM.talisman), widgetId: 149 << 16 });
    h.ticks(f, PAUSE);
    assert.ok(h.shown(f)?.text.startsWith(spell.box));
    h.ticks(f, 6);
    assert.ok(h.shown(f)?.text.startsWith(spell.box));
    assert.equal(has(f, ITEM.talisman), 1);
    h.core.World.getNpcs().remove(f.zooknock);
  }
});

test("each of the five banana trees in Marim empties in five picks and fills up again, with a game message and no sound", async (t) => {
  const [FULL, EMPTY, BANANA] = [4749, 4754, 1963];
  // c083e0bc ticks 4860-4877 (2744,2796, full again at 5376) and 5139-5154 (2742,2797); the others are not recorded.
  for (const at of [[2744, 2796], [2742, 2797], [2746, 2793], [2741, 2795], [2744, 2792]]) {
    const beside = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => [at[0] + dx, at[1] + dy, 0])
      .find((tile) => !h.core.RegionManager.blocked(new h.core.Location(...tile), null));
    const f = await onAtoll(t, beside, { monkey: true });
    const tree = (id) => h.core.MapObjects.get(id, new h.core.Location(...at, 0), null);
    const face = tree(FULL)?.getFace();
    assert.ok(Number.isInteger(face), `a full tree at ${at}`);
    const calls = f.calls.length;
    for (let id = FULL; id < EMPTY; id++) {
      await h.clickObject(f, id, at);
      assert.equal(tree(id + 1)?.getFace(), face, `${id} becomes ${id + 1} at ${at}`);
    }
    assert.equal(has(f, BANANA), 5);
    const picked = f.messages.filter(({ text }) => text === "You pick a banana.");
    assert.deepEqual(picked.map(({ type }) => type), Array(5).fill(undefined), "not spam, as on Karamja");
    assert.equal(f.calls.slice(calls).filter(({ name }) => name === "sendSoundEffect").length, 0);
    for (let i = 0; i < 520 && !tree(FULL); i++) h.tick(f);
    assert.equal(tree(FULL)?.getFace(), face, `full again at ${at}`);
  }
});

// Recorded: 518-521 (317dacf4 ticks 2600-2838, c083e0bc ticks 2841-2943). The other voices are the Hit sounds setting's.
test("the tunnel's hits use the player's own hurt voice, for both body types and both Hit sounds settings, and 521 in monkey form", async (t) => {
  const { Appearance } = h.core;
  const HIT_SOUNDS_SETTING = 382;
  const [TYPE_A, TYPE_B] = [[518, 519, 520, 521], [509, 510]];
  const VOICES = [...TYPE_A, ...TYPE_B];
  const cases = [
    { body: 0, voices: TYPE_A }, { body: 1, voices: TYPE_B },
    { body: 0, setting: 0, voices: TYPE_A }, { body: 0, setting: 1, voices: TYPE_B },
    { body: 1, setting: 0, voices: TYPE_A }, { body: 1, setting: 1, voices: TYPE_B },
    { body: 0, monkey: true, voices: [521] }, { body: 1, monkey: true, voices: [521] },
  ];
  for (const { body, setting, monkey = false, voices } of cases) {
    const name = JSON.stringify({ body, setting, monkey });
    const f = await onAtoll(t, [2776, 9119, 0], { monkey });
    assert.equal(f.player.getNpcTransformationId() >= 0, monkey, name);
    f.player.getAppearance().setLook(Appearance.GENDER, body);
    if (setting !== undefined) {
      const request = { player: f.player, settingId: HIT_SOUNDS_SETTING, option: setting, handled: false };
      h.PM.emitCustomEvent("settings:option-chosen", request);
      assert.equal(request.handled, true, name);
    }
    const maximum = f.player.getHitpoints();
    const heard = [];
    let hits = 0;
    for (let i = 0; i < 4000 && (hits < 5 || new Set(heard).size < voices.length); i++) {
      f.player.setHitpoints(maximum);
      const from = f.calls.length;
      h.tick(f);
      f.player.getCombat().getHitQueue().process(h.core.World.processCycle);
      if (f.player.getHitpoints() < maximum) hits++;
      heard.push(...f.calls.slice(from).filter(({ name: call, args }) => call === "sendSoundEffect" && VOICES.includes(args[0])).map(({ args }) => args[0]));
    }
    assert.deepEqual([...new Set(heard)].sort(), [...voices].sort(), name);
    assert.equal(heard.length, hits, `${name}: one voice a hit`);
  }
});

test("the denture and mould crates ask with the box's own No and Yes buttons", async (t) => {
  for (const [crate, tileOf, stand, item] of [
    [4715, [2767, 2769], [2767, 2770, 0], ITEM.dentures], // ticks 2126-2130
    [4724, [2782, 9172], [2782, 9171, 0], ITEM.mould], // ticks 2177-2182
  ]) {
    const f = await onAtoll(t, stand, { stage: 5 });
    const sender = f.player.getPacketSender();
    const scripts = [];
    const sendClientScript = sender.sendClientScript.bind(sender);
    sender.sendClientScript = (id, ...args) => {
      scripts.push([id, ...args]);
      return sendClientScript(id, ...args);
    };
    const box = async (press) => {
      await h.clickObject(f, crate, tileOf);
      for (let i = 0; i < 10 && h.shown(f)?.who !== "ItemStatementDialogue"; i++) h.tick(f);
      const line = h.shown(f);
      assert.ok(line?.text.includes("Do you wish to take one?"), JSON.stringify(line));
      assert.equal(MultiChatboxPrompt.getPending(f.player), null, "no chatbox menu repeats the question");
      assert.deepEqual(scripts.filter(([id]) => id === 2868).at(-1), [2868, "No|Yes"]);
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: 193 << 16, childIndex: press }]);
      h.ticks(f, 2);
    };
    await box(0); // No
    assert.equal(has(f, item), 0, "No takes nothing");
    assert.equal(h.shown(f), null, "No closes the box");
    await box(1); // Yes (sub=1, ticks 2129 and 2181)
    assert.equal(has(f, item), 1, "Yes takes one");
    const sounds = f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ args }) => args[0]);
    assert.ok(sounds.includes(2582), `both crates sound as the item is taken (317dacf4 ticks 2130 and 2182, c083e0bc tick 2294): ${sounds}`);
  }
});

test("the rope at the foot of the hole leads back up into the eastern building", async (t) => {
  const f = await onAtoll(t, [2797, 9169, 0], { monkey: true });
  await h.clickObject(f, 4728, [2798, 9169]);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [2764, 2768, 0]);
});

test("the rope of the mould's room leads up into the western building, whose ladder is the way on", async (t) => {
  const f = await onAtoll(t, [2764, 9166, 0], { monkey: true });
  await h.clickObject(f, 4889, [2764, 9165]);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [2749, 2767, 0]);
  await h.clickObject(f, 4772, [2752, 2767]);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [2752, 2768, 1]);
});

/** Closed and open trapdoor, its tile, the tile below; the crack back up, its tile and the platform's tile. */
const PLATFORM_CORNERS = [
  [5799, 5803, [2696, 9212], [2696, 9210, 0], 5794, [2696, 9211]],
  [5800, 5804, [2741, 9205], [2739, 9205, 0], 5795, [2740, 9205]],
  [5801, 5805, [2690, 9163], [2692, 9163, 0], 5796, [2691, 9163]],
  [5802, 5806, [2736, 9159], [2736, 9161, 0], 5797, [2736, 9160]],
];

test("the platform's four trapdoors lead down to the banana trees and the cracks back up, or to Bonzara and out again", async (t) => {
  for (const [closed, open, at, below, crack, crackAt] of PLATFORM_CORNERS) {
    const f = await onAtoll(t, [...at, 1], { stage: 8 });
    const said = () => f.messages.filter(({ text }) => text === "The trapdoor opens...").length;
    await h.clickObject(f, closed, at);
    for (let i = 0; i < 6 && !said(); i++) h.tick(f);
    assert.equal(said(), 1, `${closed} opens`);
    h.ticks(f, 8);
    assert.deepEqual(tile(f), [...at, 1], `opening ${closed} goes nowhere`);
    await h.clickObject(f, open, at);
    h.ticks(f, 10);
    assert.deepEqual(tile(f), below, `down ${open}`);
    await h.clickObject(f, crack, crackAt);
    h.ticks(f, 10);
    assert.deepEqual(tile(f), [...at, 1], `up ${crack}`);
  }
  const f = await onAtoll(t, [2715, 9184, 0], { stage: 8 });
  await h.clickObject(f, 5798, [2715, 9185]);
  h.ticks(f, 10);
  assert.deepEqual(tile(f), [2415, 9908, 0], "into the statue");
  await h.clickObject(f, 5793, [2415, 9907]);
  h.ticks(f, 10);
  assert.deepEqual(tile(f), [2715, 9184, 0], "out of it");
});

const SIGIL_READY = { [ATTRIBUTE("sigil-given")]: true, [ATTRIBUTE("chapter4-seen")]: true, [ATTRIBUTE("garkor-asked")]: true };
const fighters = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.isRegistered?.() !== false);
const demonOf = (f) => fighters(f).find((npc) => npc.getId() === 1443);
async function inBattle(t) {
  const f = await onAtoll(t, [2807, 2762, 0], { stage: 8, items: [ITEM.sigil], attributes: SIGIL_READY });
  await play(f, () => wear(f, ITEM.sigil, "Wear"), ["Yes"], 70);
  assert.ok(demonOf(f), "the Jungle Demon is unleashed");
  return f;
}
async function downTheTrapdoor(f) {
  f.player.moveTo(new h.core.Location(2690, 9164, 1));
  h.tick(f);
  await h.clickObject(f, 5801, [2690, 9163]);
  await h.clickObject(f, 5805, [2690, 9163]);
}
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
/** Opens the trapdoor and starts down it, two ticks into the trip. */
async function stepDown(f) {
  f.player.moveTo(new h.core.Location(2690, 9163, 1));
  h.tick(f);
  await h.clickObject(f, 5801, [2690, 9163]);
  await h.dispatch(f, { type: "object_option", id: 5805, x: 2690, y: 9163, clickType: 1 });
  h.ticks(f, 2);
}
async function upTheCrack(f) {
  await h.clickObject(f, 5796, [2691, 9163]);
  h.ticks(f, 10);
  assert.deepEqual(tile(f), [2690, 9163, 1]);
}

test("the squad is gone once the player goes down; a living demon waits for the way back up, a beaten one leaves nobody", async (t) => {
  const f = await inBattle(t);
  await downTheTrapdoor(f);
  h.ticks(f, 10);
  assert.deepEqual([tile(f), fighters(f).length], [[2692, 9163, 0], 0]);
  await upTheCrack(f);
  assert.ok(demonOf(f), "the fight goes on");
  f.player.setAttribute(ATTRIBUTE("demon-killed"), true);
  await downTheTrapdoor(f);
  h.ticks(f, 10);
  await upTheCrack(f);
  assert.equal(fighters(f).length, 0, "nobody is left on the platform (Wiki, Bonzara)");
});

test("a player struck down on the way through the trapdoor is not carried on", async (t) => {
  const f = await inBattle(t);
  await stepDown(f);
  const visited = [];
  assert.deepEqual([tile(f), held(f)], [[2690, 9163, 1], true], "on the way");
  f.player.setHitpoints(0);
  for (let i = 0; i < 12; i++) { h.tick(f); visited.push(tile(f).join()); }
  assert.ok(!visited.includes("2692,9163,0"), visited.join(" | "));
  assert.equal(held(f), false, "nor left held still");
});

test("a player who goes down mid-fight is held until the screen is back", async (t) => {
  const f = await inBattle(t);
  await stepDown(f);
  for (let i = 0; i < 6 && tile(f)[2] === 1; i++) h.tick(f);
  assert.deepEqual(tile(f), [2692, 9163, 0]);
  h.ticks(f, 2);
  assert.equal(fighters(f).length, 0, "the squad is gone");
  assert.equal(held(f), true, "the screen is still black");
  h.ticks(f, 4);
  assert.equal(held(f), false);
});

test("the Jungle Demon casts at a player who has not moved, from where it stands, and comes after one who has", async (t) => {
  const f = await inBattle(t);
  const demon = demonOf(f);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99).setCurrentLevel(h.core.Skill.HITPOINTS, 99, false);
  const casts = [];
  const animate = demon.performAnimation.bind(demon);
  demon.performAnimation = (animation) => { casts.push(animation.getId()); return animate(animation); };
  const home = demon.getLocation().clone();
  const round = (count) => {
    for (let i = 0; i < count; i++) {
      f.player.setHitpoints(99);
      h.tick(f);
      demon.process(); // the harness turns only the player
      demon.resetUpdating?.();
    }
  };
  round(14);
  assert.ok(casts.filter((id) => id === 69).length >= 2, `casts: ${casts}`);
  assert.ok(demon.getLocation().equals(home), "it stands its ground");
  f.player.moveTo(new h.core.Location(2702, 9168, 1));
  round(8);
  assert.ok(!demon.getLocation().equals(home), "it comes after the player");
});

test("Glough sells the way round the hangar's panel in his house, only once Daero has told of it", async (t) => {
  const GLOUGH = 1425, COINS = 995;
  const f = h.actor(t, { at: [2478, 3463, 1], stage: 4, done: [] });
  f.player.getInventory().adds(COINS, 200000);
  let lines = await talk(f, GLOUGH);
  assert.ok(!lines.some((line) => line.includes("You look frustrated")), lines.join("\n"));
  f.player.setAttribute(ATTRIBUTE("mm-daero"), 5);
  lines = await talk(f, GLOUGH, undefined, ["Yes, I suppose I do.", "Ok then. You win again, Glough."]);
  assert.ok(lines.some((line) => line.includes("You look frustrated")), lines.join("\n"));
  assert.deepEqual([h.stage(f), has(f, COINS)], [5, 0]);
});

test("Lumo greets a second talk as his first again, and every later one the same", async (t) => {
  const f = await onAtoll(t, [2770, 2795, 0]);
  const greeting = async () => (await talk(f, 7160)).find((line) => line.startsWith("Lumo: "));
  assert.equal(await greeting(), "Lumo: Hello - Who are you?");
  assert.equal(await greeting(), "Lumo: So human, what can we do for you?");
  for (let i = 0; i < 2; i++) assert.equal(await greeting(), "Lumo: What can I do for you, human?");
});

test("Garkor hears of a lost sigil only from a player without one", async (t) => {
  for (const items of [[ITEM.sigil], []]) {
    const f = await onAtoll(t, [2807, 2762, 0], { stage: 8, items, attributes: { ...SIGIL_READY, [ATTRIBUTE("garkor-met")]: true,
      [ATTRIBUTE("garkor-disguised")]: true, [ATTRIBUTE("monkey-delivered")]: true, [ATTRIBUTE("awowogei-met")]: true } });
    const lines = await talk(f, 7158);
    const menu = lines.find((line) => line.startsWith("menu: ")) ?? lines.join("\n");
    assert.ok(menu.includes("What should I do now?"), menu);
    assert.equal(menu.includes("I've lost the sigil."), items.length === 0, menu);
  }
});
