// Run after `yarn build`: node --test tests/grand-tree-guard-fade.test.cjs
//
// The King sends his guard to check the passage: the screen goes dark until he reports, as in five public rsprox.com
// recordings of the quest on normal worlds (docs/quests/grand-tree/README.md, "The King's guard"). Real packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SENT = "Go and check out that passage!";
const REPORT = "We found Glough hiding";
const FADE_UID = (161 << 16) | 1, FADE = 174;
const DARK = [0, 255, 0, 0, 50], LIGHT = [0, 0, 0, 255, 50];
const LUMBRIDGE = [3222, 3218, 0], BY_KING = [2465, 9898, 0], KING = [2464, 9898, 0];
const MAGIC_LEVEL = 25;
const RUNES = ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"];
let core;

before(async () => {
  h.key = "grand_tree";
  await h.setup([[2464, 9897]], { definitions: true });
  core = h.core;
});
after(h.teardown);

const useItem = (f, name, option) => {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
};

/** The King's order showing; `f.fades` lists [tick, script arguments]. */
async function sent(t, items = []) {
  const f = h.actor(t, { at: BY_KING, done: [] });
  h.quest("grand_tree").setStage(f.player, 140);
  for (const name of items) f.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC_LEVEL);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, MAGIC_LEVEL, false);
  f.fades = [];
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (...args) => {
    if (args[0] === FADE_UID && args[1] === FADE) f.fades.push([f.tick, args[3]?.postScripts?.[0]?.args]);
    return mount(...args);
  };
  await h.talk(f, h.spawn(f, core.NpcIdentifiers.KING_NARNODE_SHAREEN, KING));
  for (let i = 0; i < 80 && h.shown(f)?.text !== SENT; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, SENT);
  assert.deepEqual(f.fades, []);
  return f;
}

// 6f2576e1 ticks 12517-12522, 9fc75a7e 4655-4660, 3c2b27ed 7973-7978, 84756ca9 4806-4811, e8be9229 3342-3347.
test("the screen goes dark as the King's order is continued, lightens four ticks later and the guard reports on the fifth", async (t) => {
  const f = await sent(t);
  await h.continueLine(f);
  const from = f.fades[0]?.[0];
  for (let i = 0; i < 10 && !h.shown(f)?.text?.startsWith(REPORT); i++) h.tick(f);
  assert.deepEqual(f.fades, [[from, DARK], [from + 4, LIGHT]]);
  assert.equal(f.tick, from + 5);
});

// Ours: no public recording shows any of these tried.
const DURING = {
  "the Varrock Teleport spell": [RUNES, (f) => {
    const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
  }],
  "a Varrock teleport tablet": [["VARROCK_TELEPORT"], (f) => useItem(f, "VARROCK_TELEPORT", "Break")],
  "an Ectophial": [["ECTOPHIAL"], (f) => useItem(f, "ECTOPHIAL", "Empty")],
  "a walk click": [[], (f) => f.connection.dispatch([{ type: "move", worldX: BY_KING[0] + 1, worldY: BY_KING[1], modifierFlags: 0 }])],
  "being moved": [[], (f) => f.player.moveTo(new core.Location(...LUMBRIDGE))],
  "a death": [[], (f) => f.player.setHitpoints(0)],
  "whatever cancels a player's tasks": [[], (f) => {
    core.TaskManager.cancelTasks(f.player);
    core.TaskManager.cancelTasks(f.player.getIndex());
  }],
};
for (const [how, [items, act]] of Object.entries(DURING)) {
  test(`${how} while the guard is away never leaves the screen dark`, async (t) => {
    const f = await sent(t, items);
    await h.continueLine(f);
    await act(f);
    h.ticks(f, 12);
    assert.deepEqual(f.fades.map(([, args]) => args), [DARK, LIGHT]);
    assert.equal(f.fades[1][0] - f.fades[0][0], 4);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("a logout while the guard is away sends nothing more", async (t) => {
  const f = await sent(t);
  await h.continueLine(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
  for (let i = 0; i < 12; i++) core.TaskManager.process();
  assert.deepEqual(f.fades.map(([, args]) => args), [DARK]);
});
