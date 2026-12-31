// Run after `yarn build`: node --test tests/combat-status-death-edges.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { CombatType } = require('../dist/game/content/combat/CombatType');
const { HitDamage } = require('../dist/game/content/combat/hit/HitDamage');
const { HitMask } = require('../dist/game/content/combat/hit/HitMask');
const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');
const { AccuracyFormulasDpsCalc } = require('../dist/game/content/combat/formula/AccuracyFormulasDpsCalc');
const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
const { DamageFormulas } = require('../dist/game/content/combat/formula/DamageFormulas');
const { Equipment } = require('../dist/game/model/container/impl/Equipment');
const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
});

const method = { type: () => CombatType.MELEE, accuracyDefenceType: () => undefined };

let nextImpactIndex = 2000;
function impactFixture(t, npcId = undefined) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { NpcIdentifiers } = require('../dist/util/NpcIdentifiers');
  const { Location } = require('../dist/game/model/Location');
  const { TaskManager } = require('../dist/game/task/TaskManager');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), new Location(3222, 3218));
  p.setIndex(nextImpactIndex++); p.setUsername('impactdialogue'); p.setRegistered(true);
  p.setHitpoints(10); p.setNeedsPlacement(false); p.setAutoRetaliate(false);
  const attacker = NPC.create(npcId ?? NpcIdentifiers.MAN, new Location(3223, 3218));
  attacker.setIndex(nextImpactIndex++); attacker.setRegistered(true);
  const connection = new ClientConnection(channel); connection.player = p;
  t.after(() => {
    p.getPacketSender().sendInterfaceRemoval(); p.setRegistered(false); attacker.setRegistered(false);
    p.getCombat().getHitQueue().clear(); TaskManager.cancelTasks(p.getIndex());
  });
  return {
    p,
    hit(damage = 1, applied) {
      const hit = new PendingHit(attacker, p, method, {
        damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
      });
      if (applied) hit.getHits()[0].onApplied(applied);
      assert.equal(hit.getTotalDamage(), damage);
      CombatFactory.executeHit(hit);
      p.getCombat().getHitQueue().process(1);
    },
    async resume(widgetId, childIndex = -1) {
      await connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex }]);
      connection.processTurnPackets();
    },
  };
}

function impactConversation(p, kind, reward) {
  const { DialogueChainBuilder } = require('../dist/game/model/dialogues/builders/DialogueChainBuilder');
  const { NpcDialogue } = require('../dist/game/model/dialogues/entries/impl/NpcDialogue');
  const { PlayerDialogue } = require('../dist/game/model/dialogues/entries/impl/PlayerDialogue');
  const { OptionDialogue } = require('../dist/game/model/dialogues/entries/impl/OptionDialogue');
  const { ActionDialogue } = require('../dist/game/model/dialogues/entries/impl/ActionDialogue');
  const { NpcIdentifiers } = require('../dist/util/NpcIdentifiers');
  const entry = kind === 'choice' ? new OptionDialogue(0, { executeOption: reward }, 'Accept')
    : kind === 'player' ? new PlayerDialogue(0, 'Let me finish speaking.')
    : new NpcDialogue(0, NpcIdentifiers.MAN, 'Let me finish speaking.');
  p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(entry, new ActionDialogue(1, { execute: reward })), {});
  return kind === 'choice' ? OptionDialogue.OPTIONS_WIDGET_ID : (p.getPacketSender().getChatboxGroupId() << 16) | 5;
}

for (const [kind, damage] of [['npc', 1], ['player', 1], ['choice', 1], ['npc', 0]]) {
  test(`a real ${damage}-damage melee hit closes ${kind} chatbox dialogue and rejects its stale native continuation`, async t => {
    const f = impactFixture(t);
    let rewards = 0;
    const widget = impactConversation(f.p, kind, () => rewards++);
    assert.equal(f.p.busy(), false, 'ordinary chatbox dialogue does not block ordinary actions');
    assert.equal(f.p.getPacketSender().hasInterruptibleInterface(), true);
    f.hit(damage);
    assert.equal(f.p.getHitpoints(), 10 - damage, 'the real hit queue applies damage');
    assert.equal(f.p.getDialogueManager().getCurrent(), undefined);
    assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1);
    await f.resume(widget, kind === 'choice' ? 1 : -1);
    assert.equal(rewards, 0, 'the cancelled conversation cannot award anything');
  });
}

