// Run after `yarn build`: node --test tests/immune-bosses-2.test.cjs
// Real players, NPCs and hits, every plugin loaded: what is rolled at a boss that can't be hurt just now is a 0 that
// pays no damage XP, and each of them can still be killed. Akkha (rsprox 14, 844 and 1753), the Hespori (3282, 910522
// and 1695), Verzik Vitur (3299), Vet'ion (3411 and 3409), Nex in her siphon (807 and 808), the final Warden (101 and
// 930108), the Judge of Yama (940001 and 3389); the Wiki for the unstable ice and the energy siphons.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { realAttack, rewrittenAttacks } = require("./real-attack-harness.cjs");

const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS"];
const STYLES = ["MELEE", "RANGED", "MAGIC"];
const gridMasters = new Set();
const pactHolders = new Set();
let core;

before(async () => {
  await h.setup([[3200, 3200]]);
  core = h.core;
  h.PM.createApi("GridMasterTest").onCustomEvent("gridmaster:is-playing", (event) => { if (gridMasters.has(event.player)) event.playing = true; });
  h.PM.createApi("DemonicPactsTest").onCustomEvent("league:profile", (event) => { if (pactHolders.has(event.player)) event.league = 6; });
});
after(() => h.teardown());

function fighter(t) {
  const { player } = h.actor(t, { at: [3205, 3205, 0], done: [] });
  for (const name of COMBAT_SKILLS) player.getSkillManager().setMaxLevels(core.Skill[name], 90, false).setCurrentLevel(core.Skill[name], 90, false);
  player.messages = [];
  t.mock.method(player, "sendMessage", (text) => { player.messages.push(text); });
  return player;
}

function monster(t, id, hitpoints = 500) {
  const npc = core.NPC.create(id, new core.Location(3206, 3205, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(hitpoints);
  npc.setHitpoints(hitpoints);
  t.after(() => { npc.getCombat().getHitQueue().clear(); npc.setRegistered(false); core.TaskManager.cancelTasks(npc); });
  return npc;
}

const method = (style) => new (class extends core.CombatMethod { type() { return core.CombatType[style]; } })();
const experience = (player) => COMBAT_SKILLS.reduce((sum, name) => sum + player.getSkillManager().getExperience(core.Skill[name]), 0);

function land(npc, ticks = 4) {
  for (let i = 0; i < ticks; i++) {
    core.World.processCycle++;
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
}

const attackStarts = (attacker, target, style) => h.PM.emitCustomEvent("combat:attack-started", { attacker, target, method: method(style) });

function swing(player, npc, style, damage = 10, { bypassProtectionPrayer = false } = {}) {
  const xp = experience(player);
  attackStarts(player, npc, style);
  const hit = new core.PendingHit(player, npc, method(style), { damage, delay: 0, rollAccuracy: false, bypassProtectionPrayer });
  core.CombatFactory.addPendingHit(hit);
  return { rolled: hit.getTotalDamage(), xp: experience(player) - xp };
}

function nothing(player, npc, style) {
  const hitpoints = npc.getHitpoints();
  assert.deepEqual(swing(player, npc, style), { rolled: 0, xp: 0 }, `${style} is a 0 that pays nothing`);
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints, `${style} takes no hitpoints`);
}

function hurts(player, npc, style, damage) {
  const hitpoints = npc.getHitpoints();
  const { rolled, xp } = swing(player, npc, style, damage);
  assert.ok(rolled > 0 && xp > 0, `${style} pays (${rolled}, ${xp} XP)`);
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints - rolled, `${style} lands in full`);
}

/** Weapons that write their damage again after the roll: 0s, no XP. */
function weaponsDoNothing(t, player, npc, ...names) {
  for (const name of names) {
    const { rolled, xp, lost } = realAttack(t, core, player, npc, rewrittenAttacks(core)[name]);
    assert.ok(rolled.length > 0);
    assert.deepEqual({ rolled: rolled.filter(Boolean), xp, lost }, { rolled: [], xp: 0, lost: 0 }, name);
  }
}

/** Rolled now, landing after `change`: how much of its 10 lands. */
function landsAfter(player, npc, style, change) {
  const hitpoints = npc.getHitpoints();
  const { rolled, xp } = swing(player, npc, style);
  assert.ok(rolled === 10 && xp > 0);
  change();
  land(npc);
  return hitpoints - npc.getHitpoints();
}

/** A burn or another status hit: a 0, and no message for it. */
function statusNothing(player, npc, style = "RANGED") {
  const hitpoints = npc.getHitpoints();
  player.messages.length = 0;
  core.CombatFactory.addPendingHit(new core.PendingHit(player, npc, method(style), { damage: 5, delay: 0, statusDamage: true, handleAfterHitEffects: false }));
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints);
  assert.deepEqual(player.messages, []);
}

/** The hitpoints a burn's first pulse takes. */
function burned(t, player, npc) {
  let pulse;
  const submit = t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); pulse = task; });
  h.PM.emitCustomEvent("combat:burn", { attacker: player, target: npc, damage: 10, severity: "strong" });
  submit.mock.restore();
  const hitpoints = npc.getHitpoints();
  pulse.execute();
  land(npc);
  h.PM.emitCustomEvent("combat:clear-burn", { target: npc });
  return hitpoints - npc.getHitpoints();
}

function thralled(player, npc) {
  const event = { player, thrall: { getId: () => 10880 }, target: npc, cancelled: false };
  h.PM.emitCustomEvent("magic:thrall-attack", event);
  return !event.cancelled;
}

function direct(player, npc, damage) {
  const hitpoints = npc.getHitpoints();
  npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED).setSource(player)]);
  land(npc);
  return hitpoints - npc.getHitpoints();
}

