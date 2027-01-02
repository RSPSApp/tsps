// Run after `yarn build`: node --test tests/death-finishes-before-leaving.test.cjs
// A dying player leaves the world only once the death is finished and saved, and a killer once the rewards due to them
// are settled (docs/logout.md), whichever way they go:
// real World ticks, logout packets, closing connections and saves, in the open world and at Vorkath.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("death-leaving");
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
const { Player } = require("../dist/game/entity/impl/player/Player");

const WHIP = 4151, SHARK = 385, SHIELD = 1187, COINS = 995;
const LOAD = { [SHARK]: 5, [COINS]: 5000, [SHIELD]: 1, [WHIP]: 1 };
const DEATH_TICKS = 7;
const REFUSAL = "You need to wait a few moments before you can log out.";
const COMBAT_REFUSAL = "You can't log out until 10 seconds after the end of combat.";
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, sent: [],
    isOpen() { return this.readyState === 1; },
    send(frame) { this.sent.push(Buffer.from(frame)); return true; },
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

/** Enters the world on the saved character, past the password. */
function login(name) {
  assert.ok(!World.getPlayerByName(name), "one copy of a player at a time");
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.offlineWriteMark = GameConstants.PLAYER_PERSISTENCE.offlineWriteMark(); // As the password check does.
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const player = connection.player;
  player.needsPlacement = false;
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  const session = player.getSession();
  const refuse = session.refuseLogout.bind(session);
  session.refuseLogout = (reason) => { lines.push(reason); return refuse(reason); };
  return { name, socket, connection, player, lines };
}

function enter(place, { mode = "none" } = {}) {
  const client = login(`leaving${next++}`);
  const { player } = client;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.setAttribute("ironman:mode", mode);
  PM.emitCustomEvent("gravestones:met-death", { player });
  const [x, y] = { open: [3205, 3225], wilderness: [3100, 3600], vorkath: [2272, 4065], crater: [3421, 4080] }[place];
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  if (place === "vorkath") {
    const Vorkath = require("../plugins/bosses/vorkath/Area.Vorkath");
    const area = new (Vorkath._test.getAreaClass())(player.getUsername());
    player.setAttribute("vorkath:instance-area", area);
    area.enter(player);
  }
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const [id, amount] of Object.entries(LOAD)) player.getInventory().adds(Number(id), amount);
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000); // nothing kept
  World.process();
  return client;
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const online = (client) => World.getPlayerByName(client.name) === client.player;
const saved = () => new Promise((resolve) => setImmediate(resolve));
const press = (client) => client.connection.dispatch([{ type: "logout" }]);

/** Every item of the load a player carries, has in a grave or Vorkath's service, or owns on the floor. */
function owned(player, { floor = true } = {}) {
  const total = {};
  const add = (id, amount) => { if (LOAD[id]) total[id] = (total[id] ?? 0) + amount; };
  for (const item of [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()]) add(item.getId(), item.getAmount());
  for (const item of player.getAttribute("gravestones:grave")?.items ?? []) add(item.id, item.amount);
  for (const item of player.getAttribute("vorkath:retrieval")?.items ?? []) add(item.id, item.amount);
  for (const item of floor ? World.getItems() : []) {
    if (item.getOwner() === player.getUsername() && !item.isPendingRemoval()) add(item.getItem().getId(), item.getItem().getAmount());
  }
  return total;
}

const WAYS = {
  "the logout button": async (client) => {
    await press(client);
    World.process();
    if (!online(client)) return;
    assert.ok(client.lines.includes(REFUSAL), "refused while dying");
    assert.equal(client.socket.isOpen(), true, "still connected");
    while (client.player.isFinishingDeath()) World.process();
    await press(client);
  },
  "a lost connection": async (client) => client.socket.close(),
  "a kick": async (client) => client.player.requestLogout(),
  "a forced logout": async (client) => {
    client.player.getForcedLogoutTimer().start(0);
    client.socket.close();
  },
};

const DEATHS = [
  ["a player in the open world", "open", {}],
  ["an Ultimate Ironman in the open world", "open", { mode: "ultimate" }],
  ["a player at Vorkath", "vorkath", {}],
  ["an Ultimate Ironman at Vorkath", "vorkath", { mode: "ultimate" }],
  ["a player killed by another player", "wilderness", { killed: true }],
  ["an Ultimate Ironman killed by another player", "wilderness", { mode: "ultimate", killed: true }],
];

for (const [who, place, options] of DEATHS) {
  for (const [way, leave] of Object.entries(WAYS)) {
    test(`${who} finishes dying before leaving by ${way}`, async () => {
      for (let passed = 0; passed <= DEATH_TICKS; passed++) {
        const label = `${passed} ticks into the death`;
        const client = enter(place, options);
        const killer = options.killed ? enter(place) : null;
        if (killer) {
          killer.player.getInventory().resetItems();
          client.player.getCombat().setUnderAttack(killer.player);
          client.player.getCombat().addDamage(killer.player, 99);
        }
        client.player.setHitpoints(0);
        ticks(passed);
        const left = DEATH_TICKS - passed;
        await leave(client);
        let waited = 0;
        while (online(client) && waited < 20) {
          World.process();
          waited++;
          if (online(client)) assert.equal(client.player.isFinishingDeath(), true, `${label}: only a death holds them`);
        }
        assert.equal(online(client), false, `${label}: gone`);
        assert.ok(waited <= Math.max(1, left), `${label}: right after the death (${waited})`);
        await saved();

        const back = login(client.name);
        const check = (when) => {
          const all = owned(back.player);
          if (killer) assert.deepEqual([all, owned(killer.player)], [{}, LOAD], `${label}, ${when}: the killer's`);
          else assert.deepEqual(all, LOAD, `${label}, ${when}: every item`);
        };
        check("at login");
        assert.equal(back.player.getInventory().getValidItems().length, 0, `${label}: the death is saved`);
        assert.equal(back.player.getHitpoints(), 99, `${label}: respawned`);
        ticks(12);
        check("later");
        assert.equal(back.player.isFinishingDeath(), false);
        back.socket.close();
        killer?.socket.close();
        World.process();
      }
    });
  }
}

