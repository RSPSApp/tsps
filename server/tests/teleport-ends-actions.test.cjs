// Run after `yarn build`: node --test tests/teleport-ends-actions.test.cjs
//
// A teleport the player makes ends what they were doing as the cast starts: osrs-docs, Entity Interactions,
// Interruptions, lists it with a click on Varrock Teleport as the example, and Queues has a make-X loop end when an
// interface closes. Every plugin loaded, real players, and each skill, make-X menu and spell a packet.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("teleport-ends-actions");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

/** Barbarian Village: open ground, and 100 tiles from either landing. */
const AT = { x: 3109, y: 3424 };
const LOC = { x: 3110, y: 3424 };
const SPELLS = { "Varrock Teleport": 3, "Lumbridge Home Teleport": 25 };
const random = Math.random;
const STRIKE_TINDERBOX = 733;
let core, I, next = 0, fires = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  for (const [x, y] of [[AT.x, AT.y], [3213, 3424], [3222, 3218]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => { Math.random = random; PM.emitServerShutdown({}); });

function actor(t, items, at = AT) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("telestop" + next++);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at.x, at.y, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  for (const skill of new Set(Object.values(core.Skill).filter((s) => s?.getIndex))) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  items.forEach((item, slot) => p.getInventory().setItem(slot, Array.isArray(item) ? new core.Item(...item) : new core.Item(item)));
  const f = { p, c, messages: [], animations: [] };
  const sender = p.getPacketSender(), send = sender.sendMessage.bind(sender);
  sender.sendMessage = (m, ...r) => { f.messages.push(String(m)); return send(m, ...r); };
  const animate = p.performAnimation.bind(p);
  p.performAnimation = (a) => { f.animations.push(a?.getId?.()); return animate(a); };
  t.after(() => remove(f));
  return f;
}
function remove({ p }) {
  core.TaskManager.cancelTasks(p.getIndex());
  if (p.isRegistered()) core.World.getPlayers().removes(p);
}
/** Every roll succeeds, and no bird's nest takes a log's place. */
function luck(t) {
  Math.random = () => 0.01;
  t.after(() => { Math.random = random; });
}
const send = async (f, ...packets) => { await f.c.dispatch(packets); f.c.processTurnPackets(); };
const tick = () => core.World.process();
/** All XP but Magic's, which the spell pays. */
const xp = ({ p }) => { const all = p.getSkillManager().skills.experience; return all.reduce((a, b) => a + b, 0) - all[core.Skill.MAGIC.getIndex()]; };

function place(t, name) {
  const loc = new core.GameObject(typeof name === "number" ? name : core.CacheDefinitions.getLocId(name), new core.Location(LOC.x, LOC.y, 0), 10, 0, null);
  core.ObjectManager.register(loc, true);
  t.after(() => core.ObjectManager.deregister(loc, true));
  return loc;
}
const click = (f, loc, action) => send(f, { type: "object_option", id: loc.getId(), x: LOC.x, y: LOC.y, action });
function cast(f, name) {
  const w = core.CacheDefinitions.getSpellByName(name).widgetId;
  return send(f, { type: "widget_action", widgetId: w, groupId: w >>> 16, childId: w & 65535, slot: -1, buttonNum: 1 });
}
const itemIn = (f, slot) => f.p.getInventory().getItems()[slot].getId();
const useOn = (f, from, to) => send(f, { type: "inventory_use_on", slot: from, itemId: itemIn(f, from), target: { kind: "inventory", slot: to, itemId: itemIn(f, to) } });
async function makeAll(f) {
  for (let i = 0; i < 4 && !f.p.getCreationMenu(); i++) tick();
  assert.ok(f.p.getCreationMenu(), `the make-X menu opened; said: ${f.messages.slice(-3)}`);
  await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 20 });
}