/** Hit until nothing is left, a hit a turn; the boss's own death is not run. */
function kill(player, npc, styleOf, turn = () => {}) {
  for (let i = 0; i < 200 && npc.getHitpoints() > 0; i++) {
    turn();
    swing(player, npc, styleOf(), 60);
    land(npc);
  }
  assert.equal(npc.getHitpoints(), 0, "it can still be killed");
}

const holdDeath = (t) => t.mock.method(core.NPC.prototype, "appendDeath", () => {});

function akkha(t, player) {
  const { AkkhaRoom } = require("../plugins/minigames/toa/Akkha.TombsOfAmascut")._test;
  const npc = monster(t, core.NpcIdentifiers.AKKHA, 1000);
  const room = Object.assign(Object.create(AkkhaRoom.prototype), {
    akkha: npc, destroyed: false, standing: false, shadowsUp: false, shadows: [], lastHp: 1000, immuneToldAt: new WeakMap(),
    formIndex: 0, forms: [core.NpcIdentifiers.AKKHA], challengePlayers: () => [player], roomPlayers: () => [player],
    hitReaction() {}, failPerfect() {}, finalHit() {}, shadowDied() {},
  });
  Object.defineProperty(room, "style", { value: "melee", writable: true });
  npc.__toaRoom = room;
  npc.__toaAkkha = true;
  const shadow = monster(t, core.NpcIdentifiers.AKKHAS_SHADOW, 70);
  shadow.__toaRoom = room;
  shadow.__toaShadow = { index: 0, counter: 0, delay: 0, immune: false };
  room.quadrantOf = () => 0;
  return { npc, room, shadow };
}

const AKKHA_LINE = "@mes_hl_mag@Akkha is currently immune to your attacks, but his shadows are still disrupted.</col>";

test("Akkha takes nothing in a shaded quadrant, the attacker told at most every 6 ticks", (t) => {
  const player = fighter(t);
  const { npc, room, shadow } = akkha(t, player);
  hurts(player, npc, "RANGED");
  assert.equal(thralled(player, npc), true);
  room.shadows = [shadow];
  room.shadowsUp = true;
  room.lastHp = npc.getHitpoints();
  player.messages.length = 0;
  swing(player, npc, "RANGED");
  assert.deepEqual(player.messages, [AKKHA_LINE], "told as the attack is made");
  land(npc, 2);
  swing(player, npc, "MAGIC");
  land(npc, 3);
  nothing(player, npc, "RANGED");
  assert.deepEqual(player.messages, [AKKHA_LINE], "5 ticks on: no line");
  nothing(player, npc, "RANGED");
  assert.deepEqual(player.messages, [AKKHA_LINE, AKKHA_LINE], "9 ticks on: told again");
  statusNothing(player, npc);
  assert.equal(thralled(player, npc), false);
  hurts(player, shadow, "RANGED");
  shadow.setHitpoints(0);
  hurts(player, npc, "RANGED");
});

test("Akkha takes nothing from the style he prays against, and no more than he has above a threshold", (t) => {
  const player = fighter(t);
  const { npc, room } = akkha(t, player);
  nothing(player, npc, "MELEE");
  assert.deepEqual(player.messages, []);
  const full = swing(player, npc, "RANGED", 30);
  assert.equal(full.rolled, 30);
  land(npc);
  npc.setHitpoints(815);
  room.lastHp = 815;
  const cut = swing(player, npc, "RANGED", 30);
  assert.equal(cut.rolled, 15, "1751 at 1165: 47 left, paid for 47");
  assert.ok(Math.abs(cut.xp - full.xp / 2) <= 2, `XP for 15 (${cut.xp} against ${full.xp} for 30)`);
  core.World.processCycle++;
  const inFlight = swing(player, npc, "RANGED");
  assert.equal(inFlight.rolled, 10, "with the first still on its way: 3280 at 5822");
  assert.ok(inFlight.xp > 0);
  assert.deepEqual(player.messages, []);
  land(npc);
  assert.equal(npc.getHitpoints(), 800, "held at the threshold");
  assert.deepEqual(swing(player, npc, "RANGED"), { rolled: 0, xp: 0 }, "the shadows are a tick off");
  assert.deepEqual(player.messages, [AKKHA_LINE]);
  room.lastHp = 800;
  hurts(player, npc, "RANGED");
});

test("the hits of one attack on Akkha share what he has above a threshold", (t) => {
  const player = fighter(t);
  const { npc, room } = akkha(t, player);
  npc.setHitpoints(815);
  room.lastHp = 815;
  t.mock.method(core.CombatFactory, "getHitDamage", () => new core.HitDamage(10, core.HitMask.RED));
  const hit = new core.PendingHit(player, npc, method("RANGED"), { hitAmount: 2, delay: 0, rollAccuracy: false });
  assert.deepEqual(hit.getHits().map((part) => part.getDamage()), [10, 5]);
  room.standing = true;
  const last = new core.PendingHit(player, npc, method("MELEE"), { hitAmount: 2, delay: 0, rollAccuracy: false });
  assert.deepEqual(last.getHits().map((part) => part.getDamage()), [10, 10], "his last stand has no threshold");
});

