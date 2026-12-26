// Run after `yarn build`: node --test tests/tower-of-life-talks-left.test.cjs
//
// Every talk of Tower of Life, left on each of its boxes: the continue (or the menu's answer) that comes after the player has
// died, teleported or been moved advances nothing, gives nothing, opens nothing and completes nothing. Ours: no public
// recording shows it. Real packets, every plugin and the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, actor, WAYS_OUT, CLICKS, done, assertFree, YARD, SETTLE } = require("./helpers/tower-of-life-interruptions.cjs");

const NPC = { EFFIGY: 6154, BONAFIDO: 3587, BLACK_EYE: 3596, NO_FINGERS: 3597, GUNS: 3599, CAGED: 6155, FREED: 3588 };
const ITEM = { HARD_HAT: 10862, SHIRT: 10863, TROUSERS: 10864, BOOTS: 10865, BEER: 1917, HAMMER: 2347, SAW: 8794 };
const OUTFIT = [ITEM.HARD_HAT, ITEM.SHIRT, ITEM.TROUSERS, ITEM.BOOTS];
const TOOLS = [ITEM.HAMMER, ITEM.SAW];
const times = (count, id) => Array(count).fill(id);
const PARTS = {
  pressure: [...times(4, 10874), ...times(3, 10873), ...times(4, 10875)],
  pipe: [...times(6, 10866), ...times(4, 10871), ...times(5, 10872)],
  cage: [...times(5, 10876), ...times(4, 10870)],
};
const TOP_FLOOR = [2649, 3220, 3], SECOND_FLOOR = [2646, 3221, 2], DUNGEON = [3041, 4394, 0];
const TOP_LADDER = 17974, TOP_LADDER_TILE = [2647, 3221];
const MACHINES_WORKING = { "quest.tower_of_life.pressure": 2, "quest.tower_of_life.pipe": 2, "quest.tower_of_life.cage": 2 };
const MIND_HALF_MAGIC = { "quest.tower_of_life.mind-align": 4 };
const HAT_ANSWERS = ["Three", "Torn curtains", "10 clay pieces"];
const MAGIC_ANSWERS = [
  "With the aid of 5 fire runes.", "With the help of the magical dragonstones!", "Runecraft, enchant jewellery, perform alchemy.",
  "Turn them into bananas or peaches!", "Depends where you are headed, but teleport spells are a safe bet.",
  "Yes, you can make magic potions to boost your skills.", "By harnessing the power of the gods!",
];
const SAVED_KEYS = ["flags", "pressure", "pipe", "cage", "mind-align"].map((key) => `quest.tower_of_life.${key}`);
/** Longer than the longest wait inside a talk (the climb to the creation). */
const NEXT_BOX = 40;

before(setup);
after(h.teardown);

const near = (id, [x, y, z] = YARD) => (f) => h.talk(f, h.spawn(f, id, [x + 1, y, z]));
const click = (id, [x, y]) => (f) => h.clickObject(f, id, [x, y]);
const machine = (id, tile, parts, at) => ({ stage: 8, options: { at, items: [...parts, ...TOOLS] }, start: click(id, tile), picks: ["Yes"] });
const wear = (f) => {
  const { Equipment, Item } = h.core;
  [Equipment.HEAD_SLOT, Equipment.BODY_SLOT, Equipment.LEG_SLOT, Equipment.FEET_SLOT].forEach((slot, i) => f.player.getEquipment().setItem(slot, new Item(OUTFIT[i], 1)));
};

