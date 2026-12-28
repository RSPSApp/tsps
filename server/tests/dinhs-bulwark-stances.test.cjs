// Run after `yarn build`: node --test tests/dinhs-bulwark-stances.test.cjs
// Dinh's bulwark's Pummel and Block (docs/dinhs-bulwark.md), from the Wiki's page. Every plugin is loaded, the
// styles are clicked on the combat tab as a client does, and the fights are ticked by the world.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const FIELD = [3260, 3260];
const COMBAT_TAB = 593;
const STYLE = { PUMMEL: 6, BLOCK: 18 };
const NO_SPELLS = 'Your bulwark gets in the way';
const NO_CANNON = 'Your bulwark shuns your cowardliness; stopping your cannon from firing.';
const JUSTICIAR = ['JUSTICIAR_FACEGUARD', 'JUSTICIAR_CHESTGUARD', 'JUSTICIAR_LEGGUARDS'];
let core, api, DamageFormulas, HitDamage, HitMask;
const swings = [];

before(async () => {
  ({ core, api } = await World.start([FIELD]));
  ({ DamageFormulas } = require('../dist/game/content/combat/formula/DamageFormulas'));
  ({ HitDamage } = require('../dist/game/content/combat/hit/HitDamage'));
  ({ HitMask } = require('../dist/game/content/combat/hit/HitMask'));
  api.onCustomEvent('combat:attack-started', ({ attacker }) => swings.push({ attacker, at: now() }));
});
after(() => World.stop());

const now = () => core.World.getProcessCycle();

function bearer(t, ...worn) {
  const player = World.player(t, FIELD);
  World.wear(player, ...worn, 'DINHS_BULWARK');
  World.tick();
  return player;
}

/** Clicks a style on the combat tab; the tick it was acted on. */
async function choose(player, style) {
  await World.click(player, COMBAT_TAB, STYLE[style], -1);
  World.tick();
  assert.equal(player.getFightType(), core.FightType[`BULWARK_${style}`], `${style} is chosen`);
  return now();
}

