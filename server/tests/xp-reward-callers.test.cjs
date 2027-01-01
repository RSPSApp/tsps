// Run after `yarn build`: node --test tests/xp-reward-callers.test.cjs
// Every reward that opens the skill chooser (240, plugins/interface/XpReward.plugin.js), pressed with the bytes a client
// sends: each choice pays once, only for the chooser it was made on, and the window opens as recorded for all of them.
"use strict";

const { before, after, beforeEach, test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\tsps-xpreward-" + process.pid;
const { decodeClientPackets, encodeVarbit, encodeRunClientScript, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const XpReward = require("../plugins/interface/XpReward.plugin");

const CHOOSER = 240;
const TILE = [3222, 3218];
const ELLEN = 8038;
/** The step of her talk that opens the chooser. */
const ELLEN_OPENS = "P2tord";
const EQUIPMENT_STATS = 84;
const BUSY = 12393;
const LEVEL = 80;
const GRID = "gridmaster";

/** Experience added, in order: what a chooser paid. */
const gains = [];

before(async () => {
  await h.setup([TILE], { definitions: true });
  h.PM.createApi("XpRewardCallers").onCustomEvent("skills:experience-gained", ({ player, experience }) => { if (experience > 0) gains.push(player); });
  // Grid Master registers on its own worlds only.
  const api = h.PM.createApi("XpRewardCallersGrid");
  const Common = require("../plugins/modes/gridmaster/Common.GridMaster");
  Common.init({ core: h.core, emitCustomEvent: api.emitCustomEvent, getPluginConfig: () => true, setWorldProfile() {} });
  require("../plugins/modes/gridmaster/Rewards.GridMaster")(api);
});
after(() => h.teardown());
beforeEach(() => { gains.length = 0; });

const wire = (...bytes) => decodeClientPackets(Buffer.from(bytes))[0];
const short = (n) => [n >> 8 & 255, n & 255];
const IF_BUTTON1 = 23, IF_BUTTON2 = 25, RESUME_PAUSEBUTTON = 62, IF_CLOSE = 55;
const button = (opcode, group, child, slot = 0xffff, item = 0xffff) =>
  wire(opcode, ...short(group), ...short(child), ...short(slot), ...short(item));
const confirm = (slot) => wire(RESUME_PAUSEBUTTON, slot >> 8 & 255, (slot + 128) & 255, ...short(CHOOSER), 0, 0);
const closeButton = () => [button(IF_BUTTON1, CHOOSER, 28), wire(IF_CLOSE)];
const play = () => button(IF_BUTTON1, 378, 72);

/** An item's first option, on the copy in `slot`. */
const rub = (item) => (slot) => button(IF_BUTTON2, 149, 0, slot, item);

/** An item dragged to another slot of the pack. */
const drag = (from, to) => wire(242, ...short(from), ...short(to));
/** What is clicked at 149:0, or a spell of the book (218), used on the chooser; `slot` is the number that reads as a skill. */
const WIDGET = [CHOOSER, 0, 0, 0];
const useOn = (group, child, slot, item) => wire(90, ...WIDGET, 255, 127, child, 0, group, 0, slot, 0, ...short(item), 255, 127);

/** `last`: what the save says before a tome's last chapter, which uses it up. */
const CALLERS = [
  { name: "the genie's lamp", item: 2528 },
  { name: "the Book of Knowledge", item: 11640 },
  { name: "an easy diary lamp", item: 13145 },
  { name: "an easy combat achievement lamp", item: 25920, attributes: { "combat-achievements:claimed": [1] } },
  { name: "Shield of Arrav's lamp", item: 34755 },
  { name: "a Varrock Museum lamp", item: 11185 },
  { name: "Adventure Paths' gatherer lamp", obj: "adventurepath_gatherer_lamp", closesFirst: true, skill: "FISHING", attributes: {
    "adventure-paths:state": { completed: [], free: [], members: [], paths: [1], kits: [], vouchers: [], settings: {}, experience: "new", tutorialComplete: true },
  } },
  { name: "Grid Master's Event lamp", item: 31211, grid: true },
  { name: "One Small Favour's lamp", item: 4447 },
  { name: "A Tail of Two Cats' lamp", item: 6543 },
  { name: "Recipe for Disaster's lamp", item: 7498, done: ["recipe_for_disaster"] },
  { name: "the Darkness of Hallowvale tome", item: 9656, last: { "darkness-of-hallowvale:tome-chapters": 2 } },
  { name: "the Great Brain Robbery's lamp", item: 10889 },
  { name: "Dream Mentor's lamp", item: 11157 },
  { name: "King's Ransom's lamp", item: 11679 },
  { name: "Client of Kourend's lamp", item: 21262 },
  { name: "the Taste of Hope tome", item: 22415, last: { "quest.taste_of_hope.tome": 2 } },
  { name: "X Marks the Spot's lamp", item: 23072 },
  { name: "the lamp of knowledge", item: 23516 },
  { name: "the Sins of the Father tome", item: 24690, done: ["sins_of_the_father"], last: { "quest.sins_of_the_father.tome-chapters": 5 } },
  { name: "A Kingdom Divided's lamp", item: 25820 },
  { name: "The Blood Moon Rises' tome", item: 33715, done: ["the_blood_moon_rises"], last: { "quest.the_blood_moon_rises.tome-uses": 5 } },
  { name: "Ellen's training", npc: ELLEN, done: ["dragon_slayer_ii"] },
];

const send = async (f, ...packets) => {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
};

async function actor(t, caller) {
  const { core } = h;
  const item = caller.item ?? (caller.obj ? core.CacheDefinitions.getObjId(caller.obj) : undefined);
  const f = h.actor(t, { at: [...TILE, 0], items: item ? [item, item] : [], done: caller.done ?? [], attributes: structuredClone(caller.attributes ?? {}) });
  const { player } = f;
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    skills.setExperience(skill, SkillManager.getExperienceForLevel(LEVEL));
    skills.setMaxLevels(skill, LEVEL);
    skills.setCurrentLevel(skill, LEVEL, false);
  }
  if (caller.grid) {
    player.getProfile = () => GRID;
    const { slots } = require("../plugins/modes/gridmaster/Data.GridMaster").load(core.CacheDefinitions);
    const lamps = slots.flatMap((rewards, at) => rewards.flatMap(({ name }, i) => (/k XP Lamp$/.test(name) ? [[at, i + 1]] : [])));
    player.setAttribute("gridmaster:state", { claimed: Object.fromEntries(lamps) });
  }
  const skill = core.Skill[caller.skill ?? "STRENGTH"];
  const slot = [...Array(24).keys()].find((at) => XpReward._test.skillForSlot(at) === skill);
  const frames = [], session = player.getSession(), write = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (frame, ...args) => { frames.push(Buffer.from(frame)); return write(frame, ...args); });
  h.tick(f); // a player just placed is busy for a tick
  gains.length = 0;
  return Object.assign(f, {
    item, skill, slot, frames, skills,
    paid: () => gains.filter((who) => who === player).length,
    held: () => player.getInventory().getAmount(item),
    async open(at = 0) {
      if (item) return send(f, rub(item)(at));
      const npc = f.npcs[0] ?? h.spawn(f, caller.npc, [TILE[0], TILE[1] + 1, 0]);
      await h.converse(f, () => h.talk(f, npc), ["Yes please."]);
      await new Promise((done) => setImmediate(done));
    },
  });
}

