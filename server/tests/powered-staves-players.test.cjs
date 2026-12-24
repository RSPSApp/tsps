// Run after `yarn build`: node --test tests/powered-staves-players.test.cjs
// Where a powered staff works on another player (docs/powered-staves.md; Wiki, Powered staff, revision 15414781): only
// Thammaron's and the accursed sceptre anywhere, the others in Castle Wars, the TzHaar Fight Pit, Soul Wars and Clan Wars.
// Every plugin loaded, two players who logged in, an Attack click as the client sends it, and real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("powered-staves-players");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

const CHARGES = 5000;
let core, I, STAVES;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  // name mid-sentence: [item, charge meta, extra meta]
  STAVES = {
    "the trident of the seas": [I.TRIDENT_OF_THE_SEAS, "trident-charges"],
    "the trident of the swamp": [I.TRIDENT_OF_THE_SWAMP, "trident-charges"],
    "the Sanguinesti staff": [I.SANGUINESTI_STAFF, "sanguinesti-staff-charges"],
    "Tumeken's shadow": [I.TUMEKENS_SHADOW, "tumekens-shadow-charges"],
    "the warped sceptre": [I.WARPED_SCEPTRE, "warped-sceptre"],
    "the lithic sceptre": [I.LITHIC_SCEPTRE, "lithic-sceptre-charges"],
    "Nature's reprisal": [I.NATURES_REPRISAL, "natures-reprisal-charges"],
    "Zorya's tome": [I.ZORYAS_TOME, "zoryas-tome-charges"],
    "the Eye of Ayak": [I.EYE_OF_AYAK, "eye-of-ayak-charges"],
    "the Bone staff": [I.BONE_STAFF, "bone-staff-charges"],
    "the Dawnbringer": [I.DAWNBRINGER, null],
    "the accursed sceptre": [I.ACCURSED_SCEPTRE, "accursed-sceptre-charges"],
    "Thammaron's sceptre": [I.THAMMARONS_SCEPTRE, "accursed-sceptre-charges"],
  };
});

const ANYWHERE = ["the accursed sceptre", "Thammaron's sceptre"];
const NOWHERE = ["the Eye of Ayak", "the Bone staff", "the Dawnbringer"];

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

function enter(t, [x, y] = [3205, 3225]) {
  const name = `staves${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: PROFILE,
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => { if (World.getPlayerByName(name) === player) World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  const client = { connection, player, lines: [], shots: 0 };
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { client.lines.push(line); return send(line); };
  const sender = player.getPacketSender(), shoot = sender.sendProjectile;
  sender.sendProjectile = function (...args) { client.shots++; return shoot.apply(this, args); };
  strong(player);
  move(player, x, y);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  return client;
}

function strong(player) {
  for (const name of ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS", "PRAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[name], 99, false).setCurrentLevels(core.Skill[name], 99, false);
  }
}
function move(player, x, y, z = 0) {
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, z));
  player.needsPlacement = false;
}
const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const PROFILE = "main";

function wield({ player }, called) {
  const [id, key] = STAVES[called];
  assert.ok(id > 0, called);
  const item = new core.Item(id, 1);
  if (key) item.setMetaValue(key, CHARGES);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, item);
  core.WeaponInterfaces?.assign?.(player);
  core.CombatSpecial.assign?.(player);
  return () => (key ? CHARGES - item.getMetaValue(key) : 0);
}
const click = ({ connection }, { player: foe }) =>
  connection.dispatch([{ type: "player_option", index: foe.getIndex(), option: 1 }]);

/** Clicks Attack with the staff; what the click and `n` ticks do. */
async function attack(client, foe, called, { special = false, n = 6 } = {}) {
  const { player } = client;
  for (const one of [client, foe]) { one.player.getCombat().reset(); one.player.setHitpoints(99); }
  ticks(6);
  foe.player.setHitpoints(99);
  const spent = wield(client, called);
  player.setSpecialPercentage(100);
  if (special) player.setSpecialActivated(true);
  client.lines.length = 0;
  client.shots = 0;
  await click(client, foe);
  ticks(n);
  const result = {
    cast: client.shots > 0, spent: spent(), energy: player.getSpecialPercentage(), fighting: player.getCombat().getTarget() != null,
    // The Bone staff's own rule comes first.
    refused: client.lines.includes(called === "the Bone staff" ? "You can only use this weapon against rats."
      : `You can't use ${called} against other players.`), lines: client.lines.slice(),
  };
  player.setSpecialActivated(false);
  player.getCombat().reset();
  return result;
}

