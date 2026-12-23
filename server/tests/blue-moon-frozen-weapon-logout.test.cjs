// Run after `yarn build`: node --test tests/blue-moon-frozen-weapon-logout.test.cjs
// A weapon the Blue Moon has frozen as its owner leaves the world with no room for it (docs/moons-of-peril.md): it stays in
// their save and comes back at the login, once. An Ultimate Ironman has no bank; everyone else's may be full.
// Real engine: every plugin loaded, real logins, logouts and lost connections, saves, and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("blue-moon-frozen-weapon");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { PacketSender } = require("../dist/net/packet/PacketSender");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
const Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
const Blue = require("../plugins/bosses/moonsofperil/BlueMoon.MoonsOfPeril")._test;

let core, I, freeze;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  freeze = Common.data.specials.freeze;
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

function login(name) {
  assert.ok(!World.getPlayerByName(name), "one copy of a player at a time");
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  const lines = [];
  const { sendMessage } = PacketSender.prototype;
  PacketSender.prototype.sendMessage = function (line, ...rest) { lines.push(line); return sendMessage.call(this, line, ...rest); };
  try {
    connection.enterWorld(0, 0);
    const { player } = connection;
    player.needsPlacement = false;
    ticks({ player }, 3);
    return { name, player, lines };
  } finally {
    PacketSender.prototype.sendMessage = sendMessage;
  }
}

/** World ticks, the player kept standing through them. */
function ticks({ player }, n) {
  for (let i = 0; i < n; i++) {
    if (player.getHitpoints() > 0) player.setHitpoints(99);
    World.process();
  }
}

const loseConnection = ({ player }) => player.getSession().getChannel().close();

/** Out of the world as soon as nothing but a fight holds them, and saved. */
async function gone(client) {
  client.player.getForcedLogoutTimer().start(0);
  for (let i = 0; i < 20 && World.getPlayerByName(client.name); i++) World.process();
  assert.ok(!World.getPlayerByName(client.name), "gone");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

const LEAVE = {
  "a logout": ({ player }) => player.requestLogout(),
  "a lost connection": loseConnection,
  "a kick that waits for nothing": ({ player }) => World.removeNow(player),
};

const count = (items, id) => items.reduce((sum, item) => sum + (item?.getId() === id ? item.getAmount() : 0), 0);
/** Where the player's copies of `id` are: hands and inventory, bank, the ground since `watchGround`, kept in the save. */
const where = ({ player }, id, ground) => ({
  carried: count(player.getInventory().getItems(), id) + count(player.getEquipment().getItems(), id),
  banked: count(player.getBanks().flatMap((bank) => bank?.getItems() ?? []), id),
  ground: ground.filter((entry) => entry.id === id).length,
  kept: player.getAttribute(Blue.FROZEN_WEAPON_ATTRIBUTE)?.id === id ? 1 : 0,
});
const AT = { carried: 0, banked: 0, ground: 0, kept: 0 };

function watchGround(t) {
  const ground = [];
  const registers = ItemOnGroundManager.registers.bind(ItemOnGroundManager);
  t.mock.method(ItemOnGroundManager, "registers", (player, item, ...rest) => {
    ground.push({ id: item.getId(), z: player.getLocation().getZ(), inArena: Boolean(player.getArea()?.moon) });
    return registers(player, item, ...rest);
  });
  return ground;
}

const fill = ({ player }) => {
  for (let slot = 0; slot < 28; slot++) if (!(player.getInventory().getItems()[slot]?.getId() > 0)) player.getInventory().setItem(slot, new core.Item(I.LOGS, 1));
};

function fillBank({ player }) {
  for (let id = 1, n = 0; Bank.freeSlots(player) > 0; id++) {
    assert.ok(id < 20000);
    const definition = core.ItemDefinition.forId(id);
    if (!definition || definition.isNoted?.() || id === I.TWISTED_BOW) continue;
    player.getBank(n++ % 8).add(new core.Item(id, 1), false);
  }
}

/** In the Blue Moon's arena, with a twisted bow in the ice, a shield on since, and nowhere to put the bow. */
async function frozen(who) {
  const client = login(`frozen${next++}`);
  const { player } = client;
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  PM.emitCustomEvent("account:skip-onboarding", { player });
  if (who === "ultimate") player.setAttribute("ironman:mode", "ultimate");
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE, core.Skill.RANGED]) player.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, 99, false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  if (who === "full bank") fillBank(client);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.TWISTED_BOW, 1));
  player.moveTo(Common.tileAt("blue", Common.data.glyphs[3]));
  ticks(client, 2);
  const arena = Cycle.arenaOf("blue");
  assert.ok(arena.fights.get(player), "in the fight");
  assert.equal(arena.jumpTo(arena.segments.findIndex(({ special }) => special === "freeze")), true);
  for (let i = 0; i < 12 && !player.getAttribute(Blue.FROZEN_WEAPON_ATTRIBUTE); i++) ticks(client, 1);
  assert.equal(player.getAttribute(Blue.FROZEN_WEAPON_ATTRIBUTE)?.id, I.TWISTED_BOW, "in the ice");
  player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(I.RUNE_KITESHIELD, 1));
  fill(client);
  return client;
}