/** Each talk, and what its boxes change when they are answered beside it, in order (see `changes`). */
const TALKS = {
  "Effigy's start": { stage: 0, start: near(NPC.EFFIGY), picks: ["Yes."], does: ["stage 2"] },
  "Bonafido's offer": { stage: 2, start: near(NPC.BONAFIDO), does: ["stage 4"] },
  "'No fingers' and the boots": { stage: 4, start: near(NPC.NO_FINGERS), does: ["flags"] },
  "'Black-eye' and the hard hat": { stage: 4, start: near(NPC.BLACK_EYE), picks: HAT_ANSWERS, does: ["items flags"] },
  "'Black-eye' after the quest": { stage: 18, start: near(NPC.BLACK_EYE), picks: HAT_ANSWERS, does: ["items"] },
  "'The Guns' and the shirt": { stage: 4, options: { items: [ITEM.BEER] }, start: near(NPC.GUNS), does: ["items flags"] },
  "Bonafido's quiz": { stage: 4, dress: true, start: near(NPC.BONAFIDO), does: ["stage 6"],
    picks: ["Tea", "Whistle for attention", "Your legs are getting a bit cold", "Carry on, it'll fix itself"] },
  "the pressure machine": { ...machine(21873, [2648, 3222], PARTS.pressure, [2649, 3221, 1]), does: ["items pressure", "interface 510"] },
  "the pipe machine": { ...machine(21943, [2649, 3214], PARTS.pipe, [2651, 3220, 2]), does: ["items pipe", "interface 511"] },
  "the cage": { ...machine(21941, [2648, 3217], PARTS.cage, TOP_FLOOR), does: ["items cage", "interface 509"] },
  "the hand-off": { stage: 8, options: { attributes: MACHINES_WORKING }, start: near(NPC.EFFIGY), does: ["stage 10"] },
  "the creation": { stage: 10, options: { at: SECOND_FLOOR }, start: click(TOP_LADDER, TOP_LADDER_TILE), does: ["stage 11"] },
  "confronting Effigy": { stage: 11, start: near(NPC.EFFIGY), does: ["stage 12"] },
  "the Homunculus's mind": { stage: 12, options: { at: TOP_FLOOR }, start: near(NPC.CAGED, [2649, 3219, 3]), picks: MAGIC_ANSWERS,
    does: ["stage 14 mind-align", ...times(7, "mind-align"), "stage 16"] },
  "the Homunculus's mind again": { stage: 14, options: { at: TOP_FLOOR, attributes: MIND_HALF_MAGIC }, start: near(NPC.CAGED, [2649, 3219, 3]),
    does: ["mind-align"] },
  "the scare": { stage: 16, start: near(NPC.EFFIGY), does: ["stage 17"] },
  "the dungeon": { stage: 17, options: { at: DUNGEON }, start: near(NPC.FREED, DUNGEON), does: ["stage 18 interface 153 xp"] },
};

async function begin(t, talk) {
  const f = actor(t, talk.stage, talk.options);
  if (talk.dress) wear(f);
  await talk.start(f);
  assert.ok(await nextBox(f), "the talk began");
  return f;
}
function seeActors(f) {
  const local = f.player.getLocalNpcs();
  for (const npc of h.core.World.getNpcs()) if (npc?.__questSceneOwner === f.player && !local.includes(npc)) local.push(npc);
}
/** Whether another box or menu comes. */
async function nextBox(f) {
  for (let i = 0; i < NEXT_BOX && !h.shown(f); i++) { seeActors(f); h.tick(f); }
  return h.shown(f) !== null;
}
/** The packet that answers what is up: a menu's next pick, or the box's continue. Null for a menu with no pick left. */
function answerTo(f, picks) {
  const box = h.shown(f);
  if (box.who === "menu") {
    if (!picks.length) return null;
    const at = box.text.split("|").indexOf(picks[0]);
    assert.ok(at >= 0, `"${picks[0]}" in ${box.text}`);
    picks.shift();
    return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: at + 1 };
  }
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
}
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  h.tick(f);
}
/** Answers `count` boxes; false when the talk is over before. */
async function answer(f, picks, count) {
  for (let i = 0; i < count; i++) {
    const packet = answerTo(f, picks);
    if (!packet) return false;
    await send(f, packet);
    if (!await nextBox(f)) return false;
  }
  return true;
}

