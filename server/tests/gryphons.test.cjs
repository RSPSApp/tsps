// Run after `yarn build`: node --test tests/gryphons.test.cjs
//
// The gryphons' knockback (docs/gryphons.md) in the real engine: every plugin loaded, the real map
// and NPC definitions, and World.process() ticks. Only the network is stubbed; Math.random is pinned.
// The Shellbane gryphon's own specials are shellbane-gryphon.test.cjs.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Knockback = require("../plugins/npcs/gryphons/Knockback.Gryphons");

/** The cave the recorded throws happened in: the gryphon's own (south-west) tile and the player's. */
const GRYPHON = { x: 3117, y: 8878 };
const PLAYER = { x: 3118, y: 8877 };
/** Open ground with room to throw and shove, for the bigger dire gryphon. */
const FIELD = { gryphon: { x: 3205, y: 3290 }, player: { x: 3204, y: 3290 } };
const SEQ = { attack: 12551, thrown: 8441, brace: 424 };
const SPOTANIM = { thrown: 1575, stunned: 80 };
const BUSY = 12393;
/** Rune platebody and kiteshield, granite legs and the 10 kg tortugan shield: just over 40 kg. */
const HEAVY = { 1: 31398, 4: 1127, 5: 1201, 7: 6809 };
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
  for (const [x, y] of [[3118, 8877], [3178, 8871], [FIELD.player.x, FIELD.player.y]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
const tiles = (location) => [location.getX(), location.getY()];

function fight(t, { worn = {}, id = core.NpcIdentifiers.GRYPHON_2, gryphon = GRYPHON, player: stands = PLAYER } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("gryphons");
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(stands.x, stands.y, 0));
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  player.setHitpoints(99);
  for (const [slot, item] of Object.entries(worn)) player.getEquipment().set(Number(slot), new core.Item(item, 1));
  player.getCombat().setAutoRetaliate?.(false);
  player.setAutoRetaliate?.(false);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);

  // 0 is the shortest wait between knockbacks (4 ordinary attacks) and the lowest damage.
  t.mock.method(Math, "random", () => 0);
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const now = () => core.World.getProcessCycle();
  const log = { messages: [], hits: [], playerAnims: [], graphics: [], busy: [], sounds: [], attacks: [], npcGraphics: [] };
  const sender = player.getPacketSender();
  const record = (target, name, list, value) => {
    const original = target[name].bind(target);
    t.mock.method(target, name, (...args) => {
      const entry = value(...args);
      if (entry !== undefined) list.push([now(), entry]);
      return original(...args);
    });
  };
  record(sender, "sendMessage", log.messages, (text) => text);
  record(sender, "sendTypedMessage", log.messages, (type, text) => (type === core.ChatType.SPAM ? `spam:${text}` : text));
  record(sender, "sendVarbit", log.busy, (varbit, value) => (varbit === BUSY ? value : undefined));
  record(sender, "sendSoundEffect", log.sounds, (sound) => sound);
  record(player, "addTickHit", log.hits, (hit) => hit.getDamage());
  record(player, "performAnimation", log.playerAnims, (animation) => animation.getId());
  record(player, "performGraphic", log.graphics, (graphic) => graphic.getId());

  const npc = PM.spawnNpc({ id, x: gryphon.x, y: gryphon.y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true }, "GryphonsTest");
  npc.setNeedsPlacement?.(false);
  record(npc, "performAnimation", log.attacks, (animation) => (animation.getId() === SEQ.attack ? SEQ.attack : undefined));
  record(npc, "performGraphic", log.npcGraphics, (graphic) => graphic.getId());

  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getRemoveNPCQueue().push(npc);
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  /** Ticks until the `n`th attack has been made and returns its cycle. */
  const untilAttack = (n) => {
    for (let i = 0; i < 60 && log.attacks.length < n; i++) tick();
    assert.equal(log.attacks.length, n);
    return log.attacks[n - 1][0];
  };
  /** What a click on the gryphon's Attack option does. */
  const click = () => {
    PM.emitNpcAttackOption({ player, npc, npcId: npc.getId(), clickType: 2, handled: false });
    player.getCombat().attack(npc);
  };
  npc.getCombat().attack(player);
  return { player, npc, log, now, untilAttack, click };
}