const runes = () => [[I.LAW_RUNE, 50], [I.AIR_RUNE, 50], [I.FIRE_RUNE, 50]];
const fill = (id, n = 20) => Array(n).fill(id);
/** A make-X from using slot 0 on slot 4. */
const making = (tool, material) => async (t, at) => { const f = actor(t, [tool(), ...runes(), ...fill(material())], at); await useOn(f, 0, 4); await makeAll(f); return f; };
const WORK = {
  "chopping a tree": async (t) => { const f = actor(t, [I.RUNE_AXE, ...runes()]); await click(f, place(t, "oaktree"), "Chop down"); return f; },
  mining: async (t) => { const f = actor(t, [I.RUNE_PICKAXE, ...runes()]); await click(f, place(t, "copperrock1"), "Mine"); return f; },
  fishing: async (t) => {
    const f = actor(t, [I.SMALL_FISHING_NET, ...runes()]);
    const npc = core.NPC.create(core.NpcIdentifiers.FISHING_SPOT_30, new core.Location(LOC.x, LOC.y, 0));
    core.World.getNpcs().add(npc); npc.needsPlacement = false;
    t.after(() => { if (npc.isRegistered()) core.World.getNpcs().removes(npc); });
    await send(f, { type: "npc_option", npcId: npc.getIndex(), index: npc.getIndex(), option: "Net", action: "Net", clickType: 1 });
    return f;
  },
  fletching: making(() => I.KNIFE, () => I.LOGS),
  "cutting gems": making(() => I.CHISEL, () => I.UNCUT_SAPPHIRE),
  "cutting leechfin": async (t) => {
    const f = actor(t, [I.KNIFE, ...runes(), ...fill(I.LEECHFIN)]);
    await useOn(f, 0, 4);
    return f;
  },
  "lighting a log": async (t) => {
    // A tile of its own each time: none can be lit where a fire burns, nor under the village's huts.
    for (let tries = 0; tries < 20; tries++) {
      const f = actor(t, [I.TINDERBOX, ...runes(), I.LOGS], { x: AT.x - (fires++), y: AT.y });
      await useOn(f, 0, 4);
      if (f.animations.includes(STRIKE_TINDERBOX)) return f;
      remove(f);
    }
    assert.fail("no tile to light a fire on");
  },
};

/** The tick after the click on which the work, left alone, first pays. */
async function payingTick(t, start) {
  const f = await start(t), had = xp(f);
  let i = 1;
  for (; i <= 16; i++) { tick(); if (xp(f) !== had) break; }
  remove(f);
  return i <= 16 ? i : null;
}

for (const [spell, lands] of Object.entries(SPELLS)) for (const [name, start] of Object.entries(WORK)) {
  test(`${spell} ends ${name} at the click, on any tick of its cycle`, async (t) => {
    luck(t);
    const pays = await payingTick(t, start);
    assert.ok(pays, "left alone, the work pays");
    // A cast on each of the ticks up to the payout's own.
    for (let wait = Math.max(0, pays - 4); wait < pays; wait++) {
      const f = await start(t);
      for (let i = 0; i < wait; i++) tick();
      const had = xp(f), from = f.p.getLocation().clone();
      f.animations.length = 0;
      await cast(f, spell);
      let landed = null;
      for (let i = 1; i <= lands + 8; i++) {
        tick();
        if (landed === null && !f.p.getLocation().isWithinDistance(from, 30)) landed = i;
        assert.equal(xp(f), had, `cast at +${wait}: nothing pays ${i} ticks after the click`);
      }
      assert.equal(landed, lands, "the teleport went through");
      const casting = spell === "Varrock Teleport" ? [714] : [4847, 4850, 4853, 4855, 4857];
      assert.deepEqual(f.animations.filter((id) => id !== 65535 && id !== -1), casting, `cast at +${wait}: only the cast's animations`);
      remove(f);
    }
  });
}

test("a teleport to the tile the player already stands on ends their work too", async (t) => {
  luck(t);
  const arrive = await WORK.fletching(t);
  await cast(arrive, "Varrock Teleport");
  for (let i = 0; i < 5; i++) tick();
  const { x, y } = { x: arrive.p.getLocation().getX(), y: arrive.p.getLocation().getY() };
  const f = await WORK.fletching(t, { x, y });
  tick();
  await cast(f, "Varrock Teleport");
  const had = xp(f);
  for (let i = 0; i < 12; i++) tick();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [x, y], "landed where they stood");
  assert.equal(xp(f), had);
});

test("a spell that is refused ends nothing", async (t) => {
  luck(t);
  const f = await WORK.fletching(t);
  f.p.getInventory().deleteNumber(I.LAW_RUNE, 50);
  await cast(f, "Varrock Teleport");
  const had = xp(f);
  for (let i = 0; i < 8; i++) tick();
  assert.ok(xp(f) > had, "the fletching goes on");
  assert.ok(f.p.getLocation().equals(new core.Location(AT.x, AT.y, 0)));
});