test("a server update waits for a death, and for nothing else", async (t) => {
  t.after(() => Server.setUpdating(false));
  Server.setUpdating(true);
  const dying = enter("open");
  const fighting = enter("open");
  const other = enter("open");
  fighting.player.getCombat().setUnderAttack(other.player);
  dying.player.setHitpoints(0);
  for (const client of [dying, fighting, other]) client.player.requestLogout();
  World.process();
  assert.deepEqual([online(dying), online(fighting), online(other)], [true, false, false]);
  ticks(DEATH_TICKS - 1);
  assert.equal(online(dying), false);
  await saved();
  const back = login(dying.name);
  assert.deepEqual(owned(back.player), LOAD);
  back.socket.close();
  World.process();
});

test("a second login is refused while the first copy is dying", async () => {
  const client = enter("open");
  client.player.setHitpoints(0);
  client.socket.close();
  World.process();
  const second = new ClientConnection(channel());
  const failures = [];
  second.failLogin = (code) => failures.push(code);
  await second.login(client.name, "password", CachePipeline.getActive().revision);
  assert.deepEqual(failures, [5], "already logged in");

  // The world's own queue (server-made players) turns the newcomer away too, and keeps the first copy's place.
  const socket = channel();
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const copy = new Player(new PlayerSession(socket), client.player.getLocation().clone());
  copy.setUsername(client.name);
  World.getAddPlayerQueue().push(copy);
  World.process();
  assert.equal(online(client), true);
  assert.ok(!copy.isRegistered());
  assert.equal(socket.isOpen(), false);
  ticks(DEATH_TICKS);
  assert.ok(!World.getPlayerByName(client.name));
});

test("a death that never ends holds a leaving player for a bounded time and leaves their items alone", async (t) => {
  const client = enter("open");
  client.player.setHitpoints(0);
  const death = client.player.deathTask;
  let stuck = true;
  const execute = death.execute.bind(death);
  death.execute = () => { if (!stuck) execute(); };
  client.socket.close();
  ticks(Player.DEATH_HOLD_TICKS);
  assert.equal(online(client), true);
  World.process();
  assert.equal(online(client), false);
  stuck = false;
  ticks(12);
  await saved();
  const back = login(client.name);
  assert.deepEqual(owned(back.player), LOAD, "every item");
  assert.equal(back.player.getInventory().getAmount(WHIP), 1, "still carried");
  back.socket.close();
  World.process();
});

test("a death whose task fails holds nobody", async (t) => {
  t.mock.method(console, "error", () => {});
  const client = enter("open");
  client.player.setHitpoints(0);
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  const drop = t.mock.method(PlayerDeathTask, "dropItems", () => { throw new Error("broken"); });
  client.socket.close();
  ticks(DEATH_TICKS);
  drop.mock.restore();
  assert.equal(online(client), false);
  await saved();
  const back = login(client.name);
  assert.deepEqual(owned(back.player), LOAD);
  back.socket.close();
  World.process();
});

test("an ordinary logout and the combat hold are as before", async () => {
  const idle = enter("open");
  await press(idle);
  World.process();
  assert.equal(online(idle), false, "the button works on the next tick");

  const closed = enter("open");
  closed.socket.close();
  World.process();
  assert.equal(online(closed), false, "a lost connection too");

  const other = enter("open");
  const fighting = enter("open");
  fighting.player.getCombat().setUnderAttack(other.player);
  await press(fighting);
  World.process();
  assert.equal(online(fighting), true);
  assert.ok(fighting.lines.includes(COMBAT_REFUSAL));
  fighting.socket.close();
  ticks(Player.LOGOUT_COMBAT_TICKS - 2);
  assert.equal(online(fighting), true, "held in combat");
  ticks(2);
  assert.equal(online(fighting), false);
  other.socket.close();
  World.process();
});

/** A client whose connection has ended, and whose server side hears of it only from the returned function. */
function closingLate(client) {
  const close = client.socket.close.bind(client.socket);
  client.socket.close = () => { client.socket.connected = false; };
  return close;
}

const reasons = (client) => GameConstants.PLAYER_PERSISTENCE.listSnapshots(client.name, 50).map(({ reason }) => reason);
const stored = (client) => {
  const player = new Player(null);
  GameConstants.PLAYER_PERSISTENCE.load(client.name).applyToPlayer(player);
  return player;
};