/** What they carry and wear, by item. */
const amounts = (f) => {
  const held = {};
  for (const item of [...f.player.getInventory().getItems(), ...f.player.getEquipment().getItems()]) if (item?.getId() > 0) held[item.getId()] = (held[item.getId()] ?? 0) + item.getAmount();
  return held;
};
const stateOf = (f) => ({
  stage: h.stage(f), items: amounts(f), interface: f.player.getInterfaceId(), xp: f.player.getSkillManager().getTotalExp?.() ?? 0,
  ...Object.fromEntries(SAVED_KEYS.map((key) => [key.split(".").pop(), Number(f.player.getAttribute(key) ?? 0)])),
});
/** The names of what differs, with the new value for the stage and the interface. */
function changes(from, to) {
  return ["stage", "items", "interface", "xp", "flags", "pressure", "pipe", "cage", "mind-align"].flatMap((key) => {
    try { assert.deepEqual(to[key], from[key]); return []; } catch { return [["stage", "interface"].includes(key) ? `${key} ${to[key]}` : key]; }
  }).join(" ");
}
/** The boxes of a talk whose answer changes something, by their place, and how many boxes it has. */
async function decisive(t, talk) {
  const f = await begin(t, talk);
  const picks = [...(talk.picks ?? [])], found = new Map();
  let boxes = 0;
  for (let going = true; going; boxes++) {
    const from = stateOf(f);
    const packet = answerTo(f, picks);
    if (!packet) break;
    await send(f, packet);
    going = await nextBox(f);
    const what = changes(from, stateOf(f));
    if (what) found.set(boxes, what);
  }
  done(f);
  return { found, boxes };
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: a box continued by a player who has left does nothing`, async (t) => {
    const { found, boxes } = await decisive(t, talk);
    assert.deepEqual([...found.values()], talk.does, "what the talk does beside it");
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      // The other ways out close the chat themselves: only a plain move leaves every box up.
      const places = way === "move" ? [...Array(boxes).keys()] : [...found.keys()];
      for (const place of places) {
        const label = `${name}, ${way} at box ${place + 1}`;
        const f = await begin(t, talk);
        const picks = [...(talk.picks ?? [])];
        assert.ok(await answer(f, picks, place), label);
        const from = stateOf(f), packet = answerTo(f, picks);
        leave(f);
        if (way === "logout") {
          for (let i = 0; i < SETTLE; i++) h.core.TaskManager.process();
          assert.equal(changes(from, stateOf(f)), "", label);
          done(f);
          continue;
        }
        await send(f, packet);
        assert.equal(h.shown(f), null, `${label}: no box after it`);
        h.ticks(f, SETTLE);
        const to = stateOf(f);
        // A death may take the pack, never add to it.
        if (way === "death") {
          for (const [id, amount] of Object.entries(to.items)) assert.ok(amount <= (from.items[id] ?? 0), `${label}: ${id}`);
          to.items = from.items;
        }
        assert.equal(changes(from, to), "", label);
        if (way !== "death" || !(talk.options?.items || talk.dress)) await assertFree(f, label); // a death that loses items ends in Death's office
        done(f);
      }
    }
  });

  test(`${name}: after a step, Escape, the run orb, an emote or a side tab a box goes on or is gone`, async (t) => {
    const { found } = await decisive(t, talk);
    for (const [way, packet] of Object.entries(CLICKS)) {
      for (const place of found.keys()) {
        const label = `${name}, ${way} at box ${place + 1}`;
        const f = await begin(t, talk);
        const picks = [...(talk.picks ?? [])];
        assert.ok(await answer(f, picks, place), label);
        const from = stateOf(f), box = h.shown(f).text, stale = answerTo(f, picks);
        await send(f, packet(f));
        const up = h.shown(f)?.text;
        if (up !== undefined) assert.equal(up, box, label);
        await send(f, stale);
        await nextBox(f);
        assert.equal(changes(from, stateOf(f)), up === undefined ? "" : found.get(place), label);
        done(f);
      }
    }
  });
}

test("a talk that was left plays again from its start", async (t) => {
  const f = await begin(t, TALKS["Bonafido's offer"]);
  WAYS_OUT.move(f);
  await send(f, answerTo(f, []));
  f.player.moveTo(new h.core.Location(...YARD));
  h.ticks(f, 2);
  await TALKS["Bonafido's offer"].start(f);
  while (await answer(f, [], 1));
  assert.equal(h.stage(f), 4);
});