const isOpen = (f) => f.player.getPacketSender().isSubInterfaceOpen(CHOOSER);

for (const caller of CALLERS) {
  test(`${caller.name}: script 2524 once, between busy and the window, and two confirms pay once`, async (t) => {
    const f = await actor(t, caller);
    await f.open();
    assert.equal(isOpen(f), true);
    const at = (frame) => f.frames.flatMap((sent, i) => (sent.equals(frame) ? [i] : []));
    const mount = f.player.getPacketSender().getOpenSubInterfaces().find(({ groupId }) => groupId === CHOOSER);
    const scripts = at(encodeRunClientScript(2524, [-1, -1]));
    assert.equal(scripts.length, 1);
    assert.ok(at(encodeVarbit(BUSY, 1)).at(-1) < scripts[0]);
    assert.ok(scripts[0] < at(encodeWidgetOpenSub(mount.targetUid, CHOOSER, 0)).at(-1));
    await send(f, confirm(f.slot), confirm(f.slot));
    assert.equal(f.paid(), 1);
    assert.equal(isOpen(f), false);
  });

  test(`${caller.name}: a late confirm does not answer the next chooser`, async (t) => {
    const f = await actor(t, caller);
    await f.open();
    const before = f.held();
    // Both reach the server while the first chooser is up; the second use is handled first.
    if (f.item) await send(f, ...(caller.closesFirst ? [wire(IF_CLOSE)] : []), rub(f.item)(1), confirm(f.slot));
    else {
      await f.connection.dispatch([confirm(f.slot)]);
      h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: ELLEN, stepId: ELLEN_OPENS });
      await new Promise((done) => setImmediate(done));
      f.connection.processTurnPackets();
    }
    assert.equal(f.paid(), 0);
    assert.equal(f.held(), before);
    assert.equal(isOpen(f), true);
    await send(f, confirm(f.slot));
    assert.equal(f.paid(), 1);
  });

  test(`${caller.name}: a widget op is not a choice`, async (t) => {
    const f = await actor(t, caller);
    await f.open();
    await send(f, button(IF_BUTTON1, CHOOSER, 0, f.slot));
    await send(f, button(IF_BUTTON2, CHOOSER, 0, f.slot));
    assert.equal(f.paid(), 0);
    assert.equal(isOpen(f), true);
    await send(f, confirm(f.slot));
    assert.equal(f.paid(), 1);
  });

  test(`${caller.name}: closed or replaced without a choice pays nothing and can be used again`, async (t) => {
    const f = await actor(t, caller);
    const before = f.held();
    const nothingPaid = async () => {
      await send(f, confirm(f.slot));
      assert.equal(f.paid(), 0);
      assert.equal(f.held(), before);
    };
    await f.open();
    await send(f, ...closeButton(), confirm(f.slot));
    assert.equal(f.player.getInterfaceId(), -1);
    const busy = [0, 1].map((value) => f.frames.findLastIndex((sent) => sent.equals(encodeVarbit(BUSY, value))));
    assert.ok(busy[0] > busy[1], "closing clears busy");
    await nothingPaid();
    await f.open();
    await f.connection.dispatch([confirm(f.slot)]);
    f.player.getPacketSender().sendInterface(EQUIPMENT_STATS);
    f.connection.processTurnPackets();
    await nothingPaid();
    assert.equal(f.player.getInterfaceId(), EQUIPMENT_STATS);
    await send(f, wire(IF_CLOSE));
    await f.open();
    await send(f, confirm(f.slot));
    assert.equal(f.paid(), 1);
  });

  test(`${caller.name}: Play on the welcome screen leaves the choice alone`, async (t) => {
    const f = await actor(t, caller);
    h.PM.emitPlayerLogin({ player: f.player, isNewAccount: false });
    await new Promise((done) => setImmediate(done));
    gains.length = 0;
    await f.open();
    await send(f, play());
    assert.ok(f.frames.length > 0);
    assert.equal(isOpen(f), true);
    await send(f, confirm(f.slot));
    assert.equal(f.paid(), 1);
  });

  test(`${caller.name}: a level gained by the choice pays once`, async (t) => {
    const f = await actor(t, caller);
    f.skills.setExperience(f.skill, SkillManager.getExperienceForLevel(LEVEL + 1) - 1);
    await f.open();
    await send(f, confirm(f.slot), confirm(f.slot));
    assert.ok(f.skills.getMaxLevel(f.skill) > LEVEL);
    assert.equal(f.paid(), 1);
    assert.equal(isOpen(f), false);
    for (let i = 0; i < 6; i++) { await send(f, confirm(f.slot)); h.tick(f); }
    assert.equal(f.paid(), 1);
  });
}

