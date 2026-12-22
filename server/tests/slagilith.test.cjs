// Run after `yarn build`: node --test tests/slagilith.test.cjs
// The Slagilith's pickaxe rule (plugins/npcs/Slagilith.plugin.js) on a real player and Slagilith, every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');

require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { ItemActionPacketListener } = require('../dist/net/packet/impl/ItemActionPacketListener');
const { Autocasting } = require('../dist/game/content/combat/magic/Autocasting');
const { MagicSpellbook } = require('../dist/game/model/MagicSpellbook');
const { ArceuusThralls } = require('../dist/game/content/combat/magic/ArceuusThralls');
const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');

const RUNE_PICKAXE = 1275;
const RUNE_SCIMITAR = 1333;
const RING_OF_RECOIL = 2550;
const BRONZE_DAGGER = 1205;
let core;
let api;
let nextIndex = 9760;
/** The test's own view of each hit: forced accurate max hits on `forced` npcs, and the damage rolled before the cap. */
const forced = new Set();
let rolled = [];
/** The damage of each hit as it lands on a `forced` npc, after the Slagilith's cut and before the hitpoints cap. */
let landed = [];
/** Whether each of those hits was a rebound (HitDamage.isReflected). */
let landedReflected = [];
/** The max hit marker of each hit, as rolled and as landed. */
let rolledMax = [];
let landedMax = [];
let onRoll = null;
/** The npc whose hits are recorded: earlier fixtures keep fighting (the player retaliates). */
let watched = null;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  // The definitions as GameBuilder loads them, with the Slagilith's hand-set combat XP bonus.
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi('SlagilithTest');
  api.onCombatHitRoll((event) => {
    if (!forced.has(event.target)) return;
    event.forceAccurate = true;
    event.forceMaxHit = true;
  });
  api.onCustomEvent('combat:hit-finalize', (event) => {
    if (event.target !== watched) return;
    rolled.push(event.damage.getDamage());
    rolledMax.push(event.damage.getRolledMaximum());
    const callback = onRoll;
    onRoll = null;
    callback?.();
  });
  api.onCustomEvent('combat:damage-apply', (event) => {
    if (event.target !== watched) return;
    landed.push(event.hit.getDamage());
    landedReflected.push(event.hit.isReflected());
    landedMax.push(event.hit.getRolledMaximum());
  });
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) core.World.process();
}

function wield(player, itemId, slot = core.Equipment.WEAPON_SLOT) {
  player.getEquipment().setItem(slot, itemId ? new core.Item(itemId, 1) : new core.Item(-1, 0));
  core.WeaponInterfaceManager.assign(player);
  core.BonusManager.update(player);
}

/** A logged-in player with every skill at 99 and 990 hitpoints, removed after the test. */
function newPlayer(t, x = 2619, y = 9836) {
  const channel = {
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex);
  player.setUsername(`slagilith${nextIndex++}`);
  player.setAttribute('bot-skip-persistence', true);
  for (const skill of core.Skill.values()) player.getSkillManager().setCurrentLevels(skill, 99).setMaxLevel(skill, 99);
  player.setHitpoints(990);
  player.setLocation(new core.Location(x, y, 0));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
  });
  return player;
}

function fixture(t, { weapon = null, npc = 'slagilith' } = {}) {
  const player = newPlayer(t);
  wield(player, weapon);
  const id = core.CacheDefinitions.getNpcId(npc);
  const target = api.spawnNpc({ id, x: 2620, y: 9836, z: 0, owner: player, ownerOnly: true, wanderRadius: 0 });
  assert.ok(target, `${npc} spawned`);
  target.setHitpoints?.(target.getDefinition?.()?.getHitpoints?.() ?? target.getHitpoints());
  forced.add(target);
  watched = target;
  t.after(() => {
    forced.delete(target);
    onRoll = null;
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    api.removeNpc(target);
    tick();
  });
  tick(2);
  return { player, target };
}