test("every recorded throw lands where live put the player, on our map", () => {
  // [tile thrown from, player, landing], from the recordings (docs/gryphons.md). Ordinary gryphons
  // throw away from their own tile, the Shellbane gryphon from two east and two north of its own.
  const ordinary = [
    [[3117, 8878], [3118, 8877], [3120, 8875]],
    [[3118, 8877], [3119, 8876], [3120, 8875]],
    [[3118, 8876], [3118, 8875], [3118, 8872]],
    [[3117, 8876], [3117, 8878], [3117, 8881]],
    [[3118, 8879], [3120, 8880], [3120, 8880]],
    [[3118, 8879], [3120, 8879], [3123, 8879]],
    [[3120, 8879], [3122, 8879], [3125, 8879]],
  ];
  const shellbane = [
    [[3175, 8874], [3174, 8876], [3171, 8879]],
    [[3179, 8877], [3181, 8875], [3184, 8872]],
    [[3177, 8878], [3179, 8877], [3182, 8874]],
    [[3176, 8877], [3175, 8879], [3175, 8879]],
    [[3183, 8875], [3180, 8873], [3177, 8870]],
    // On the Little Pearl, own tile 3352,2210 (rsprox 241/900143, tick 2436): straight north, one tile.
    [[3354, 2212], [3354, 2214], [3354, 2215]],
  ];
  for (const [centre, from, to] of [...ordinary, ...shellbane]) {
    const { to: landed } = Knockback.landing(core, new core.Location(from[0], from[1], 0), centre);
    assert.deepEqual(tiles(landed), to, `from ${from}`);
  }
});

test("a thrown player looks back at the gryphon (recorded angles)", () => {
  for (const [dx, dy, angle] of [[-1, 1, 1792], [1, -1, 768], [-1, -1, 1280], [0, -1, 1024], [0, 1, 0], [1, 0, 512]]) {
    assert.equal(Knockback.angleOf(-dx, -dy), angle, `thrown ${dx},${dy}`);
  }
});

test("a light player is thrown after the ordinary attacks: at once, hurt a tick later, through Protect from Melee", (t) => {
  const f = fight(t);
  f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  const first = f.untilAttack(1);
  f.untilAttack(4);
  assert.deepEqual(tiles(f.player.getLocation()), [PLAYER.x, PLAYER.y], "four ordinary attacks first");
  assert.ok(f.log.hits.every(([, damage]) => damage === 0), "the prayer stops those");
  f.player.getCombat().attack(f.npc);
  const at = f.untilAttack(5);
  assert.equal(at - first, 20, "on its usual 5-tick pace");
  assert.deepEqual(tiles(f.player.getLocation()), [3120, 8875]);
  assert.deepEqual(f.log.messages.at(-1), [at, Knockback.DATA.throw.message]);
  assert.deepEqual(f.log.playerAnims.at(-1), [at, SEQ.thrown]);
  assert.deepEqual(f.log.graphics.at(-1), [at, SPOTANIM.thrown]);
  assert.deepEqual(f.log.sounds.filter(([, id]) => id === 2544), [[at, 2544]]);
  assert.equal(f.player.getCombat().getTarget(), null, "their own attack ends");
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 1, Knockback.DATA.knockback.damage[0]]);
  assert.deepEqual(f.log.busy, [[at, 1], [at + 1, 0]]);
  assert.equal(f.player.getForceMovement(), null);
  assert.equal(f.untilAttack(6), at + 5, "it follows and attacks again 5 ticks later");
  assert.deepEqual(tiles(f.player.getLocation()), [3120, 8875], "an ordinary attack again");
});

test("both ordinary gryphons do it", (t) => {
  const f = fight(t, { id: core.NpcIdentifiers.GRYPHON });
  f.untilAttack(5);
  assert.deepEqual(tiles(f.player.getLocation()), [3120, 8875]);
});

