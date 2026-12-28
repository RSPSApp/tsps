// Run after `yarn build`: node --test tests/abyss-skull-timer.test.cjs
// Wiki (Skull (status)): the skull "disappears 10 minutes after exiting the Abyss, and 30 minutes after attacking a player.
// If a player re-enters the Abyss ... the skull timer will reset." Its 10 minutes used to run from the Mage's teleport, so
// they were partly or wholly gone by the time a player came out.
// Wiki (Abyssal bracelet): "If already skulled when entering the Abyss while wearing the bracelet, the bracelet will prevent
// the duration of the skull from resetting to 10 minutes. This does not consume any charges."
// rsprox 1636 (revision 226, a normal world): Teleport clicked at tick 6877, skulled from the landing at 6882, with no chat line.
// Real clicks (Teleport on the Mage, Exit-through on a rift) with every plugin loaded; each tick runs the tasks, then the player.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("abyss-skull-timer");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const MAGE = [3106, 3560];
/** The Mage as he stands in the Wilderness once the quest is done, with Teleport among his options. */
const MAGE_ID = 2581;
const INNER_RING = [3040, 4839];
const AIR_RIFT = [3047, 4825];
const TEN_MINUTES = 1000;
const THIRTY_MINUTES = 3000;
const BRACELET = { FIVE: 11095, FOUR: 11097 };
/** Where fairy ring DIP leads, in the Abyssal Nexus (Wiki: the way in without a skull). */
const NEXUS = [3037, 4763];
let core, realProcessCycle, cycle = 1000, next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const at of [MAGE, INNER_RING]) core.RegionManager.loadMapFiles(...at);
  // Enter the Abyss is done; its own quest has its tests.
  PM.createApi("AbyssSkullTimerTest").onCustomEvent("quest:is-complete", (request) => { if (request.key === "enter_the_abyss") request.complete = true; });
  PM.emitServerStartup({});
  realProcessCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
});
after(() => {
  if (realProcessCycle) core.World.getProcessCycle = realProcessCycle;
  PM.emitServerShutdown({});
});

function actor(t, at = [MAGE[0] + 1, MAGE[1]]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("abyssqa" + next++);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.setNeedsPlacement(false);
  assert.ok(core.World.getPlayers().add(p), "the player is in the world");
  p.setRegistered(true);
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 99, true);
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [], send = p.sendMessage.bind(p);
  p.sendMessage = (text) => { messages.push(text); return send(text); };
  const mage = new core.NPC(MAGE_ID, new core.Location(MAGE[0], MAGE[1], 0));
  core.World.getNpcs().add(mage);
  t.after(() => {
    core.World.getNpcs().remove(mage);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  return { p, c, mage, messages };
}

async function tick(f, packet) {
  core.TaskManager.processWalkTo(f.p.getIndex());
  core.TaskManager.process();
  f.p.setNeedsPlacement(false); // the client update does this
  cycle++;
  if (packet) {
    await f.c.dispatch([packet]);
    f.c.processTurnPackets();
  }
  f.p.process();
  if (!f.dying) f.p.setHitpoints(99); // the Abyss's creatures are not what is tested
}
const ticks = async (f, n) => { for (let i = 0; i < n; i++) await tick(f); };
const at = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY()];
/** The Abyss's own map square; the altars its rifts lead to lie west of it. */
const inside = (f) => at(f)[0] >> 6 === 47 && at(f)[1] >> 6 === 75;

async function clickTeleport(f) {
  f.p.moveTo(new core.Location(MAGE[0] + 1, MAGE[1], 0));
  await tick(f);
  const { actions } = core.CacheDefinitions.getNpc(f.mage.getId());
  await tick(f, { type: "npc_option", index: f.mage.getIndex(), clickType: actions.indexOf("Teleport") + 1 });
}

/** The Mage's own Teleport option, and the ticks until the player stands in the outer ring. */
async function enter(f) {
  await clickTeleport(f);
  for (let i = 0; i < 12 && !inside(f); i++) await tick(f);
  assert.ok(inside(f), `the Mage's teleport: ${at(f)}`);
}

/** Exit-through on the air rift, walked to from the middle of the inner ring. */
async function exitThroughRift(f) {
  f.p.moveTo(new core.Location(...INNER_RING, 0));
  await tick(f);
  await tick(f, { type: "object_option", id: core.ObjectIdentifiers.AIR_RIFT, x: AIR_RIFT[0], y: AIR_RIFT[1], action: "Exit-through" });
  for (let i = 0; i < 40 && inside(f); i++) await tick(f);
  assert.ok(!inside(f), `out through the rift: ${at(f)}`);
}

const pvpSkull = (f, type = core.SkullType.WHITE_SKULL) => core.CombatFactory.skull(f.p, type, core.CombatFactory.PVP_SKULL_SECONDS);