/** Attacks for a few ticks; returns each hit's damage as rolled and as landed, and the Attack XP gained. */
function fight({ player, target }, ticks = 7) {
  rolled = [];
  landed = [];
  rolledMax = [];
  landedMax = [];
  const hitpoints = target.getHitpoints();
  const attackXp = player.getSkillManager().getExperience(core.Skill.ATTACK);
  player.getCombat().attack(target);
  tick(ticks);
  player.getCombat().reset?.();
  tick(2);
  return {
    rolled: rolled.slice(),
    landed: landed.slice(),
    rolledMax: rolledMax.slice(),
    landedMax: landedMax.slice(),
    lost: hitpoints - target.getHitpoints(),
    attackXp: player.getSkillManager().getExperience(core.Skill.ATTACK) - attackXp,
  };
}

const third = (damage) => Math.floor(damage / 3);
const sum = (values) => values.reduce((total, value) => total + value, 0);

test('without a pickaxe a hit on the Slagilith deals a third (Mod Ash), rounded down; XP is paid on the uncut damage (Wiki)', (t) => {
  for (const weapon of [null, RUNE_SCIMITAR]) {
    const result = fight(fixture(t, { weapon }));
    assert.ok(result.landed.length >= 1 && result.rolled.every((damage) => damage >= 3), `${weapon}: hits ${result.rolled}`);
    assert.deepEqual(result.landed, result.rolled.slice(0, result.landed.length).map(third), `${weapon}: a third of each hit lands`);
    assert.equal(result.lost, sum(result.landed), `${weapon}: the target loses what lands`);
    assert.deepEqual(result.landedMax, result.rolledMax.slice(0, result.landed.length).map(third), `${weapon}: the max hit marker moves with the cut`);
    // The Wiki's infobox gives the Slagilith a hand-set +3% (docs/combat-xp-bonus.md): 4.12 per damage,
    // floored to tenths per hit, then shown whole.
    assert.equal(result.attackXp, Math.floor(sum(result.rolled.map((damage) => Math.floor(damage * 41.2 + 1e-6) / 10))),
      `${weapon}: Attack XP on the full damage`);
  }
});

test('a wielded pickaxe deals full damage', (t) => {
  const result = fight(fixture(t, { weapon: RUNE_PICKAXE }));
  assert.ok(result.landed.length >= 1, 'hits landed');
  assert.deepEqual(result.landed, result.rolled.slice(0, result.landed.length), 'full damage');
});

test('the weapon counts as the hit lands, not as it is rolled', (t) => {
  const swappedIn = fixture(t);
  onRoll = () => wield(swappedIn.player, RUNE_PICKAXE);
  rolled = [];
  let hitpoints = swappedIn.target.getHitpoints();
  swappedIn.player.getCombat().attack(swappedIn.target);
  tick(2);
  swappedIn.player.getCombat().reset?.();
  tick(2);
  assert.equal(rolled.length, 1, 'one hit');
  assert.equal(hitpoints - swappedIn.target.getHitpoints(), rolled[0], 'a pickaxe wielded by the impact: full damage');

  const swappedOut = fixture(t, { weapon: RUNE_PICKAXE });
  onRoll = () => wield(swappedOut.player, null);
  rolled = [];
  hitpoints = swappedOut.target.getHitpoints();
  swappedOut.player.getCombat().attack(swappedOut.target);
  tick(2);
  swappedOut.player.getCombat().reset?.();
  tick(2);
  assert.equal(rolled.length, 1, 'one hit');
  assert.equal(hitpoints - swappedOut.target.getHitpoints(), third(rolled[0]), 'the pickaxe gone by the impact: a third');
});

test('a Slagilith on its last hitpoints still dies to a cut hit', (t) => {
  const f = fixture(t);
  f.target.setHitpoints(2);
  const result = fight(f, 3);
  assert.ok(result.rolled.length >= 1 && third(result.rolled[0]) >= 2, `rolled ${result.rolled}`);
  assert.equal(f.target.getHitpoints(), 0, 'dead');
});