test("a real weapon's whole attack on Akkha is rolled and paid for what he has above a threshold", (t) => {
  const player = fighter(t);
  const { npc, room } = akkha(t, player);
  room.style = null; // he prays against nothing here
  const { ItemIdentifiers: I } = core;
  const arrows = { AMMUNITION_SLOT: I.RUNE_ARROW };
  const weapons = {
    ...rewrittenAttacks(core),
    "dark bow": { weapon: I.DARK_BOW, worn: arrows },
    "dark bow special": { weapon: I.DARK_BOW, worn: arrows, special: true },
    "magic shortbow special": { weapon: I.MAGIC_SHORTBOW, worn: arrows, special: true },
    "dragon knife special": { weapon: I.DRAGON_KNIFE, special: true },
    "dragon claws special": { weapon: I.DRAGON_CLAWS, special: true },
    "webweaver bow special": { weapon: I.WEBWEAVER_BOW, charges: "webweaver-bow:charges", special: true },
  };
  const paid = (left, attack) => {
    npc.getCombat().getHitQueue().clear();
    npc.setHitpoints(800 + left);
    room.lastHp = 800 + left;
    return realAttack(t, core, player, npc, attack);
  };
  const one = paid(150, { ...weapons["dark bow"], roll: 0.5 });
  const perDamage = one.xp / one.lost;
  for (const [name, attack] of Object.entries(weapons)) {
    for (const [left, roll] of [[10, 0.9], [5, 0.1]]) {
      const { final, xp, lost } = paid(left, { ...attack, roll });
      const total = final.reduce((sum, value) => sum + value, 0);
      assert.ok(total > 0 && total <= left, `${name} with ${left} left: ${final}`);
      assert.equal(lost, total, name);
      assert.ok(xp <= total * perDamage + final.length * 2, `${name}: ${xp} XP for ${total}`);
      assert.equal(npc.getHitpoints(), 800 + left - total);
    }
  }
});

test("each player's attack on Akkha has its own room above a threshold; a thrall's hit stops there too", (t) => {
  const [player, other] = [fighter(t), fighter(t)];
  const { npc, room } = akkha(t, player);
  npc.setHitpoints(815);
  room.lastHp = 815;
  assert.equal(swing(player, npc, "RANGED", 30).rolled, 15);
  assert.equal(swing(player, npc, "RANGED", 30).rolled, 0, "the same tick's attack");
  assert.equal(swing(other, npc, "RANGED", 30).rolled, 15);
  land(npc);
  assert.equal(npc.getHitpoints(), 800);
  const thrall = () => {
    npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(3, core.HitMask.RED).setSource(player).setOrigin("thrall")]);
    land(npc);
  };
  thrall();
  assert.equal(npc.getHitpoints(), 800, "just reached");
  npc.setHitpoints(802);
  room.lastHp = 802;
  thrall();
  assert.equal(npc.getHitpoints(), 800);
  room.lastHp = 800;
  thrall();
  assert.equal(npc.getHitpoints(), 797);
});

test("an immune shadow of Akkha says so as it is attacked; his last stand takes only melee; he can be killed", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const { npc, room, shadow } = akkha(t, player);
  shadow.__toaShadow.immune = true;
  swing(player, shadow, "RANGED");
  assert.deepEqual(player.messages, ["@mes_hl_mag@This shadow is currently immune to your attacks.</col>"]);
  land(shadow);
  assert.equal(player.messages.length, 1);
  assert.equal(shadow.getHitpoints(), 70);
  room.standing = true;
  npc.setHitpoints(200);
  nothing(player, npc, "RANGED");
  nothing(player, npc, "MAGIC");
  assert.equal(player.messages.length, 1);
  hurts(player, npc, "MELEE");
  room.standing = false;
  npc.setHitpoints(1000);
  kill(player, npc, () => "RANGED", () => { room.lastHp = npc.getHitpoints(); });
});

function hespori(t, player, quest) {
  const Hespori = require("../plugins/skills/farming/Hespori.Farming");
  const spawned = [];
  t.mock.method(core.PluginManager, "spawnNpc", ({ id }) => {
    const npc = monster(t, id, id === core.NpcIdentifiers.HESPORI || id === core.NpcIdentifiers.HESPORI_2 ? 300 : 10);
    npc.getCombat().attack = () => {};
    spawned.push(npc);
    return npc;
  });
  if (quest) Hespori.challengeHespori({ player, location: { x: 3206, y: 3205, z: 0 }, area: { enter() {} } });
  else {
    const Data = require("../plugins/skills/farming/Data.Farming");
    const Patches = require("../plugins/skills/farming/Patches.Farming");
    const patch = Data.CACHE.patches.find(({ type }) => type === "HESPORI");
    player.getInventory().add(new core.Item(Data.itemId("Spade")), false);
    Object.assign(Patches.stateFor(player, patch), { crop: "HESPORI", status: "grown" });
    t.after(() => player.getArea()?.leave(player, false));
    player.setNeedsPlacement(false);
    Hespori.harvestHespori(player, patch);
    Patches.tick();
    player.setNeedsPlacement(false);
    assert.equal(spawned.length, 5, "awake, with its four flowers");
  }
  t.after(() => Hespori.hesporiLogout({ player }));
  const canAttack = (target) => { const event = { attacker: player, target, allow: null }; Hespori.hesporiCanAttack(event); return event.allow; };
  return { boss: spawned[0], flowers: () => spawned.slice(-4), canAttack };
}

for (const [where, told] of [["Farming Guild", "The Hespori is currently immune to your attacks."], ["quest", "The hespori is currently immune to your attacks."]]) {
  test(`${where}: the Hespori can be attacked while its flowers live: a 0 and the line each time; it can be killed`, (t) => {
    holdDeath(t);
    const player = fighter(t);
    const { boss, flowers, canAttack } = hespori(t, player, where === "quest");
    assert.notEqual(canAttack(boss), false, "the attack is made");
    player.messages.length = 0;
    nothing(player, boss, "MELEE");
    nothing(player, boss, "RANGED");
    assert.deepEqual(player.messages, [told, told]);
    statusNothing(player, boss);
    assert.equal(thralled(player, boss), false);
    const fell = () => { for (const flower of flowers()) flower.setHitpoints(0); };
    fell();
    assert.equal(thralled(player, boss), true);
    hurts(player, boss, "MELEE");
    assert.equal(landsAfter(player, boss, "RANGED", () => { for (const flower of flowers()) flower.setHitpoints(10); }), 10, "on its way as they wake");
    nothing(player, boss, "RANGED");
    kill(player, boss, () => "MELEE", fell);
  });
}

