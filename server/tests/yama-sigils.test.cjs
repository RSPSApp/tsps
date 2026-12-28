// Run after `yarn build`: node --test tests/yama-sigils.test.cjs
// Yama's sigils in the Chasm of Fire (Wiki: Chasm of Fire#Sigils and the contracts' pages; rsprox 243/960002): real demons
// killed with every plugin loaded, real weapons, spells and special attacks. Only the damage dice are fixed.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const { SIGILS } = require('../plugins/bosses/yama/Sigils.Yama');

const CHASM = [1434, 10078, 2];
const SIGNED = 'yama:contract-signed';
const SIGIL = 'yama:sigil';
const KILLS = 'yama:sigil-kills';
/** The icons' order in the cache (icon_yama_34x34). */
const ICONS = { red: 0, yellow: 1, green: 2, purple: 3, blue: 4 };
let core, api, loot;

before(async () => {
  ({ core, api } = await World.start([CHASM]));
  // After the plugins' own answers: what this kill's contracts roll at, and what it left.
  api.onCustomEvent('npc-drops:tertiary-chance', ({ npc, rules }) => {
    loot = { npc, rates: SIGILS.map(({ contract }) => rules.filter((rule) => rule.pattern.test(contract)).reduce((rate, rule) => rate * rule.multiplier, 1)) };
  });
  api.onCustomEvent('npc-drops:roll', ({ npc, drops }) => {
    if (loot?.npc === npc) loot.ashes = drops.filter(({ itemId }) => itemId === core.ItemIdentifiers.VILE_ASHES).reduce((sum, { amount }) => sum + amount, 0);
  });
});
after(() => World.stop());

/** A player in the Chasm who has signed (unless `signed` is false) and is asked for `sigil`; `icons`: what is shown over demons. */
function visitor(t, sigil, { signed = true, kills = 0 } = {}) {
  const player = World.player(t, CHASM);
  if (signed) player.setAttribute(SIGNED, true);
  if (sigil) player.setAttribute(SIGIL, sigil);
  player.setAttribute(KILLS, kills);
  player.icons = [];
  const sender = player.getPacketSender();
  sender.sendNpcHeadIconSpecific = (npc, slot, archive, frame) => { player.icons.push([npc, slot, archive, frame]); return sender; };
  return player;
}

/** `poison`: the attack takes 1 and poison the rest. Kills a fresh lesser demon beside the player with the attack `setUp` readies; what the contracts rolled at and the ashes. */
async function kill(player, setUp = () => {}, { poison = false } = {}) {
  const demon = api.spawnNpc({ id: core.NpcIdentifiers.LESSER_DEMON, x: CHASM[0] + 1, y: CHASM[1], z: CHASM[2], wanderRadius: 0 });
  loot = null;
  demon.setHitpoints(5);
  await setUp(demon);
  World.fixDice(player, demon, poison ? [1] : [20, 20, 20, 20]);
  player.getCombat().attack(demon);
  if (poison) {
    assert.ok(World.until(() => demon.getHitpoints() < 5, 20), 'the attack landed');
    demon.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(20, core.HitMask.RED).markStatusDamage()]);
  }
  assert.ok(World.until(() => loot?.npc === demon && loot.ashes !== undefined, 30), 'the demon left its loot');
  player.getCombat().reset();
  World.tick(6);
  return { demon, rates: loot.rates, ashes: loot.ashes };
}

/** A cannonball of the player's hits the demon, as Firing.DwarfCannon.js does it: no weapon's attack. */
const cannonball = (player, demon) => core.CombatFactory.addPendingHit(new core.PendingHit(player, demon, core.CombatFactory.RANGED_COMBAT,
  { damage: 20, delay: 0, rollAccuracy: false, experience: false, noWeapon: true, handleAfterHitEffects: false }));

const only = (key, rate) => SIGILS.map((sigil) => (sigil.key === key ? rate : 0));

test('each contract drops from its own method alone, likelier under its sigil, with a second set of ashes', async (t) => {
  const methods = {
    red: (player) => World.wear(player, 'NOXIOUS_HALBERD'),
    yellow: (player) => { World.wear(player, 'DRAGON_DAGGER'); World.armSpecial(player); },
    green: (player) => World.wear(player, 'RUNE_CROSSBOW', 'RUNITE_BOLTS'),
    purple: (player) => { player.setSpellbook(core.MagicSpellbook.ANCIENT); World.castNext(player, 'ICE_RUSH'); },
    blue: (player) => World.castNext(player, 'WIND_STRIKE'),
  };
  for (const { key, multiplier } of SIGILS) {
    const matching = visitor(t, key), other = visitor(t, key === 'red' ? 'blue' : 'red');
    const under = await kill(matching, () => methods[key](matching));
    assert.deepEqual([under.rates, under.ashes], [only(key, multiplier), 2], `${key} under its sigil`);
    const plain = await kill(other, () => methods[key](other));
    assert.deepEqual([plain.rates, plain.ashes], [only(key, 1), 2], `${key} under another sigil`);
  }
});

