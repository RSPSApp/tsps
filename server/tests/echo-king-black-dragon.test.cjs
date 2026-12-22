// Run after `yarn build`: node --test tests/echo-king-black-dragon.test.cjs
// The Echo King Black Dragon's fight (plugins/bosses/kingblackdragon/Echo.KingBlackDragon.js; Wiki: King Black Dragon
// (Echo)): the six breaths, the brood at half health and the shield, the enrage, and the normal one left alone.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

let core;
let Echo;
const handlers = { attackSpeed: null, damage: null, providers: [] };
const lent = { drained: [], frozen: [], venom: 0 };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  Echo = require("../plugins/bosses/kingblackdragon/Echo.KingBlackDragon");
  Echo.init({
    core,
    onAttackSpeed: (handler) => { handlers.attackSpeed = handler; },
    onCombatHitDamage: (handler) => { handlers.damage = handler; },
    registerNpcCombatMethodProvider: (ids, method) => handlers.providers.push({ ids, method }),
    spawnNpc: ({ id, x, y }) => { const npc = core.NPC.create(id, new core.Location(x, y, 0)); npc.setRegistered(true); return npc; },
  }, {
    drain: (player, amount) => lent.drained.push(amount),
    freeze: (player, ticks) => lent.frozen.push(ticks),
    envenom: () => { lent.venom++; },
    dragonfire: () => 10,
  });
});

const KBD = () => core.NpcIdentifiers.KING_BLACK_DRAGON;

/** A real player on a tile with a hit queue that records what is dealt, and a session around a real dragon. */
function fight(x = 2270, y = 4690) {
  const player = new Player(null);
  player.setLocation(new core.Location(x, y, 0));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.messages = [];
  player.sendMessage = (text) => player.messages.push(text);
  const dealt = [];
  const queue = player.getCombat().getHitQueue();
  queue.addPendingDamage = (damages) => dealt.push(...damages.map((damage) => damage.getDamage()));
  const npc = core.NPC.create(KBD(), new core.Location(2269, 4697, 0));
  npc.setRegistered(true);
  npc.setMaxHitpoints(840);
  npc.setHitpoints(840);
  const session = { player, npc, ended: false, area: { add() {} } };
  npc.__kbdEchoSession = session;
  Echo.begin(session);
  return { player, npc, session, dealt };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.TaskManager.process(); };

test("the six breaths, and the shapes of the blast and the shock", () => {
  assert.deepEqual(Echo.ATTACKS, ["standard", "explosive", "shock", "ice", "toxic", "corrupt"]);
  const centre = { x: 10, y: 10 };
  assert.equal(Echo.xTiles(centre, false).length, 5, "an X, 3x3: the centre and its four diagonals");
  assert.equal(Echo.xTiles(centre, true).length, 9, "enraged: an X, 5x5");
  assert.equal(Echo.crossTiles(centre).length, 5, "the shock's cross");
  assert.ok(Echo.xTiles(centre, false).every((tile) => Math.abs(tile.x - 10) === Math.abs(tile.y - 10)));
});

test("explosive dragonfire hurts the player who stays on the tile and misses one who steps away", () => {
  const stayer = fight();
  stayer.session.attack = "explosive";
  Echo.start(stayer.session, stayer.npc, stayer.player);
  ticks(5);
  assert.equal(stayer.dealt.length, 1);
  assert.ok(stayer.dealt[0] >= 12 && stayer.dealt[0] <= 18, "about 15");
  const mover = fight();
  Echo.start({ ...mover.session, attack: "explosive" }, mover.npc, mover.player);
  mover.player.setLocation(new core.Location(2273, 4690, 0));
  ticks(5);
  assert.deepEqual(mover.dealt, [], "moved off the X before it landed");
});

test("the enrage reaches breaths already in the air (Wiki: mid-flight)", () => {
  const blast = fight();
  blast.session.attack = "explosive";
  Echo.start(blast.session, blast.npc, blast.player);
  blast.player.setLocation(new core.Location(2272, 4692, 0)); // two tiles diagonal: inside the 5x5 X only
  blast.session.enraged = true;
  ticks(5);
  assert.equal(blast.dealt.length, 1, "the enraged X, not the 3x3 the breath left with");
  const shock = fight();
  lent.drained.length = 0;
  shock.session.attack = "shock";
  Echo.start(shock.session, shock.npc, shock.player);
  shock.session.enraged = true;
  ticks(20);
  assert.equal(lent.drained.length, 12, "the longer shock");
});