test('a hit leaves the developer dialogue exception intact', t => {
  const { PlayerRights } = require('../dist/game/model/rights/PlayerRights');
  const { MORTAL_DEVELOPER_ATTRIBUTE } = require('../dist/game/entity/impl/Mobile');
  const f = impactFixture(t);
  f.p.setRights(PlayerRights.DEVELOPER);
  f.p.setAttribute(MORTAL_DEVELOPER_ATTRIBUTE, true);
  impactConversation(f.p, 'npc', () => {});
  const original = f.p.getDialogueManager().getCurrent();
  f.hit();
  assert.equal(f.p.getHitpoints(), 9);
  assert.equal(f.p.getDialogueManager().getCurrent(), original);
});

for (const status of ['TRADING', 'DUELING']) {
  test(`a hit still removes interfaces while ${status.toLowerCase()}`, t => {
    const { PlayerStatus } = require('../dist/game/model/PlayerStatus');
    const f = impactFixture(t);
    impactConversation(f.p, 'npc', () => {});
    f.p.setStatus(PlayerStatus[status]);
    assert.equal(f.p.busy(), true);
    f.hit();
    assert.equal(f.p.getHitpoints(), 9);
    assert.equal(f.p.getStatus(), PlayerStatus.NONE);
    assert.equal(f.p.getDialogueManager().isActive(), false);
  });
}

test('a later dialogue opened by the applied-hit callback survives the older dialogue interruption', async t => {
  const f = impactFixture(t);
  let oldRewards = 0;
  const oldWidget = impactConversation(f.p, 'npc', () => oldRewards++);
  let later, appliedDamage, oldActive;
  f.hit(1, lost => {
    appliedDamage = lost;
    oldActive = f.p.getDialogueManager().isActive();
    impactConversation(f.p, 'player', () => {});
    later = f.p.getDialogueManager().getCurrent();
  });
  assert.equal(appliedDamage, 1);
  assert.equal(oldActive, false, 'the old interface closes before damage callbacks');
  assert.ok(later, 'the real applied-hit callback opens its own dialogue');
  assert.equal(f.p.getHitpoints(), 9);
  assert.equal(f.p.getDialogueManager().getCurrent(), later);
  await f.resume(oldWidget);
  assert.equal(f.p.getDialogueManager().getCurrent(), later, 'the old widget cannot resume a different chatbox');
  assert.equal(oldRewards, 0);
});

test('an untargetable cutscene keeps its dialogue and takes no queued attack damage', t => {
  const f = impactFixture(t);
  impactConversation(f.p, 'npc', () => {});
  const original = f.p.getDialogueManager().getCurrent();
  f.p.setUntargetable(true);
  f.hit();
  assert.equal(f.p.getHitpoints(), 10);
  assert.equal(f.p.getDialogueManager().getCurrent(), original);
});

for (const type of [0, 1, 3]) test(`combat respects the interruption policy for a tracked type-${type} sub-interface`, t => {
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const { OptionDialogue } = require('../dist/game/model/dialogues/entries/impl/OptionDialogue');
  const f = impactFixture(t), sender = f.p.getPacketSender();
  const target = CacheDefinitions.getComponentId('toplevel:mainmodal');
  assert.ok(Number.isInteger(target), 'the modal target exists in the active cache');
  sender.sendSubInterface(target, OptionDialogue.OPTIONS_WIDGET_ID >>> 16, type);
  assert.equal(f.p.busy(), false, 'a tracked sub-interface need not set the legacy main interface ID');
  const close = t.mock.method(sender, 'sendInterfaceRemoval');
  f.hit();
  assert.equal(f.p.getHitpoints(), 9);
  assert.equal(close.mock.callCount(), type === 1 ? 0 : 1, 'passive overlays stay open; modal types close');
  assert.equal(sender.hasInterruptibleInterface(), false);
});

