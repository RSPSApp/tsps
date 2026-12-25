// Run after `yarn build`: node --test tests/attack-click-drops-a-waiting-spell.test.cjs
//
// A spell clicked on a target waits for the attack cooldown. What the player does next takes its place. Two recordings,
// both rev 227 and Leagues V, with 5 ticks between casts:
//   rsprox 552: cast at tick 3743, the next clicked at 3747, Attack on another monster at 3748; ranged experience at 3749.
//   rsprox 553: cast at tick 12606, the next clicked at 12610, Attack on another monster at 12611; ranged experience there.
// Neither pays any Magic experience for the second cast.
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
const Imps = require("../plugins/npcs/Imps.plugin");

const FIELD = [3253, 3270];
const WILDERNESS = [3105, 3750];
const COW = 2790;
const IMP = 5007;
const INVENTORY = 149;
const ATTACK_NPC = 2;
const ATTACK_PLAYER = 1;

let core;
let cycle = 1000;
let next = 1;
let realProcessCycle;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const at of [FIELD, WILDERNESS]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
  realProcessCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
});
after(() => {
  if (realProcessCycle) core.World.getProcessCycle = realProcessCycle;
  PM.emitServerShutdown({});
});

function actor(t, [x, y]) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("spellqa" + next++);
  p.setLocation(new core.Location(x, y, 0));
  p.setNeedsPlacement(false);
  assert.ok(core.World.getPlayers().add(p), "the player is in the world");
  p.setRegistered(true);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.HITPOINTS]) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevel(skill, 99, true);
  }
  p.setSpellbook(core.MagicSpellbook.ANCIENT);
  const c = new ClientConnection(channel);
  c.player = p;
  const { ItemIdentifiers: I } = core;
  for (const [item, amount] of [[I.ABYSSAL_WHIP, 1], [I.DEATH_RUNE, 100], [I.BLOOD_RUNE, 100], [I.WATER_RUNE, 100]]) p.getInventory().adds(item, amount);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.MAGIC_SHORTBOW, 1));
  p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.RUNE_ARROW, 500));
  core.WeaponInterfaceManager.assign(p);
  core.BonusManager.update(p);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  return { p, c };
}

function monster(t, id = COW, dx = 1, dy = 0) {
  const npc = new core.NPC(id, new core.Location(FIELD[0] + dx, FIELD[1] + dy, 0));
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
    await f.c.dispatch([click(f)]);
    f.c.processTurnPackets();
  }
  f.p.process();
}

const attackNpc = (npc) => () => ({ type: "npc_option", index: npc.getIndex(), clickType: ATTACK_NPC });
const attackPlayer = (other) => () => ({ type: "player_option", index: other.getIndex(), option: ATTACK_PLAYER });
const iceBarrage = () => core.CacheDefinitions.getSpellByName("Ice Barrage");
const castOnNpc = (npc) => () => ({ type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: iceBarrage().widgetId, spellChild: -1, spellItemId: iceBarrage().itemId });
const castOnPlayer = (other) => () => ({ type: "spell_on_player", targetIndex: other.getIndex(), spellWidget: iceBarrage().widgetId, spellChild: -1, spellItemId: iceBarrage().itemId });
const wield = (item) => ({ p }) => ({
  type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: 3,
  slot: p.getInventory().getItems().findIndex((held) => held?.getId() === item), itemId: item,
});

const xp = ({ p }, skill) => p.getSkillManager().getExperience(core.Skill[skill]);
const runes = ({ p }) => p.getInventory().getAmount(core.ItemIdentifiers.BLOOD_RUNE);
/** The styles the player attacks in from here on. */
function attacks(t, f) {
  const made = [];
  const { emitCustomEvent } = PM;
  t.after(() => { PM.emitCustomEvent = emitCustomEvent; });
  PM.emitCustomEvent = function (name, event, ...rest) {
    if (name === "combat:attack-started" && event.attacker === f.p) made.push(core.CombatType[event.method.type()]);
    return emitCustomEvent.call(this, name, event, ...rest);
  };
  return made;
}