/** Three forced max melee hits sharing one hitpoints budget (as the scythe's splats), on `npc` with `hp` hitpoints. */
function budgeted(t, npc, hp) {
  const { player, target } = fixture(t, { weapon: RUNE_SCIMITAR, npc });
  target.setHitpoints(hp);
  const budget = { remaining: target.getHitpoints() };
  landed = [];
  const hits = [0, 1, 2].map(() => new PendingHit(player, target, CombatFactory.MELEE_COMBAT, { damageBudget: budget }));
  for (const hit of hits) CombatFactory.addPendingHit(hit);
  const capped = hits.map((hit) => hit.getHits()[0].getDamage());
  tick(3);
  return { capped, landed: landed.slice() };
}

test("splats sharing a hitpoints budget (the scythe's) are each cut from their own roll", (t) => {
  const control = budgeted(t, 'nzone_count_draynor_normal', 20);
  const roll = control.capped[0]; // the forced max, below the 20 hitpoints: the first splat is not capped
  assert.ok(roll < 20 && control.capped[1] < roll, `control: the budget cut the second splat (${control.capped})`);
  const slagilith = budgeted(t, 'slagilith', 20);
  assert.deepEqual(slagilith.capped, control.capped, 'the same budget caps on the Slagilith');
  assert.deepEqual(slagilith.landed, [third(roll), third(roll), third(roll)], "a third of each splat's own roll");
});

test('both Nightmare Zone Slagiliths follow the rule; another Nightmare Zone boss does not', (t) => {
  for (const npc of ['nzone_slagilith_normal', 'nzone_slagilith_hard']) {
    const result = fight(fixture(t, { npc }));
    assert.ok(result.landed.length >= 1, `${npc}: hits landed`);
    assert.deepEqual(result.landed, result.rolled.slice(0, result.landed.length).map(third), `${npc}: a third`);
  }
  const other = fight(fixture(t, { npc: 'nzone_count_draynor_normal' }));
  assert.ok(other.landed.length >= 1, 'hits landed');
  assert.deepEqual(other.landed, other.rolled.slice(0, other.landed.length), 'Count Draynor takes full damage');
});

test('recoil on the Slagilith is cut unless a pickaxe is wielded (Wiki); poison is not', (t) => {
  for (const [weapon, expected] of [[null, third(10)], [RUNE_PICKAXE, 10]]) {
    const { player, target } = fixture(t, { weapon });
    wield(player, RING_OF_RECOIL, core.Equipment.RING_SLOT);
    const hitpoints = target.getHitpoints();
    CombatFactory.handleRecoil(player, target, 90); // 90 damage taken: 10 recoiled
    tick(2);
    assert.equal(hitpoints - target.getHitpoints(), expected, `recoil with ${weapon}`);
  }
  const { target } = fixture(t);
  const hitpoints = target.getHitpoints();
  target.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(6, core.HitMask.GREEN)]);
  tick(2);
  assert.equal(hitpoints - target.getHitpoints(), 6, 'poison lands in full');
});

/** A player autocasting Fire Bolt on `npc`, with runes; `extra` dresses them before the bonuses are counted. */
function caster(t, weapon, npc = 'slagilith', extra = () => {}) {
  const f = fixture(t, { weapon, npc });
  f.player.setSpellbook(MagicSpellbook.NORMAL);
  const I = core.ItemIdentifiers;
  for (const rune of [I.AIR_RUNE, I.CHAOS_RUNE, I.FIRE_RUNE]) f.player.getInventory().add(new core.Item(rune, 1000));
  extra(f.player);
  core.BonusManager.update(f.player);
  Autocasting.setAutocast(f.player, core.CombatSpells.FIRE_BOLT);
  return f;
}