for (const [way, leave] of Object.entries({ "the logout button": press, "a kick": async (client) => client.player.requestLogout() })) {
  test(`a player who has left the world by ${way} is not saved again`, async (t) => {
    const persistence = GameConstants.PLAYER_PERSISTENCE;
    const client = enter("open");
    const close = closingLate(client);
    await leave(client);
    ticks(1);
    assert.equal(online(client), false);
    assert.deepEqual(owned(stored(client)), LOAD, "saved as they left");

    const back = login(client.name);
    assert.notEqual(back.player, client.player);
    back.player.getInventory().resetItems();
    persistence.save(back.player, "trade");
    await persistence.flush();
    const copies = reasons(client);
    const warnings = t.mock.method(console, "warn", () => {});
    close();
    assert.equal(warnings.mock.callCount(), 0);
    assert.ok(!World.getRemovePlayerQueue().includes(client.player));
    persistence.requestSave(client.player, "clue");
    persistence.save(client.player, "grand-exchange");
    const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
    const json = Object.assign(new JsonPlayerPersistence(), { saveOffline: () => assert.fail("written") });
    json.save(client.player, "autosave");
    assert.equal(warnings.mock.callCount(), 3, "each is logged");
    await persistence.flush();
    assert.deepEqual(owned(stored(client)), {});
    assert.deepEqual(reasons(client), copies);
    back.socket.close();
    ticks(1);
  });
}

test("a lost connection is saved at once while the player is still in the world", async () => {
  const other = enter("open");
  const fighting = enter("open");
  const dying = enter("open");
  await saved();
  fighting.player.getCombat().setUnderAttack(other.player);
  dying.player.setHitpoints(0);
  for (const client of [fighting, dying]) {
    client.player.getInventory().deleteNumber(WHIP, 1);
    client.socket.close();
  }
  await saved();
  await GameConstants.PLAYER_PERSISTENCE.flush();
  for (const client of [fighting, dying]) {
    assert.equal(online(client), true);
    assert.equal(reasons(client)[0], "disconnect");
    assert.equal(stored(client).getInventory().getAmount(WHIP), 0);
  }
  ticks(Player.LOGOUT_COMBAT_TICKS);
  assert.deepEqual([online(fighting), online(dying)], [false, false]);
  other.socket.close();
  ticks(1);
});

test("a logout step that fails doesn't cost the player their save", async (t) => {
  t.mock.method(console, "error", () => {});
  const client = enter("open");
  client.player.getInventory().deleteNumber(WHIP, 1);
  client.player.setFollowing = () => { throw new Error("broken"); };
  client.player.requestLogout();
  ticks(1);
  assert.equal(online(client), false);
  assert.equal(client.player.hasLeftWorld(), true);
  assert.equal(stored(client).getInventory().getAmount(WHIP), 0);
});

test("a Grand Exchange offer of a player who has left stays in their save and completes at the next login", async () => {
  const OFFERS = "grand-exchange-offers";
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const client = enter("open");
  client.player.setAttribute(OFFERS, { 0: { slot: 0, itemId: SHARK, quantity: 3, price: 1000, total: 3000, sell: false,
    finished: false, placedAt: Date.now(), completesAt: Date.now() + 150 } });
  persistence.save(client.player, "grand-exchange");
  client.socket.close();
  ticks(1);
  // On again before it fills, then off: the login's own timer ends with that login.
  const brief = login(client.name);
  brief.socket.close();
  ticks(1);
  await persistence.flush();
  const copies = reasons(client);
  await new Promise((resolve) => setTimeout(resolve, 250));
  await persistence.flush();
  assert.equal(brief.player.getAttribute(OFFERS)[0].finished, false);
  assert.equal(stored(client).getAttribute(OFFERS)[0].finished, false);
  assert.deepEqual(reasons(client), copies, "nothing is saved while they are away");

  const back = login(client.name);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const offer = back.player.getAttribute(OFFERS)[0];
  assert.equal(offer.finished, true);
  assert.equal(offer.quantity, 3);
  assert.equal(stored(client).getAttribute(OFFERS)[0].finished, true, "and is saved");
  back.socket.close();
  ticks(1);
});

test("a password change that ends after the player left reaches their save, or their new login", async () => {
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const client = enter("open");
  client.socket.close();
  ticks(1);
  await persistence.changePassword(client.player, "first:hash");
  assert.equal(persistence.load(client.name).getPasswordHashWithSalt(), "first:hash");
  assert.deepEqual(owned(stored(client)), LOAD);

  const back = login(client.name);
  back.player.getInventory().deleteNumber(WHIP, 1);
  await persistence.changePassword(client.player, "second:hash");
  assert.equal(back.player.getPasswordHashWithSalt(), "second:hash");
  assert.equal(persistence.load(client.name).getPasswordHashWithSalt(), "second:hash");
  assert.equal(stored(client).getInventory().getAmount(WHIP), 0);
  back.socket.close();
  ticks(1);
});

// ---- A player leaves once the rewards due to them are settled ----

const RING = 12785, GODSWORD = 11802, KEY = 26651, BLOOD_MONEY = 13307, ROCK_GOLEM = 13321;
const LootKeys = require("../plugins/items/LootKeys.plugin");
const Presets = require("../plugins/modes/pvp/Presets.PvpMode");