/** Shoots once, so the next attack has to wait. */
async function shoot(f, target, click) {
  await tick(f, target, click);
  for (let i = 0; i < 8 && f.p.getCombat().getAttackDelay() <= 0; i++) await tick(f, target);
  assert.ok(f.p.getCombat().getAttackDelay() >= 2, "an attack was made");
}

const until = async (f, target, made, most = 10) => { for (let i = 0; i < most && made.length === 0; i++) await tick(f, target); };

test("Attack clicked on a monster while a spell waits for the cooldown: the weapon attacks and the runes stay", async (t) => {
  const f = actor(t, FIELD);
  const npc = monster(t);
  await shoot(f, npc, attackNpc(npc));
  const made = attacks(t, f);
  const before = [xp(f, "MAGIC"), runes(f)];
  await tick(f, npc, castOnNpc(npc));
  assert.equal(made.length, 0, "the spell waits");
  await tick(f, npc, attackNpc(npc));
  await until(f, npc, made);
  assert.equal(made[0], "RANGED");
  assert.deepEqual([xp(f, "MAGIC"), runes(f)], before);
});

test("so it does with another weapon put on in between", async (t) => {
  const f = actor(t, FIELD);
  const npc = monster(t);
  await shoot(f, npc, attackNpc(npc));
  const made = attacks(t, f);
  const before = [xp(f, "MAGIC"), runes(f)];
  await tick(f, npc, castOnNpc(npc));
  await tick(f, npc, wield(core.ItemIdentifiers.ABYSSAL_WHIP), attackNpc(npc));
  await until(f, npc, made);
  assert.equal(made[0], "MELEE");
  assert.deepEqual([xp(f, "MAGIC"), runes(f)], before);
});

test("on another monster too, as recorded", async (t) => {
  const f = actor(t, FIELD);
  const [npc, other] = [monster(t), monster(t, COW, -1)];
  npc.setNeedsPlacement(false);
  // Only the second gets turns: hit back by the first, a player in a single-way area may not attack another.
  await shoot(f, other, attackNpc(npc));
  const made = attacks(t, f);
  const before = [xp(f, "MAGIC"), runes(f)];
  await tick(f, other, castOnNpc(npc));
  await tick(f, other, attackNpc(other));
  await until(f, other, made);
  assert.equal(made[0], "RANGED");
  assert.equal(f.p.getCombat().getTarget() === other, true);
  assert.deepEqual([xp(f, "MAGIC"), runes(f)], before);
});

test("and on a player", async (t) => {
  const f = actor(t, WILDERNESS);
  const other = actor(t, [WILDERNESS[0] + 1, WILDERNESS[1]]).p;
  await tick(f, other); // both are in the Wilderness from their first turn on
  await shoot(f, other, attackPlayer(other));
  const made = attacks(t, f);
  const before = [xp(f, "MAGIC"), runes(f)];
  await tick(f, other, castOnPlayer(other));
  await tick(f, other, attackPlayer(other));
  await until(f, other, made);
  assert.equal(made[0], "RANGED");
  assert.deepEqual([xp(f, "MAGIC"), runes(f)], before);
});

test("a spell left alone still goes off, and so does one clicked after the attack", async (t) => {
  for (const clicks of [(npc) => [castOnNpc(npc)], (npc) => [attackNpc(npc), castOnNpc(npc)]]) {
    const f = actor(t, FIELD);
    const npc = monster(t);
    await shoot(f, npc, attackNpc(npc));
    const made = attacks(t, f);
    const before = runes(f);
    await tick(f, npc, ...clicks(npc));
    await until(f, npc, made);
    assert.equal(made[0], "MAGIC");
    assert.equal(runes(f), before - 2, "an Ice Barrage's blood runes");
  }
});