for (const kind of ['amount', 'text']) test(`a hit drops an Enter ${kind} prompt with no interface open, as walking does`, t => {
  const f = impactFixture(t), sender = f.p.getPacketSender();
  const answers = [];
  let cancelled = 0;
  if (kind === 'amount') {
    f.p.setEnteredAmountAction({ execute: amount => answers.push(amount), cancel: () => cancelled++ });
    sender.sendEnterAmountPrompt('Enter amount:');
  } else {
    f.p.setEnteredSyntaxAction({ execute: text => answers.push(text) });
    sender.sendEnterInputPrompt('Enter name:');
  }
  assert.equal(sender.hasInterruptibleInterface(), false, 'a bare prompt is not an interface');
  assert.equal(sender.hasInputPrompt(), true);
  f.hit();
  assert.equal(f.p.getHitpoints(), 9);
  assert.equal(sender.hasInputPrompt(), false, 'the waiting answer is dropped');
  assert.equal(f.p.getEnteredAmountAction(), null);
  assert.equal(f.p.getEnteredSyntaxAction(), null);
  assert.equal(cancelled, kind === 'amount' ? 1 : 0);
  assert.deepEqual(answers, []);
});

function npc(hitpoints = 100) {
  const entity = {
    hitpoints,
    isPlayer: () => false,
    isNpc: () => true,
    getHitpoints: () => entity.hitpoints,
  };
  return entity;
}

function withMaxHit(maxHit, action) {
  const original = DamageFormulas.sourceMaxHit;
  DamageFormulas.sourceMaxHit = () => maxHit;
  try {
    return action();
  } finally {
    DamageFormulas.sourceMaxHit = original;
  }
}

function player({ hitpoints = 99, shield = -1 } = {}) {
  const prayers = [];
  const entity = {
    hitpoints,
    prayers,
    isPlayer: () => true,
    isNpc: () => false,
    getHitpoints: () => entity.hitpoints,
    getAsPlayer: () => entity,
    getPrayerActive: () => prayers,
    getEquipment: () => ({
      getItems: () => Array.from({ length: 14 }, () => ({ getId: () => shield })),
    }),
    performGraphic() {},
  };
  return entity;
}

test('a heal after the roll but before impact keeps an already-rolled hit non-lethal', () => {
  const attacker = npc();
  const target = npc(10);
  const original = CombatFactory.getHitDamage;
  CombatFactory.getHitDamage = () => new HitDamage(20, HitMask.RED);
  try {
    const hit = new PendingHit(attacker, target, method, {
      rollAccuracy: false,
      experience: false,
      handleAfterHitEffects: false,
    });
    assert.equal(hit.getTotalDamage(), 10, 'the roll is capped to the 10 HP held when it was made');
    target.hitpoints = 20; // tick-eat before the hit lands
    assert.equal(hit.getTotalDamage(), 10, 'healing does not reroll the hit');
    assert.ok(target.hitpoints - hit.getTotalDamage() > 0, 'the capped roll cannot kill the healed target');
  } finally {
    CombatFactory.getHitDamage = original;
  }
});

test('protection prayer is read when the hit lands, not when its damage was rolled', withMaxHit(20, () => {
  const target = player();
  const hit = new PendingHit(npc(), target, method, { damage: 20, rollAccuracy: false, experience: false });
  assert.equal(hit.getTotalDamage(), 20, 'the roll itself is not reduced');

  target.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
  CombatFactory.applyHitTimeDefences(hit);
  assert.equal(hit.getTotalDamage(), 0, 'a prayer flicked on before impact blocks the hit');

  const prayingTarget = player();
  prayingTarget.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
  const flickedOff = new PendingHit(npc(), prayingTarget, method, { damage: 20, rollAccuracy: false, experience: false });
  assert.equal(flickedOff.getTotalDamage(), 20, 'a prayer active at roll time is not banked into the hit');
  prayingTarget.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = false;
  CombatFactory.applyHitTimeDefences(flickedOff);
  assert.equal(flickedOff.getTotalDamage(), 20, 'turning the prayer off before impact leaves the hit unprotected');
}));