test("the Hespori's flowers wake three times, each set once the last one is dead, with two shots in flight too", (t) => {
  const player = fighter(t);
  const { boss, flowers } = hespori(t, player, false);
  let sets = 1;
  const { spawnNpc } = core.PluginManager;
  t.mock.method(core.PluginManager, "spawnNpc", (spawn) => { sets += 0.25; return spawnNpc(spawn); });
  const fell = (count = 4) => { for (const flower of flowers().slice(0, count)) flower.setHitpoints(0); };
  fell();
  boss.setHitpoints(205);
  swing(player, boss, "RANGED", 20);
  swing(player, boss, "RANGED", 90);
  land(boss);
  assert.deepEqual([boss.getHitpoints(), sets], [95, 2], "both land, one new set");
  fell(2);
  nothing(player, boss, "MELEE");
  assert.equal(sets, 2, "two flowers alive");
  fell();
  hurts(player, boss, "MELEE");
  assert.equal(sets, 3);
  fell();
  hurts(player, boss, "MELEE");
  assert.equal(sets, 3, "no fourth set");
});

test("Verzik's third phase: an attack is refused with the line as she walks or charges; shots on their way land", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const Shared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
  const { VerzikRoom, NPC_BY_MODE } = require("../plugins/minigames/tob/Verzik.TheatreOfBlood");
  const id = Object.values(NPC_BY_MODE)[0].PHASE3;
  const verzik = monster(t, id, 800);
  const later = [];
  const room = Object.assign(Object.create(VerzikRoom.prototype), {
    verzik, phase: 3, transition: false, destroyed: false, ticks: 0, immune: false, raid: { isHard: false, failTask() {}, completeTask() {} },
    animate() {}, fighters: () => [], pickSpots: () => [], strikeSpots() {}, spinWebs() {}, later: (ticks, action) => later.push(action),
  });
  verzik.__tobRoom = room;
  t.mock.method(Shared, "walkStraight", () => {});
  const attack = () => {
    const response = core.CombatFactory.canAttackByPolicy(player, verzik, method("RANGED"));
    return [core.CanAttackResponse[response], core.CombatFactory.takePluginDenialMessage(player)];
  };
  const refused = ["CANT_ATTACK_IN_AREA", "Verzik Vitur is currently immune!"];
  assert.deepEqual(attack(), ["CAN_ATTACK", null]);
  hurts(player, verzik, "RANGED");
  assert.equal(landsAfter(player, verzik, "RANGED", () => room.special_webs()), 10, "in flight as she sets off");
  assert.deepEqual(attack(), refused);
  nothing(player, verzik, "MAGIC");
  statusNothing(player, verzik);
  assert.equal(direct(player, verzik, 3), 0, "a thrall, recoil");
  room.ticks = 1000;
  room.tickWebWalk();
  verzik.setNeedsPlacement(false);
  assert.deepEqual(attack(), ["CAN_ATTACK", null], "as she spins the webs");
  hurts(player, verzik, "RANGED");
  assert.equal(landsAfter(player, verzik, "RANGED", () => room.special_dots()), 10, "in flight as she charges");
  assert.deepEqual(attack(), refused);
  nothing(player, verzik, "RANGED");
  for (const action of later.splice(0)) action();
  assert.deepEqual(attack(), ["CAN_ATTACK", null], "after the blast");
  assert.equal(direct(player, verzik, 3), 3);
  kill(player, verzik, () => "RANGED");
});

for (const [id, name] of [[6611, "Vet'ion"], [11993, "Calvar'ion"]]) {
  test(`${name} takes nothing while his hounds live or as he rises, and can be killed twice over`, (t) => {
    holdDeath(t);
    const player = fighter(t);
    const Common = require("../plugins/bosses/wildernessbosses/Common.WildernessBosses");
    const boss = monster(t, id, 200);
    const tasks = [];
    // Not his return to the first form, five minutes on.
    t.mock.method(Common, "later", (ticks, action) => { if (ticks < 100) tasks.push(action); });
    t.mock.method(Common, "open", () => true);
    t.mock.method(Common, "edgeDistance", () => 3);
    t.after(() => Common.FIGHTS.get(id === 6611 ? "vetion" : "calvarion").reset(boss));
    const run = () => { for (const action of tasks.splice(0)) action(); };
    const hounds = () => core.World.getAddNPCQueue().filter((npc) => npc.__wildernessBoss === boss);
    const slay = () => { for (const hound of hounds()) hound.setHitpoints(0); };
    for (const form of [1, 2]) {
      hurts(player, boss, "RANGED");
      boss.setHitpoints(105);
      hurts(player, boss, "RANGED");
      assert.equal(landsAfter(player, boss, "RANGED", run), 0, "in flight as the hounds come");
      assert.equal(hounds().length, 2);
      for (const style of STYLES) nothing(player, boss, style);
      weaponsDoNothing(t, player, boss, "scythe of vitur", "Sanguinesti staff leech");
      statusNothing(player, boss);
      assert.equal(thralled(player, boss), false);
      swing(player, boss, "RANGED");
      slay();
      const hitpoints = boss.getHitpoints();
      land(boss);
      assert.equal(boss.getHitpoints(), hitpoints, "rolled before the last hound fell");
      assert.equal(thralled(player, boss), true);
      kill(player, boss, () => "RANGED");
      if (form === 2) break;
      boss.setHitpoints(1);
      h.PM.emitNpcBeforeDeath({ npc: boss, preventDeath: false });
      nothing(player, boss, "RANGED");
      run();
      assert.notEqual(boss.getId(), id, "his second form");
      core.World.getAddNPCQueue().splice(0);
    }
  });
}