const pair = (t, x, y) => [enter(t, [x, y]), enter(t, [x + 1, y])];
const beside = ([a, b]) => { // side by side where the first one stands
  const at = a.player.getLocation();
  b.player.moveTo(new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  ticks(2);
};

/** How two players come to fight in each place. */
const PLACES = {
  "the Wilderness": { stage: (t) => pair(t, 3100, 3560) },
  "Bounty Hunter": { stage: (t) => pair(t, 3446, 4005) },
  "the PvP Arena": {
    stage: (t) => {
      const both = pair(t, 3366, 3270);
      const fight = require("../plugins/minigames/duelarena/Battle.DuelArena").start(both.map(({ player }) => player), 1);
      while (!fight.begun) ticks(1);
      beside(both);
      return both;
    },
  },
  "Last Man Standing": {
    stage: (t) => {
      const { Game } = require("../plugins/minigames/lms/Match.LastManStanding");
      const both = pair(t, 3140, 3640);
      const game = new Game(both.map(({ player }) => player));
      game.start();
      while (!game.begun) ticks(1);
      beside(both);
      return both;
    },
  },
  "Castle Wars": {
    minigame: true,
    stage: (t) => {
      const { TEAM_DATA } = require("../plugins/minigames/castlewars/Data.CastleWars")(core);
      const both = pair(t, 2440, 3090);
      both.forEach(({ player }, i) => player.moveTo(Object.values(TEAM_DATA)[i].waitingRoom.clone()));
      ticks(210);
      both.forEach(({ player }, i) => move(player, 2395 + i, 3110));
      ticks(2);
      return both;
    },
  },
  "the TzHaar Fight Pit": {
    minigame: true,
    stage: (t) => {
      const both = pair(t, 2399, 5148);
      const { state } = require("../plugins/minigames/TzhaarFightPits.plugin")._test;
      state.phase = "active";
      state.ticks = 0;
      state.participants = new Set(both.map(({ player }) => player));
      t.after(() => { state.phase = "idle"; state.participants.clear(); });
      ticks(2);
      return both;
    },
  },
  "Soul Wars": {
    minigame: true,
    stage: (t) => {
      const Match = require("../plugins/minigames/soulwars/Match.SoulWars");
      const both = pair(t, 2210, 2857);
      const game = new Match.Game(both.map(({ player }) => player));
      game.start();
      t.after(() => Match.reset?.());
      ticks(2);
      both.forEach(({ player }, i) => player.moveTo(game.area.at([2208 + i, 2925, 0])));
      ticks(20);
      return both;
    },
  },
  "Clan Wars' free-for-all": { minigame: true, stage: (t) => pair(t, 3327, 4790) },
  "a Clan Wars battle with Powered Staves ticked": { minigame: true, stage: (t) => clanWars(t, { tots: 1 }) },
};

/** Two players of two chat-channels, fighting in a Clan Wars battle on those terms. */
function clanWars(t, rules) {
  const C = require("../plugins/minigames/clanwars/Common.ClanWars");
  const Rules = require("../plugins/minigames/clanwars/Rules.ClanWars");
  const Match = require("../plugins/minigames/clanwars/Match.ClanWars");
  const { FriendsChatManager } = require("../plugins/interface/FriendsChatManager");
  const both = pair(t, 3126, 3628);
  for (const { player } of both) {
    player.getRelations().setFriendsChatChannelName(player.getUsername());
    FriendsChatManager.join(player, player.getUsername(), false);
  }
  const game = Match.start({ rules: { ...Rules.create(), ...rules }, channelKeys: both.map(({ player }) => C.captain(player).key) });
  t.after(() => game.finish(null));
  for (const { player } of both) game.enter(player);
  while (game.phase === "staging") ticks(1);
  beside(both);
  return both;
}

for (const [place, { stage, minigame = false }] of Object.entries(PLACES)) {
  test(`${place}: ${minigame ? "all but three staves work" : "only the two sceptres work"} on a player`, async (t) => {
    const [client, foe] = stage(t);
    const seen = {};
    for (const called of Object.keys(STAVES)) {
      const { cast, spent, refused, fighting, lines } = await attack(client, foe, called);
      const allowed = ANYWHERE.includes(called) || (minigame && !NOWHERE.includes(called));
      seen[called] = cast && !refused && (spent > 0 || called === "the Dawnbringer") ? "cast"
        : !cast && refused && spent === 0 && !fighting ? "refused" : `cast ${cast}, spent ${spent}, fighting ${fighting}: ${lines.join(" | ")}`;
      if (seen[called] === (allowed ? "cast" : "refused")) delete seen[called];
    }
    assert.deepEqual(seen, {});
  });
}

test("a Clan Wars battle with Powered Staves unticked refuses every staff, the two sceptres too", async (t) => {
  const [client, foe] = clanWars(t, { tots: 0 });
  for (const called of Object.keys(STAVES)) {
    const { cast, spent, fighting, lines } = await attack(client, foe, called);
    assert.deepEqual({ called, cast, spent, fighting, told: lines.length > 0 }, { called, cast: false, spent: 0, fighting: false, told: true });
  }
});

test("a refused staff spends no energy or charge with its special on", async (t) => {
  const both = pair(t, 3100, 3560);
  for (const called of ["Zorya's tome", "the Eye of Ayak"]) {
    const { cast, spent, energy, refused } = await attack(...both, called, { special: true });
    assert.deepEqual({ called, cast, spent, energy, refused }, { called, cast: false, spent: 0, energy: 100, refused: true });
  }
  const condemned = await attack(...both, "the accursed sceptre", { special: true });
  assert.deepEqual([condemned.cast, condemned.energy, condemned.refused], [true, 50, false], "Condemn still works");
});

/** Explosive Shatter goes off as it is pressed, at the player's target. */
async function shatter(client, foe) {
  const { player } = client;
  ticks(6);
  const spent = wield(client, "the lithic sceptre");
  player.setAttribute("lithic-sceptre:shatter-stacks", 7);
  player.getCombat().setTarget(foe.player);
  client.lines.length = 0;
  core.CombatSpecial.activate(player);
  return { stacks: player.getAttribute("lithic-sceptre:shatter-stacks"), spent: spent(), hits: !foe.player.getCombat().getHitQueue().isEmpty(),
    refused: client.lines.includes("You can't use the lithic sceptre against other players.") };
}

test("Explosive Shatter hits a player in the free-for-all and keeps its stacks and charge in the Wilderness", async (t) => {
  assert.deepEqual(await shatter(...pair(t, 3100, 3560)), { stacks: 7, spent: 0, hits: false, refused: true });
  assert.deepEqual(await shatter(...pair(t, 3327, 4790)), { stacks: 2, spent: 1, hits: true, refused: false });
});

test("a staff that hits back at a player is refused the same way", async (t) => {
  const [client, foe] = pair(t, 3100, 3560);
  const spent = wield(client, "the Sanguinesti staff");
  ticks(6);
  wield(foe, "the accursed sceptre");
  await click(foe, client);
  ticks(10);
  assert.ok(foe.shots > 0, `attacked: ${foe.lines.join(" | ")}`);
  assert.equal(spent(), 0);
  assert.ok(client.lines.includes("You can't use the Sanguinesti staff against other players."), client.lines.join(" | "));
});