const amount = (player, id) => player.getInventory().getAmount(id);
const onFloor = (name, id) => World.getItems().filter((item) => item.getOwner() === name && !item.isPendingRemoval() &&
  item.getItem().getId() === id).reduce((total, item) => total + item.getItem().getAmount(), 0);

/** Leaves by `way`; the button is pressed again once it is no longer refused. */
async function leaveBy(way, client) {
  if (way !== "the logout button") return WAYS[way](client);
  await press(client);
  World.process();
  if (!online(client)) return;
  assert.ok(client.lines.includes(REFUSAL), "refused while a kill is settled");
  while (client.player.heldByRewards()) World.process();
  await press(client);
}

async function goneWithin(client, most, label) {
  let waited = 0;
  while (online(client) && waited < 40) { World.process(); waited++; }
  assert.equal(online(client), false, `${label}: gone`);
  assert.ok(waited <= Math.max(1, most), `${label}: right after the kill is settled (${waited})`);
  await saved();
}

/** A killer with loot keys on and a victim with an imbued ring, a whip and a godsword to lose. */
function duel(place = "wilderness") {
  const killer = enter(place);
  const victim = enter(place);
  for (const { player } of [killer, victim]) {
    const host = `10.1.${next >> 8}.${player === killer.player ? next & 255 : (next + 100) & 255}`;
    player.getHostAddress = () => host;
  }
  killer.player.getInventory().resetItems();
  LootKeys.setLootKeysEnabled(killer.player, true);
  victim.player.getInventory().adds(GODSWORD, 1);
  victim.player.getInventory().adds(RING, 1);
  victim.player.getCombat().addDamage(killer.player, 99);
  return { killer, victim };
}

for (const way of Object.keys(WAYS)) {
  test(`a killer has the loot key, the ring's coins, blood money and the kill before leaving by ${way}`, async (t) => {
    t.mock.method(Presets, "isEnabled", () => true);
    for (let passed = 0; passed <= DEATH_TICKS; passed++) {
      const label = `${passed} ticks into the death`;
      const { killer, victim } = duel();
      victim.player.setHitpoints(0);
      ticks(passed);
      await leaveBy(way, killer);
      await goneWithin(killer, DEATH_TICKS - passed, label);
      const save = stored(killer);
      const key = save.getInventory().getValidItems().find((item) => LootKeys.isLootKey(item));
      assert.ok(key, `${label}: the loot key`);
      const inside = LootKeys.keyItems(key).map((item) => item.id ?? item.getId());
      assert.ok(inside.includes(WHIP) && inside.includes(GODSWORD), `${label}: with the loot in it`);
      assert.equal(amount(save, COINS), 50_000, `${label}: the ring's coins`);
      assert.ok(amount(save, BLOOD_MONEY) > 0, `${label}: blood money`);
      assert.equal(save.getAttribute("pvp:killstreak"), 1, `${label}: the kill`);
      victim.socket.close();
      ticks(1);
    }
  });

  test(`a Bounty Hunter's crate, emblem and coins are settled before leaving by ${way}`, async () => {
    const bh = require("../plugins/minigames/bountyhunter/State.BountyHunter");
    for (let passed = 0; passed <= DEATH_TICKS; passed++) {
      const label = `${passed} ticks into the death`;
      const { killer, victim } = duel("crater");
      assert.ok(bh.inArena(killer.player) && bh.inArena(victim.player));
      bh.targets.set(killer.player, victim.player);
      bh.targets.set(victim.player, killer.player);
      killer.player.setAttribute("bounty-hunter:earning-potential", 100);
      victim.player.setAttribute("bounty-hunter:coffer", 1_000_000);
      victim.player.setHitpoints(0);
      ticks(passed);
      await leaveBy(way, killer);
      await goneWithin(killer, DEATH_TICKS - passed, label);
      const names = stored(killer).getInventory().getValidItems().map((item) => item.getDefinition().getName());
      for (const reward of [/bounty crate/i, /esoteric emblem/i]) assert.ok(names.some((name) => reward.test(name)), `${label}: ${reward} in ${names}`);
      assert.ok(amount(stored(killer), COINS) > 50_000, `${label}: the coffer's coins`);
      victim.socket.close();
      ticks(1);
    }
  });
}

const GREEN_DRAGON = 260, SKOTIZO = 7286;
let creditPet = false;
let deathsHeard = [];

/** An NPC beside `player` that dies when its hitpoints are set to 0. */
function monster(player, id = GREEN_DRAGON) {
  const npc = core.NPC.create(id, player.getLocation().clone());
  npc.__skipDefaultRespawn = true;
  if (player.getArea()?.add && player.getPrivateArea()) player.getArea().add(npc);
  World.getAddNPCQueue().push(npc);
  World.process();
  npc.getCombat().addDamage(player, 50);
  return npc;
}

function hearDeaths(t) {
  if (!hearDeaths.api) {
    hearDeaths.api = PM.createApi("RewardsBeforeLeavingTest");
    hearDeaths.api.onNpcDeath(({ killer, npc }) => {
      deathsHeard.push(npc);
      if (creditPet) PM.emitCustomEvent("pets:award", { player: killer, itemId: ROCK_GOLEM });
    });
  }
  deathsHeard = [];
  creditPet = true;
  t.after(() => { creditPet = false; });
}