test("the Judge of Yama takes only the style it doesn't pray against", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const npc = monster(t, Common.data.judge.npc, 400);
  const fight = { judge: { npc, prayers: "meleeRanged" } };
  npc.__yamaJudge = fight;
  nothing(player, npc, "MELEE");
  nothing(player, npc, "RANGED");
  hurts(player, npc, "MAGIC");
  assert.equal(fight.judge.prayers, "rangedMagic");
  nothing(player, npc, "MAGIC");
  nothing(player, npc, "RANGED");
  weaponsDoNothing(t, player, npc, "volatile nightmare staff special", "Ahrim's set with the amulet of the damned");
  hurts(player, npc, "MELEE");
  assert.equal(fight.judge.prayers, "meleeRanged");
  kill(player, npc, () => (fight.judge.prayers === "meleeRanged" ? "MAGIC" : "MELEE"));
});

test("the Judge of Yama turns its prayer as an attack is made: that attack lands in full, the next meets the new prayer", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const npc = monster(t, Common.data.judge.npc, 400);
  const fight = { judge: { npc, prayers: "meleeRanged" } };
  npc.__yamaJudge = fight;
  const icons = [];
  t.mock.method(npc, "setHeadIcon", (icon) => { icons.push(icon); });
  const cast = () => {
    attackStarts(player, npc, "MAGIC");
    const hit = new core.PendingHit(player, npc, method("MAGIC"), { damage: 10, delay: 3, rollAccuracy: false });
    const xp = experience(player);
    core.CombatFactory.addPendingHit(hit);
    return { rolled: hit.getTotalDamage(), paid: experience(player) > xp };
  };
  assert.deepEqual(cast(), { rolled: 10, paid: true });
  assert.deepEqual(icons, [Common.data.judge.icons.rangedMagic], "on the attack's tick");
  assert.deepEqual(cast(), { rolled: 10, paid: true }, "another hit of the same attack");
  land(npc, 1);
  assert.equal(npc.getHitpoints(), 400, "still on their way");
  assert.deepEqual(cast(), { rolled: 0, paid: false }, "the next attack");
  land(npc, 6);
  assert.equal(npc.getHitpoints(), 380, "both land in full");
  statusNothing(player, npc, "RANGED");
  assert.equal(fight.judge.prayers, "rangedMagic");
  hurts(player, npc, "MELEE");
  assert.deepEqual(icons, [Common.data.judge.icons.rangedMagic, Common.data.judge.icons.meleeRanged]);
});

test("Frostweaver's spear hit with a cast doesn't turn the Judge of Yama's prayer", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const { ItemIdentifiers: I, Equipment: E, CombatSpells } = core;
  const npc = monster(t, Common.data.judge.npc, 400);
  const fight = { judge: { npc, prayers: "meleeRanged" } };
  npc.__yamaJudge = fight;
  for (const [slot, id] of [["WEAPON_SLOT", I.BLUE_MOON_SPEAR], ["HEAD_SLOT", I.BLUE_MOON_HELM], ["BODY_SLOT", I.BLUE_MOON_CHESTPLATE], ["LEG_SLOT", I.BLUE_MOON_TASSETS]]) {
    player.getEquipment().setItem(E[slot], new core.Item(id));
  }
  player.setAttribute("frostweaver:enabled", true);
  t.mock.method(player.getCombat(), "getTarget", () => npc);
  t.mock.method(Math, "random", () => 0);
  const icons = [];
  t.mock.method(npc, "setHeadIcon", (icon) => { icons.push(icon); });
  const queued = [];
  const add = core.CombatFactory.addPendingHit;
  t.mock.method(core.CombatFactory, "addPendingHit", (hit) => { queued.push(hit); add.call(core.CombatFactory, hit); });
  const castWithSpear = () => {
    queued.length = 0;
    h.PM.emitCustomEvent("magic:cast-committed", { player, spell: CombatSpells.ICE_BARRAGE, context: { data: new Map() }, runesSaved: false });
    swing(player, npc, "MAGIC");
    assert.deepEqual(queued.map((hit) => hit.getCombatType()), [core.CombatType.MELEE, core.CombatType.MAGIC]);
    return queued.map((hit) => hit.getTotalDamage() > 0);
  };
  assert.deepEqual(castWithSpear(), [false, true]);
  assert.equal(fight.judge.prayers, "rangedMagic");
  land(npc, 1);
  assert.deepEqual(castWithSpear(), [true, false], "the next cast is prayed against");
  assert.equal(fight.judge.prayers, "rangedMagic");
  assert.deepEqual(icons, [Common.data.judge.icons.rangedMagic]);
});

/** A Grid Master's (or a league's) character with the sixth combat mastery passive, 60% prayer penetration. */
function penetrator(t) {
  const player = fighter(t);
  const { MASTERIES_ATTRIBUTE } = require("../plugins/modes/leaguemasteries/Common.LeagueCombatMasteries");
  player.setAttribute(MASTERIES_ATTRIBUTE, { melee: 0, ranged: 6, magic: 0 });
  gridMasters.add(player);
  return player;
}