/** A monster `east` tiles from the player that only stands there. */
function dummy(t, east = 1) {
  const npc = new core.NPC(core.NpcIdentifiers.COW, new core.Location(FIELD[0] + east, FIELD[1], 0));
  npc.setFlag('combat:no-retaliate');
  core.World.getNpcs().add(npc, true);
  npc.setHitpoints(5000);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** Attacks `npc` and gives the tick of the first swing within `limit`, or null. */
function firstSwing(player, npc, limit = 20) {
  const from = swings.length;
  player.getCombat().attack(npc);
  const mine = () => swings.slice(from).find(({ attacker }) => attacker === player);
  World.until(() => Boolean(mine()), limit);
  return mine()?.at ?? null;
}

/** What is left of a hit of `damage` landing on `player` now. */
const landed = (attacker, player, damage) => core.CombatFactory.applyIncomingHitDamage(
  attacker, player, core.CombatType.MELEE, new HitDamage(damage, HitMask.RED)).getDamage();

test('Pummel adds strength from the stab, slash, crush and ranged defences; Block does not', async (t) => {
  // Bulwark and Justiciar (Wiki): 393 stab, 394 slash, 378 crush, 459 ranged. (1624 - 800) / 12 - 38 = 30.
  const player = bearer(t, ...JUSTICIAR);
  assert.deepEqual([0, 1, 2, 4].map((i) => player.getBonusManager().getDefenceBonus()[i]), [393, 394, 378, 459]);
  await choose(player, 'PUMMEL');
  assert.equal(DamageFormulas.calculateMaxMeleeHit(player), 22, '38 + 30 strength bonus');
  await choose(player, 'BLOCK');
  assert.equal(DamageFormulas.calculateMaxMeleeHit(player), 17, '38');
});

test('the blazing bulwark glows as it is put on and with Shield Bash, which has its own sound (rsprox.com, rev 243 56b2b2383fd84be58f2860a742cec4ed ticks 440 and 447)', async (t) => {
  for (const [item, glows] of [['DINHS_BULWARK', []], ['DINHS_BLAZING_BULWARK', [2623]]]) {
    const player = World.player(t, FIELD);
    const seen = { worn: [], slot1: [], sounds: [], animations: [] };
    const record = (it, method, list, pick) => {
      const real = it[method].bind(it);
      it[method] = (...args) => { list.push(pick(...args)); return real(...args); };
    };
    record(player, 'performGraphic', seen.worn, (graphic) => graphic?.getId());
    record(player, 'performGraphicInSlot', seen.slot1, (slot, graphic) => [slot, graphic?.getId()]);
    record(player, 'performAnimation', seen.animations, (animation) => animation.getId());
    World.wear(player, item);
    World.tick(3);
    World.wear(player, 'JUSTICIAR_FACEGUARD');
    assert.deepEqual(seen.worn, glows, `${item}: as it is put on, and not with another item`);

    await choose(player, 'PUMMEL');
    record(player.getPacketSender(), 'sendAreaSound', seen.sounds, (id, x, y, z, loops, delay, radius) => [id, radius]);
    World.armSpecial(player);
    seen.animations.length = 0;
    assert.ok(firstSwing(player, dummy(t)) !== null);
    assert.deepEqual(seen.slot1, glows.map((id) => [1, id]), `${item}: with Shield Bash`);
    assert.deepEqual(seen.sounds, [[3454, 5]], item);
    assert.deepEqual(seen.animations, [7511], item);
    player.getCombat().reset();
  }
});

test('Pummel takes nothing away from a wearer with little defence', async (t) => {
  const player = bearer(t);
  await choose(player, 'PUMMEL');
  assert.equal(DamageFormulas.calculateMaxMeleeHit(player), 17);
});

test("Block takes a fifth off a monster's hit from the eighth tick after the bulwark is put on, and nothing off a player's", async (t) => {
  const player = World.player(t, FIELD);
  const npc = dummy(t);
  const rival = World.player(t, FIELD);
  World.wear(player, 'DINHS_BULWARK');
  await choose(player, 'BLOCK');
  World.wear(player, 'IRON_SCIMITAR');
  World.tick(20);
  World.wear(player, 'DINHS_BULWARK');
  assert.equal(player.getFightType(), core.FightType.BULWARK_BLOCK, 'the style is still chosen');
  const seen = [];
  for (let i = 0; i < 10; i++) {
    seen.push(landed(npc, player, 50));
    World.tick();
  }
  assert.deepEqual(seen, [50, 50, 50, 50, 50, 50, 50, 50, 40, 40]);
  assert.equal(landed(npc, player, 9), 7, 'rounded down');
  assert.equal(landed(rival, player, 50), 50, 'not in PvP');
  await choose(player, 'PUMMEL');
  assert.equal(landed(npc, player, 50), 50, 'Pummel takes it all');
});

/** What `player` loses to `hits`, queued straight to them, as they land. */
function lost(player, ...hits) {
  player.setHitpoints(99);
  player.getCombat().getHitQueue().addPendingDamage(hits);
  World.tick();
  return 99 - player.getHitpoints();
}

test("Block takes a fifth off a monster's attack that is dealt straight, once", async (t) => {
  const player = bearer(t);
  const npc = dummy(t);
  const rival = World.player(t, FIELD);
  const red = (damage) => new HitDamage(damage, HitMask.RED);
  await choose(player, 'BLOCK');
  assert.equal(lost(player, red(30).markAttack()), 30, 'just put on');
  World.tick(8);
  assert.equal(lost(player, red(30).markAttack()), 24, 'a stomp or a special on a tile');
  assert.equal(lost(player, red(30).setSource(npc)), 24, 'one that names the monster');
  assert.equal(lost(player, red(30).markAttack(), red(9).markAttack()), 31, 'each splat, rounded down');

  const rolled = red(30);
  core.CombatFactory.applyIncomingHitDamage(npc, player, core.CombatType.MELEE, rolled);
  assert.equal(lost(player, rolled.setSource(npc)), 24, 'an ordinary hit is not cut again as it lands');

  assert.equal(lost(player, red(30).markAttack().setSource(rival)), 30, "a player's");
  assert.equal(lost(player, red(30).setSource(rival).markReflected()), 30, "a player's recoil");
  assert.equal(lost(player, red(30)), 30, 'a fall or a trap');
  assert.equal(lost(player, new HitDamage(10, HitMask.GREEN).setSource(npc)), 10, 'poison');
  await choose(player, 'PUMMEL');
  assert.equal(lost(player, red(30).markAttack()), 30, 'Pummel takes it all');
});

test("Block takes a fifth off the damage of Cerberus' souls", async (t) => {
  const player = bearer(t);
  await choose(player, 'BLOCK');
  World.tick(8);
  player.setHitpoints(99);
  require('../plugins/bosses/cerberus/Common.Cerberus').hurtPlayer(player, 30);
  World.tick();
  assert.equal(player.getHitpoints(), 75);
});

test('someone who logs in with it on has not just switched to it', async (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const player = bearer(t);
  await choose(player, 'BLOCK');
  const npc = dummy(t);
  assert.equal(landed(npc, player, 50), 50, 'just put on');
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  assert.equal(landed(npc, player, 50), 40);
});

test('Block cannot attack, by hand or with the special', async (t) => {
  const player = bearer(t);
  const npc = dummy(t);
  await choose(player, 'BLOCK');
  World.tick(10);
  assert.equal(firstSwing(player, npc), null);
  assert.equal(player.getCombat().getTarget() === null, true, 'the attack is given up');
  World.armSpecial(player);
  assert.equal(firstSwing(player, npc), null);
  assert.equal(player.getSpecialPercentage(), 100, 'the energy is kept');
});

test('from Block to Pummel the next attack waits 8 ticks, whatever is wielded by then', async (t) => {
  const player = bearer(t);
  const npc = dummy(t);
  await choose(player, 'BLOCK');
  World.tick(20);
  const chosen = await choose(player, 'PUMMEL');
  assert.equal(firstSwing(player, npc) - chosen, 8);

  player.getCombat().reset();
  World.tick(20);
  await choose(player, 'BLOCK');
  const again = await choose(player, 'PUMMEL');
  World.wear(player, 'IRON_SCIMITAR');
  assert.equal(firstSwing(player, npc) - again, 8, 'with a scimitar');
});

test('from Block to another weapon, or to none, the next attack waits 8 ticks too', async (t) => {
  const player = bearer(t);
  const npc = dummy(t);
  await choose(player, 'BLOCK');
  World.tick(20);
  let at = now();
  World.wear(player, 'IRON_SCIMITAR');
  assert.equal(firstSwing(player, npc) - at, 8, 'a scimitar');

  const { Bank } = require('../dist/game/model/container/impl/Bank');
  const takenOff = {
    'taken off': () => core.EquipPacketListener.unequip(player, core.Equipment.WEAPON_SLOT),
    'put in the bank': () => Bank.depositItems(player, player.getEquipment(), true),
  };
  for (const [how, takeOff] of Object.entries(takenOff)) {
    player.getCombat().reset();
    World.wear(player, 'DINHS_BULWARK');
    World.tick(20);
    assert.equal(player.getFightType(), core.FightType.BULWARK_BLOCK);
    at = now();
    takeOff();
    assert.ok(!player.getEquipment().contains(core.ItemIdentifiers.DINHS_BULWARK), how);
    assert.equal(firstSwing(player, npc) - at, 8, how);
  }
});

test('a longer wait than the 8 ticks is kept', async (t) => {
  const player = bearer(t);
  const npc = dummy(t);
  await choose(player, 'BLOCK');
  World.tick(20);
  const at = now();
  player.getCombat().extendAttackDelay(12);
  World.wear(player, 'IRON_SCIMITAR');
  assert.equal(firstSwing(player, npc) - at, 12);
});

test('the 8 ticks are only for leaving Block', async (t) => {
  const player = bearer(t);
  const npc = dummy(t);
  await choose(player, 'PUMMEL');
  World.tick(20);
  const chosen = await choose(player, 'PUMMEL');
  assert.ok(firstSwing(player, npc) - chosen <= 2, 'Pummel chosen again');

  player.getCombat().reset();
  World.tick(20);
  let at = now();
  World.wear(player, 'IRON_SCIMITAR');
  assert.ok(firstSwing(player, npc) - at <= 2, 'another weapon in place of Pummel');

  player.getCombat().reset();
  World.tick(20);
  at = now();
  World.wear(player, 'RUNE_SCIMITAR');
  assert.ok(firstSwing(player, npc) - at <= 2, 'one scimitar for another');
});

test('no combat spell can be cast with it on, in either style', async (t) => {
  const player = bearer(t);
  const npc = dummy(t);
  for (const style of ['PUMMEL', 'BLOCK']) {
    await choose(player, style);
    World.tick(10);
    player.messages.length = 0;
    World.castNext(player, 'WIND_STRIKE');
    const runes = player.getInventory().getAmount(core.ItemIdentifiers.MIND_RUNE);
    assert.equal(firstSwing(player, npc, 5), null, `${style}: nothing is cast`);
    assert.deepEqual(player.messages, [NO_SPELLS], style);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.MIND_RUNE), runes, 'no runes are used');
  }
  World.wear(player, 'IRON_SCIMITAR');
  World.castNext(player, 'WIND_STRIKE');
  assert.notEqual(firstSwing(player, npc), null, 'with a scimitar it is cast');
});

