// Run after `yarn build`: node --test tests/ice-troll-king-engine.test.cjs
//
// The Ice Troll King's combat in the real engine: every plugin loaded, the real map and NPC
// definitions, the King spawned as The Fremennik Isles spawns him (owner-only, on his lair tile
// 2392,10244,1, TheFremennikIsles.Quest spawnTrollKing), and World.process() ticks. Only the
// network is stubbed; Math.random and AccuracyFormulasDpsCalc.rollAccuracy are pinned.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

/** TheFremennikIsles.Quest KING_LAIR_TILE; the player stands west of his 2x2 body. */
const KING = { x: 2392, y: 10244, z: 1 };
const PLAYER = { x: 2391, y: 10244, z: 1 };
const SEQ = { punch: 284, throw: 5779, flyback: 12212 };
const ICE_IMPACT = 369;
let core;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(KING.x, KING.y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };

function fight(t, { roll }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("icetrollking");
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(PLAYER.x, PLAYER.y, PLAYER.z));
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  player.setHitpoints(99);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);

  let draw = roll;
  t.mock.method(Math, "random", () => draw);
  // The real accuracy roll (PendingHit never asks isAccurate to decide it).
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const now = () => core.World.getProcessCycle();
  const messages = [], hits = [], graphics = [], kingAnims = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { messages.push([now(), text]); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => { messages.push([now(), text]); return sender; });
  const tickHit = player.addTickHit.bind(player);
  t.mock.method(player, "addTickHit", (hit) => { hits.push([now(), hit.getDamage()]); tickHit(hit); });
  const graphic = player.performGraphic.bind(player);
  t.mock.method(player, "performGraphic", (value) => { graphics.push([now(), value.getId()]); graphic(value); });

  const king = PM.spawnNpc({ id: core.NpcIdentifiers.ICE_TROLL_KING, x: KING.x, y: KING.y, z: KING.z, wanderRadius: 0, owner: player, ownerOnly: true }, "IceTrollKingTest");
  king.setNeedsPlacement?.(false);
  const animate = king.performAnimation.bind(king);
  t.mock.method(king, "performAnimation", (animation) => { kingAnims.push([now(), animation.getId()]); animate(animation); });

  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    PM.removeNpc?.(king) ?? core.World.getRemoveNPCQueue?.().push(king);
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  const pray = (prayer, on) => { player.getPrayerActive()[core.PrayerHandler[prayer]] = on; };
  const frozen = () => player.getTimers().has(core.TimerKey.FREEZE);
  return { player, king, messages, hits, graphics, kingAnims, now, pray, frozen, setRoll: (value) => { draw = value; } };
}

/** Every style-capped roll comes out 0 (an accurate hit that rolled 0). */
function zeroRolls(t) {
  const CombatFactory = core.CombatFactory;
  const style = CombatFactory.applyStyleDamage.bind(CombatFactory);
  t.mock.method(CombatFactory, "applyStyleDamage", (hit, ...rest) => {
    style(hit, ...rest);
    for (const damage of hit.getHits()) damage.setDamage(0);
    hit.updateTotalDamage();
  });
}

test("after a knockback he keeps his target and attacks again 4 ticks later", (t) => {
  // Roll 0.8 picks the knockback up close; it slides the player west on the landing tick.
  const f = fight(t, { roll: 0.8 });
  f.king.getCombat().attack(f.player);
  const start = f.now();
  const untargeted = [], xs = [];
  for (let i = 0; i < 13; i++) {
    tick();
    if (f.king.getCombat().getTarget() !== f.player) untargeted.push(f.now() - start);
    xs.push(f.player.getLocation().getX());
  }
  assert.equal(xs[1], PLAYER.x, "still in place while the special's hit lands");
  assert.equal(xs[2], PLAYER.x - 5, "the slide lands 5 tiles west on tick 3");
  // Up close he punches; once knocked out of reach the player only gets rocks (the throw).
  const attacks = f.kingAnims.filter(([, id]) => id === SEQ.punch || id === SEQ.throw).map(([at]) => at - start);
  assert.deepEqual(attacks, [1, 5, 9, 13], "his 4-tick pace survives the knockback");
  assert.deepEqual(f.kingAnims[0], [start + 1, SEQ.punch]);
  // Only the landing tick (the player awaiting placement) is without a target; he has taken the
  // player up again by the next, and the next attack keeps the 4-tick pace.
  assert.deepEqual(untargeted, [3]);
  assert.equal(f.king.getCombat().getTarget(), f.player);
  assert.deepEqual(f.hits[0], [start + 2, 13], "the special's hit lands the tick after it");
});

