// Run after `yarn build`: node --test tests/league-specialist-refund.test.cjs
//
// Specialist (Raging Echoes tier 8): "For each failed accuracy roll with a special attack, gain 10% Special Attack
// Energy" (Wiki). A spell that splashes or an echo that misses while a special is only armed is no special attack.
// Real clicks, every plugin loaded, each tick in the server's order: tasks, the target, then the player.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");

const FIELD = [3253, 3270];
const COW = 2790;
const LESSER_DEMON = 2005;
const RAGING_ECHOES = 5;
const SPECIALIST = { 7: 1 };

let core;
let cycle = 1000;
let next = 1;
let realProcessCycle;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...FIELD);
  PM.emitServerStartup({});
  realProcessCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
});
after(() => {
  if (realProcessCycle) core.World.getProcessCycle = realProcessCycle;
  PM.emitServerShutdown({});
});

/** A Raging Echoes character with Specialist, wielding `weapon`, its special bar at 60%. */
function specialist(t, weapon) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("specqa" + next++);
  p.setProfile("league");
  p.setLocation(new core.Location(...FIELD, 0));
  p.setNeedsPlacement(false);
  assert.ok(core.World.getPlayers().add(p), "the player is in the world");
  p.setRegistered(true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  p.setAttribute("league:tutorial-stage", 14);
  p.setAttribute("league:type", RAGING_ECHOES);
  p.setAttribute("league:areas", Array.from({ length: 30 }, (_, index) => index));
  p.setAttribute("league:relics", SPECIALIST);
  p.moveTo(new core.Location(...FIELD, 0));
  p.setNeedsPlacement(false);
  p.getPacketSender().sendInterfaceRemoval();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.HITPOINTS]) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevel(skill, 99, true);
  }
  p.getInventory().resetItems();
  const { ItemIdentifiers: I } = core;
  for (const rune of [I.DEATH_RUNE, I.BLOOD_RUNE, I.WATER_RUNE, I.FIRE_RUNE, I.SOUL_RUNE, I.CHAOS_RUNE]) p.getInventory().adds(rune, 100);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  core.WeaponInterfaceManager.assign(p);
  core.CombatSpecial.assign(p);
  core.BonusManager.update(p);
  p.setSpecialPercentage(60);
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  return { p, c };
}

function monster(t, id = COW) {
  const npc = new core.NPC(id, new core.Location(FIELD[0] + 1, FIELD[1], 0));
  core.World.getNpcs().add(npc);
  npc.setHitpoints(1000);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** One server tick with the clicks in the player's own turn. */
async function tick(f, target, ...clicks) {
  core.TaskManager.process();
  for (const mobile of [f.p, target]) mobile.setNeedsPlacement(false); // the client update does this
  cycle++;
  target.process();
  for (const click of clicks) {
    await f.c.dispatch([click]);
    f.c.processTurnPackets();
  }
  f.p.process();
}

const attack = (npc) => ({ type: "npc_option", index: npc.getIndex(), clickType: 2 });
const specialBar = () => ({ type: "widget_action", widgetId: (593 << 16) | 57, groupId: 593, childId: 57, buttonNum: 1 });
const castIceBarrage = (npc) => {
  const spell = core.CacheDefinitions.getSpellByName("Ice Barrage");
  return { type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId };
};

/** Every accuracy roll misses, but for the first `landing`. The hits the player makes are kept. */
function misses(t, f, landing = 0) {
  let left = landing;
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => left-- > 0);
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracyCount", (_a, _b, _c, count) => (left-- > 0 ? count : 0));
  const made = [];
  const add = core.CombatFactory.addPendingHit;
  t.mock.method(core.CombatFactory, "addPendingHit", function (hit) {
    if (hit.getAttacker() === f.p) made.push(hit);
    return add.call(this, hit);
  });
  return made;
}

const until = async (f, target, made, count = 1) => { for (let i = 0; i < 10 && made.length < count; i++) await tick(f, target); };

test("a special that misses gives 10% back for each failed roll", async (t) => {
  const f = specialist(t, core.ItemIdentifiers.DRAGON_DAGGER);
  const npc = monster(t);
  const made = misses(t, f);
  await tick(f, npc, specialBar(), attack(npc));
  await until(f, npc, made);
  assert.equal(made[0].isSpecialAttack(), true);
  assert.equal(f.p.getSpecialPercentage(), 60 - 20 + 20, "20% spent, both stabs missed");
});

test("so does a special cast as a spell (the purging staff's)", async (t) => {
  const f = specialist(t, core.ItemIdentifiers.PURGING_STAFF);
  f.p.setSpellbook(core.MagicSpellbook.ARCEUUS);
  const npc = monster(t, LESSER_DEMON);
  const made = misses(t, f);
  await tick(f, npc, specialBar(), attack(npc));
  await until(f, npc, made);
  assert.equal(core.CombatType[made[0].getCombatType()], "MAGIC");
  assert.equal(f.p.getSpecialPercentage(), 60 - 20 + 10);
});

test("a spell that splashes while a special is armed gives nothing back", async (t) => {
  const f = specialist(t, core.ItemIdentifiers.DRAGON_DAGGER);
  f.p.setSpellbook(core.MagicSpellbook.ANCIENT);
  const npc = monster(t);
  const made = misses(t, f);
  await tick(f, npc, specialBar(), castIceBarrage(npc));
  await until(f, npc, made);
  assert.equal(core.CombatType[made[0].getCombatType()], "MAGIC");
  assert.equal(made[0].getFailedAccuracyChecks(), 1, "it splashed");
  assert.equal(f.p.getSpecialPercentage(), 60, "no special attack was made");
});

test("a melee echo that misses while the next special is armed gives nothing back", async (t) => {
  const f = specialist(t, core.ItemIdentifiers.ABYSSAL_WHIP);
  f.p.setAttribute("league:masteries", { melee: 2, ranged: 0, magic: 0 });
  const npc = monster(t);
  const made = misses(t, f, 1);
  await tick(f, npc, attack(npc));
  await until(f, npc, made);
  assert.equal(made.length, 1, "the swing");
  assert.equal(made[0].isAccurate(), true);
  t.mock.method(Math, "random", () => 0); // the echo's chance
  await f.c.dispatch([specialBar()]);
  f.c.processTurnPackets();
  assert.equal(f.p.isSpecialActivated(), true, "armed before the swing lands");
  await tick(f, npc);
  assert.equal(made.length, 2, "the echo");
  assert.equal(made[1].getFailedAccuracyChecks(), 1, "it missed");
  assert.equal(f.p.getSpecialPercentage(), 60);
});

test("Archer's Embrace's extra projectile, made with the special shot's own method, is no special attack", (t) => {
  const f = specialist(t, core.ItemIdentifiers.DARK_BOW);
  f.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.RUNE_ARROW, 100));
  const npc = monster(t);
  misses(t, f);
  f.p.setSpecialActivated(true);
  const [shot] = core.CombatFactory.getMethod(f.p).hits(f.p, npc);
  assert.equal(shot.isSpecialAttack(), true);
  const extra = new core.PendingHit(f.p, npc, shot.getCombatMethod(), { delay: 0, ordinary: true, derivedFrom: shot });
  core.CombatFactory.addPendingHit(extra);
  assert.equal(extra.getFailedAccuracyChecks(), 1);
  assert.equal(f.p.getSpecialPercentage(), 60);
});
