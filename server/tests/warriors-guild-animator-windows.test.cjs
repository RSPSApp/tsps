// Run after `yarn build`: node --test tests/warriors-guild-animator-windows.test.cjs
// A summon goes on through what the player may do during its five ticks: a window, a spell, a level-up, a prompt or a lost
// connection. Real client bytes, every plugin loaded, and the world's own tick.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("warriors-guild-animator-windows");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const AT = { x: 2851, y: 3536 };
const BUSY = 12393, METAL = 2251, LOST = "warriors-guild:lost-armour";
const ALL_SETTINGS = 134, XP_DROPS_SETUP = 137;
let core, set, next = 9100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT.x, AT.y);
  PM.emitServerStartup({});
  const I = core.ItemIdentifiers;
  set = [I.BLACK_FULL_HELM, I.BLACK_PLATEBODY, I.BLACK_PLATELEGS];
});
after(() => PM.emitServerShutdown({}));

const bytes = (hex) => decodeClientPackets(Buffer.from(hex, "hex"));
/** OPLOC1 on the magical animator (23955) at 2851,3536. */
const ANIMATE = "60a30bd00d005d13";
const CLOSE = "37";
function button(widgetId) {
  const frame = Buffer.alloc(9, 255);
  frame[0] = 23;
  frame.writeInt32BE(widgetId, 1);
  return frame.toString("hex");
}
/** The item's first option, from inventory slot 9. */
function useItem(f, id) {
  f.player.getInventory().setItem(9, new core.Item(id, 1));
  return f.send("5b009500000009" + id.toString(16).padStart(4, "0") + "02");
}
const ticks = (n) => { for (let i = 0; i < n; i++) core.World.process(); };
const armourOf = (p) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === p);

function actor(t) {
  const link = { open: true };
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => link.open, get connected() { return link.open; }, send: () => true, close() {}, disconnect() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(AT.x, AT.y + 1, 0));
  const name = "wgwindow" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  core.World.refreshActiveRegions();
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  // Enough to outlive the armour's first hits.
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  set.forEach((id, slot) => player.getInventory().setItem(slot, new core.Item(id, 1)));
  ticks(3);
  t.after(() => {
    if (player.isRegistered()) core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
    ticks(2);
    assert.equal(armourOf(player).length, 0);
  });
  return { player, link, out: player.getPacketSender(), send: (hex) => connection.dispatch(bytes(hex)) };
}

/** The summon's own first tick is the one the click is answered on. */
async function summon(t) {
  const f = actor(t);
  await f.send(ANIMATE);
  ticks(1);
  assert.equal(set.some((id) => f.player.getInventory().contains(id)), false, "the set is on the platform");
  assert.equal(f.out.getVarbit(BUSY), 0, "answered at once: busy comes with the hum");
  return f;
}

function fights(f, what) {
  const armour = armourOf(f.player);
  assert.equal(armour.length, 1, what);
  // With nobody connected near it, the world stops running the armour's fight.
  if (f.link.open) assert.equal(armour[0].getCombat().getTarget() === f.player, true, what + ": it fights its owner");
  assert.equal(f.player.getAttribute(LOST)?.length ?? 0, 0, what + ": Shanomi has nothing");
  assert.equal(f.out.getVarbit(METAL), 4, what);
}

/** What each does, the main window it opens, and the busy bit it still holds at the end. */
const MEANWHILE = {
  "All Settings": { act: (f) => f.send("1700740020ffffffff"), window: ALL_SETTINGS },
  "the XP drops setup": { act: (f) => f.send("1900a00006ffffffff"), window: XP_DROPS_SETUP },
  "Vengeance": { act: (f) => {
    const { Skill, Item, ItemIdentifiers: I } = core, skills = f.player.getSkillManager();
    for (const skill of [Skill.MAGIC, Skill.DEFENCE]) skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
    f.player.setSpellbook(core.MagicSpellbook.LUNAR);
    [[I.ASTRAL_RUNE, 4], [I.DEATH_RUNE, 2], [I.EARTH_RUNE, 10]].forEach(([id, n], i) => f.player.getInventory().setItem(10 + i, new Item(id, n)));
    return f.send(button(core.CacheDefinitions.getComponentId("magic_spellbook:vengeance")));
  }, then: (f) => assert.equal(f.player.getInventory().contains(core.ItemIdentifiers.ASTRAL_RUNE), false, "cast") },
  "a level-up": { act: (f) => f.player.getSkillManager().addExperiences(core.Skill.STRENGTH, 5000, false) },
  "a bullroarer swing": { act: (f) => useItem(f, 716) },
  "reading a dossier": { act: (f) => useItem(f, 9589), busy: 1 },
  "a lost connection": { act: (f) => { f.link.open = false; } },
};