test("every other hit the player deals is cut too; poison, thralls, Vengeance and dealerless hits are not", (t) => {
  const second = (result) => Math.floor(result.rolled[0] * 40 / 100);
  const control = fight(caster(t, core.ItemIdentifiers.TWINFLAME_STAFF, 'nzone_count_draynor_normal'), 8);
  assert.ok(control.landed.length >= 2 && second(control) >= 3, `control: ${control.landed}`);
  assert.equal(control.landed[1], second(control), "control: the Twinflame staff's second spell, 40% of the first");
  const twinflame = fight(caster(t, core.ItemIdentifiers.TWINFLAME_STAFF), 8);
  assert.ok(twinflame.landed.length >= 2, `hits ${twinflame.landed}`);
  assert.deepEqual(twinflame.landed.slice(0, 2), [third(twinflame.rolled[0]), third(second(twinflame))], 'both spells cut');

  const land = (weapon, hit) => {
    const { player, target } = fixture(t, { weapon });
    const hitpoints = target.getHitpoints();
    target.getCombat().getHitQueue().addPendingDamage([hit(player)]);
    tick(2);
    return hitpoints - target.getHitpoints();
  };
  const red = (player) => new core.HitDamage(9, core.HitMask.RED).setSource(player);
  assert.equal(land(null, red), 3, 'a hit the player dealt (a second spell, a blood sacrifice): a third');
  assert.equal(land(null, (player) => red(player).setRolledMaximum(12)), 3, 'a third of the damage dealt, whatever the rolled maximum');
  assert.equal(land(RUNE_PICKAXE, red), 9, 'with a pickaxe: full');
  assert.equal(land(null, (player) => red(player).markReflected()), 3, 'a reflected hit (Retribution): a third');
  assert.equal(land(null, (player) => red(player).setOrigin('vengeance')), 9, 'Vengeance: full');
  assert.equal(land(null, (player) => red(player).setOrigin('thrall')), 9, 'a thrall: full');
  assert.equal(land(null, (player) => new core.HitDamage(9, core.HitMask.GREEN).setSource(player)), 9, "poison the player dealt (Fumus' Vow): full");
  assert.equal(land(null, () => new core.HitDamage(9, core.HitMask.RED)), 9, 'a hit with no dealer (the power-ups): full');
});

test("a change made to the hit after its roll is kept: a third of Ahrim's boosted hit", (t) => {
  const random = Math.random;
  Math.random = () => 0.01; // the amulet of the damned's 25% chance
  t.after(() => { Math.random = random; });
  const E = core.Equipment;
  const ahrims = (player) => {
    for (const [slot, id] of [[E.HEAD_SLOT, 4708], [E.BODY_SLOT, 4712], [E.LEG_SLOT, 4714], [E.AMULET_SLOT, 12851]]) {
      player.getEquipment().setItem(slot, new core.Item(id, 1));
    }
  };
  const control = fight(caster(t, 4710, 'nzone_count_draynor_normal', ahrims), 6);
  assert.ok(control.landed.length >= 1 && control.landed[0] > control.rolled[0], `control: ${control.rolled} ${control.landed}`);
  const boosted = Math.floor(control.rolled[0] * 1.3);
  assert.equal(control.landed[0], boosted, 'control: 30% more');
  const result = fight(caster(t, 4710, 'slagilith', ahrims), 6);
  assert.ok(result.landed.length >= 1, 'a hit landed');
  assert.equal(result.landed[0], third(Math.floor(result.rolled[0] * 1.3)), 'a third of the boosted hit');

  const last = caster(t, 4710, 'slagilith', ahrims);
  last.target.setHitpoints(2);
  const low = fight(last, 6);
  assert.ok(low.rolled.length >= 1 && third(Math.floor(low.rolled[0] * 1.3)) >= 2, `rolled ${low.rolled}`);
  assert.equal(last.target.getHitpoints(), 0, 'on its last 2 hitpoints the boosted hit still kills: the roll before the cap is kept');
});