/** On a task of three green dragons. */
function onTask(player) {
  const Data = require("../plugins/skills/slayer/Data.Slayer");
  const State = require("../plugins/skills/slayer/State.Slayer");
  const name = core.NpcDefinition.forId(GREEN_DRAGON).getName();
  const task = [...Data.get().taskById.values()].find((entry) => Data.npcCountsFor(entry.id, GREEN_DRAGON, name));
  State.update(player, { slayer_master: 5, slayer_target_bossid: 0 },
    { slayer_count: 3, slayer_count_original: 3, slayer_target: task.id, slayer_area: 0 });
  const count = core.CacheDefinitions.getVarpId("slayer_count");
  return { left: (who) => who.getAttribute("slayer:varps")[count] };
}

for (const way of Object.keys(WAYS)) {
  test(`a monster's killer has the Slayer kill and the pet before leaving by ${way}`, async (t) => {
    hearDeaths(t);
    const took = 1 + Math.max(1, core.NpcDefinition.forId(GREEN_DRAGON).getDeathTicks());
    for (let passed = 0; passed <= took; passed++) {
      const label = `${passed} ticks into the death`;
      const client = enter("open");
      const task = onTask(client.player);
      const xp = client.player.getSkillManager().getExperience(core.Skill.SLAYER);
      const npc = monster(client.player);
      npc.setHitpoints(0);
      ticks(passed);
      await leaveBy(way, client);
      await goneWithin(client, took - passed, label);
      const save = stored(client);
      assert.equal(task.left(save), 2, `${label}: the task`);
      assert.ok(save.getSkillManager().getExperience(core.Skill.SLAYER) > xp, `${label}: the experience`);
      assert.deepEqual(save.getAttribute("pets.owned"), [ROCK_GOLEM], `${label}: the pet`);
    }
  });
}

for (const way of ["the logout button", "a lost connection"]) {
  test(`a kill some time after a refused click is waited for, leaving by ${way}`, async (t) => {
    hearDeaths(t);
    creditPet = false;
    for (const gap of [5, 10, 18, 25, 38, 41, 45]) {
      const label = `${gap} ticks after the click`;
      const client = enter("open");
      const task = onTask(client.player);
      monster(client.player).setHitpoints(0);
      await press(client);
      World.process();
      assert.ok(client.lines.includes(REFUSAL), `${label}: refused`);
      ticks(gap);
      assert.equal(online(client), true);
      monster(client.player).setHitpoints(0);
      if (way === "a lost connection") client.socket.close();
      else await leaveBy(way, client);
      await goneWithin(client, Player.REWARD_HOLD_TICKS, label);
      assert.equal(task.left(stored(client)), 1, `${label}: both kills are saved`);
    }
  });
}

for (const [pet, name] of [[13262, "Abyssal orphan"], [28960, "Smol heredit"]]) {
  test(`a second ${name} won by an owner who has left lands on the floor as theirs`, async () => {
    const client = enter("open");
    client.player.setAttribute("pets.owned", [pet]);
    client.socket.close();
    ticks(1);
    assert.equal(online(client), false);
    const request = { player: client.player, itemId: pet };
    PM.emitCustomEvent("pets:award", request);
    assert.equal(request.awarded, true);
    assert.equal(onFloor(client.name, pet), 1);
    assert.equal(client.player.getInventory().getAmount(pet), 0);
  });
}

test("the longest death animation is waited for, by everyone who fought", async (t) => {
  hearDeaths(t);
  const client = enter("open");
  const helper = enter("open");
  const other = enter("open");
  const npc = monster(client.player, SKOTIZO);
  npc.getCombat().addDamage(helper.player, 5);
  npc.setHitpoints(0);
  for (const each of [client, helper, other]) each.socket.close();
  ticks(1);
  assert.deepEqual([online(client), online(helper), online(other)], [true, true, false]);
  await goneWithin(client, Player.REWARD_HOLD_TICKS, "Skotizo");
  assert.ok(deathsHeard.includes(npc), "settled before the limit");
  assert.equal(online(helper), false);
});

test("a team in an instance waits for a death in it, and a server update too", async (t) => {
  t.after(() => Server.setUpdating(false));
  hearDeaths(t);
  const [client, mate] = [enter("open"), enter("open")];
  const room = new (class extends core.PrivateArea {})([new core.Boundary(3200, 3210, 3220, 3230, 0)]);
  for (const each of [client, mate]) room.enter(each.player);
  const npc = monster(client.player);
  npc.setHitpoints(0);
  Server.setUpdating(true);
  for (const each of [client, mate]) each.player.requestLogout();
  ticks(1);
  assert.deepEqual([online(client), online(mate)], [true, true]);
  await goneWithin(client, 8, "the instance");
  ticks(1);
  assert.equal(online(mate), false);
  assert.ok(deathsHeard.includes(npc));
});

test("a change of form instead of a death holds nobody", async (t) => {
  hearDeaths(t);
  const client = enter("open");
  const npc = monster(client.player);
  let changed = 0;
  hearDeaths.api.onNpcBeforeDeath((event) => {
    if (event.npc !== npc) return;
    changed++;
    event.preventDeath = true;
    npc.setHitpoints(50);
  });
  npc.setHitpoints(0);
  assert.equal(changed, 1);
  assert.ok(!npc.isDyingFunction());
  await press(client);
  ticks(1);
  assert.equal(online(client), false);
});

