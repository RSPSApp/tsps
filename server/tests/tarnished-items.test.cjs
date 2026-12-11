/**
 * Polishing tarnished items (plugins/items/TarnishedItems.plugin.js), against each tarnished
 * item's Wiki page: 64 Crafting, 200-250 Crafting XP, a random item from the page's table and
 * "You rub the tarnished <item> on your clothes and are surprised to find a shine underneath the grime."
 * Real Player, every plugin loaded, the real item-action hook.
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const WorldDefinition = require("../dist/game/definition/WorldDefinition");

const SHINE = "on your clothes and are surprised to find a shine underneath the grime.";

let core;
let I;
let next = 5600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { level = 99, boost = 0, members = true } = {}) {
  const saved = WorldDefinition.isMembersWorld;
  WorldDefinition.isMembersWorld = () => members;
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("tarnish" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevel(core.Skill.CRAFTING, level).setCurrentLevel(core.Skill.CRAFTING, level + boost);
  const log = { messages: [] };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (m) => { log.messages.push(m); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, m) => { log.messages.push(m); return sender; });
  t.after(() => {
    WorldDefinition.isMembersWorld = saved;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, log, inv: p.getInventory() };
}

function polish(f, slot) {
  const item = f.inv.get(slot);
  const event = { player: f.p, interfaceId: 149, item, itemId: item.getId(), slot, clickType: 1, option: "Polish", handled: false };
  PM.emitItemAction(event);
  return event;
}

const crafting = (f) => f.p.getSkillManager().getExperience(core.Skill.CRAFTING);

/** Math.random answers, in order: the first picks the outcome (out of 10), the second the XP. */
function rolls(t, ...values) {
  const queue = [...values];
  t.mock.method(Math, "random", () => (queue.length ? queue.shift() : 0));
}

const TABLES = [
  ["TARNISHED_LONGSWORD", "tarnished longsword", ["RUNE_LONGSWORD", 5], ["ADAMANT_LONGSWORD", 4], ["DRAGON_LONGSWORD", 1]],
  ["TARNISHED_SPEAR", "tarnished spear", ["RUNE_SPEAR", 7], ["ADAMANT_SPEAR", 2], ["MITHRIL_SPEAR", 1]],
  ["TARNISHED_2H_SWORD", "tarnished 2h sword", ["RUNE_2H_SWORD", 5], ["ADAMANT_2H_SWORD", 4], ["MITHRIL_2H_SWORD", 1]],
  ["TARNISHED_BATTLEAXE", "tarnished battleaxe", ["RUNE_BATTLEAXE", 5], ["ADAMANT_BATTLEAXE", 4], ["DRAGON_BATTLEAXE", 1]],
  ["TARNISHED_HALBERD", "tarnished halberd", ["RUNE_HALBERD", 5], ["ADAMANT_HALBERD", 4], ["DRAGON_HALBERD", 1]],
  ["TARNISHED_RING", "tarnished ring", ["RUBY_RING", 7], ["TOPAZ_RING", 2], ["SAPPHIRE_RING", 1]],
  ["TARNISHED_BRACELET", "tarnished bracelet", ["RUBY_BRACELET", 5], ["DIAMOND_BRACELET", 4], ["TOPAZ_BRACELET", 1]],
  ["TARNISHED_NECKLACE", "tarnished necklace", ["RUBY_NECKLACE", 5], ["DIAMOND_NECKLACE", 4], ["JADE_NECKLACE", 1]],
  ["TARNISHED_AMULET", "tarnished amulet", ["RUBY_AMULET_U_", 6], ["SAPPHIRE_AMULET_U_", 3], ["DIAMOND_AMULET_U_", 1]],
];

for (const [tarnished, noun, ...outcomes] of TABLES) {
  test(`Polish on a ${noun} gives each Wiki outcome at its weight, in the same slot, with 200-250 Crafting XP`, (t) => {
    let start = 0;
    for (const [result, weight] of outcomes) {
      for (const edge of [start, start + weight - 1]) {
        const f = actor(t);
        f.inv.setItem(3, new core.Item(I[tarnished], 1));
        // edge/10 picks the edge-th tenth of the table; 0.999 rolls the top of the XP range.
        rolls(t, (edge + 0.5) / 10, edge === start ? 0 : 0.999);
        const before = crafting(f);
        const event = polish(f, 3);
        assert.equal(event.handled, true);
        assert.equal(f.inv.get(3)?.getId(), I[result], `${noun} roll ${edge} -> ${result}`);
        assert.equal(f.inv.get(3).getAmount(), 1);
        assert.equal(f.inv.contains(I[tarnished]), false);
        assert.equal(crafting(f) - before, edge === start ? 200 : 250);
        assert.deepEqual(f.log.messages, [`You rub the ${noun} ${SHINE}`]);
        t.mock.restoreAll();
      }
      start += weight;
    }
    assert.equal(start, 10);
  });
}

test("below 64 Crafting the item stays tarnished and no XP is given", (t) => {
  const f = actor(t, { level: 63 });
  f.inv.setItem(0, new core.Item(I.TARNISHED_SPEAR, 1));
  const before = crafting(f);
  const event = polish(f, 0);
  assert.equal(event.handled, true);
  assert.equal(f.inv.get(0)?.getId(), I.TARNISHED_SPEAR);
  assert.equal(crafting(f), before);
  assert.deepEqual(f.log.messages, ["You need a Crafting level of 64 to polish this."]);
});

test("a boosted 64 Crafting is enough", (t) => {
  const f = actor(t, { level: 62, boost: 2 });
  f.inv.setItem(0, new core.Item(I.TARNISHED_RING, 1));
  rolls(t, 0, 0);
  const before = crafting(f);
  polish(f, 0);
  assert.equal(f.inv.get(0)?.getId(), I.RUBY_RING);
  assert.equal(crafting(f) - before, 200);
});

test("only the clicked copy is polished; the rest of the stack of drops stays", (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.TARNISHED_HALBERD, 1));
  f.inv.setItem(1, new core.Item(I.TARNISHED_HALBERD, 1));
  rolls(t, 0, 0);
  polish(f, 1);
  assert.equal(f.inv.get(0)?.getId(), I.TARNISHED_HALBERD);
  assert.equal(f.inv.get(1)?.getId(), I.RUNE_HALBERD);
});

test("a stale click on a slot that no longer holds the item does nothing", (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.TARNISHED_LONGSWORD, 1));
  const item = f.inv.get(0);
  f.inv.setItem(0, new core.Item(I.COINS, 5));
  const event = { player: f.p, interfaceId: 149, item, itemId: item.getId(), slot: 0, clickType: 1, option: "Polish", handled: false };
  const before = crafting(f);
  PM.emitItemAction(event);
  assert.equal(f.inv.get(0)?.getId(), I.COINS);
  assert.equal(crafting(f), before);
  assert.deepEqual(f.log.messages, []);
});