test("its owner's Block keeps a cannon turning without firing", async (t) => {
  const Cannon = require('../plugins/items/dwarfcannon/Common.DwarfCannon');
  const Setup = require('../plugins/items/dwarfcannon/Setup.DwarfCannon');
  const Ammo = require('../plugins/items/dwarfcannon/Ammo.DwarfCannon');
  const player = bearer(t);
  const { ItemIdentifiers: Items } = core;
  for (const part of Cannon.KINDS.plain.parts) player.getInventory().adds(part, 1);
  player.getInventory().adds(Items.STEEL_CANNONBALL, 30);
  Setup.setUp({ player, itemId: Items.CANNON_BASE });
  World.tick(12);
  const cannon = Cannon.cannonOf(player);
  t.after(() => Cannon.forget(cannon));
  dummy(t, 5);
  await choose(player, 'BLOCK');
  Ammo.fire({ player, object: { getLocation: () => cannon.sw } });
  const loaded = Cannon.balls(cannon);
  assert.ok(loaded > 0, 'it is loaded');
  const typed = t.mock.method(player.getPacketSender(), 'sendTypedMessage');
  const faced = new Set();
  World.tick(20, () => { faced.add(cannon.direction); });
  assert.equal(Cannon.balls(cannon), loaded, 'nothing is fired');
  assert.equal(faced.size, 8, 'it goes on turning');
  assert.ok(typed.mock.calls.some(({ arguments: [type, line] }) => type === core.ChatType.SPAM && line === NO_CANNON), 'the filtered kind of line');
  await choose(player, 'PUMMEL');
  World.tick(20);
  assert.ok(Cannon.balls(cannon) < loaded, 'on Pummel it fires');
});