test('burns on the Slagilith are cut unless a pickaxe is wielded; on another NPC they land in full and still name no dealer', (t) => {
  const burn = (weapon, npc) => {
    const f = fixture(t, { weapon, npc });
    const thrallNotes = t.mock.method(ArceuusThralls, 'noteOwnerHit');
    landed = [];
    for (let i = 0; i < 5; i++) api.emitCustomEvent('combat:burn', { attacker: f.player, target: f.target, damage: 10 });
    tick(10);
    const result = {
      landed: landed.slice(),
      thrallNotes: thrallNotes.mock.calls.filter((call) => call.arguments[1] === f.target).length,
    };
    thrallNotes.mock.restore();
    return result;
  };
  const control = burn(null, 'nzone_count_draynor_normal');
  assert.ok(control.landed.length >= 1 && control.landed.every((damage) => damage === 5), `control: five stacks burn for 5 (${control.landed})`);
  assert.equal(control.thrallNotes, 0, 'another NPC: a burn re-arms no thrall');
  const cut = burn(null, 'slagilith');
  assert.ok(cut.landed.length >= 1 && cut.landed.every((damage) => damage === third(5)), `a third of each burn (${cut.landed})`);
  assert.equal(cut.thrallNotes, cut.landed.length, 'on a Slagilith each burn names the player: it re-arms the thrall');
  const full = burn(RUNE_PICKAXE, 'slagilith');
  assert.ok(full.landed.length >= 1 && full.landed.every((damage) => damage === 5), `with a pickaxe: full (${full.landed})`);
});

/** A forced max Fire Bolt from a player in Ahrim's set, the amulet of the damned's 25% chance forced, queued on `target`. */
function ahrimBolt(t, target) {
  const attacker = newPlayer(t, 2618, 9836);
  wield(attacker, 4710);
  const E = core.Equipment;
  for (const [slot, id] of [[E.HEAD_SLOT, 4708], [E.BODY_SLOT, 4712], [E.LEG_SLOT, 4714], [E.AMULET_SLOT, 12851]]) {
    attacker.getEquipment().setItem(slot, new core.Item(id, 1));
  }
  attacker.setSpellbook(MagicSpellbook.NORMAL);
  core.BonusManager.update(attacker);
  Autocasting.setAutocast(attacker, core.CombatSpells.FIRE_BOLT);
  const added = !forced.has(target);
  forced.add(target);
  const random = Math.random;
  Math.random = () => 0.01;
  try {
    const hit = new PendingHit(attacker, target, CombatFactory.MAGIC_COMBAT, 2);
    const rolled = hit.getHits()[0].getDamage(); // the forced max roll, capped to the hitpoints when they are fewer
    CombatFactory.addPendingHit(hit);
    target.getCombat().getHitQueue().clear();
    return { rolled, queued: hit.getHits()[0].getDamage() };
  } finally {
    Math.random = random;
    if (added) forced.delete(target);
  }
}

test("Ahrim's damned boost scales the roll before the hitpoints cap: capped to an NPC's hitpoints, and through a protection prayer as at full hitpoints", (t) => {
  const { target } = fixture(t, { npc: 'nzone_count_draynor_normal' });
  const probe = ahrimBolt(t, target);
  const hitpoints = probe.rolled + 1;
  assert.ok(Math.floor(probe.rolled * 1.3) > hitpoints, `roll ${probe.rolled}: the boost overshoots ${hitpoints}`);
  target.setHitpoints(hitpoints);
  assert.equal(ahrimBolt(t, target).queued, hitpoints, 'the boosted hit is capped to the hitpoints left');

  const praying = (hp) => {
    const victim = newPlayer(t, 2620, 9837);
    victim.setHitpoints(hp);
    victim.setPrayerActive(core.PrayerHandler.PROTECT_FROM_MAGIC, true);
    return ahrimBolt(t, victim);
  };
  const full = praying(990);
  const low = praying(10);
  assert.ok(full.rolled > 10, `the forced max roll ${full.rolled} is above the 10 hitpoints`);
  assert.equal(full.queued, Math.floor(Math.floor(full.rolled * 1.3) * 0.6), 'at full hitpoints: the boosted roll, through the prayer');
  assert.equal(low.queued, Math.min(10, full.queued), 'at 10 hitpoints the prayer takes its share of the boosted roll, as at full hitpoints');
});