test("the ten minutes start on leaving, however long the player stays inside", async (t) => {
  const f = actor(t);
  await enter(f);
  assert.equal(f.p.isSkulled(), true);
  await ticks(f, TEN_MINUTES + 200);
  assert.equal(f.p.getSkullTimer(), TEN_MINUTES, "twelve minutes inside");
  await exitThroughRift(f);
  const left = f.p.getSkullTimer();
  assert.ok(left <= TEN_MINUTES && left >= TEN_MINUTES - 2, `just out: ${left}`);
  await ticks(f, left - 1);
  assert.deepEqual([f.p.isSkulled(), f.p.getSkullTimer()], [true, 1]);
  await tick(f);
  assert.equal(f.p.isSkulled(), false, "ten minutes after leaving");
});

test("a teleport out starts them too, and going back in resets them", async (t) => {
  const f = actor(t);
  await enter(f);
  f.p.moveTo(new core.Location(3222, 3218, 0));
  await ticks(f, 400);
  assert.equal(f.p.getSkullTimer(), TEN_MINUTES - 400);
  await enter(f);
  await ticks(f, 50);
  assert.equal(f.p.getSkullTimer(), TEN_MINUTES);
});

test("a logout inside keeps them waiting", async (t) => {
  const f = actor(t);
  await enter(f);
  const g = actor(t);
  PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
  assert.ok(inside(g), "back where they logged out");
  await ticks(g, 300);
  assert.equal(g.p.getSkullTimer(), TEN_MINUTES);
  g.p.moveTo(new core.Location(3222, 3218, 0));
  await ticks(g, 300);
  assert.equal(g.p.getSkullTimer(), TEN_MINUTES - 300);
});

test("a longer skull is not shortened: it runs down to ten minutes inside, and keeps its colour", async (t) => {
  const f = actor(t);
  pvpSkull(f, core.SkullType.RED_SKULL);
  await enter(f);
  const start = f.p.getSkullTimer();
  assert.ok(start > THIRTY_MINUTES - 15, `${start}`);
  assert.equal(f.p.getSkullType(), core.SkullType.RED_SKULL);
  await ticks(f, 100);
  assert.equal(f.p.getSkullTimer(), start - 100);
  f.p.setSkullTimer(TEN_MINUTES + 3);
  await ticks(f, 20);
  assert.equal(f.p.getSkullTimer(), TEN_MINUTES);
});

test("an abyssal bracelet prevents the skull for a charge; already skulled, it leaves that one running for none", async (t) => {
  const f = actor(t);
  const hands = () => f.p.getEquipment().getItems()[core.Equipment.HANDS_SLOT].getId();
  f.p.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(BRACELET.FIVE, 1));
  await enter(f);
  await ticks(f, 5);
  assert.deepEqual([f.p.isSkulled(), hands()], [false, BRACELET.FOUR]);
  core.CombatFactory.skull(f.p, core.SkullType.WHITE_SKULL, 60);
  await enter(f);
  const left = f.p.getSkullTimer();
  assert.ok(left < 100, `${left}`);
  assert.equal(hands(), BRACELET.FOUR, "no charge");
  await ticks(f, left);
  assert.equal(f.p.isSkulled(), false, "it ran out inside");
});

async function die(f) {
  f.dying = true;
  f.p.setHitpoints(0);
  f.p.appendDeath();
  for (let i = 0; i < 20 && (f.p.isDyingReturn() || inside(f)); i++) await tick(f);
  f.dying = false;
  await tick(f);
  assert.ok(!inside(f) && !f.p.isDyingReturn(), `respawned: ${at(f)}`);
}

test("the skull comes on the landing, not at the click, and without a chat line", async (t) => {
  const f = actor(t);
  await clickTeleport(f);
  let cast = 0;
  for (; cast < 12 && !inside(f); cast++) {
    assert.equal(f.p.isSkulled(), false, `${cast} ticks after the click`);
    await tick(f);
  }
  assert.equal(cast, 5);
  assert.deepEqual([f.p.isSkulled(), f.p.getSkullTimer()], [true, TEN_MINUTES]);
  assert.deepEqual(f.messages.filter((text) => /skull/i.test(text)), []);
});

test("a death during the cast leaves no skull, and nobody lands", async (t) => {
  const f = actor(t);
  await clickTeleport(f);
  await tick(f);
  await die(f);
  await ticks(f, 10);
  assert.deepEqual([f.p.isSkulled(), inside(f)], [false, false]);
});

test("a death inside takes the skull, and a later skull runs as usual, in the Nexus too", async (t) => {
  const f = actor(t);
  await enter(f);
  await die(f);
  assert.equal(f.p.isSkulled(), false);
  // The Nexus first: a skulled tick anywhere else would end the wait by itself.
  for (const place of [NEXUS, INNER_RING, [3222, 3218]]) {
    f.p.moveTo(new core.Location(...place, 0));
    core.CombatFactory.skull(f.p, core.SkullType.WHITE_SKULL, 60);
    await ticks(f, 40);
    assert.equal(f.p.getSkullTimer(), 60, `${place}`);
    await ticks(f, 60);
    assert.equal(f.p.isSkulled(), false, `${place}`);
  }
});
