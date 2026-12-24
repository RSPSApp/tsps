"use strict";
/**
 * Cold War against the user's revision 243.1 capture (ColdWar.bin): the journal at every stage it was opened, the
 * stage map, the move of an old save onto live's stage values, and the transcript cuts the conversations use.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const journal = require("../plugins/quests/coldwar/data/journal.json");
const { buildJournal } = require("../plugins/quests/coldwar/Journal.ColdWar");
const { createState, STAGE, VARBIT, ATTRIBUTE, LEGACY, LEGACY_STAGES } = require("../plugins/quests/coldwar/State.ColdWar");
const createTalk = require("../plugins/quests/coldwar/Talk.ColdWar");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const live = (line) => line.replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);

test("the journal is the capture's at every stage it was opened", () => {
  // The capture's run: cheer, bow, shiver; both flights done; Fred named an enemy; every material carried.
  const facts = { greeting: [5, 4, 1], flights: 3, farmer: 2, carried: () => 99, items: { OAK_PLANK: 1, STEEL_NAILS: 2, HAMMER: 3, SPADE: 4 } };
  for (const [stage, snapshot] of Object.entries(journal.recorded)) {
    assert.deepEqual(buildJournal(Number(stage), facts), snapshot.lines.map(live), `stage ${stage} (tick ${snapshot.tick})`);
  }
});

test("the journal follows the run's own facts", () => {
  const facts = (more) => ({ greeting: [5, 4, 1], flights: 0, farmer: 1, carried: () => 0, items: {}, ...more });
  const at = (stage, more) => buildJournal(stage, facts(more)).join("\n");
  assert.notEqual(at(5), at(5, { carried: () => 99 }), "carried materials are struck");
  assert.notEqual(at(70), at(70, { farmer: 2 }), "what the sheep heard about Fred");
  assert.notEqual(at(50), at(50, { flights: 3 }), "the flights the zoo penguin asked about");
  assert.match(buildJournal(STAGE.COMPLETE, facts()).at(-1), /QUEST COMPLETE!/);
});

test("live's stage values: 0-135 in steps of five", () => {
  const values = Object.values(STAGE);
  assert.equal(values.length, 28);
  values.forEach((value, index) => assert.equal(value, index * 5));
  assert.equal(VARBIT.STAGE, 3293);
});

/** A player with attributes and a packet sender that records varbits. */
function fakePlayer(attributes = {}) {
  const store = new Map(Object.entries(attributes));
  const varbits = new Map();
  return {
    varbits,
    getAttribute: (key) => store.get(key),
    setAttribute: (key, value) => (value === undefined ? store.delete(key) : store.set(key, value)),
    getPacketSender() { return { sendVarbit: (id, value) => varbits.set(id, value) }; },
    getInventory: () => ({ getAmount: () => 0 }),
    getEquipment: () => ({ getItems: () => [] }),
  };
}

function stateFor() {
  const quest = {
    key: "cold_war",
    getStage: (player) => Number(player.getAttribute("quest.cold_war.stage")) || 0,
    setStage: (player, value) => player.setAttribute("quest.cold_war.stage", value),
  };
  const api = { core: {}, emitCustomEvent() {} };
  return createState(api, () => quest);
}

test("an old save moves onto live's stages once, and keeps its facts", () => {
  const state = stateFor();
  const player = fakePlayer({
    "quest.cold_war.stage": 16, [LEGACY.HIDE]: 3, [LEGACY.FARMER]: 2, [LEGACY.DWARF_FLY]: true, [LEGACY.BALLOON_FLY]: false,
  });
  assert.equal(state.migrate(player), true);
  assert.equal(state.getStage(player), STAGE.FRED);
  assert.equal(LEGACY_STAGES[16], STAGE.FRED);
  assert.equal(player.getAttribute(ATTRIBUTE.FARMER), 2);
  assert.equal(player.getAttribute(ATTRIBUTE.FLIGHTS), 1);
  assert.equal(player.getAttribute(LEGACY.HIDE), undefined, "the old keys go");
  assert.equal(player.varbits.get(VARBIT.STAGE), STAGE.FRED);
  assert.equal(state.migrate(player), false, "once");
  assert.equal(state.getStage(player), STAGE.FRED);
});

test("a finished old save stays finished; a new player has nothing to move", () => {
  const state = stateFor();
  const done = fakePlayer({ "quest.cold_war.stage": 135 });
  state.migrate(done);
  assert.equal(state.getStage(done), STAGE.COMPLETE);
  const fresh = fakePlayer();
  assert.equal(state.migrate(fresh), false);
  assert.equal(state.getStage(fresh), 0);
});

test("the conversation cuts: up to an action, a condition's branch, a deep rewrite", () => {
  const { upTo, branch, mapSteps } = createTalk({ core: {} }, { NPC: {}, ITEM: {}, LOC: {} }, {}, {}, { Scenes: {} }, () => null)._test;
  const steps = [
    { player: "a" },
    { type: "action", id: "act" },
    { type: "condition", id: "fail", steps: [{ npc: "no" }] },
    { type: "choice", options: [{ text: "x", steps: [{ type: "condition", id: "deep", steps: [{ npc: "deep" }] }] }] },
  ];
  assert.deepEqual(upTo(steps, "act").map((step) => step.id ?? step.player), ["a", "act"]);
  assert.deepEqual(branch(steps, "fail"), [{ npc: "no" }]);
  assert.deepEqual(branch(steps, "deep"), [{ npc: "deep" }]);
  const rewritten = mapSteps(steps, (step) => (step.npc === "deep" ? [{ npc: "changed" }] : undefined));
  assert.deepEqual(branch(rewritten, "deep"), [{ npc: "changed" }]);
  assert.deepEqual(branch(steps, "deep"), [{ npc: "deep" }], "the original is untouched");
});

test("every transcript variant the conversations play exists on its page", () => {
  const fs = require("fs");
  const path = require("path");
  const pages = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-dialogues.json"), "utf8"));
  const sources = ["Talk", "World"].map((name) => fs.readFileSync(path.join(__dirname, `../plugins/quests/coldwar/${name}.ColdWar.js`), "utf8")).join("\n");
  const named = [...sources.matchAll(/"((?:[a-z0-9]+-){2,}[a-z0-9]+)"/g)].map((match) => match[1]);
  const variants = new Set(["Cold War", "Larry", "Agility Instructor"].flatMap((page) => Object.keys(pages[page]?.variants ?? {})));
  const missing = [...new Set(named)].filter((name) => !variants.has(name) && !name.startsWith("cold-war") && !name.startsWith("penguin-agility"));
  assert.deepEqual(missing, []);
});
