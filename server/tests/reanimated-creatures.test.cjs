// Run after `yarn build`: node --test tests/reanimated-creatures.test.cjs
// The creature an Arceuus reanimation spell raises (docs/arceuus-reanimation.md): when and where it appears (rsprox
// 1672), that it needs room, that it attacks its caster whatever else does, one at a time, and that it goes when its
// caster has gone.
// Every plugin loaded, players who logged in, the spell clicked on the head as client messages, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("reanimated-creatures");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const REFUSAL = "You should finish off your last one first.";
const NO_ROOM = "The creature wouldn't have room to re-animate there.";
/** By the Dark Altar, where the recording's caster stood: open ground, single-way combat. */
const OPEN = [1706, 3880];
const APPEARS = 9;
let core, I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  ObjectDefinition.init();
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** A level 99 on the Arceuus spellbook who logged in, with runes and these heads. */
function caster(t, [x, y] = OPEN, ...heads) {
  const name = `raises${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => {
    for (const npc of NPC.ownedBy(player)) PM.removeNpc(npc);
    if (World.getPlayerByName(name) === player) World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
  });
  PM.emitCustomEvent("account:skip-onboarding", { player }); // no game mode to choose, on a world without the tutorial
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "MAGIC", "PRAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  player.setAutoRetaliate(false); // or a level 99 kills a goblin within the test
  player.getEquipment().resetItems();
  player.getInventory().resetItems();
  for (const id of [I.BODY_RUNE, I.NATURE_RUNE, I.SOUL_RUNE, I.BLOOD_RUNE]) player.getInventory().adds(id, 1000);
  for (const id of heads) player.getInventory().adds(id, 1);
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  World.process();
  return { name, connection, player, lines };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const creatures = ({ player }) => NPC.ownedBy(player).filter((npc) => /^Reanimated /.test(npc.getDefinition().getName()));
const where = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const carried = ({ player }) => player.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()]);
const magicXp = ({ player }) => player.getSkillManager().getExperience(core.Skill.MAGIC);

/** The spell clicked on the head: carried out on the tick this runs. */
function cast(client, spell, head) {
  const using = CacheDefinitions.getSpellByName(spell);
  client.connection.dispatch([{
    type: "widget_target", sourceWidgetId: using.widgetId, sourceItemId: using.itemId, sourceSlot: -1,
    targetWidgetId: CacheDefinitions.getComponentId("inventory:items"), targetItemId: head,
    targetSlot: client.player.getInventory().getSlotForItemId(head),
  }]);
  World.process();
}

/** Casts and waits for the creature; returns it. */
function raise(client, spell, head) {
  cast(client, spell, head);
  ticks(APPEARS);
  const [creature, ...others] = creatures(client).filter((npc) => !npc.isDyingFunction());
  assert.ok(creature, "a creature");
  assert.equal(others.length, 0, "only one");
  return creature;
}

/** Casts and checks that the spell is refused with this line alone, and that nothing is spent or raised. */
function refused(client, spell, head, line, when) {
  const [items, xp, before] = [carried(client), magicXp(client), creatures(client)];
  client.lines.length = 0;
  cast(client, spell, head);
  assert.deepEqual(client.lines, [line], when);
  assert.deepEqual([carried(client), magicXp(client)], [items, xp], when);
  assert.deepEqual(creatures(client), before, when);
}

function kill(client, creature) {
  creature.getCombat().addDamage(client.player, 99);
  creature.setHitpoints(0);
}

test("the creature appears beside its caster nine ticks after the cast and attacks at once, as recorded", (t) => {
  const client = caster(t, OPEN, I.ENSOULED_HORROR_HEAD_2);
  cast(client, "Adept Reanimation", I.ENSOULED_HORROR_HEAD_2);
  assert.equal(client.player.getInventory().getAmount(I.ENSOULED_HORROR_HEAD_2), 0);
  ticks(APPEARS - 1);
  assert.equal(creatures(client).length, 0, "still on its way");
  ticks(1);
  const [horror] = creatures(client);
  assert.deepEqual(where(horror), [1707, 3880], "rsprox 1672 t238 and t247");
  assert.ok(horror.getCombat().getTarget() === client.player, "already after its caster");
  ticks(1);
  assert.ok(client.player.getCombat().getAttacker() === horror, "its first attack is already in");
});

test("a dragon is kept clear of the altar's wall, and rises west while the last one lies to the east, as recorded", (t) => {
  const client = caster(t, [1705, 3887], I.ENSOULED_DRAGON_HEAD_2, I.ENSOULED_DRAGON_HEAD_2);
  const first = raise(client, "Master Reanimation", I.ENSOULED_DRAGON_HEAD_2);
  assert.deepEqual(where(first), [1706, 3883], "rsprox 1672 t273 and t282");
  first.getCombat().reset();
  first.moveTo(new core.Location(1706, 3883, 0));
  client.player.moveTo(new core.Location(1706, 3887, 0));
  kill(client, first);
  cast(client, "Master Reanimation", I.ENSOULED_DRAGON_HEAD_2);
  client.player.moveTo(new core.Location(1704, 3887, 0)); // off the tiles it will lie on, or it steps aside at once
  ticks(APPEARS);
  const second = creatures(client).find((npc) => npc !== first);
  assert.deepEqual(where(second), [1705, 3883], "rsprox 1672 t292 and t301");
});

test("where a dragon can't stand north of its tile, that tile is its north-west corner, as recorded", (t) => {
  // rsprox 1672 t219 and t228: 3 tiles south would have been enough here.
  const client = caster(t, [1707, 3886], I.ENSOULED_DRAGON_HEAD_2);
  assert.deepEqual(where(raise(client, "Master Reanimation", I.ENSOULED_DRAGON_HEAD_2)), [1708, 3882]);
});

test("without room for the creature on any side the cast is refused and costs nothing", (t) => {
  // Near the Dark Altar: too narrow for a dragon (5 by 5), wide enough for a goblin.
  const client = caster(t, [1665, 3879], I.ENSOULED_DRAGON_HEAD_2, I.ENSOULED_GOBLIN_HEAD_2);
  refused(client, "Master Reanimation", I.ENSOULED_DRAGON_HEAD_2, NO_ROOM, "a dragon in a narrow place");
  ticks(APPEARS + 1);
  assert.equal(creatures(client).length, 0);
  assert.deepEqual(where(raise(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2)), [1666, 3879]);
});

test("a caster shut in on all four sides is refused, even for the smallest creature", (t) => {
  const [x, y] = OPEN;
  const client = caster(t, OPEN, I.ENSOULED_GOBLIN_HEAD_2);
  const SOLID = 0x100;
  const around = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([ax, ay]) => !core.RegionManager.blocked(new core.Location(ax, ay, 0), null));
  for (const [ax, ay] of around) core.RegionManager.addClipping(ax, ay, 0, SOLID, null);
  t.after(() => { for (const [ax, ay] of around) core.RegionManager.removeClipping(ax, ay, 0, SOLID, null); });
  refused(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2, NO_ROOM);
});

test("a side without room for the creature is passed over", (t) => {
  // By the altar's east side: a goblin has room to the east, a dragon only to the west.
  const client = caster(t, [1714, 3880], I.ENSOULED_GOBLIN_HEAD_2, I.ENSOULED_DRAGON_HEAD_2);
  const goblin = raise(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
  assert.deepEqual(where(goblin), [1715, 3880]);
  kill(client, goblin);
  ticks(APPEARS);
  assert.deepEqual(where(raise(client, "Master Reanimation", I.ENSOULED_DRAGON_HEAD_2)), [1709, 3880]);
});

test("monsters over every side do not take the room away, and it still rises beside its caster", (t) => {
  const client = caster(t, OPEN, I.ENSOULED_GOBLIN_HEAD_2);
  const big = PM.spawnNpc({ id: core.NpcIdentifiers.REANIMATED_DRAGON, x: OPEN[0] - 2, y: OPEN[1] - 2, z: 0 });
  t.after(() => PM.removeNpc(big));
  assert.deepEqual(where(raise(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2)), [OPEN[0] + 1, OPEN[1]]);
});

test("it attacks in single-way combat beside a monster already on its caster, and nobody else", (t) => {
  const client = caster(t, OPEN, I.ENSOULED_GOBLIN_HEAD_2);
  const bystander = caster(t, [OPEN[0] + 1, OPEN[1] + 1]);
  assert.equal(core.AreaManager.inMulti(client.player), false);
  const rat = PM.spawnNpc({ id: core.NpcIdentifiers.GIANT_RAT, x: OPEN[0] - 1, y: OPEN[1], z: 0 });
  t.after(() => PM.removeNpc(rat));
  rat.getCombat().attack(client.player);
  const goblin = raise(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
  // Counted one by one: the caster only remembers the last of two attackers on the same tick.
  const attacks = new Map([goblin, rat].map((npc) => {
    const seen = t.mock.method(npc, "performAnimation");
    return [npc, () => seen.mock.callCount()];
  }));
  ticks(16);
  assert.ok(attacks.get(goblin)() >= 2, "the goblin keeps attacking");
  assert.ok(attacks.get(rat)() >= 2, "and so does the rat");
  assert.ok(bystander.player.getCombat().getAttacker() == null, "nobody attacks the bystander");
});

test("with one alive, or on its way, the next cast is refused and costs nothing; a dying one does not count", (t) => {
  const client = caster(t, OPEN, I.ENSOULED_GOBLIN_HEAD_2, I.ENSOULED_GOBLIN_HEAD_2, I.ENSOULED_GOBLIN_HEAD_2);
  cast(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
  const again = (when) => refused(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2, REFUSAL, when);
  again("on its way");
  ticks(APPEARS - 1);
  assert.equal(creatures(client).length, 1);
  again("alive");
  ticks(APPEARS);
  assert.equal(creatures(client).length, 1, "no second one");
  kill(client, creatures(client)[0]);
  raise(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
});

test("two players can each have one", (t) => {
  const [a, b] = [caster(t, OPEN, I.ENSOULED_GOBLIN_HEAD_2), caster(t, [OPEN[0] + 4, OPEN[1]], I.ENSOULED_GOBLIN_HEAD_2)];
  raise(a, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
  raise(b, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
  assert.deepEqual([creatures(a).length, creatures(b).length], [1, 1]);
});

test("it goes with its caster's logout, and so does one still on its way", (t) => {
  for (const waited of [APPEARS + 3, 4]) {
    const client = caster(t, OPEN, I.ENSOULED_GOBLIN_HEAD_2);
    cast(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
    ticks(waited);
    client.player.getCombat().setUnderAttack(null);
    World.getPlayers().remove(client.player);
    ticks(APPEARS + 1);
    assert.equal(creatures(client).length, 0, `${waited} ticks after the cast`);
  }
});

test("left behind it goes within 30 seconds, and the next cast works", (t) => {
  const client = caster(t, OPEN, I.ENSOULED_GOBLIN_HEAD_2, I.ENSOULED_GOBLIN_HEAD_2);
  const goblin = raise(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
  ticks(60);
  assert.equal(goblin.isRegistered(), true, "it stays while its caster does");
  client.player.setHitpoints(99);
  core.RegionManager.loadMapFiles(3205, 3225, true);
  client.player.moveTo(new core.Location(3205, 3225, 0));
  ticks(50);
  assert.equal(goblin.isRegistered(), false);
  client.player.moveTo(new core.Location(...OPEN, 0));
  raise(client, "Basic Reanimation", I.ENSOULED_GOBLIN_HEAD_2);
});