test("kills that follow one another hold for a bounded time, on the button too", async (t) => {
  hearDeaths(t);
  creditPet = false;
  const closed = enter("open");
  const pressing = enter("open");
  let waited = 0;
  monster(closed.player).setHitpoints(0);
  monster(pressing.player).setHitpoints(0);
  closed.socket.close();
  while ((online(closed) || online(pressing)) && waited < 60) {
    for (const each of [closed, pressing]) if (online(each)) monster(each.player).setHitpoints(0);
    if (online(pressing)) await press(pressing);
    World.process();
    waited++;
  }
  assert.deepEqual([online(closed), online(pressing)], [false, false]);
  assert.ok(waited <= Player.REWARD_HOLD_TICKS, `${waited}`);
});

test("a kill that is settled after the limit still pays: on the floor, and the pet insured", async (t) => {
  t.mock.method(Presets, "isEnabled", () => true);
  const { killer, victim } = duel();
  victim.player.setHitpoints(0);
  ticks(1);
  const hold = t.mock.method(core.TaskManager, "owesRewards", () => false);
  killer.socket.close();
  ticks(1);
  hold.mock.restore();
  assert.equal(online(killer), false);
  ticks(DEATH_TICKS);
  const keys = World.getItems().filter((item) => item.getOwner() === killer.name && LootKeys.isLootKey(item.getItem()));
  assert.equal(keys.length, 1, "the loot key");
  assert.equal(onFloor(killer.name, COINS), 50_000, "the ring's coins");
  assert.ok(onFloor(killer.name, BLOOD_MONEY) > 0, "blood money");

  PM.emitCustomEvent("pets:award", { player: killer.player, itemId: ROCK_GOLEM });
  await saved();
  await GameConstants.PLAYER_PERSISTENCE.flush();
  assert.deepEqual(stored(killer).getAttribute("pets.owned"), [ROCK_GOLEM]);
  assert.equal(stored(killer).getInventory().getValidItems().length, 0);
  victim.socket.close();
  ticks(1);
});

/** Boss and minigame areas with a logout spot of their own: [name, start, the way in, what a retrieval service holds]. */
const boss = (file) => require(`../plugins/bosses/${file}`);
const AREAS = [
  ["Skotizo", [1662, 10049, 0], (p) => boss("skotizo/Lair.Skotizo").arrive(p)],
  ["Vardorvis", [1116, 3431, 0], (p) => boss("vardorvis/Site.Vardorvis").enterQuest(p)],
  ["Phantom Muspah", [2909, 10319, 0], (p) => boss("phantommuspah/Lair.PhantomMuspah").enter(p)],
  ["Mad Angel", [2539, 2216, 0], (p) => { const C = boss("madangel/Instance.MadAngel"); C.enter(C.open(p)); }],
  ["the Shellbane gryphon", [3176, 2476, 0], (p) => boss("shellbane/Cave.ShellbaneGryphon").goIn(p)],
  ["Tempoross", [3137, 2840, 0], (p) => new (require("../plugins/minigames/tempoross/Cove.Tempoross").Cove)().arrive(p, 0)],
  ["Elvarg", [2848, 9636, 0], (p) => PM.emitCustomEvent("elvarg:enter", { player: p, handled: false })],
  ["Nex", [2905, 5203, 0], (p) => {
    const Nex = boss("nex/Instance.Nex");
    const instance = new Nex.Instance(p);
    Nex.instances.set(p, instance);
    instance.addPlayer(p);
    instance.area.enter(p);
    p.moveTo(instance.tile(boss("nex/Common.Nex").data.chamber.entry));
  }, (p) => p.getAttribute("nex:reclaim")],
  ["the Alchemical Hydra", [1354, 10259, 0], (p) => boss("alchemicalhydra/Lair.AlchemicalHydra").enterLair(p),
    (p) => boss("alchemicalhydra/Retrieval.AlchemicalHydra").held(p)?.items],
  ["the Grotesque Guardians", [3426, 3541, 2], (p) => boss("grotesqueguardians/Roof.GrotesqueGuardians").goUp(p),
    (p) => boss("grotesqueguardians/Retrieval.GrotesqueGuardians").held(p)?.items],
  // These three save a mark of being inside, which brings a player back in at the login.
  ["the private Kraken", [3205, 3225, 0], (p) => {
    const Kraken = boss("kraken/Instance.Kraken");
    Kraken.enter(Kraken.create(p), p);
    p.moveTo(new core.Location(2280, 10022, 0));
  }],
  ["the private Hueycoatl", [1525, 3296, 0], (p) => {
    p.getInventory().adds(COINS, 50000);
    objectAction.executeAction(p, boss("hueycoatl/Shared.Hueycoatl").LOC.FLAG, 1525, 3295, 1);
    core.TaskManager.processWalkTo(p.getIndex());
    choosePrompt(p, 2);
  }],
  ["the private King Black Dragon", [3067, 10254, 0], (p) => {
    const Lair = boss("kingblackdragon/Instance.KingBlackDragon");
    Lair._test.create(p).enter(p);
    p.moveTo(new core.Location(2271, 4680, 0));
    p.setAttribute(Lair.PRIVATE_INSIDE_ATTRIBUTE, true);
  }],
  ["the Royal Titans", [2950, 9574, 0], (p) => {
    p.setAttribute("royal-titans:skip-warning", true);
    const Shared = boss("royaltitans/Shared.RoyalTitans");
    PM.emitObjectInteraction({ player: p, object: new core.GameObject(Shared.ENTRANCE_OBJECT, p.getLocation().clone(), 10, 0, null),
      objectId: Shared.ENTRANCE_OBJECT, clickType: 3, location: p.getLocation().clone(), handled: false });
  }],
];
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const objectAction = new ObjectActionPacketListener();
const choosePrompt = (player, slot) => core.MultiChatboxPrompt.handleInterfaceActionClick({
  player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot, action: 1,
});
const tileOf = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

