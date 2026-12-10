// Run after `yarn build`: node --test tests/dt2-finale-bandit.test.cjs
//
// Desert Treasure II after the quest (dt2/Finale.DesertTreasureII.js): the Mysterious Bandit in the
// Ancient Vault (rsprox 2337, 3168; Wiki: Mysterious Bandit, Ancient lamp) and Azzanadra's ring of
// visibility branch, which counts a banked ring as brought (rsprox 1703 t18005).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const BANDIT = 12347;
const VISIBLE_VARBIT = 15151, MET_VARBIT = 15143;
const RING_NOT_BROUGHT = "5SaTEj", RING_BROUGHT = "ZicU9h";

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
});

/** The finale unit with its hooks recorded, and a quest whose completion the test sets. */
function finale() {
  const hooks = { variant: [], condition: [], events: new Map(), areas: [] };
  const api = new Proxy({
    core,
    persistAttribute() {},
    onNpcDialogueVariant: (fn) => hooks.variant.push(fn),
    onNpcDialogueCondition: (fn) => hooks.condition.push(fn),
    onCustomEvent(name, fn) { if (!hooks.events.has(name)) hooks.events.set(name, []); hooks.events.get(name).push(fn); },
    registerArea: (area) => hooks.areas.push(area),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const state = { complete: true };
  const attrs = Object.fromEntries(["FINAL_CELL_ACTIVE", "FINAL_CELL_OPEN", "FINAL_CELL_GEAR", "FINAL_CELL_CHEST",
    "FINAL_CELL_GATE_OPENED", "FINAL_FIGURE_STARTED", "FINAL_FIGURE_DEFEATED", "FINAL_ROOM", "FINAL_WIGHTS_STARTED",
    "FINAL_WIGHTS_COMPLETE", "FINAL_AFTERMATH_PROGRESS"].map((key) => [key, `test:${key}`]));
  attrs.REWARD_LAMP_USED = "desert-treasure-ii:reward-lamp-used";
  require("../plugins/quests/dt2/Finale.DesertTreasureII")(api, {
    I: core.ItemIdentifiers, N: core.NpcIdentifiers, S: { FINALE: 1, COMPLETE: 2 }, PAGE: "Desert Treasure II - The Fallen Empire",
    attrs, quest: () => ({ isComplete: () => state.complete }), spawned: () => new WeakMap(), stage: () => 2,
    syncNativeProgress() {}, statement() {}, talk() {}, startTranscript() {},
  });
  const ask = (list, event) => list.map((fn) => fn(event)).find((answer) => answer !== null && answer !== undefined) ?? null;
  return {
    state, attrs, hooks,
    variant: (player) => ask(hooks.variant, { player, npcId: BANDIT }),
    condition: (player, stepId, npcId = BANDIT) => ask(hooks.condition, { player, npcId, stepId }),
    emit: (name, event) => (hooks.events.get(name) ?? []).forEach((fn) => fn(event)),
  };
}

let next = 4400;
function player() {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bandit" + p.getIndex());
  return p;
}

test("his first talk plays until its menu opens, then the standard one; met is saved and sent", () => {
  const f = finale();
  const p = player();
  assert.equal(f.variant(p), "first-time-speaking");
  const line = { player: p, npcId: BANDIT, text: "Indeed." };
  f.emit("npc-dialogue:line", line);
  assert.equal(typeof line.after, "function");
  line.after();
  assert.equal(f.variant(p), "standard-dialogue");
  assert.equal(p.getPacketSender().getVarbit(MET_VARBIT), 1);
});

test("he is shown from the first vault visit after the quest, not before it", () => {
  const f = finale();
  const p = player();
  const [vault] = f.hooks.areas;
  f.state.complete = false;
  vault.postEnter(p);
  assert.equal(p.getPacketSender().getVarbit(VISIBLE_VARBIT), 0);
  f.state.complete = true;
  vault.postEnter(p);
  assert.equal(p.getPacketSender().getVarbit(VISIBLE_VARBIT), 1);
});

test("lamps not used and not held are owed, and he hands them over", () => {
  const f = finale();
  const p = player();
  p.setAttribute("desert-treasure-ii:reward-lamps-used", 1);
  p.setAttribute(f.attrs.REWARD_LAMP_USED, true);
  assert.equal(f.condition(p, "czT0FW"), true);
  f.emit("npc-dialogue:action", { player: p, npcId: BANDIT, stepId: "9A4bvb" });
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ANCIENT_LAMP), 2);
  assert.equal(f.condition(p, "czT0FW"), false);
  // A save from before the count (a lamp used, none counted) is owed nothing.
  const legacy = player();
  legacy.setAttribute(f.attrs.REWARD_LAMP_USED, true);
  assert.equal(f.condition(legacy, "UUYlO3"), false);
});

test("the ring is always handed over at completion, so his 'Azzanadra offered me a ring...' stays hidden", () => {
  const f = finale();
  assert.equal(f.condition(player(), "Aq6SKx"), false);
});

test("Azzanadra counts a banked ring of visibility as brought", () => {
  const f = finale();
  const p = player();
  assert.equal(f.condition(p, RING_BROUGHT, 12307), false);
  assert.equal(f.condition(p, RING_NOT_BROUGHT, 12307), true);
  p.getBank(0).add(new core.Item(core.ItemIdentifiers.RING_OF_VISIBILITY, 1), false);
  assert.equal(f.condition(p, RING_BROUGHT, 12307), true);
  assert.equal(f.condition(p, RING_NOT_BROUGHT, 12307), false);
});