test('Elysian is evaluated at impact and still cuts the landing hit', withMaxHit(20, () => {
  const target = player({ shield: ItemIdentifiers.ELYSIAN_SPIRIT_SHIELD });
  const hit = new PendingHit(npc(), target, method, { damage: 20, rollAccuracy: false, experience: false });
  assert.equal(hit.getTotalDamage(), 20, 'the shield waits for impact');

  const originalRandom = Math.random;
  Math.random = () => 0.5;
  try {
    CombatFactory.applyHitTimeDefences(hit);
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(hit.getTotalDamage(), 15, 'the 70% Elysian proc cuts 25% when the hit lands');
}));

/** A player-against-player hit whose roll is `roll`, on a target praying Protect from Melee with `hitpoints` left. */
function prayedPvpHit(roll, hitpoints, { shield = -1 } = {}) {
  const target = player({ hitpoints, shield });
  target.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
  const attacker = Object.assign(player(), { getFightType: () => ({ getBonusType: () => 0 }) });
  return new PendingHit(attacker, target, method, {
    damage: roll, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
  });
}

test('a protection prayer between players takes 40% of the roll, not of the roll capped to the health left', () => {
  // Wiki (Protection prayers): "Protection Prayers only provide a 40% damage reduction in PVP."
  for (const [roll, hitpoints, capped, dealt] of [
    [20, 1, 1, 1],   // floor(20 * 0.6) = 12, capped to the 1 health left: the hit kills
    [20, 2, 2, 2],
    [20, 10, 10, 10],
    [20, 15, 15, 12],
    [5, 10, 5, 3],   // nothing was capped: 40% off the roll, rounded down
    [1, 1, 1, 0],    // a roll of 1 is still rounded down to nothing
  ]) {
    const hit = prayedPvpHit(roll, hitpoints);
    assert.equal(hit.getTotalDamage(), capped, `a ${roll} is capped to ${hitpoints} health when rolled`);
    CombatFactory.applyProtectionPrayer(hit);
    assert.equal(hit.getTotalDamage(), dealt, `a ${roll} through the prayer on ${hitpoints} health deals ${dealt}`);
    CombatFactory.applyProtectionPrayer(hit);
    assert.equal(hit.getTotalDamage(), dealt, 'the prayer is applied once');
  }
});

test('a praying player on 1 health dies to another player\'s hit through the hit queue', t => {
  const { p } = impactFixture(t);
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Location } = require('../dist/game/model/Location');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const attacker = new Player(new PlayerSession(channel), new Location(3223, 3218));
  attacker.setIndex(nextImpactIndex++); attacker.setUsername('prayerkiller'); attacker.setRegistered(true);
  attacker.setNeedsPlacement(false);
  t.after(() => attacker.setRegistered(false));
  p.setHitpoints(1);
  p.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
  t.after(() => { p.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = false; });

  const hit = new PendingHit(attacker, p, method, {
    damage: 20, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
  });
  CombatFactory.addPendingHit(hit);
  assert.equal(hit.getTotalDamage(), 1, 'the prayer leaves the hit its 1 health');
  p.getCombat().getHitQueue().process(require('../dist/game/World').World.getProcessCycle() + 1);
  assert.equal(p.getHitpoints(), 0, 'the hit kills');
});