test("Dharok's damned reflect is a rebound (HitDamage.isReflected)", (t) => {
  const random = Math.random;
  Math.random = () => 0.01; // the amulet of the damned's 25% chance
  t.after(() => { Math.random = random; });
  const { player, target } = fixture(t);
  const E = core.Equipment;
  for (const [slot, id] of [[E.HEAD_SLOT, 4716], [E.WEAPON_SLOT, 4718], [E.BODY_SLOT, 4720], [E.LEG_SLOT, 4722], [E.AMULET_SLOT, 12851]]) {
    player.getEquipment().setItem(slot, new core.Item(id, 1));
  }
  core.WeaponInterfaceManager.assign(player);
  core.BonusManager.update(player);
  player.setAutoRetaliate(false);
  forced.add(player);
  t.after(() => forced.delete(player));
  landed = [];
  landedReflected = [];
  target.getCombat().attack(player);
  tick(8);
  target.getCombat().reset?.();
  assert.ok(landedReflected.length >= 1, 'the Slagilith was hit back');
  assert.ok(landedReflected.every(Boolean), 'every hit back is a rebound');
});

test("the Nightmare Zone arena pickaxe: Equip wields the (nz) pickaxe and moves the weapon to the inventory; Discard removes it; none leaves the dream (Wiki)", (t) => {
  const Common = require('../plugins/minigames/nightmarezone/Common.NightmareZone');
  const Pickaxe = require('../plugins/minigames/nightmarezone/Pickaxe.NightmareZone');
  const { player } = fixture(t, { weapon: RUNE_SCIMITAR });
  Common.dreams.set(player, {});
  t.after(() => Common.dreams.delete(player));
  const pickaxe = { getId: () => core.CacheDefinitions.getLocId('nzone_pickaxe') };
  const RUNE_PICKAXE_NZ = core.ItemIdentifiers.RUNE_PICKAXE_NZ_;
  const weapon = () => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId?.();

  const messages = t.mock.method(player, 'sendMessage');
  const filler = player.getInventory().getFreeSlots();
  for (let i = 0; i < filler; i++) player.getInventory().add(new core.Item(BRONZE_DAGGER, 1));
  assert.equal(Pickaxe.equip({ player, object: pickaxe }), true);
  assert.equal(weapon(), RUNE_SCIMITAR, 'a full inventory: nothing changes');
  assert.equal(messages.mock.calls.at(-1)?.arguments[0], "You don't have enough inventory space.");
  player.getInventory().delete(BRONZE_DAGGER, filler);

  assert.equal(Pickaxe.equip({ player, object: pickaxe }), true);
  assert.equal(weapon(), RUNE_PICKAXE_NZ, 'Attack 99: the rune (nz) pickaxe, wielded');
  assert.equal(player.getWeapon(), core.WeaponInterfaces.PICKAXE);
  assert.equal(player.getInventory().getAmount(RUNE_SCIMITAR), 1, 'the scimitar in the inventory');
  assert.equal(player.getInventory().getAmount(RUNE_PICKAXE_NZ), 0);

  for (const id of [RUNE_PICKAXE_NZ, core.ItemIdentifiers.MITHRIL_PICKAXE_NZ_, core.ItemIdentifiers.IRON_PICKAXE_NZ_]) {
    player.getInventory().add(new core.Item(id, 1));
    const slot = player.getInventory().getSlotForItemId(id);
    assert.equal(ItemActionPacketListener.handleAction(player, core.Inventory.INTERFACE_ID, id, slot, 5, 'Discard'), true, `${id}: Discard answered, so nothing is dropped`);
    assert.equal(player.getInventory().getAmount(id), 0, `${id}: discarded`);
  }

  assert.equal(Pickaxe.pickUp({ player, object: pickaxe }), true);
  assert.equal(player.getInventory().getAmount(RUNE_PICKAXE_NZ), 1, 'picked up');
  const carried = [RUNE_PICKAXE_NZ, core.ItemIdentifiers.MITHRIL_PICKAXE_NZ_, core.ItemIdentifiers.IRON_PICKAXE_NZ_];
  for (const id of carried.slice(1)) player.getInventory().add(new core.Item(id, 1));
  player.setSpecialActivated(true);
  Pickaxe.dreamEnded(player);
  assert.equal(weapon() ?? -1, -1, 'the wielded (nz) pickaxe is gone');
  assert.notEqual(player.getWeapon(), core.WeaponInterfaces.PICKAXE, 'and its weapon interface');
  assert.equal(player.isSpecialActivated(), false, 'and its special attack bar');
  for (const id of carried) assert.equal(player.getInventory().getAmount(id), 0, `${id}: the carried ones too`);
  assert.equal(player.getInventory().getAmount(RUNE_SCIMITAR), 1, 'the scimitar stays');
  Common.dreams.delete(player);
});