test("fighting back after putting on a weapon, which ends the cast, is done with that weapon", async (t) => {
  const f = actor(t, FIELD);
  const npc = monster(t);
  await shoot(f, npc, attackNpc(npc));
  await tick(f, npc, castOnNpc(npc));
  await tick(f, npc, wield(core.ItemIdentifiers.ABYSSAL_WHIP));
  assert.equal(f.p.getCombat().getTarget() === null, true, "the weapon change ended the cast");
  const made = attacks(t, f);
  f.p.getCombat().attack(npc, true); // auto-retaliate, as CombatFactory starts it
  await until(f, npc, made);
  assert.equal(made[0], "MELEE");
});

test("so is fighting back after an interface that stops the player", async (t) => {
  const f = actor(t, FIELD);
  const npc = monster(t);
  await shoot(f, npc, attackNpc(npc));
  await tick(f, npc, castOnNpc(npc));
  f.p.stopAction(); // View equipment stats
  const made = attacks(t, f);
  f.p.getCombat().attack(npc, true);
  await until(f, npc, made);
  assert.equal(made[0], "RANGED");
});

/** Ways to lose the target a cast waits for. */
const LOST = {
  "dies": (npc) => npc.setHitpoints(0),
  "can't be reached": (npc, { p }) => {
    p.getTimers().registers(core.TimerKey.FREEZE, 5);
    npc.setLocation(new core.Location(FIELD[0] + 14, FIELD[1], 0));
  },
  "is moved away": (npc) => npc.moveTo(new core.Location(FIELD[0] + 14, FIELD[1], 0)),
};
for (const [how, lose] of Object.entries(LOST)) {
  test(`a cast whose target ${how} isn't thrown at the next monster that hits the player`, async (t) => {
    const f = actor(t, FIELD);
    const npc = monster(t);
    const other = monster(t, COW, 0, 1);
    await shoot(f, npc, attackNpc(npc));
    await tick(f, npc, castOnNpc(npc));
    assert.equal(f.p.getCombat().getCastSpell() === null, false, "it waits");
    lose(npc, f);
    cycle++;
    f.p.process(); // before the client is told where he went
    assert.equal(f.p.getCombat().getTarget() === null, true, "the fight is over");
    const made = attacks(t, f);
    f.p.getCombat().attack(other, true); // auto-retaliate, as CombatFactory starts it
    await until(f, other, made);
    assert.equal(made[0], "RANGED");
  });
}

test("the player's fight taken up again for them keeps the cast: an imp that teleports with one waiting", async (t) => {
  const f = actor(t, FIELD);
  const imp = monster(t, IMP);
  const { random } = Math;
  t.after(() => { Math.random = random; });
  const fixed = () => 0.999; // an arrow that hurts an imp sends it away one time in six: not this one, whenever it lands
  Math.random = fixed;
  await shoot(f, imp, attackNpc(imp));
  await tick(f, imp, castOnNpc(imp));
  const made = attacks(t, f);
  Math.random = random; // for where it goes
  assert.ok(Imps._test.teleportImp(imp), "it teleported");
  Math.random = fixed;
  imp.setLocation(new core.Location(FIELD[0] + 2, FIELD[1], 0)); // not far, so the walk after it isn't part of this
  cycle++;
  f.p.process(); // before the client is told where the imp went
  assert.equal(f.p.getCombat().getTarget() === null, true, "the fight is dropped");
  await tick(f, imp);
  assert.equal(f.p.getCombat().getTarget() === imp, true, "and taken up again");
  await until(f, imp, made);
  assert.equal(made[0], "MAGIC");
});

test("an autocast goes on through an Attack click", async (t) => {
  const f = actor(t, FIELD);
  const npc = monster(t);
  const { ItemIdentifiers: I } = core;
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.ANCIENT_STAFF, 1));
  core.WeaponInterfaceManager.assign(f.p);
  f.p.getCombat().setAutocastSpell(core.CombatSpells.ICE_BARRAGE.getSpell());
  const made = attacks(t, f);
  for (let i = 0; i < 14; i++) await tick(f, npc, ...(i % 2 ? [] : [attackNpc(npc)]));
  assert.ok(made.length >= 2, made.join());
  assert.equal(made.every((style) => style === "MAGIC"), true, made.join());
});