test('a full Justiciar wearer on 1 health dies to a larger hit: the reduction comes off the roll, not the capped hit', t => {
  // Wiki (Justiciar armour): incoming damage is reduced by bonus/3000 of it, a minimum of 1. A 20 rolled at 1
  // health was capped to 1 at the roll, and the minimum 1 off that left every larger hit doing nothing.
  const { p } = impactFixture(t);
  const Effects = require('../dist/game/content/combat/EquipmentEffects');
  const justiciar = require('../plugins/combat/effects/JusticiarArmour.EquipmentEffects');
  justiciar({ registerIncomingDamageModifier: Effects.registerIncomingDamageModifier, onCustomEvent: () => {} });
  const { Item } = require('../dist/game/model/Item');
  for (const [slot, id] of [[Equipment.HEAD_SLOT, ItemIdentifiers.JUSTICIAR_FACEGUARD],
    [Equipment.BODY_SLOT, ItemIdentifiers.JUSTICIAR_CHESTGUARD], [Equipment.LEG_SLOT, ItemIdentifiers.JUSTICIAR_LEGGUARDS]]) {
    p.getEquipment().setItem(slot, new Item(id));
  }
  p.getBonusManager?.()?.update?.(p);
  const attacker = require('../dist/game/entity/impl/npc/NPC').NPC.create(
    require('../dist/util/NpcIdentifiers').NpcIdentifiers.MAN, p.getLocation().clone());
  attacker.setIndex(nextImpactIndex++); attacker.setRegistered(true);
  t.after(() => attacker.setRegistered(false));
  let cycle = 2000;
  const land = (damage) => {
    const hit = new PendingHit(attacker, p, method,
      { damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
    CombatFactory.executeHit(hit);
    p.getCombat().getHitQueue().process(cycle++);
  };
  p.setHitpoints(50);
  land(20);
  assert.ok(p.getHitpoints() > 30 && p.getHitpoints() < 50, `a 20 is reduced, not removed: ${p.getHitpoints()}`);
  p.setHitpoints(1);
  land(20);
  assert.equal(p.getHitpoints(), 0, 'a reduced 20 is still lethal on 1 health');
});

test('a Rondache wearer on 2 health dies to a larger hit: its flat armour comes off the roll, not the capped hit', t => {
  // Wiki (Rondache): +2 flat armour. A 20 rolled at 2 health was capped to 2 at the roll, and
  // taking 2 off that capped amount left every larger hit doing nothing.
  const { p } = impactFixture(t);
  const Effects = require('../dist/game/content/combat/EquipmentEffects');
  const { CombatSpecial } = require('../dist/game/content/combat/CombatSpecial');
  const rondache = require('../plugins/combat/effects/Rondache.EquipmentEffects');
  rondache({ core: { Equipment, ItemIdentifiers, CombatSpecial }, registerIncomingDamageModifier: Effects.registerIncomingDamageModifier });
  p.getEquipment().setItem(Equipment.SHIELD_SLOT, new (require('../dist/game/model/Item').Item)(ItemIdentifiers.RONDACHE));
  const attacker = require('../dist/game/entity/impl/npc/NPC').NPC.create(
    require('../dist/util/NpcIdentifiers').NpcIdentifiers.MAN, p.getLocation().clone());
  attacker.setIndex(nextImpactIndex++); attacker.setRegistered(true);
  t.after(() => attacker.setRegistered(false));
  let cycle = 1000;
  const land = (damage) => {
    const hit = new PendingHit(attacker, p, method,
      { damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
    CombatFactory.executeHit(hit);
    p.getCombat().getHitQueue().process(cycle++);
  };
  p.setHitpoints(10);
  land(2);
  assert.equal(p.getHitpoints(), 10, 'a 2 is all flat armour');
  land(5);
  assert.equal(p.getHitpoints(), 7, 'a 5 deals 3');
  p.setHitpoints(2);
  land(20);
  assert.equal(p.getHitpoints(), 0, 'a 20 less 2 is still lethal on 2 health');
  assert.equal(rondache.charges(p), 6, 'each hit charged the 2 it took');
});

test('the splats of one hit share the health the prayer leaves', () => {
  // Two rolls of 10 on 10 health: unprotected the first takes all 10. Through the prayer each is a 6,
  // and the second is capped to the 4 the first leaves.
  const target = player({ hitpoints: 10 });
  target.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
  const splats = [new HitDamage(10, HitMask.RED), new HitDamage(10, HitMask.RED)];
  let left = 10;
  for (const splat of splats) { splat.capTo(left); left -= splat.getDamage(); }
  assert.deepEqual(splats.map(splat => splat.getDamage()), [10, 0]);
  const hit = {
    getHits: () => splats, getAttacker: () => player(), getTarget: () => target,
    getCombatType: () => CombatType.MELEE,
  };
  CombatFactory.applyProtectionPrayer(hit);
  assert.deepEqual(splats.map(splat => splat.getDamage()), [6, 4]);
  assert.equal(splats[1].getHitmask(), HitMask.RED, 'the second splat is a hit again');
});

test('a two-splat hit rolled on a praying player shares the health left', () => {
  const target = player({ hitpoints: 10 });
  target.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
  const attacker = Object.assign(player(), { isSpecialActivated: () => false, getAttribute: () => undefined });
  const original = CombatFactory.getHitDamage;
  CombatFactory.getHitDamage = () => new HitDamage(10, HitMask.RED);
  try {
    const hit = new PendingHit(attacker, target, method, {
      hitAmount: 2, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
    });
    assert.deepEqual(hit.getHits().map(splat => splat.getDamage()), [10, 0]);
    CombatFactory.applyProtectionPrayer(hit);
    assert.deepEqual(hit.getHits().map(splat => splat.getDamage()), [6, 4]);
    assert.equal(hit.getTotalDamage(), 10);
  } finally {
    CombatFactory.getHitDamage = original;
  }
});

test('a protection prayer still blocks an NPC\'s capped hit outright', () => withMaxHit(20, () => {
  const target = player({ hitpoints: 1 });
  target.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
  const hit = new PendingHit(npc(), target, method, { damage: 20, rollAccuracy: false, experience: false });
  CombatFactory.applyHitTimeDefences(hit);
  assert.equal(hit.getTotalDamage(), 0);
}));

test('the Elysian spirit shield cuts the roll, so a hit capped to 1 health still lands', () => withMaxHit(20, () => {
  const originalRandom = Math.random;
  Math.random = () => 0.5;
  try {
    const lone = new PendingHit(npc(), player({ hitpoints: 1, shield: ItemIdentifiers.ELYSIAN_SPIRIT_SHIELD }), method,
      { damage: 20, rollAccuracy: false, experience: false });
    CombatFactory.applyHitTimeDefences(lone);
    assert.equal(lone.getTotalDamage(), 1, 'floor(20 * 0.75) = 15, capped to 1');

    // Prayer, then the shield, each rounding down: 20 -> 12 -> 9, capped to the 10 health at the roll.
    const both = prayedPvpHit(20, 10, { shield: ItemIdentifiers.ELYSIAN_SPIRIT_SHIELD });
    CombatFactory.applyHitTimeDefences(both);
    assert.equal(both.getTotalDamage(), 9);
  } finally {
    Math.random = originalRandom;
  }
}));

test('a capped splat keeps its roll only until something else sets its damage', () => {
  const cut = new HitDamage(20, HitMask.RED);
  cut.capTo(5);
  cut.multiplyDamage(0.5);
  assert.equal(cut.getDamage(), 5, 'half of the 20 rolled, capped to 5 again');
  cut.multiplyDamage(0.5);
  assert.equal(cut.getDamage(), 5, 'the roll is scaled each time: 20 -> 10 -> 5');
  cut.multiplyDamage(0.5);
  assert.equal(cut.getDamage(), 2, 'below the cap the splat is an ordinary one');
  cut.multiplyDamage(4);
  assert.equal(cut.getDamage(), 8, 'and nothing holds it to the old cap');

  const replaced = new HitDamage(20, HitMask.RED);
  replaced.capTo(5);
  replaced.setDamage(4);
  replaced.multiplyDamage(0.5);
  assert.equal(replaced.getDamage(), 2, 'a set damage forgets the roll');

  const raised = new HitDamage(20, HitMask.RED);
  raised.capTo(5);
  raised.multiplyDamage(2);
  assert.equal(raised.getDamage(), 5, 'a capped splat cannot be scaled past its cap');

  const unlimited = new HitDamage(20, HitMask.RED);
  unlimited.capTo(Infinity);
  unlimited.capTo(NaN);
  assert.equal(unlimited.getDamage(), 20, 'a limit that is no number caps nothing');
});

test('dying clears the actor cache; a later roll starts from fresh effective levels', () => {
  const cache = AccuracyFormulasDpsCalc.rollCache;
  const entity = {};
  cache.set(entity, { cycle: 1, defenceLevel: 99, defenseMeleeRolls: new Map() });
  assert.equal(cache.has(entity), true);

  CombatFactory.clearHitRollCache(entity);
  assert.equal(cache.has(entity), false, 'the dead actor no longer reuses its cached levels');
});

test('the dying event fires during the death animation, before respawning', t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerDeathTask } = require('../dist/game/task/impl/PlayerDeath');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const victim = new Player(null), killer = new Player(null);
  const order = [];
  t.mock.method(victim.getCombat(), 'getKiller', () => killer);
  t.mock.method(victim, 'getPacketSender', () => ({
    sendConfig() {}, sendInterfaceRemoval() {}, sendDestination() {},
    sendJingle(id) { order.push('jingle:' + id); },
  }));
  t.mock.method(victim, 'sendMessage', message => order.push('message:' + message));
  t.mock.method(victim, 'performAnimation', animation => {
    assert.equal(animation.getId(), 836);
    order.push('animation');
  });
  t.mock.method(victim, 'moveTo', () => order.push('respawn'));
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => {
    if (name === 'window-items:hold') return void order.push('hold');
    if (name === 'player:death-dangerous') return void order.push('judged');
    if (name === 'player:death-held') return void order.push('held');
    assert.ok(name === 'player:death-began' || name === 'player:dying', name);
    assert.equal(event.player, victim);
    assert.equal(event.killer, killer);
    order.push(name === 'player:dying' ? 'dying' : 'began');
  });
  const task = new PlayerDeathTask(victim);
  assert.deepEqual(order, ['began', 'judged'], 'the death begins and is judged on the killing blow, before the animation');
  task.execute();
  // The message and jingle 90 wait for the respawn tick (0277f01c0; rsprox 426: animation 836 at tick 1131, the
  // message at 1135), so the animation tick holds only the animation and the dying event.
  assert.deepEqual(order, ['began', 'judged', 'hold', 'held', 'animation', 'dying']);
});

test('ordinary death completes four ticks after animation, preserving final lifecycle order', t => {
  // Local-player deaths in rsprox 426, 1084, 1085 and 2508 all respawn at animation tick + 4.
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerDeathTask } = require('../dist/game/task/impl/PlayerDeath');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { GameConstants } = require('../dist/game/GameConstants');
  const victim = new Player(null);
  const order = [];
  const sender = new Proxy({}, {
    get: (_target, key) => key === 'sendJingle' ? id => (order.push('jingle:' + id), sender) : () => sender,
  });
  t.mock.method(victim, 'getPacketSender', () => sender);
  t.mock.method(victim, 'sendMessage', message => order.push('message:' + message));
  t.mock.method(victim, 'performAnimation', animation => {
    assert.equal(animation.getId(), 836);
    order.push('animation');
  });
  t.mock.method(victim, 'resetAttributes', () => order.push('reset'));
  t.mock.method(victim, 'moveTo', () => order.push('respawn'));
  t.mock.method(PluginManager, 'emitShouldDropItemsOnDeath', () => false);
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => {
    if (name === 'player:dying') order.push('dying');
    if (name === 'player:death-bones') event.allow = false;
    if (name === 'player:respawn') order.push('respawn-policy');
  });
  t.mock.method(PluginManager, 'emitPlayerDefeated', () => order.push('defeated'));
  t.mock.method(PluginManager, 'emitPlayerDeath', () => { order.push('death'); return false; });
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, 'requestSave', (_player, reason) => order.push('save:' + reason));
  const task = new PlayerDeathTask(victim);
  task.execute();
  assert.deepEqual(order, ['animation', 'dying']);
  assert.equal(victim.getMovementQueue().isMovementBlocked(), true);
  assert.equal(victim.isUntargetable(), true);
  for (let elapsed = 1; elapsed < 4; elapsed++) {
    task.execute();
    assert.deepEqual(order, ['animation', 'dying'], 'no completion at animation tick + ' + elapsed);
  }
  task.execute();
  // The respawn tick opens with the death message and jingle 90 (rsprox 426, 431, 732, 1084, 1085).
  assert.deepEqual(order, ['animation', 'dying', 'message:Oh dear, you are dead!', 'jingle:90', 'reset', 'defeated',
    'save:death', 'death', 'respawn-policy', 'respawn', 'save:respawn']);
});