test("prayer penetration lets 60% of a prayed hit through at the Judge of Yama and at the final Warden's skulls", (t) => {
  holdDeath(t);
  const player = penetrator(t);
  const main = fighter(t);
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const judge = monster(t, Common.data.judge.npc, 400);
  const fight = { judge: { npc: judge, prayers: "meleeRanged" } };
  judge.__yamaJudge = fight;
  assert.equal(swing(player, judge, "MAGIC", 152).rolled, 152);
  core.World.processCycle++;
  const second = swing(player, judge, "MAGIC", 114);
  assert.equal(second.rolled, 68, "3389 at 132");
  assert.ok(second.xp > 0);
  land(judge);
  assert.equal(judge.getHitpoints(), 180, "both land as paid");
  statusNothing(player, judge, "RANGED");
  nothing(main, judge, "RANGED");
  const { WardensFinalRoom } = require("../plugins/minigames/toa/Wardens.TombsOfAmascut")._test;
  const warden = monster(t, core.NpcIdentifiers.TUMEKENS_WARDEN_7, 880);
  const room = Object.assign(Object.create(WardensFinalRoom.prototype), { warden, destroyed: false, skullAttack: true, raid: { failTask() {} } });
  warden.__toaRoom = room;
  for (const style of STYLES) {
    const hitpoints = warden.getHitpoints();
    assert.equal(swing(player, warden, style, 50).rolled, 30, style);
    land(warden);
    assert.equal(warden.getHitpoints(), hitpoints - 30);
    nothing(main, warden, style);
  }
  statusNothing(player, warden);
});

test("the prayer penetration pacts let their share of a prayed hit through at the Judge of Yama and at the final Warden's skulls", (t) => {
  holdDeath(t);
  const Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
  const nodes = Pacts.nodes.filter((node) => node.varbit === "talent_prayer_pen_all");
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const { WardensFinalRoom } = require("../plugins/minigames/toa/Wardens.TombsOfAmascut")._test;
  for (const held of [0, 1, 2, nodes.length]) {
    const percent = Math.min(100, nodes.slice(0, held).reduce((sum, node) => sum + node.value, 0));
    const player = fighter(t);
    pactHolders.add(player);
    Pacts.save(player, nodes.slice(0, held).map((node) => node.index));
    const judge = monster(t, Common.data.judge.npc, 400);
    judge.__yamaJudge = { judge: { npc: judge, prayers: "meleeRanged" } };
    const warden = monster(t, core.NpcIdentifiers.TUMEKENS_WARDEN_7, 880);
    warden.__toaRoom = Object.assign(Object.create(WardensFinalRoom.prototype), { warden, destroyed: false, skullAttack: true, raid: { failTask() {} } });
    for (const [npc, styles] of [[judge, ["MELEE", "RANGED"]], [warden, STYLES]]) {
      for (const style of styles) {
        if (!held) { nothing(player, npc, style); continue; }
        const hitpoints = npc.getHitpoints();
        const { rolled, xp } = swing(player, npc, style, 40);
        assert.equal(rolled, Math.floor((40 * percent) / 100), `${percent}%, ${style}`);
        assert.ok(xp > 0);
        land(npc);
        assert.equal(npc.getHitpoints(), hitpoints - rolled);
      }
      statusNothing(player, npc);
    }
    assert.equal(swing(player, judge, "MAGIC", 40).rolled, 40, "a style it does not pray against lands in full");
  }
});

function prayedTargets(t, style) {
  const Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
  const Demons = require("../plugins/bosses/tormenteddemons/Shared.TormentedDemons");
  const { EchoFight } = require("../plugins/bosses/thermonuclear/EchoFight.ThermonuclearSmokeDevil");
  const player = fighter(t);
  pactHolders.add(player);
  Pacts.save(player, [Pacts.nodes.find((each) => each.varbit === "talent_prayer_pen_all").index]);
  const demon = monster(t, Demons.DEMON_IDS[0]);
  Demons.setPrayer(demon, style);
  const devil = monster(t, core.NpcIdentifiers.THERMONUCLEAR_SMOKE_DEVIL);
  devil.__thermonuclearEchoSession = { fight: Object.assign(Object.create(EchoFight.prototype), { core, boss: devil, protecting: style, stopped: false }) };
  return { player, demon, devil };
}

function otherPrayingBosses(t) {
  const { HunllefFight } = require("../plugins/minigames/gauntlet/Hunllef.Gauntlet");
  const { EchoHunllefFight } = require("../plugins/minigames/gauntlet/EchoHunllef.Gauntlet");
  const { NpcIdentifiers: N } = core;
  const hunllef = (Fight, extra) => {
    const npc = monster(t, N.CRYSTALLINE_HUNLLEF, 1000);
    npc.__gauntletHunllef = Object.assign(Object.create(Fight.prototype), {
      npc, protecting: "melee", wrongStyleHits: 0, offPrayerHits: 0, thresholds: 0, pendingReprayers: 0, run: {}, ...extra,
    });
    return npc;
  };
  const figure = monster(t, N.GOBLIN, 450);
  Object.assign(figure, { __dt2FinalFigure: true, __dt2FinalFigurePrayer: 0 });
  return { hunllef: hunllef(HunllefFight, {}), echo: hunllef(EchoHunllefFight, { triple: true }), figure };
}

