// Run after `yarn build`: node --test tests/teleother.test.cjs
const assert = require("node:assert/strict");
const { test, before, mock } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core;
let cycle = 1000;

before(async () => {
  await CachePipeline.initialize(process.cwd());
  core = PluginManager.getCoreApi();
  require("../plugins/combat/Teleother.plugin").register(PluginManager.createApi("TeleotherTest"));
  mock.method(core.World, "getProcessCycle", () => cycle);
});

function channel() {
  return {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {},
  };
}

function actor(t, username, x = 3200, y = 3200) {
  const player = new Player(new PlayerSession(channel()));
  player.setRegistered(true);
  player.setUsername(username);
  player.needsPlacement = false;
  player.setSpellbook(core.MagicSpellbook.NORMAL);
  player.setLocation(new core.Location(x, y, 0));
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false);
  player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  player.setHitpoints(player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
  const xp = [];
  t.mock.method(player.getSkillManager(), "addExperiences", (skill, value) => {
    xp.push([skill, value]);
  });
  return { player, xp };
}

function giveRunes(player, extra = []) {
  for (const [id, amount] of [[563, 10], [566, 10], [557, 10], [555, 10], ...extra]) {
    player.getInventory().add(new core.Item(id, amount), false);
  }
}

async function castOn(t, caster, target, name) {
  cycle++;
  const widget = core.CacheDefinitions.getSpellByName(name);
  assert.ok(widget, name);
  const players = [caster.player, target.player];
  t.mock.method(core.World, "getPlayers", () => ({
    get: (index) => players[index],
    forEach: (fn) => players.forEach(fn),
  }));
  const connection = new ClientConnection(channel());
  connection.player = caster.player;
  await connection.dispatch([{
    type: "spell_on_player",
    targetIndex: 1,
    spellWidget: widget.widgetId,
    spellChild: widget.widgetId & 65535,
    spellItemId: widget.itemId,
  }]);
  connection.processTurnPackets();
  return connection;
}

async function click(player, componentName) {
  const widgetId = core.CacheDefinitions.getComponentId(componentName);
  const connection = new ClientConnection(channel());
  connection.player = player;
  await connection.dispatch([{
    type: "widget_action",
    widgetId,
    groupId: widgetId >>> 16,
    childId: widgetId & 65535,
    buttonNum: 1,
  }]);
  connection.processTurnPackets();
}

test("cache Teleother spells match the Wiki levels and runes; XP is the Wiki infobox", () => {
  const expected = {
    "Teleother Lumbridge": [74, 84, { 563: 1, 566: 1, 557: 1 }],
    "Teleother Falador": [82, 92, { 563: 1, 566: 1, 555: 1 }],
    "Teleother Camelot": [90, 100, { 563: 1, 566: 2 }],
  };
  for (const [name, [level, xp, runes]] of Object.entries(expected)) {
    const cached = core.CacheDefinitions.getSpellRequirements(name);
    assert.ok(cached, name);
    assert.equal(cached.level, level, `${name} level`);
    assert.deepEqual(Object.fromEntries(cached.runes.map((rune) => [rune.id, rune.amount])), runes, `${name} runes`);
    assert.equal(xp, expected[name][1]);
  }
});

test("this cache has no Supernatural Restore spell", () => {
  const names = core.CacheDefinitions.getSpellNames();
  assert.equal(names.some((name) => name.includes("supernatural")), false);
  assert.ok(names.includes("stat restore pot share"));
});

test("Teleother Lumbridge pays cache runes, Wiki XP, and opens teleport_other on the target", async (t) => {
  const caster = actor(t, "Mage");
  const target = actor(t, "Friend");
  giveRunes(caster.player);
  await castOn(t, caster, target, "Teleother Lumbridge");
  assert.equal(caster.player.getAnimation().getId(), 1818);
  assert.equal(caster.player.getGraphic().getId(), 343);
  assert.equal(target.player.getInterfaceId(), 326);
  assert.deepEqual(caster.xp.filter(([skill]) => skill === core.Skill.MAGIC).map(([, value]) => value), [84]);
  assert.equal(caster.player.getInventory().getAmount(563), 9);
  assert.equal(caster.player.getInventory().getAmount(566), 9);
  assert.equal(caster.player.getInventory().getAmount(557), 9);
});

test("Teleother is refused when the target has Accept Aid off, with no runes or XP spent", async (t) => {
  const caster = actor(t, "Mage");
  const target = actor(t, "Closed");
  giveRunes(caster.player);
  target.player.setAttribute("accept-aid", false);
  const messages = [];
  t.mock.method(caster.player, "sendMessage", (text) => messages.push(text));
  await castOn(t, caster, target, "Teleother Falador");
  assert.equal(target.player.getInterfaceId(), -1);
  assert.deepEqual(caster.xp, []);
  assert.equal(caster.player.getInventory().getAmount(563), 10);
  assert.equal(messages.at(-1), "That spell cannot be cast on Closed as they are not accepting aid.");
});

test("Teleother leaves a busy target's screen alone and spends no runes", async (t) => {
  const caster = actor(t, "Mage");
  const target = actor(t, "Banking");
  giveRunes(caster.player);
  target.player.setInterfaceId(12);
  t.mock.method(target.player, "busy", () => true);
  await castOn(t, caster, target, "Teleother Lumbridge");
  assert.equal(target.player.getInterfaceId(), 12);
  assert.deepEqual(caster.xp, []);
  assert.equal(caster.player.getInventory().getAmount(563), 10);
});

test("Accept teleports the target; Decline leaves them where they are", async (t) => {
  const destinations = [];
  t.mock.method(core.TeleportHandler, "teleport", (player, destination) => {
    destinations.push([player, destination]);
  });
  const caster = actor(t, "Mage");
  const target = actor(t, "Friend");
  giveRunes(caster.player);
  await castOn(t, caster, target, "Teleother Camelot");
  assert.equal(target.player.getInterfaceId(), 326);
  await click(target.player, "teleport_other:teleport_decline");
  assert.equal(destinations.length, 0);

  cycle += 10;
  await castOn(t, caster, target, "Teleother Camelot");
  await click(target.player, "teleport_other:teleport_accept");
  assert.equal(destinations.length, 1);
  assert.equal(destinations[0][0], target.player);
  const centre = core.SpellTeleports.getTeleportDestinations().find((spell) => spell.name === "camelot teleport").destination;
  assert.ok(destinations[0][1].getX() >= centre.getX() - 2 && destinations[0][1].getX() <= centre.getX() + 2);
  assert.ok(destinations[0][1].getY() >= centre.getY() - 2 && destinations[0][1].getY() <= centre.getY() + 2);
});
