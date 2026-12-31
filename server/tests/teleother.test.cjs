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
  const api = PluginManager.createApi("TeleotherTest");
  require("../plugins/combat/Teleother.plugin").register(api);
  api.onCustomEvent("player:can-answer", require("../plugins/bots/Spawn.Bots").answerForBot);
  api.onCustomEvent("quest:get-stage", (request) => {
    if (request.key === "lunar_diplomacy") request.stage = request.player.getAttribute("test:lunar-stage") ?? 0;
  });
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
    [Symbol.iterator]: () => players.values(),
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

async function queueClick(player, componentName) {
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
  return connection;
}

async function click(player, componentName) {
  (await queueClick(player, componentName)).processTurnPackets();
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

test("Teleother is not cast on a bot: it has no one to answer the window, and nothing is spent", async (t) => {
  const caster = actor(t, "Mage");
  const bot = new Player(new core.BotPlayerSession());
  bot.setPlayerBot(true);
  bot.setRegistered(true);
  bot.setUsername("Roamer");
  bot.needsPlacement = false;
  bot.setLocation(new core.Location(3200, 3200, 0));
  bot.setHitpoints(bot.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
  assert.equal(bot.isPlayerBot(), true, "control: a real bot");
  giveRunes(caster.player);
  const messages = [];
  t.mock.method(caster.player, "sendMessage", (text) => messages.push(text));
  await castOn(t, caster, { player: bot }, "Teleother Camelot");
  assert.equal(bot.getInterfaceId(), -1);
  assert.equal(bot.busy(), false);
  assert.deepEqual(caster.xp, []);
  assert.equal(caster.player.getInventory().getAmount(563), 10);
  assert.equal(messages.at(-1), "That spell cannot be cast on Roamer as they are not accepting aid.");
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

/** Casts a Tele Group spell with `others` about the caster; returns who was teleported, live, and the strings each player was sent. */
function castGroup(t, name, caster, others) {
  const teleported = [];
  t.mock.method(core.TeleportHandler, "teleport", (player, destination) => {
    teleported.push([player.getUsername(), destination.getX(), destination.getY()]);
  });
  const players = [caster, ...others].map(({ player }) => player);
  t.mock.method(core.World, "getPlayers", () => ({ get: (index) => players[index], forEach: (fn) => players.forEach(fn) }));
  const strings = new Map(others.map(({ player }) => {
    const sent = {};
    t.mock.method(player.getPacketSender(), "sendString", (text, id) => { sent[id] = text; });
    return [player, sent];
  }));
  const spell = core.LunarSpells.GROUP_TELEPORTS.get(name.toLowerCase());
  t.mock.method(spell, "castable", () => true);
  t.mock.method(spell, "pay", () => true);
  assert.equal(core.LunarSpells.handleSelf(caster.player, name), true);
  return { teleported, strings };
}

const KHAZARD = [2636, 3167];

for (const reply of ["accept", "decline"]) {
  test(`queued Teleother ${reply} cannot answer a replacement Tele Group offer`, async (t) => {
    const caster = actor(t, "Mage"), target = actor(t, "Friend");
    giveRunes(caster.player);
    await castOn(t, caster, target, "Teleother Lumbridge");
    assert.equal(target.player.getInterfaceId(), 326);
    const queued = await queueClick(target.player, "teleport_other:teleport_" + reply);
    target.player.getPacketSender().sendInterfaceRemoval();
    const { teleported } = castGroup(t, "Tele Group Khazard", actor(t, "Lunar"), [target]);
    assert.equal(target.player.getInterfaceId(), 326);
    queued.processTurnPackets();
    assert.equal(target.player.getInterfaceId(), 326);
    assert.deepEqual(teleported, [["Lunar", ...KHAZARD]]);
    await click(target.player, "teleport_other:teleport_accept");
    assert.deepEqual(teleported, [["Lunar", ...KHAZARD], ["Friend", ...KHAZARD]]);
  });
}

test("a Tele Group spell takes its caster and asks each player beside them, who go on their own Accept", async (t) => {
  const caster = actor(t, "Mage");
  const [yes, no, shut] = ["Yes", "No", "Shut"].map((name) => actor(t, name, 3201));
  const { teleported, strings } = castGroup(t, "Tele Group Khazard", caster, [yes, no, shut]);
  assert.deepEqual(teleported, [["Mage", ...KHAZARD]]);
  const id = (name) => core.CacheDefinitions.getComponentId(name);
  for (const { player } of [yes, no, shut]) {
    assert.equal(player.getInterfaceId(), 326, player.getUsername());
    assert.equal(strings.get(player)[id("teleport_other:casters_name")], "Mage");
    assert.equal(strings.get(player)[id("teleport_other:teleport_location")], "Khazard");
  }
  await click(no.player, "teleport_other:teleport_decline");
  shut.player.getPacketSender().sendInterfaceRemoval();
  for (const { player } of [no, shut]) {
    assert.notEqual(player.getInterfaceId(), 326);
    await click(player, "teleport_other:teleport_accept");
  }
  assert.equal(teleported.length, 1, "declined, or closed the window");
  await click(yes.player, "teleport_other:teleport_accept");
  await click(yes.player, "teleport_other:teleport_accept");
  assert.deepEqual(teleported.slice(1), [["Yes", ...KHAZARD]], "once");
});

test("a Tele Group spell doesn't ask players with Accept Aid off, further than a tile away or busy, nor bots; the Ice Plateau's window says it is in the Wilderness", (t) => {
  const caster = actor(t, "Mage");
  const [asked, noAid, far, busy, bot] = [actor(t, "Asked"), actor(t, "NoAid"), actor(t, "Far", 3202), actor(t, "Busy"), actor(t, "Bot")];
  noAid.player.setAttribute("accept-aid", false);
  busy.player.setInterfaceId(12);
  t.mock.method(busy.player, "busy", () => true);
  t.mock.method(bot.player, "isPlayerBot", () => true);
  const { teleported, strings } = castGroup(t, "Tele Group Ice Plateau", caster, [asked, noAid, far, busy, bot]);
  assert.deepEqual(teleported.map(([name]) => name), ["Mage"]);
  assert.deepEqual([asked, noAid, far, busy, bot].map(({ player }) => player.getInterfaceId()), [326, -1, -1, 12, -1]);
  assert.equal(strings.get(asked.player)[core.CacheDefinitions.getComponentId("teleport_other:teleport_location")], "Ice Plateau (deep Wilderness)");
});

test("Tele Group Moonclan asks only players who have been to Lunar Isle, and the other Tele Group spells ask everyone", (t) => {
  for (const [spell, expected] of [["Tele Group Moonclan", [-1, 326, 326]], ["Tele Group Khazard", [326, 326, 326]]]) {
    const caster = actor(t, "Mage");
    // Lunar Diplomacy: finding the ship's symbols, landed on the island, complete.
    const others = [120, 125, 190].map((stage) => {
      const other = actor(t, `Stage${stage}`, 3201);
      other.player.setAttribute("test:lunar-stage", stage);
      return other;
    });
    castGroup(t, spell, caster, others);
    assert.deepEqual(others.map(({ player }) => player.getInterfaceId()), expected, spell);
  }
});

test("the teleport is checked again at a passenger's Accept", async (t) => {
  const caster = actor(t, "Mage");
  const passenger = actor(t, "Friend", 3201);
  const { teleported } = castGroup(t, "Tele Group Khazard", caster, [passenger]);
  t.mock.method(core.TeleportHandler, "checkReqs", (player) => player !== passenger.player);
  await click(passenger.player, "teleport_other:teleport_accept");
  assert.equal(teleported.length, 1);
});

for (const group of [false, true]) {
  for (const exit of ["cancelled force", "logout", "shutdown"]) {
    test(`queued passenger Accept after ${exit} cannot take ${group ? "Tele Group" : "Teleother"}`, async t => {
      const caster = actor(t, "Mage"), target = actor(t, "Friend");
      const { player } = target;
      let landings;
      if (group) {
        landings = castGroup(t, "Tele Group Khazard", caster, [target]).teleported;
        assert.equal(landings.length, 1);
      } else {
        giveRunes(caster.player);
        await castOn(t, caster, target, "Teleother Lumbridge");
      }
      assert.equal(player.getInterfaceId(), 326);
      const queued = await queueClick(player, "teleport_other:teleport_accept");
      if (exit === "cancelled force") {
        new core.ForceMovementTask(player, 3,
          new core.ForceMovement(player.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819)).stop();
      } else if (exit === "logout") {
        player.requestLogout();
        assert.ok(player.isLeavingWorld());
      } else PluginManager.emitServerShutdown({});
      queued.processTurnPackets();
      assert.notEqual(player.getInterfaceId(), 326);
      if (group) assert.equal(landings.length, 1);
      else assert.equal(player.isTeleportingReturn(), false);
    });
  }
}

for (const leaving of ["caster", "passenger"]) {
  test(`queued passenger spell is free when the ${leaving} is leaving`, async t => {
    const caster = actor(t, "Mage"), target = actor(t, "Friend");
    giveRunes(caster.player);
    const departing = leaving === "caster" ? caster.player : target.player;
    departing.requestLogout();
    assert.ok(departing.isLeavingWorld());
    const inventory = caster.player.getInventory(), laws = inventory.getAmount(563);
    await castOn(t, caster, target, "Teleother Lumbridge");
    assert.equal(inventory.getAmount(563), laws);
    assert.deepEqual(caster.xp, []);
    assert.notEqual(target.player.getInterfaceId(), 326);
  });
}