test("the freeze follows the prayer the damage read on the attack tick", async (t) => {
  // Roll 0.3 picks the Magic attack. Its hit lands 2 ticks after the attack tick.
  await t.test("praying on the attack tick, then off before it lands: no damage, no freeze", (t) => {
    const f = fight(t, { roll: 0.3 });
    f.pray("PROTECT_FROM_MAGIC", true);
    f.king.getCombat().attack(f.player);
    tick(); // the attack tick
    assert.ok(f.kingAnims.some(([, id]) => id === SEQ.throw), "he used the Magic attack");
    f.pray("PROTECT_FROM_MAGIC", false);
    tick(2);
    assert.equal(f.player.getHitpoints(), 99);
    assert.equal(f.frozen(), false);
    assert.equal(f.graphics.some(([, id]) => id === ICE_IMPACT), false);
  });
  await t.test("praying only after the attack tick: damage and the freeze", (t) => {
    const f = fight(t, { roll: 0.3 });
    f.king.getCombat().attack(f.player);
    tick();
    f.pray("PROTECT_FROM_MAGIC", true);
    tick(2);
    assert.ok(f.player.getHitpoints() < 99, "the hit was not protected");
    assert.equal(f.frozen(), true);
    assert.ok(f.messages.some(([, text]) => text.includes("You have been frozen!")));
  });
  await t.test("a protected rolled 0 does not freeze either, though the prayer is off when it lands", (t) => {
    const f = fight(t, { roll: 0.3 });
    zeroRolls(t);
    f.pray("PROTECT_FROM_MAGIC", true);
    f.king.getCombat().attack(f.player);
    tick();
    f.pray("PROTECT_FROM_MAGIC", false);
    tick(2);
    assert.equal(f.player.getHitpoints(), 99);
    assert.equal(f.frozen(), false);
  });
  await t.test("an unprotected accurate 0 still freezes", (t) => {
    const f = fight(t, { roll: 0.3 });
    zeroRolls(t);
    f.king.getCombat().attack(f.player);
    tick();
    f.pray("PROTECT_FROM_MAGIC", true);
    tick(2);
    assert.equal(f.player.getHitpoints(), 99);
    assert.equal(f.frozen(), true);
  });
});

test("from afar he only throws rocks, and a Neitiznot shield caps them at 2", (t) => {
  // Roll 0 would be the punch up close; 0.99 is the top of the damage roll.
  const f = fight(t, { roll: 0 });
  f.player.setAutoRetaliate(false); // stand and take it, rather than walk up to fight back
  f.player.moveTo(new core.Location(PLAYER.x - 4, PLAYER.y, PLAYER.z));
  tick();
  f.player.getEquipment().setItem(5, new core.Item(core.ItemIdentifiers.NEITIZNOT_SHIELD, 1));
  f.setRoll(0.99);
  f.king.getCombat().attack(f.player);
  tick(8);
  const attacks = f.kingAnims.filter(([, id]) => id === SEQ.punch || id === SEQ.throw);
  assert.ok(attacks.length >= 2, "he attacked twice");
  assert.ok(attacks.every(([, id]) => id === SEQ.throw));
  assert.equal(f.player.getLocation().getX(), PLAYER.x - 4, "he did not pull the player in");
  assert.ok(f.hits.length >= 1 && f.hits.every(([, damage]) => damage <= 2), `rocks hit at most 2: ${f.hits}`);
});

test("against Protect from Melee every attack is the knockback, which Protect from Missiles negates", async (t) => {
  await t.test("Protect from Melee: the knockback, through the prayer", (t) => {
    const f = fight(t, { roll: 0 });
    f.pray("PROTECT_FROM_MELEE", true);
    f.king.getCombat().attack(f.player);
    tick(3);
    assert.equal(f.player.getLocation().getX(), PLAYER.x - 5);
    assert.equal(f.hits.length, 1);
    assert.equal(f.player.getHitpoints(), 99 - f.hits[0][1]);
  });
  await t.test("Protect from Melee and Missiles: a 0 and no slide", (t) => {
    const f = fight(t, { roll: 0.5 });
    f.pray("PROTECT_FROM_MELEE", true);
    f.pray("PROTECT_FROM_MISSILES", true);
    f.king.getCombat().attack(f.player);
    tick(3);
    assert.equal(f.player.getLocation().getX(), PLAYER.x);
    assert.equal(f.player.getHitpoints(), 99);
    assert.equal(f.king.getCombat().getTarget(), f.player);
  });
});