test("a plugin's onPlayerBeforeDeath message replaces the death line on the respawn tick, with the jingle", t => {
  // Fight Cave, Inferno and TzHaar-Ket-Rak deaths print "You have been defeated!" (rsprox 227/00075, 227/04308).
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { TaskManager } = require('../dist/game/task/TaskManager');
  const victim = new Player(null);
  const order = [];
  const sender = new Proxy({}, {
    get: (_target, key) => key === 'sendJingle' ? id => (order.push('jingle:' + id), sender) : () => sender,
  });
  t.mock.method(victim, 'getPacketSender', () => sender);
  t.mock.method(victim, 'sendMessage', message => order.push('message:' + message));
  t.mock.method(victim, 'performAnimation', () => {});
  t.mock.method(victim, 'moveTo', () => {});
  t.mock.method(PluginManager, 'emitPlayerBeforeDeath', event => { event.message = 'You have been defeated!'; return false; });
  t.mock.method(PluginManager, 'emitShouldDropItemsOnDeath', () => false);
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => { if (name === 'player:death-bones') event.allow = false; });
  t.mock.method(PluginManager, 'emitPlayerDeath', () => true);
  let task = null;
  t.mock.method(TaskManager, 'submit', submitted => { task = submitted; });
  victim.appendDeath();
  assert.ok(task, 'the death task was submitted');
  for (let tick = 0; tick < 20 && !order.includes('jingle:90'); tick++) task.execute();
  assert.deepEqual(order.slice(0, 2), ['message:You have been defeated!', 'jingle:90']);
  assert.ok(!order.includes('message:Oh dear, you are dead!'));
});