test("prayer penetration lets its share of every prayed hit through, and pays for that share, at the bosses with a prayer of their own", (t) => {
  holdDeath(t);
  const { player: pacts, demon, devil } = prayedTargets(t, "melee");
  const { hunllef, echo, figure } = otherPrayingBosses(t);
  const main = fighter(t);
  const { NpcIdentifiers: N } = core;
  const gorilla = monster(t, N.DEMONIC_GORILLA, 380);
  // What a 40 is worth with the pacts' 25%, the masteries' 60% and neither, and the part of it the boss then takes.
  const targets = {
    gorilla: [gorilla, [10, 24, 0], 1],
    demon: [demon, [10, 24, 0], 0.8], // Its fire shield takes 20% off.
    akkha: [akkha(t, pacts).npc, [10, 24, 0], 1],
    hunllef: [hunllef, [10, 24, 0], 1],
    echo: [echo, [10, 24, 0], 1],
    figure: [figure, [10, 24, 0], 1],
    devil: [devil, [17, 28, 10], 1], // Its prayer leaves a quarter of the rest.
  };
  const open = monster(t, N.GOBLIN, 1000);
  const lost = (player, npc) => {
    const before = npc.getHitpoints();
    const { xp } = swing(player, npc, "MELEE", 40);
    land(npc);
    return { lost: before - npc.getHitpoints(), xp };
  };
  gridMasters.delete(pacts);
  const master = penetrator(t);
  const paid = (player, damage) => swing(player, open, "MELEE", damage).xp;
  // A fraction left over from the hit before can make either one more.
  const samePay = (a, b) => Math.abs(a - b) <= 1;
  for (const [name, [npc, [byPacts, byMasteries, bare], kept]] of Object.entries(targets)) {
    for (let i = 0; i < 4; i++) {
      const hit = lost(pacts, npc);
      assert.equal(hit.lost, Math.floor(byPacts * kept), `${name}: 25% of every hit, none in full`);
      assert.ok(samePay(hit.xp, paid(pacts, byPacts)), `${name}: paid for the share (${hit.xp})`);
    }
    const mastered = lost(master, npc);
    assert.equal(mastered.lost, Math.floor(byMasteries * kept), `${name}: the masteries' 60%`);
    assert.ok(samePay(mastered.xp, paid(master, byMasteries)), `${name}: paid for the 60% (${mastered.xp})`);
    const plain = lost(main, npc);
    assert.equal(plain.lost, bare, name + ": no share without it");
    assert.ok(samePay(plain.xp, paid(main, bare)), name + ": XP without penetration was " + plain.xp);
    npc.setHitpoints(1);
    if (name !== "akkha") assert.equal(lost(pacts, npc).lost, 1, `${name}: the last hitpoint can be taken`);
  }
  assert.equal(gorilla.getId(), N.DEMONIC_GORILLA, "what goes through its prayer does not change it");
});

test("a prayer-piercing hit pays only for what the boss lets through", (t) => {
  const { player, demon, devil } = prayedTargets(t, "melee");
  const { hunllef, echo, figure } = otherPrayingBosses(t);
  const open = monster(t, core.NpcIdentifiers.GOBLIN);
  // The demon and Echo smoke devil still protect against a bypassing hit. The others let it through.
  for (const [npc, share, damage] of [[demon, 10, 8], [devil, 17, 17], [hunllef, 40, 40], [echo, 40, 40], [figure, 40, 40]]) {
    const before = npc.getHitpoints();
    const hit = swing(player, npc, "MELEE", 40, { bypassProtectionPrayer: true });
    land(npc);
    assert.equal(before - npc.getHitpoints(), damage);
    assert.ok(Math.abs(hit.xp - swing(player, open, "MELEE", share).xp) <= 1, "XP for " + share + ", got " + hit.xp);
  }
});

test("Desert Treasure II's final figure judges a special attack by the style of its damage", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const { figure } = otherPrayingBosses(t);
  const { CombatSpells, ItemIdentifiers: I } = core;
  const against = (prayer, attack) => {
    Object.assign(figure, { __dt2FinalFigurePrayer: prayer, __dt2FinalFigureHits: 0 });
    figure.setHitpoints(450);
    const { final, xp, lost } = realAttack(t, core, player, figure, attack);
    return { dealt: final.reduce((sum, damage) => sum + damage, 0), xp, lost };
  };
  const nothingDone = { dealt: 0, xp: 0, lost: 0 };
  for (const [name, attack] of Object.entries({
    "Fire Surge": { weapon: I.STAFF_OF_FIRE, spell: CombatSpells.FIRE_SURGE.getSpell() },
    "volatile nightmare staff": { weapon: I.VOLATILE_NIGHTMARE_STAFF, special: true },
    voidwaker: { weapon: I.VOIDWAKER, special: true },
  })) {
    assert.deepEqual(against(3, attack), nothingDone, `${name}, Magic prayer`);
    for (const prayer of [0, 4]) {
      const { dealt, xp, lost } = against(prayer, attack);
      assert.ok(dealt > 0 && lost === dealt && xp > 0, `${name}, prayer ${prayer}: ${dealt} made, ${lost} lost`);
    }
  }
  // The Saradomin sword's blade is melee and its lightning magic.
  const sword = { weapon: I.SARADOMIN_SWORD, special: true };
  const blade = against(3, sword);
  assert.ok(blade.dealt > 0 && blade.lost === blade.dealt, "the blade alone");
  const lightning = against(0, sword);
  assert.ok(lightning.dealt === 0 && lightning.lost > 0, "the lightning alone");
});
test("Karil's second hit is half the original roll before each hit meets the prayer", (t) => {
  const { player, demon, devil } = prayedTargets(t, "ranged");
  const { ItemIdentifiers: I, Equipment: E } = core;
  for (const [slot, id] of [[E.HEAD_SLOT, I.KARILS_COIF], [E.BODY_SLOT, I.KARILS_LEATHERTOP], [E.LEG_SLOT, I.KARILS_LEATHERSKIRT],
    [E.WEAPON_SLOT, I.KARILS_CROSSBOW], [E.AMULET_SLOT, I.AMULET_OF_THE_DAMNED]]) {
    player.getEquipment().setItem(slot, new core.Item(id));
  }
  // Force the amulet's proc. The demon takes 80% of 10 and 5. The Echo takes 17 and 8.
  for (const [npc, first, both] of [[demon, 10, 12], [devil, 17, 25]]) {
    const before = npc.getHitpoints();
    const random = t.mock.method(Math, "random", () => 0);
    try {
      assert.equal(swing(player, npc, "RANGED", 40).rolled, first);
    } finally {
      random.mock.restore();
    }
    land(npc);
    assert.equal(before - npc.getHitpoints(), both);
  }
});