test("30 kg equipped stuns the gryphon instead, and nothing happens to a player who doesn't click it", (t) => {
  const f = fight(t, { worn: HEAVY });
  assert.ok(Knockback.wornWeight(core, f.player) >= 30);
  f.untilAttack(4);
  tick();
  const hits = f.log.hits.length;
  const at = f.untilAttack(5);
  assert.deepEqual(f.log.messages.at(-1), [at, `spam:${Knockback.DATA.stun.message}`]);
  assert.deepEqual(f.log.npcGraphics.at(-1), [at, SPOTANIM.stunned]);
  tick(4);
  assert.equal(f.log.hits.length, hits, "no damage");
  assert.deepEqual(tiles(f.player.getLocation()), [PLAYER.x, PLAYER.y]);
  assert.deepEqual(tiles(f.npc.getLocation()), [GRYPHON.x, GRYPHON.y]);
  assert.equal(f.untilAttack(6), at + 5);
});

test("clicking the stunned gryphon shoves it a tile and gives one attack free of attack delay", (t) => {
  const f = fight(t, { worn: HEAVY });
  f.untilAttack(4);
  f.player.getCombat().attack(f.npc);
  const swings = [];
  const swing = f.player.getCombat().executeAttack.bind(f.player.getCombat());
  t.mock.method(f.player.getCombat(), "executeAttack", (...args) => { const swung = swing(...args); if (swung) swings.push(f.now()); return swung; });
  const at = f.untilAttack(5);
  assert.deepEqual(tiles(f.npc.getLocation()), [GRYPHON.x, GRYPHON.y], "a swing under way is no counter");
  f.player.getCombat().setAttackDelay(6);
  f.click();
  assert.notDeepEqual(tiles(f.npc.getLocation()), [GRYPHON.x, GRYPHON.y]);
  tick(3);
  assert.equal(swings.filter((cycle) => cycle > at).length, 1, "one attack before the delay is over, and only one");
});

test("a click more than 2 ticks after the stun counters nothing", (t) => {
  const f = fight(t, { worn: HEAVY });
  f.untilAttack(5);
  tick(3);
  f.click();
  assert.deepEqual(tiles(f.npc.getLocation()), [GRYPHON.x, GRYPHON.y]);
});

const DIRE = Knockback.DATA.dire;
const fightDire = (t, worn = {}) => fight(t, { worn, id: core.NpcIdentifiers.DIRE_GRYPHON, ...FIELD });

test("40 kg is what stuns the dire gryphon; less is thrown", (t) => {
  const { 5: kiteshield, ...lighter } = HEAVY;
  const f = fightDire(t, lighter);
  const weight = Knockback.wornWeight(core, f.player);
  assert.ok(weight >= 30 && weight < 40, `${weight}`);
  const at = f.untilAttack(5);
  assert.deepEqual(f.log.messages.at(-1), [at, Knockback.DATA.throw.message]);
  assert.notDeepEqual(tiles(f.player.getLocation()), [FIELD.player.x, FIELD.player.y]);
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 1, DIRE.damage[0]]);
});

test("whoever doesn't click the stunned dire gryphon in time is thrown after all, as its next attack", (t) => {
  const f = fightDire(t, HEAVY);
  assert.ok(Knockback.wornWeight(core, f.player) >= 40);
  const at = f.untilAttack(5);
  assert.deepEqual(f.log.messages.at(-1), [at, `spam:${Knockback.DATA.stun.message}`]);
  tick(2);
  assert.deepEqual(tiles(f.player.getLocation()), [FIELD.player.x, FIELD.player.y]);
  tick();
  assert.deepEqual(f.log.messages.at(-1), [at + 3, DIRE.missedMessage]);
  assert.deepEqual(f.log.attacks.at(-1), [at + 3, SEQ.attack]);
  assert.notDeepEqual(tiles(f.player.getLocation()), [FIELD.player.x, FIELD.player.y]);
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 4, DIRE.damage[0]]);
  assert.equal(f.untilAttack(7), at + 8, "five ticks after the throw, as the Shellbane gryphon");
});