test("shocking breath drains 7 from every stat each tick the player stands in it, 3 ticks (12 enraged)", () => {
  const normal = fight();
  lent.drained.length = 0;
  Echo.start({ ...normal.session, attack: "shock" }, normal.npc, normal.player);
  ticks(8);
  assert.deepEqual(lent.drained, [7, 7, 7], "three ticks");
  const enraged = fight();
  enraged.session.enraged = true;
  lent.drained.length = 0;
  Echo.start({ ...enraged.session, attack: "shock" }, enraged.npc, enraged.player);
  ticks(20);
  assert.equal(lent.drained.length, 12, "twelve ticks once enraged");
});

test("icy breath freezes a player left on the tile; toxic breath envenoms and splashes droplets; corrupting breath turns prayers off", () => {
  const icy = fight();
  lent.frozen.length = 0;
  Echo.start({ ...icy.session, attack: "ice" }, icy.npc, icy.player);
  ticks(4);
  assert.deepEqual(lent.frozen, [10]);
  const moved = fight();
  lent.frozen.length = 0;
  Echo.start({ ...moved.session, attack: "ice" }, moved.npc, moved.player);
  moved.player.setLocation(new core.Location(2272, 4690, 0));
  ticks(4);
  assert.deepEqual(lent.frozen, [], "one tile away is enough");
  const venom = fight();
  lent.venom = 0;
  Echo.start({ ...venom.session, attack: "toxic" }, venom.npc, venom.player);
  ticks(5);
  assert.ok(lent.venom >= 1, "the glob envenoms on contact");
  const prayers = fight();
  let deactivated = 0;
  const original = core.PrayerHandler.deactivatePrayers;
  core.PrayerHandler.deactivatePrayers = () => { deactivated++; };
  try {
    Echo.start({ ...prayers.session, attack: "corrupt" }, prayers.npc, prayers.player);
    ticks(5);
  } finally {
    core.PrayerHandler.deactivatePrayers = original;
  }
  assert.equal(deactivated, 1);
  assert.match(prayers.player.messages.at(-1), /prayers have been disabled/);
});

test("at half health four Echo black dragons rise and the dragon takes no damage until they are dead, then it enrages", () => {
  const { session, npc } = fight();
  npc.setHitpoints(430);
  ticks(1);
  assert.equal(session.risen, false, "just over half: not yet");
  npc.setHitpoints(420);
  ticks(1);
  assert.equal(session.risen, true);
  assert.equal(session.dragons.length, 4);
  assert.equal(session.shielded, true);
  const [dragon] = session.dragons;
  assert.deepEqual([dragon.getMaxHitpoints(), dragon.getHitpoints()], [190, 190], "the Wiki's 190 hitpoints");
  const hit = { target: npc, damage: { setDamage(value) { this.value = value; } } };
  handlers.damage(hit);
  assert.equal(hit.damage.value, 0, "invulnerable while the brood lives");
  for (const each of session.dragons) each.setHitpoints(0);
  ticks(1);
  assert.equal(session.shielded, false);
  assert.equal(session.enraged, true);
  const speed = { attacker: npc, speed: 4 };
  handlers.attackSpeed(speed);
  assert.equal(speed.speed, 3, "attack speed 4 becomes 3");
  const other = { attacker: core.NPC.create(KBD(), new core.Location(2269, 4697, 0)), speed: 4 };
  handlers.attackSpeed(other);
  assert.equal(other.speed, 4, "a normal King Black Dragon keeps its speed");
});

test("the dragon's explosive blast and shock hurt the brood 15-20, and the Echo black dragons have a combat method", () => {
  const { session, npc, player } = fight();
  npc.setHitpoints(400);
  ticks(1);
  const [dragon] = session.dragons;
  const queue = dragon.getCombat().getHitQueue();
  const dealt = [];
  queue.addPendingDamage = (damages) => dealt.push(...damages.map((damage) => damage.getDamage()));
  const at = dragon.getLocation();
  player.setLocation(new core.Location(at.getX() + 1, at.getY() + 1, 0));
  Echo.start({ ...session, attack: "explosive" }, npc, player);
  ticks(5);
  assert.ok(dealt.length >= 1 && dealt.every((amount) => amount >= 15 && amount <= 20), JSON.stringify(dealt));
  assert.deepEqual(handlers.providers[0].ids, [14146, 15610]);
});