const AKKHA = '../plugins/minigames/toa/Akkha.TombsOfAmascut';

/** Which of these players Akkha, standing south-west of the field, goes for. */
function akkhaPicks(...players) {
  let chosen = null;
  require(AKKHA)._test.AkkhaRoom.prototype.aggroNearest.call({
    akkha: { getLocation: () => new core.Location(FIELD[0] - 1, FIELD[1] - 1, 0), getCombat: () => ({ attack: (at) => { chosen = at; } }) },
    challengePlayers: () => players,
  });
  return chosen;
}

test("Akkha takes a bulwark's wearer for half as well defended again, among players as close", (t) => {
  const close = World.player(t, FIELD);
  const other = World.player(t, FIELD);
  assert.equal(akkhaPicks(close, other), close, 'as good as each other: the first in the party');
  World.wear(other, 'RUNE_PLATEBODY');
  assert.equal(akkhaPicks(close, other), other, 'the best defended');
  // Rune platebody's best is 90 slash (Wiki: 82, 80, 72, -6, 80 with the full helm 30, 32, 27, -1, 30).
  World.wear(other, 'RUNE_PLATELEGS', 'RUNE_FULL_HELM', 'RUNE_KITESHIELD');
  World.wear(close, 'DINHS_BULWARK');
  const best = (player) => Math.max(...player.getBonusManager().getDefenceBonus().slice(0, 5));
  assert.ok(best(other) > best(close) && best(other) < best(close) * 1.5, `${best(other)} against ${best(close)}`);
  assert.equal(akkhaPicks(other, close), close);
  close.setLocation(new core.Location(FIELD[0] + 1, FIELD[1], 0));
  assert.equal(akkhaPicks(other, close), other, 'the closest comes first');
});

test('Akkha can tell who wears one with the effects plugin switched off', (t) => {
  // Both loaded afresh, and the effect not registered.
  for (const file of [AKKHA, '../plugins/combat/effects/DinhsBulwark.EquipmentEffects'].map((name) => require.resolve(name))) {
    const registered = require.cache[file];
    delete require.cache[file];
    t.after(() => { require.cache[file] = registered; });
  }
  const player = World.player(t, FIELD);
  const wearer = World.player(t, FIELD);
  World.wear(wearer, 'DINHS_BULWARK');
  assert.equal(akkhaPicks(player, wearer), wearer);
});