/** Goes into an area by its own code, the load carried. */
function enterArea(start, goIn) {
  const client = enter("open");
  const { player } = client;
  core.RegionManager.loadMapFiles(start[0], start[1], true);
  player.moveTo(new core.Location(...start));
  World.process();
  goIn(player);
  for (let i = 0; i < 40 && !player.getPrivateArea(); i++) World.process();
  assert.ok(player.getPrivateArea(), "inside");
  World.process();
  return client;
}

for (const [name, start, goIn, held] of AREAS) {
  test(`${name}: a death ends the same way with the connection lost as with it up`, async () => {
    const die = (first) => {
      const client = enterArea(start, goIn);
      if (first) client.player.setAttribute("gravestones:met-death", null);
      client.player.setHitpoints(0);
      World.process();
      return client;
    };
    const outcome = (player) => ({ tile: tileOf(player), hitpoints: player.getHitpoints(), carried: player.getInventory().getValidItems().length,
      grave: player.getAttribute("gravestones:grave")?.items.length ?? null, held: JSON.stringify(held?.(player) ?? null) });

    const up = die();
    ticks(DEATH_TICKS);
    assert.equal(up.player.isFinishingDeath(), false);
    const expected = outcome(up.player);
    up.socket.close();
    ticks(2);

    for (const first of held ? [false] : [false, true]) {
      const lost = die(first);
      lost.socket.close();
      ticks(DEATH_TICKS);
      assert.equal(online(lost), false, "gone as the death ends");
      await saved();
      const back = login(lost.name);
      // A first death ends in Death's Office, which has a logout spot of its own and takes them back in at the login.
      const tile = first ? require("../plugins/areas/deathsoffice/Common.DeathsOffice").DATA.loginArrival : expected.tile;
      assert.deepEqual({ ...outcome(back.player), tile: tileOf(lost.player) }, { ...expected, tile: [...tile, 0].slice(0, 3) }, first ? "a first death" : "a later one");
      if (!first) assert.deepEqual(tileOf(back.player), expected.tile, "and at the login");
      back.socket.close();
      World.process();
    }

    const alive = enterArea(start, goIn);
    // A fight that never stops (the titans) would keep a leaving player in the world: the combat wait is not under test.
    alive.player.inLogoutCombat = () => false;
    alive.socket.close();
    for (let i = 0; i < 60 && online(alive); i++) World.process();
    await saved();
    const again = login(alive.name);
    assert.notDeepEqual(tileOf(again.player), expected.tile, "alive, still the area's own logout spot");
    assert.equal(again.player.getInventory().getValidItems().length > 0, true);
    again.socket.close();
    World.process();
  });
}

/** Teleports out of an area with the connection lost in time for the landing tick, and comes back. */
async function teleportAndLose(start, goIn, target) {
  const client = enterArea(start, goIn);
  client.player.inLogoutCombat = () => false;
  client.player.setHitpoints(99);
  core.TeleportHandler.teleport(client.player, new core.Location(...target), core.TeleportType.NORMAL, false);
  ticks(2);
  client.socket.close();
  World.process();
  assert.equal(online(client), false, "gone on this tick");
  await saved();
  return login(client.name);
}

for (const [name, start, goIn] of AREAS) {
  test(`${name}: a teleport that lands as the connection is lost is saved where it landed`, async () => {
    const back = await teleportAndLose(start, goIn, [3213, 3424, 0]);
    assert.deepEqual(tileOf(back.player), [3213, 3424, 0]);
    World.process();
    assert.ok(!back.player.getPrivateArea(), "not back in");
    back.socket.close();
    World.process();
  });
}

test("a teleport into an area with a logout spot of its own, landing as the connection is lost, ends at that spot", async (t) => {
  class Hall extends core.Area {
    postLeave(mobile, logout) { if (logout) mobile.moveTo(new core.Location(3205, 3225, 0)); }
  }
  const hall = new Hall([new core.Boundary(3212, 3214, 3423, 3425, 0)]);
  core.AreaManager.areas.unshift(hall);
  t.after(() => core.AreaManager.areas.splice(core.AreaManager.areas.indexOf(hall), 1));
  const [, start, goIn] = AREAS.find(([name]) => name === "Phantom Muspah");
  const back = await teleportAndLose(start, goIn, [3213, 3424, 0]);
  assert.deepEqual(tileOf(back.player), [3205, 3225, 0]);
  back.socket.close();
  World.process();
});