test("a click in time counters the dire gryphon", (t) => {
  const f = fightDire(t, HEAVY);
  const at = f.untilAttack(5);
  tick();
  f.click();
  assert.notDeepEqual(tiles(f.npc.getLocation()), [FIELD.gryphon.x, FIELD.gryphon.y]);
  assert.ok(f.untilAttack(6) >= at + 5, "its next attack is no sooner than after any other");
  assert.ok(!f.log.messages.some(([, text]) => text === DIRE.missedMessage));
});

test("the dire gryphon's melee goes through Protect from Melee, up to 25, only without a tortugan shield", (t) => {
  const bare = fightDire(t);
  bare.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  bare.untilAttack(1);
  Math.random.mock.mockImplementation(() => 0.999);
  bare.untilAttack(3);
  tick();
  assert.equal(Math.max(...bare.log.hits.map(([, damage]) => damage)), 25);
  assert.equal(bare.log.messages.filter(([, text]) => text === DIRE.devastatingMessage).length, 1, "said once");

  const shielded = fightDire(t, { 1: 31398 });
  shielded.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  shielded.untilAttack(3);
  assert.ok(shielded.log.hits.length > 0 && shielded.log.hits.every(([, damage]) => damage === 0));
  assert.ok(!shielded.log.messages.some(([, text]) => text === DIRE.devastatingMessage));
});

test("the Shellbane gryphon in its cave: thrown on its attack's tick, hurt on the next, stunned for 2 and thrown on the third", (t) => {
  const f = fight(t);
  core.World.getRemoveNPCQueue().push(f.npc);
  const { goIn, leaveCave } = require("../plugins/bosses/shellbane/Cave.ShellbaneGryphon");
  const { Fight } = require("../plugins/bosses/shellbane/Fight.ShellbaneGryphon");
  t.mock.method(Fight.prototype, "chooseSpecial", () => "knockback");
  const cave = goIn(f.player);
  t.after(() => leaveCave(f.player));
  const { boss } = cave;
  const attacks = [];
  const animate = boss.performAnimation.bind(boss);
  t.mock.method(boss, "performAnimation", (animation) => { attacks.push(f.now()); animate(animation); });
  const untilMessage = (text) => {
    const from = f.log.messages.length;
    for (let i = 0; i < 80; i++) {
      tick();
      f.player.setHitpoints(99);
      if (f.log.messages.slice(from).some(([, sent]) => sent === text)) return f.now();
    }
    return assert.fail(`never sent: ${text}`);
  };
  const hitsAt = (at) => f.log.hits.filter(([cycle]) => cycle === at).map(([, damage]) => damage);
  const lowest = 15;

  const thrown = untilMessage(Knockback.DATA.throw.message);
  assert.equal(attacks.at(-1), thrown);
  assert.deepEqual(hitsAt(thrown), []);
  tick();
  assert.deepEqual(hitsAt(thrown + 1), [lowest]);
  tick(4);
  assert.equal(attacks.at(-1), thrown + 5, "recorded: it attacks again 5 ticks later");

  for (const [slot, item] of Object.entries({ ...HEAVY, 0: 1163 })) f.player.getEquipment().set(Number(slot), new core.Item(item, 1));
  const stunned = untilMessage(`spam:${Knockback.DATA.stun.message}`);
  const regained = untilMessage("<col=ff3045>The gryphon regains its focus and strikes!");
  assert.equal(regained, stunned + 3, "recorded: 2736 and 2739");
  assert.equal(attacks.at(-1), regained);
  tick();
  assert.deepEqual(hitsAt(regained + 1), [lowest]);
  tick(4);
  assert.equal(attacks.at(-1), regained + 5, "recorded: its next attack at 2744");

  // Countered: the click shoves it, and the throw never comes.
  const again = untilMessage(`spam:${Knockback.DATA.stun.message}`);
  const stood = tiles(boss.getLocation());
  PM.emitNpcAttackOption({ player: f.player, npc: boss, npcId: boss.getId(), clickType: 2, handled: false });
  f.player.getCombat().attack(boss);
  assert.notDeepEqual(tiles(boss.getLocation()), stood);
  tick(4);
  assert.ok(!f.log.messages.some(([cycle, text]) => cycle > again && text.includes("regains")));
});