/** A player at stage 145 by the sculpture with the animate rock scroll: `read` casts it, `rise` waits for their Slagilith. */
function caster145(t) {
  const SCROLL = core.ItemIdentifiers.ANIMATE_ROCK_SCROLL;
  const channel = {
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex);
  player.setUsername(`slagilith${nextIndex++}`);
  player.setAttribute('bot-skip-persistence', true);
  player.setAttribute('quest.one_small_favour.stage', 145);
  for (const skill of core.Skill.values()) player.getSkillManager().setCurrentLevels(skill, 99).setMaxLevel(skill, 99);
  player.setHitpoints(990);
  player.setAutoRetaliate(false);
  player.setLocation(new core.Location(2616, 9835, 0));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  player.getInventory().add(new core.Item(SCROLL, 1));
  const owned = () => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === core.CacheDefinitions.getNpcId('slagilith') && npc.getOwner?.() === player);
  t.after(() => {
    for (const npc of owned()) {
      forced.delete(npc);
      api.removeNpc(npc);
    }
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  tick(2);
  const read = () => {
    const option = core.CacheDefinitions.getItem(SCROLL).inventoryActions.indexOf('Read') + 1;
    assert.ok(ItemActionPacketListener.handleAction(player, core.Inventory.INTERFACE_ID, SCROLL, player.getInventory().getSlotForItemId(SCROLL), option, 'Read'));
  };
  const rise = () => {
    for (let i = 0; i < 20 && owned().length === 0; i++) tick();
    assert.equal(owned().length, 1, 'a Slagilith rose');
    return owned()[0];
  };
  const stage = () => player.getAttribute('quest.one_small_favour.stage');
  return { player, owned, read, rise, stage };
}

test("the quest's Slagilith disappears five minutes after it rises, and another cast brings a new one (Wiki)", (t) => {
  const { player, owned, read, rise, stage } = caster145(t);
  const hintRemovals = t.mock.method(player.getPacketSender(), 'sendEntityHintRemoval');
  read();
  const first = rise();
  tick(499);
  player.setHitpoints(990);
  assert.equal(first.isRegistered(), true, 'still there after 499 ticks');
  tick(1);
  assert.equal(owned().length, 0, 'gone five minutes after it rose');
  assert.equal(hintRemovals.mock.callCount(), 1, 'its hint arrow goes with it');
  assert.equal(stage(), 150, 'the quest still waits for the kill');

  read();
  const second = rise();
  assert.notEqual(second, first, 'another cast brings a new one');
});

test("a kill before the five minutes are up counts, even one still dying when they end; the timer then does nothing", (t) => {
  for (const killAt of [480, 496]) {
    const { player, read, rise, stage } = caster145(t);
    const hintRemovals = t.mock.method(player.getPacketSender(), 'sendEntityHintRemoval');
    read();
    const slagilith = rise();
    forced.add(slagilith);
    tick(killAt);
    player.setHitpoints(990);
    slagilith.setHitpoints(1);
    player.getCombat().attack(slagilith);
    let diedAt = null;
    for (let i = killAt; i < 520; i++) {
      tick();
      if (diedAt == null && slagilith.getHitpoints() <= 0) diedAt = i + 1;
    }
    assert.ok(diedAt != null && diedAt < 500, `killed at ${killAt}: died at ${diedAt}`);
    assert.equal(stage(), 152, `killed at ${killAt}: the kill counts`);
    assert.equal(hintRemovals.mock.callCount(), 1, `killed at ${killAt}: one hint removal, the kill's`);
  }
});