test("a teleport out of Ferox's free-for-all arena, landing as the connection is lost, restores as with it up", async () => {
  const Arena = require("../plugins/areas/ferox/FreeForAll.FeroxEnclave");
  const { READY_AT_ATTRIBUTE } = require("../plugins/items/imbuedheart/Timers.ImbuedHeart");
  const leave = async (lost) => {
    const client = enter("open");
    const { player } = client;
    core.RegionManager.loadMapFiles(Arena.LANDING.getX(), Arena.LANDING.getY(), true);
    player.moveTo(Arena.LANDING.clone());
    World.process();
    assert.equal(player.getAttribute(Arena.IN_FFA_ATTRIBUTE), true, "inside");
    PM.emitCustomEvent("disease:inflict", { player, value: 20 });
    assert.equal(player.getAttribute("disease:value"), 20);
    player.setAttribute(READY_AT_ATTRIBUTE, Date.now() + 400_000);
    core.TeleportHandler.teleport(player, new core.Location(3213, 3424, 0), core.TeleportType.NORMAL, false);
    ticks(2);
    if (!lost) World.process();
    client.socket.close();
    World.process();
    assert.equal(online(client), false, "gone on this tick");
    await saved();
    await GameConstants.PLAYER_PERSISTENCE.flush();
    const save = stored(client);
    return { tile: tileOf(save), disease: save.getAttribute("disease:value"), heart: save.getAttribute(READY_AT_ATTRIBUTE) };
  };
  const stayed = await leave(false);
  assert.deepEqual(stayed, { tile: [3213, 3424, 0], disease: -1, heart: 0 });
  assert.deepEqual(await leave(true), stayed);
});

/** A private fight keeps a place for a partner who leaves alive, but not for one whose death brought them out. */
test("the Royal Titans with a partner: a death ending as one leaves keeps the fight for the other", async () => {
  const Titans = boss("royaltitans/Area.RoyalTitans"), Shared = boss("royaltitans/Shared.RoyalTitans");
  const INSIDE = "royal-titans:inside";
  const [, start, goIn] = AREAS.find(([name]) => name === "the Royal Titans");
  const dead = enterArea(start, goIn), partner = enter("open");
  const session = Titans.sessionOfPlayer(dead.player);
  session.players.push(partner.player);
  session.area.enter(partner.player);
  partner.player.moveTo(new core.Location(...Object.values(Shared.instanceTile(session.area, ...Shared.ARENA_ENTRY))));
  partner.player.setAttribute(INSIDE, true);
  partner.player.inLogoutCombat = () => false;
  dead.player.setHitpoints(0);
  World.process();
  dead.socket.close();
  ticks(DEATH_TICKS);
  assert.equal(online(dead), false, "gone as the death ends");
  await saved();
  assert.equal(session.area.isDestroyed(), false, "the partner's fight goes on");
  assert.deepEqual(session.players.map((p) => p.getUsername()), [partner.name], "only the partner is in it");
  const saved1 = stored(dead);
  assert.equal(saved1.getAttribute(INSIDE), false, "no mark of being inside for the one who died");
  const back = login(dead.name);
  assert.deepEqual(tileOf(back.player), [3222, 3218, 0], "at the respawn");
  assert.ok(!Titans.sessionOfPlayer(back.player), "not back in the fight");

  // The partner who then leaves alive is saved inside, as before.
  partner.socket.close();
  for (let i = 0; i < 60 && online(partner); i++) World.process();
  await saved();
  assert.equal(stored(partner).getAttribute(INSIDE), true, "saved inside");
  assert.equal(session.area.isDestroyed(), true, "a fight left by its last player is gone");
  back.socket.close();
  World.process();
});

// Last: the server is shut down after it.
test("a shutdown finishes a death: a player's kill leaves the items with the victim, any other as at its end", async (t) => {
  const clients = [];
  for (let passed = DEATH_TICKS; passed >= 0; passed--) {
    for (const [, place, options] of DEATHS) {
      const client = enter(place, options);
      const killer = options.killed ? enter(place) : null;
      killer?.player.getInventory().resetItems();
      clients.push({ client, killer, passed });
    }
  }
  // Their deaths start one tick apart, so the shutdown finds one at every tick of it.
  for (let passed = DEATH_TICKS; passed >= 0; passed--) {
    for (const { client, killer, passed: at } of clients) {
      if (at !== passed) continue;
      if (killer) client.player.getCombat().addDamage(killer.player, 99); // now: a kill long after the last fight is no PvP death
      client.player.setHitpoints(0);
    }
    if (passed > 0) World.process();
  }
  const exit = t.mock.method(process, "exit", () => {});
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  for (const { client, killer, passed } of clients) {
    const player = new Player(null);
    GameConstants.PLAYER_PERSISTENCE.load(client.name).applyToPlayer(player);
    const carried = {};
    for (const item of player.getInventory().getValidItems()) carried[item.getId()] = (carried[item.getId()] ?? 0) + item.getAmount();
    if (passed < DEATH_TICKS) {
      assert.deepEqual(owned(player, { floor: false }), LOAD, `${passed} ticks into the death: each item once, none on the floor`);
      if (killer) assert.deepEqual(carried, LOAD, "after a player's kill the victim still carries them");
    }
    else assert.deepEqual(carried, {}, "a finished death stays finished");
    if (killer) assert.equal(stored(killer).getInventory().getValidItems().length, 0, `${passed} ticks into the death: nothing is held twice`);
  }
});