test('attack-started observers run only after permission succeeds, for every combat style', t => {
  const { Combat } = require('../dist/game/content/combat/Combat');
  const { CanAttackResponse } = require('../dist/game/content/combat/CombatFactory');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const attacker = { isPlayer: () => false, isNpc: () => false, isSpecialActivated: () => false };
  const target = { getCombat: () => ({ getAttacker: () => attacker }) };
  const combat = new Combat(attacker);
  const order = [];
  let allowed = false;
  t.mock.method(CombatFactory, 'canAttack', () => allowed ? CanAttackResponse.CAN_ATTACK : CanAttackResponse.CANT_ATTACK);
  t.mock.method(combat, 'handleAttackDenied', () => {});
  t.mock.method(combat, 'expectAttackAnimation', () => {});
  t.mock.method(combat, 'attackTiming', () => ({}));
  let method = null;
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => {
    assert.deepEqual(event, { attacker, target, method }, 'names the method making the swing');
    if (name === 'combat:attack-finished') return order.push('finished');
    assert.equal(name, 'combat:attack-started');
    order.push('event');
  });
  for (const type of [CombatType.MELEE, CombatType.RANGED, CombatType.MAGIC]) {
    method = {
      type: () => type, onCombatBegan() {}, finished() {}, hits: () => [],
      start: () => order.push('attack'),
    };
    allowed = false;
    assert.equal(combat.executeAttack(method, target, true, 0, false), false);
    allowed = true;
    assert.equal(combat.executeAttack(method, target, true, 0, false), true);
  }
  assert.deepEqual(order, ['event', 'attack', 'finished', 'event', 'attack', 'finished', 'event', 'attack', 'finished']);
});