// A tome is pressed at its last chapter, when it goes.
const usedUp = (caller) => ({ ...caller, attributes: { ...caller.attributes, ...caller.last } });

for (const caller of CALLERS.filter(({ npc }) => !npc)) {
  test(`${caller.name}: dragged to another slot while the window is open, the clicked one pays and goes`, async (t) => {
    const f = await actor(t, usedUp(caller)), inventory = f.player.getInventory();
    const [clicked, other] = inventory.getItems();
    await f.open();
    await send(f, drag(0, 5), drag(1, 0));
    assert.equal(inventory.getItems()[5], clicked);
    assert.equal(inventory.getItems()[0], other);
    assert.equal(isOpen(f), true);
    await send(f, confirm(f.slot));
    assert.equal(f.paid(), 1);
    assert.equal(inventory.getItems()[5].getId(), -1);
    assert.equal(inventory.getItems()[0], other);
    assert.equal(f.held(), 1);
  });

  test(`${caller.name}: gone while the window is open, another one does not pay for it`, async (t) => {
    const f = await actor(t, usedUp(caller)), inventory = f.player.getInventory();
    const [, other] = inventory.getItems();
    await f.open();
    inventory.deleteAtSlot(0, 1);
    await send(f, drag(1, 0), confirm(f.slot));
    assert.equal(f.paid(), 0);
    assert.equal(inventory.getItems()[0], other);
    assert.equal(f.held(), 1);
  });

  test(`${caller.name}: the last one gone while the window is open pays nothing`, async (t) => {
    const f = await actor(t, usedUp(caller)), inventory = f.player.getInventory();
    inventory.deleteAtSlot(1, 1);
    await f.open();
    inventory.deleteAtSlot(0, 1);
    assert.equal(isOpen(f), true);
    await send(f, confirm(f.slot));
    assert.equal(f.paid(), 0);
    assert.equal(isOpen(f), false);
  });
}

test("an item or a spell used on the window is not a choice", async (t) => {
  const f = await actor(t, CALLERS[0]);
  await f.open();
  await send(f, useOn(149, 0, f.slot, f.item), useOn(218, 7, f.slot, 0xffff));
  assert.equal(f.paid(), 0);
  assert.equal(isOpen(f), true);
  await send(f, confirm(f.slot));
  assert.equal(f.paid(), 1);
});