test("a shot in flight as the boss turns its prayer is cut to the share as it lands", (t) => {
  holdDeath(t);
  const Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
  const { HunllefFight } = require("../plugins/minigames/gauntlet/Hunllef.Gauntlet");
  const player = fighter(t);
  pactHolders.add(player);
  Pacts.save(player, [Pacts.nodes.find((each) => each.varbit === "talent_prayer_pen_all").index]);
  const npc = monster(t, core.NpcIdentifiers.CRYSTALLINE_HUNLLEF, 1000);
  const fight = Object.assign(Object.create(HunllefFight.prototype), { npc, protecting: "magic", wrongStyleHits: 0, offPrayerHits: 0, run: {} });
  npc.__gauntletHunllef = fight;
  assert.equal(swing(player, npc, "MELEE", 40).rolled, 40, "in full as it is made");
  fight.protecting = "melee";
  land(npc);
  assert.equal(npc.getHitpoints(), 990);
});

test("Amoxliatl's unstable ice breaks to melee alone", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const Common = require("../plugins/bosses/amoxliatl/Common.Amoxliatl");
  const block = monster(t, Common.data.npcs.iceBlock, 10);
  block.__amoxliatlIce = { blocks: new Set() };
  nothing(player, block, "RANGED");
  nothing(player, block, "MAGIC");
  weaponsDoNothing(t, player, block, "volatile nightmare staff special");
  assert.equal(thralled(player, block), false);
  kill(player, block, () => "MELEE");
});

test("an energy siphon takes only melee and burns; the final Warden nothing new while the skulls are out", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const { NpcIdentifiers: N } = core;
  const { WardensFinalRoom } = require("../plugins/minigames/toa/Wardens.TombsOfAmascut")._test;
  for (const id of [N.ELIDINIS_WARDEN_7, N.TUMEKENS_WARDEN_7, N.ELIDINIS_WARDEN_8, N.TUMEKENS_WARDEN_8]) {
    const warden = monster(t, id, 880);
    const room = Object.assign(Object.create(WardensFinalRoom.prototype), { warden, destroyed: false, skullAttack: false, raid: { failTask() {} } });
    warden.__toaRoom = room;
    hurts(player, warden, "MELEE");
    assert.equal(thralled(player, warden), true);
    assert.equal(landsAfter(player, warden, "RANGED", () => { room.skullAttack = true; }), 10, "in flight as they go out");
    assert.equal(thralled(player, warden), false);
    statusNothing(player, warden);
    for (const style of STYLES) nothing(player, warden, style);
    weaponsDoNothing(t, player, warden, "scythe of vitur");
    const siphon = monster(t, N.COL_00FFFF_ENERGY_SIPHON_COL, 2);
    siphon.__toaRoom = room;
    siphon.__toaSiphon = { spent: false };
    nothing(player, siphon, "RANGED");
    nothing(player, siphon, "MAGIC");
    assert.equal(thralled(player, siphon), false);
    statusNothing(player, siphon, "MAGIC");
    assert.equal(burned(t, player, siphon), 1, "a burn, the Eclipse atlatl's");
    siphon.setHitpoints(2);
    siphon.__toaSiphon.spent = true;
    assert.equal(burned(t, player, siphon), 0, "spent");
    swing(player, siphon, "MELEE");
    land(siphon);
    assert.equal(siphon.getHitpoints(), 1);
    room.skullAttack = false;
    kill(player, warden, () => "MELEE");
  }
});

test("a hit rolled at Nex in her siphon pays nothing and heals her", (t) => {
  holdDeath(t);
  const player = fighter(t);
  const { Fight } = require("../plugins/bosses/nex/Fight.Nex");
  const { canAttackIn } = require("../plugins/bosses/nex/Chamber.Nex");
  const nex = monster(t, 11278, 3400);
  nex.setHitpoints(1500);
  const sounds = [];
  /** The sounds since the last call: as the hit landed, and a tick later. */
  const heard = () => {
    const landed = sounds.splice(0).length;
    for (const { tick, action } of fight.events.splice(0)) if (tick === fight.tick + 1) action();
    return [landed, sounds.splice(0).length];
  };
  const fight = Object.assign(Object.create(Fight.prototype), {
    boss: nex, stage: "fighting", tick: 10, immuneUntil: 0, siphonUntil: 0, phaseIndex: 2, contribution: new Map(), reavers: [],
    vulnerable: new Set(), mages: new Map(), record: { siphonHealed: false }, hudShown: new Set(), events: [], areaSound(sound) { sounds.push(sound); },
  });
  nex.__nexFight = fight;
  hurts(player, nex, "RANGED");
  assert.deepEqual(heard(), [1, 0]);
  assert.equal(landsAfter(player, nex, "RANGED", () => { fight.siphonUntil = 18; }), -10, "in flight as she kneels");
  assert.deepEqual(heard(), [0, 1], "a heal is heard a tick later");
  assert.notEqual(canAttackIn(player, nex), false, "she can be attacked");
  for (const style of STYLES) {
    const hitpoints = nex.getHitpoints();
    assert.deepEqual(swing(player, nex, style), { rolled: 0, xp: 0 });
    const splats = t.mock.method(nex, "addTickHit");
    land(nex);
    assert.deepEqual(splats.mock.calls.map(({ arguments: [splat] }) => [splat.getDamage(), splat.getSplatType(true)]), [[10, 6]], "the heal alone");
    splats.mock.restore();
    assert.equal(nex.getHitpoints(), hitpoints + 10, `${style} heals her by what it would have done`);
    assert.deepEqual(heard(), [0, 1]);
  }
  assert.equal(fight.record.siphonHealed, true);
  fight.tick = 18;
  hurts(player, nex, "RANGED");
  kill(player, nex, () => "RANGED", () => { if (fight.room() === 0) fight.phaseIndex++; });
});
