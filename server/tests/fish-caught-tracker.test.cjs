// Run after yarn build: node --test tests/fish-caught-tracker.test.cjs
// tracking_fish_caught (varp 4527): one per item a catch lands, by its amount, from rsprox captures:
// karambwanji +12..+18 a catch (227/00075, 227/1000407), big net boots and mackerel +1 each
// (227/01718 t4253), a harpoonfish and its extra +2 (241/1001563, 242/1001799), the Gauntlet's pond
// +1 a fish (local 1000628). Sent at login, kept across logins.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");

const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;
const realRandom = Math.random;
const events = new Map();
const logins = [];
const persisted = [];
let Fishing;
let VARP;

before(async () => {
  await CachePipeline.initialize();
  VARP = core.CacheDefinitions.getVarpId("tracking_fish_caught");
  const api = new Proxy({
    core,
    getTaskManager: () => ({ submit() {} }),
    getWorld: () => ({}),
    onCustomEvent: (name, handler) => events.set(name, handler),
    emitCustomEvent: (name, payload) => events.get(name)?.(payload),
    onPlayerLogin: (handler) => logins.push(handler),
    persistAttribute: (key, fallback) => persisted.push([key, fallback]),
  }, { get: (target, name) => target[name] ?? (() => {}) });
  Fishing = require("../plugins/skills/Fishing.plugin");
  require("../plugins/skills/Cooking.plugin").register(api);
  Fishing.register(api);
  const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
  Shared.bind(api);
});
after(() => { Math.random = realRandom; });

function withRandom(value, action) {
  Math.random = typeof value === "function" ? value : () => value;
  try { return action(); } finally { Math.random = realRandom; }
}

function fisher({ fishing = 99, items = [], weapon = null } = {}) {
  const player = new Player(null);
  player.getSession = () => ({ sendClientPacket() {}, write() {} });
  player.sendMessage = () => {};
  const varps = [];
  const sender = player.getPacketSender();
  sender.sendConfig = (id, value) => { varps.push([id, value]); return sender; };
  sender.sendTypedMessage = () => sender;
  const skills = player.getSkillManager();
  for (const skill of [core.Skill.FISHING, core.Skill.COOKING, core.Skill.AGILITY, core.Skill.STRENGTH]) {
    skills.setMaxLevel(skill, fishing, false).setCurrentLevel(skill, fishing, false);
  }
  player.getInventory().resetItems();
  items.forEach(([id, amount = 1], slot) => player.getInventory().setItem(slot, new Item(id, amount)));
  if (weapon) player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new Item(weapon, 1));
  const tracked = () => varps.filter(([id]) => id === VARP).map(([, value]) => value);
  return { player, tracked };
}

function land(player, tool, caught) {
  return Fishing.landCatch(player, tool, Fishing.findTool(player, tool), caught);
}

test("tracking_fish_caught is the cache's varp 4527 and is saved", () => {
  assert.equal(VARP, 4527);
  assert.deepEqual(persisted.find(([key]) => key === "fishing:fish-caught"), ["fishing:fish-caught", 0]);
});

test("each catch adds one and sends the running total", () => {
  const { player, tracked } = fisher({ items: [[I.SMALL_FISHING_NET]] });
  withRandom(0.99, () => {
    land(player, Fishing.TOOLS.NET, [Fishing.FISH.SHRIMP]);
    land(player, Fishing.TOOLS.NET, [Fishing.FISH.ANCHOVY]);
  });
  assert.equal(player.getInventory().getAmount(I.RAW_SHRIMPS), 1);
  assert.deepEqual(tracked(), [1, 2]);
  const query = { player, count: null };
  events.get("fishing:fish-caught")(query);
  assert.equal(query.count, 2);
});

test("karambwanji count by the amount a catch lands (227/00075: +14 at 65 Fishing)", () => {
  const { player, tracked } = fisher({ fishing: 65, items: [[I.SMALL_FISHING_NET]] });
  withRandom(0.99, () => land(player, Fishing.TOOLS.KARAMBWANJI_NET, [Fishing.FISH.KARAMBWANJI]));
  assert.equal(player.getInventory().getAmount(I.RAW_KARAMBWANJI), 14);
  assert.deepEqual(tracked(), [14]);
});

test("big net junk counts like a fish: boots and a mackerel in one catch are +2 (227/01718 t4253)", () => {
  const { player, tracked } = fisher({ items: [[I.BIG_FISHING_NET]] });
  withRandom(0.99, () => land(player, Fishing.TOOLS.BIG_NET, [Fishing.FISH.LEATHER_BOOTS, Fishing.FISH.MACKEREL]));
  assert.equal(player.getInventory().getAmount(I.LEATHER_BOOTS), 1);
  assert.equal(player.getInventory().getAmount(I.RAW_MACKEREL), 1);
  assert.deepEqual(tracked(), [1, 2]);
});

test("a catch with no room lands nothing and counts nothing", () => {
  const full = new Array(27).fill([I.LOGS]);
  const { player, tracked } = fisher({ items: [[I.SMALL_FISHING_NET], ...full] });
  withRandom(0.99, () => land(player, Fishing.TOOLS.NET, [Fishing.FISH.SHRIMP]));
  assert.equal(player.getInventory().getAmount(I.RAW_SHRIMPS), 0);
  assert.deepEqual(tracked(), []);
});

test("a catch the infernal harpoon cooks still counts (Ours: as the auto-cooked catch of 227/01710 t849)", () => {
  const { player, tracked } = fisher({ weapon: I.INFERNAL_HARPOON });
  // The first roll is the 1/5,000 big shark (missed); every later one cooks.
  let rolls = 0;
  withRandom(() => (rolls++ === 0 ? 0.5 : 0), () => land(player, Fishing.TOOLS.SHARK_HARPOON, [Fishing.FISH.SHARK]));
  assert.equal(player.getInventory().getAmount(I.RAW_SHARK), 0);
  assert.deepEqual(tracked(), [1]);
});

test("\"fishing:count-fish\" adds the given amount, and login sends a saved total", () => {
  const { player, tracked } = fisher();
  events.get("fishing:count-fish")({ player, amount: 2 });
  events.get("fishing:count-fish")({ player });
  assert.deepEqual(tracked(), [2, 3]);
  const fresh = fisher();
  for (const login of logins) login({ player: fresh.player });
  assert.deepEqual(fresh.tracked(), [], "nothing at zero");
  fresh.player.setAttribute("fishing:fish-caught", 201245);
  for (const login of logins) login({ player: fresh.player });
  assert.deepEqual(fresh.tracked(), [201245]);
});

test("Tempoross: a harpoonfish is +1, the jumping extra another +1 after its line (241/1001563, 242/1001799)", () => {
  const { harpoonOf, catchFish } = require("../plugins/minigames/tempoross/Spots.Tempoross");
  const fight = { addPoints() {} };
  const one = fisher({ items: [[I.DRAGON_HARPOON]] });
  withRandom(0.99, () => catchFish(one.player, fight, harpoonOf(one.player), false));
  assert.deepEqual(one.tracked(), [1]);
  const two = fisher({ items: [[I.DRAGON_HARPOON]] });
  withRandom(0, () => catchFish(two.player, fight, harpoonOf(two.player), true));
  assert.equal(two.player.getInventory().getAmount(require("../plugins/minigames/tempoross/Shared.Tempoross").ITEM.RAW), 2);
  assert.deepEqual(two.tracked(), [1, 2], "two writes, as live sends them");
});