test('a one-handed weapon satisfies none; on a bound demon it does the purple one', async (t) => {
  const player = visitor(t, 'purple');
  World.wear(player, 'ABYSSAL_WHIP');
  const plain = await kill(player);
  assert.deepEqual([plain.rates, plain.ashes], [only('none', 0), 1]);
  const bound = await kill(player, (demon) => core.CombatFactory.freezeTicks(demon, 20, null, player, 'bind'));
  assert.deepEqual([bound.rates, bound.ashes], [only('purple', 2), 2]);
});

test("a powered staff's own attack satisfies none; a cannonball's damage is heavy ranged", async (t) => {
  const player = visitor(t, 'blue');
  World.wear(player, 'TRIDENT_OF_THE_SEAS_FULL_');
  assert.deepEqual((await kill(player)).rates, only('none', 0));
  const gunner = visitor(t, 'green');
  World.wear(gunner, 'ABYSSAL_WHIP');
  const ball = await kill(gunner, (demon) => cannonball(gunner, demon));
  assert.deepEqual([ball.rates, ball.ashes], [only('green', 2), 2]);
});

test('a special attack counts when a cannonball hits the demon on its tick', async (t) => {
  const player = visitor(t, 'yellow');
  World.wear(player, 'DRAGON_DAGGER');
  World.armSpecial(player);
  const hits = [];
  api.onPlayerDealtDamage(({ player: by, hit }) => {
    if (by === player) hits.push([core.World.getProcessCycle(), hit.getAttackWeapon() === null ? 'ball' : 'swing']);
  });
  const { rates, ashes } = await kill(player, (demon) => {
    // The ball takes 20 and the dagger the rest. A cannon fires in a task, before its owner's turn.
    demon.setHitpoints(30);
    core.TaskManager.submit(new (class extends core.Task {
      constructor() { super(1, null, false); }
      execute() { cannonball(player, demon); this.stop(); }
    })());
  });
  assert.deepEqual(hits.map(([, kind]) => kind), ['ball', 'swing']);
  assert.equal(hits[0][0], hits[1][0], 'on one tick');
  assert.deepEqual([rates, ashes], [only('yellow', 5), 2]);
});

test('without his contract signed the demons show no sigil, drop none of the contracts and leave one set of ashes', async (t) => {
  const player = visitor(t, 'red', { signed: false });
  World.wear(player, 'NOXIOUS_HALBERD');
  const { rates, ashes } = await kill(player);
  assert.deepEqual([rates, ashes, player.icons.length], [only('none', 0), 1, 0]);
});

test('an attack shows the attacker the sigil over the demon', async (t) => {
  for (const [key, frame] of Object.entries(ICONS)) {
    const player = visitor(t, key);
    World.wear(player, 'ABYSSAL_WHIP');
    const { demon } = await kill(player);
    assert.ok(player.icons.length > 0 && player.icons.every(([npc]) => npc === demon), key);
    assert.deepEqual(player.icons[0].slice(1), [0, 6400 + frame, 0], key);
  }
});

test('the 32nd kill of their own picks a new sigil; a kill something else finished does not count', async (t) => {
  const player = visitor(t, 'red', { kills: 30 });
  World.wear(player, 'ABYSSAL_WHIP');
  await kill(player);
  assert.deepEqual([player.getAttribute(SIGIL), player.getAttribute(KILLS)], ['red', 31]);
  const { random } = Math;
  t.after(() => { Math.random = random; });
  await kill(player, () => { Math.random = () => 0.99; });
  Math.random = random;
  assert.deepEqual([player.getAttribute(SIGIL), player.getAttribute(KILLS)], ['blue', 0]);
  const poisoned = await kill(player, () => {}, { poison: true });
  assert.deepEqual([poisoned.rates, poisoned.ashes, player.getAttribute(KILLS)], [only('none', 0), 1, 0]);
});

test('the Disciple of Yama names the method he wants', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const asked = {
    red: 'with a two-handed melee weapon:', yellow: 'with a special attack:', green: 'with a heavy ranged weapon:',
    purple: 'while it is bound:', blue: 'with a magic spell:',
  };
  const holds = (player, text) => PluginManager.emitNpcDialogueCondition({ player, npcId: 7669, text });
  for (const key of Object.keys(asked)) {
    const player = visitor(t, key);
    assert.deepEqual(Object.keys(asked).filter((each) => holds(player, `If the player is currently required to kill a demon ${asked[each]}`) === true), [key]);
    assert.equal(holds(player, "If the player has completed A Kingdom Divided and has signed Yama's contract:"), true);
    assert.equal(holds(player, "If the player has completed A Kingdom Divided, but has not signed Yama's contract:"), false);
  }
});