for (const [name, { act, window = -1, busy = 0, then }] of Object.entries(MEANWHILE)) {
  test(name + " on any tick of a summon does not end it", async (t) => {
    for (let at = 0; at <= 4; at++) await t.test("+" + at, async (t) => {
      const f = await summon(t);
      ticks(at);
      await act(f);
      ticks(1);
      // On +4 the armour already fights, and its first hit may close the window.
      if (at < 4) assert.equal(f.player.getInterfaceId(), window, "the window is left as it is");
      ticks(6 - at);
      fights(f, name);
      // A hit closes a window; the setup holds the busy bit while it is up.
      assert.equal(f.out.getVarbit(BUSY), f.player.getInterfaceId() === XP_DROPS_SETUP ? 1 : busy);
      then?.(f);
    });
  });
}

test("a window opened and closed again leaves the summon and its busy bit in order", async (t) => {
  for (const hex of ["1700740020ffffffff", "1900a00006ffffffff"]) await t.test(hex, async (t) => {
    const f = await summon(t);
    await f.send(hex);
    ticks(1);
    await f.send(CLOSE);
    ticks(6);
    fights(f, hex);
    assert.equal(f.out.getVarbit(BUSY), 0);
    assert.equal(f.out.getChatboxGroupId(), -1);
  });
});

test("a server stop that is called off leaves a summon going", async (t) => {
  const { error } = console;
  for (const at of [0, 2, 3]) await t.test("+" + at, async (t) => {
    const f = await summon(t);
    ticks(at);
    console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] afterPersist")) error(...args); };
    try {
      await Server.gracefulShutdown("test", "exit", { afterPersist() { throw new Error("called off"); } });
    } finally {
      console.error = error;
    }
    assert.equal(Server.isShuttingDown(), false);
    ticks(7 - at);
    fights(f, "+" + at);
  });
});

/** OPLOCU on the animator with the platebody (1125) of slot 8, where a second copy lies, from seven tiles away. */
async function fromAcross(t) {
  const f = actor(t), inventory = f.player.getInventory();
  f.player.moveTo(new core.Location(AT.x, AT.y + 7, 0));
  inventory.setItem(8, new core.Item(set[1], 1));
  const [other, offered] = [inventory.getItems()[1], inventory.getItems()[8]];
  ticks(2);
  await f.send("56" + "0088" + "135d" + "00009500" + "80" + "230b" + "0dd0" + "04e5");
  ticks(1);
  return { ...f, inventory, other, offered };
}
const placed = (f) => { for (let i = 0; i < 12 && f.player.getInventory().contains(set[0]); i++) ticks(1); };

test("a platebody used from seven tiles away and swapped with another copy on the walk still summons the armour", async (t) => {
  const f = await fromAcross(t);
  await f.send("f200010008"); // inventory_move 1 -> 8
  ticks(1);
  assert.deepEqual([f.inventory.getItems()[1], f.inventory.getItems()[8]], [f.offered, f.other]);
  assert.equal(f.inventory.contains(set[0]), true, "still on the walk");
  placed(f);
  ticks(5);
  fights(f, "swapped");
  assert.equal(f.inventory.getItems()[8], f.other, "the copy that was not offered stays");
  assert.equal(f.inventory.getAmount(set[1]), 1);
  for (const id of [set[0], set[2]]) assert.equal(f.inventory.contains(id), false);
});

test("busy comes with the placement after a walk, and a tick later when the click is answered at once", async (t) => {
  const walked = await fromAcross(t);
  placed(walked);
  const busy = (f) => [0, 1, 2, 3, 4].map((at) => { if (at) ticks(1); return f.out.getVarbit(BUSY); });
  assert.deepEqual(busy(walked), [1, 1, 1, 1, 0]); // 6b0bfc11 t576-580
  const beside = actor(t);
  await beside.send(ANIMATE);
  placed(beside);
  assert.deepEqual(busy(beside), [0, 1, 1, 1, 0]); // 6b0bfc11 t659-660
});

test("ended before its busy comes on, a summon leaves busy off", async (t) => {
  const f = await summon(t);
  f.player.moveTo(new core.Location(AT.x + 3, AT.y + 3, 0));
  ticks(3);
  assert.equal(f.out.getVarbit(BUSY), 0);
  assert.equal(f.player.getAttribute(LOST).length, 1);
});