test('both player and NPC death clear their roll cache before the death task runs', () => {
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { TaskManager } = require('../dist/game/task/TaskManager');

  const cleared = [];
  const originalClear = CombatFactory.clearHitRollCache;
  const originalSubmit = TaskManager.submit;
  CombatFactory.clearHitRollCache = (entity) => cleared.push(entity);
  TaskManager.submit = () => {};
  try {
    const npcActor = { isDying: false };
    NPC.prototype.appendDeath.call(npcActor);
    assert.deepEqual(cleared, [npcActor], 'NPC death forgets its rolls');

    const playerActor = {
      isDying: false,
      getCombat: () => ({ getRecentDamagerEntries: () => [], getKiller: () => null }),
    };
    Player.prototype.appendDeath.call(playerActor);
    assert.deepEqual(cleared, [npcActor, playerActor], 'player death forgets its rolls');
  } finally {
    CombatFactory.clearHitRollCache = originalClear;
    TaskManager.submit = originalSubmit;
  }
});


test('Dampen weakness preserves lethal capped rolls before Elysian reduction', () => withMaxHit(30, () => {
  const originalRandom = Math.random;
  Math.random = () => 0.5;
  try {
    for (const hp of [1, 2, 3, 10]) {
      const target = player({ hitpoints: hp, shield: ItemIdentifiers.ELYSIAN_SPIRIT_SHIELD });
      target.getPrayerActive()[PrayerHandler.DAMPEN_MAGIC] = true;
      const hit = new PendingHit(npc(), target, method, { damage: 30, rollAccuracy: false, experience: false });
      CombatFactory.applyHitTimeDefences(hit);
      assert.equal(hit.getTotalDamage(), hp, `lethal roll stays lethal at ${hp} HP`);
    }
  } finally { Math.random = originalRandom; }
}));

test('an auto-retaliate swing closes a chatbox dialogue opened after the hit (#11437)', t => {
  const { TaskManager } = require('../dist/game/task/TaskManager');
  const f = impactFixture(t, require("../dist/util/NpcIdentifiers").NpcIdentifiers.GOBLIN);
  f.p.setAutoRetaliate(true);
  f.hit();
  assert.equal(f.p.getHitpoints(), 9);
  impactConversation(f.p, 'npc', () => {});
  assert.equal(f.p.getPacketSender().hasInterruptibleInterface(), true);
  TaskManager.process(); TaskManager.process();
  assert.ok(f.p.getCombat().getTarget(), 'the player fights back');
  assert.equal(f.p.getDialogueManager().getCurrent(), undefined);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1);
});