for (const who of ["ultimate", "full bank"]) {
  for (const [how, leave] of Object.entries(LEAVE)) {
    test(`${who}: the frozen weapon waits for the login after ${how}, and comes back once`, async (t) => {
      const ground = watchGround(t);
      const client = await frozen(who);
      leave(client);
      await gone(client);
      assert.deepEqual(where(client, I.TWISTED_BOW, ground), { ...AT, kept: 1 }, "nothing falls as they leave");
      // Still no room: at their feet, where they log in.
      const back = login(client.name);
      assert.deepEqual(where(back, I.TWISTED_BOW, ground), { ...AT, ground: 1 });
      assert.equal(ground.at(-1).inArena, false, "not in the arena");
      const told = back.lines.indexOf(freeze.loginMessage);
      assert.deepEqual([told >= 0, back.lines[told + 1]], [true, freeze.loginFullMessage]);
      loseConnection(back);
      await gone(back);
      const again = login(client.name);
      assert.deepEqual(where(again, I.TWISTED_BOW, ground), { ...AT, ground: 1 }, "once");
      assert.equal(again.lines.includes(freeze.loginMessage), false);
      loseConnection(again);
      await gone(again);
    });
  }

  test(`${who}: the weapon thaws while the lost connection still holds them in the fight`, async (t) => {
    const ground = watchGround(t);
    const client = await frozen(who);
    t.mock.method(client.player, "readyToLeaveWorld", () => false);
    loseConnection(client);
    ticks(client, freeze.explodeAt + 4);
    assert.equal(World.getPlayerByName(client.name) === client.player, true, "still held");
    assert.deepEqual(where(client, I.TWISTED_BOW, ground), { ...AT, kept: 1 }, "thawed, with nobody to pick it up");
    client.player.readyToLeaveWorld.mock.restore();
    await gone(client);
    // Room by the time they are back.
    await GameConstants.PLAYER_PERSISTENCE.updateOffline(client.name, (save) => { save.inventory = save.inventory.map(() => ({ id: -1, amount: 0 })); }, "test");
    const back = login(client.name);
    assert.deepEqual(where(back, I.TWISTED_BOW, ground), { ...AT, carried: 1 });
    assert.equal(back.lines.includes(freeze.loginFullMessage), false);
    loseConnection(back);
    await gone(back);
  });

  test(`${who}: a server that stops or fails with the weapon in the ice gives it back once`, async (t) => {
    const ground = watchGround(t);
    const client = await frozen(who);
    GameConstants.PLAYER_PERSISTENCE.requestSave(client.player, "autosave");
    await GameConstants.PLAYER_PERSISTENCE.flush();
    const saved = structuredClone(GameConstants.PLAYER_PERSISTENCE.load(client.name));
    loseConnection(client);
    await gone(client);
    // That logout never happened: the character is as the save had them, still in the arena.
    await GameConstants.PLAYER_PERSISTENCE.updateOffline(client.name, (save) => { for (const key of Object.keys(save)) delete save[key]; Object.assign(save, saved); }, "test");
    const back = login(client.name);
    assert.deepEqual(where(back, I.TWISTED_BOW, ground), { ...AT, ground: 1 });
    assert.equal(ground.at(-1).inArena, false, "not in the arena");
    loseConnection(back);
    await gone(back);
  });

  test(`${who}: a second weapon freezing while one is kept loses neither`, async (t) => {
    const ground = watchGround(t);
    const client = await frozen(who);
    const { player } = client;
    t.mock.method(player, "readyToLeaveWorld", () => false);
    loseConnection(client);
    const fight = Cycle.arenaOf("blue").fights.get(player);
    fight.stopSpecial();
    assert.deepEqual(where(client, I.TWISTED_BOW, ground), { ...AT, kept: 1 });
    player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.ARMADYL_GODSWORD, 1));
    assert.equal(Blue.takeWeapon(fight), true);
    Blue.giveWeapon(player, fight.state.weapon);
    fight.state.weapon = null;
    player.readyToLeaveWorld.mock.restore();
    await gone(client);
    assert.equal(ground.length, 0);
    const back = login(client.name);
    for (const id of [I.TWISTED_BOW, I.ARMADYL_GODSWORD]) assert.deepEqual(where(back, id, ground), { ...AT, ground: 1 });
    loseConnection(back);
    await gone(back);
  });
}

test("a death in the fight gives an Ultimate Ironman the weapon back once, also with the connection gone", async (t) => {
  for (const away of [false, true]) {
    const ground = watchGround(t);
    const client = await frozen("ultimate");
    client.player.setHitpoints(0);
    if (away) loseConnection(client);
    ticks(client, 12);
    let who = client;
    if (away) { await gone(client); who = login(client.name); }
    const at = where(who, I.TWISTED_BOW, ground);
    assert.equal(at.carried + at.banked + at.ground + at.kept, 1, JSON.stringify(at));
    assert.equal(at.kept, 0);
    loseConnection(who);
    await gone(who);
    t.mock.restoreAll();
  }
});

test("with room, a logout gives the weapon back at once", async (t) => {
  const ground = watchGround(t);
  const client = await frozen("ultimate");
  client.player.getInventory().setItem(0, new core.Item(-1, 0));
  loseConnection(client);
  await gone(client);
  assert.deepEqual(where(client, I.TWISTED_BOW, ground), { ...AT, carried: 1 });
  const back = login(client.name);
  assert.deepEqual(where(back, I.TWISTED_BOW, ground), { ...AT, carried: 1 });
  assert.equal(back.lines.includes(freeze.loginMessage), false);
  loseConnection(back);
  await gone(back);
});

test("a logout around the tick the weapon thaws gives it back once", async (t) => {
  for (const before of [2, 1, 0, -1]) {
    const ground = watchGround(t);
    const client = await frozen("ultimate");
    const { segment, offset } = Cycle.arenaOf("blue").position();
    assert.equal(segment.special, "freeze");
    ticks(client, freeze.explodeAt - offset - before);
    client.player.getForcedLogoutTimer().start(0);
    ground.length = 0;
    const stood = where(client, I.TWISTED_BOW, ground).kept;
    loseConnection(client);
    await gone(client);
    // Thawed while still connected, it lay at their feet already.
    assert.deepEqual(where(client, I.TWISTED_BOW, ground), { ...AT, kept: stood }, `${before} ticks before`);
    const back = login(client.name);
    assert.deepEqual(where(back, I.TWISTED_BOW, ground), { ...AT, ground: stood }, `${before} ticks before`);
    loseConnection(back);
    await gone(back);
    t.mock.restoreAll();
  }
});
