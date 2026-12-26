// Run after `yarn build`: node --test tests/canifis-werewolves-turn-back.test.cjs
// A Canifis citizen that became a werewolf is a citizen again 499 ticks after the change, at home and unhurt, whatever the
// fight was doing, and all along the same NPC under the same index (rsprox 365, 1850 and 91:
// plugins/npcs/CanifisCitizens.plugin.js). Real Attack clicks, every plugin loaded.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const { ArceuusThralls } = require("../dist/game/content/combat/magic/ArceuusThralls");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Cannon = require("../plugins/items/dwarfcannon/Firing.DwarfCannon");
const Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
const GridWeapons = require("../plugins/modes/gridmaster/Weapons.GridMaster");
const Guardian = require("../plugins/modes/leaguerelics/Guardian.LeagueRelics");
const Minion = require("../plugins/modes/leaguerelics/Minion.LeagueRelics");

const WEREWOLF_TICKS = 499;
/** Two citizens, and where they are placed (data/definitions/npc-spawns.json): Alexis upstairs. */
const BORIS = { human: 2613, wolf: 2593, home: [3489, 3490, 0] };
const ALEXIS = { human: 2623, wolf: 2603, home: [3499, 3474, 1] };
const HOME = BORIS.home;
const FAR_AWAY = [3222, 3218, 0];

const citizens = (s) => [...s.core.World.getNpcs()].filter((npc) => npc?.getRealId?.() === s.who.human);
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const move = (s, player, [x, y, z = 0]) => player.moveTo(new s.core.Location(x, y, z));
const beside = (npc) => [at(npc)[0] + 1, at(npc)[1], at(npc)[2]];

/** An Attack click as a client sends it: the index and the option's place, whatever has become of the NPC since. */
function attack(s, npc, player = s.player) {
  const { actions } = s.core.CacheDefinitions.getNpc(npc.getId());
  assert.equal(dispatchClientMessages(player, [{ type: "npc_option", index: s.index, clickType: actions.indexOf("Attack") + 1 }]), true);
}
/** A spell cast on the NPC from the spellbook, as a client sends it. */
function cast(s, name) {
  const spell = s.core.CacheDefinitions.getSpellByName(name);
  dispatchClientMessages(s.player, [{ type: "spell_on_npc", targetIndex: s.index, spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId }]);
}
/** The special attack of the weapon in hand. */
function special(s, wolf) {
  s.player.setSpecialPercentage(100);
  CombatSpecial.activate(s.player);
  attack(s, wolf);
}
/** From here on a character of this league; before, they were far away, in an area it never opens. */
function join(player, league) {
  player.setProfile("league");
  player.setAttribute("league:type", league);
}
/** Attacks until the citizen changes. */
async function change(s, npc, player = s.player) {
  attack(s, npc, player);
  for (let i = 0; i < 20 && npc.getId() !== s.who.wolf; i++) await s.step(1);
  assert.equal(npc.getId(), s.who.wolf, "the blow makes a werewolf");
  s.changed = s.core.World.getProcessCycle();
}

/** A weak player beside the citizen, who has just become a werewolf at a blow of theirs; another player is far away. */
async function werewolf(t, setup = {}, who = BORIS) {
  const [x, y, z] = who.home;
  const s = await scenario(t, { at: [x + 1, y, z], skills: { hitpoints: 99 }, ...setup });
  s.other = (await scenario(t, { at: FAR_AWAY, skills: { hitpoints: 99 } })).player;
  s.who = who;
  const wolf = s.core.NPC.create(who.human, new s.core.Location(x, y, z));
  wolf.getMovementCoordinator().setRadius(5);
  s.core.World.getNpcs().add(wolf);
  s.index = wolf.getIndex();
  t.after(() => {
    // One that is dying comes back first, so that it doesn't in the next test.
    for (let i = 0; i < 100; i++) s.core.World.process();
    for (const left of citizens(s)) s.core.World.getNpcs().remove(left);
  });
  s.players = [s.player, s.other];
  // Watched, so that a region is awake while one of them is there and asleep otherwise, as for real players.
  for (const player of s.players) player.getSession().addFrameTap(() => {});
  move(s, s.player, FAR_AWAY);
  move(s, s.player, [x + 1, y, z]);
  /** Ticks with the players kept alive; the fight goes on by itself. */
  s.step = async (n, each = () => {}) => {
    for (let i = 0; i < n; i++) {
      for (const player of s.players) player.setHitpoints(99);
      each(i);
      await s.ticks(1);
    }
  };
  /** Until `n` ticks after the change. */
  s.until = (n, each) => s.step(s.changed + n - s.core.World.getProcessCycle(), each);
  await s.step(1);
  await change(s, wolf);
  return { s, wolf };
}

const isWolf = (s, wolf, when) => {
  assert.ok(wolf.isRegistered() && wolf.getId() === s.who.wolf, `${when}: a werewolf`);
  assert.equal(citizens(s).length, 1, `${when}: one in the world`);
};
/** The werewolf is the citizen again, just now: at home, unhurt and out of every fight. */
function isCitizen(s, wolf, when) {
  const all = citizens(s);
  assert.equal(all.length, 1, `${when}: one in the world`);
  const [npc] = all;
  assert.equal(npc.getId(), s.who.human, `${when}: a human`);
  assert.equal(npc.getIndex(), s.index, `${when}: under the same index`);
  assert.ok(npc === wolf, `${when}: the same NPC`);
  assert.deepEqual(at(npc), s.who.home, `${when}: at home`);
  assert.equal(npc.getHitpoints(), 60, `${when}: unhurt`);
  assert.ok(npc.getCombat().getTarget() === null && npc.getCombat().getAttacker() === null, `${when}: out of combat`);
  for (const player of s.players) assert.ok(player.getCombat().getTarget() !== npc && player.getCombat().getAttacker() !== npc, `${when}: nobody fights`);
}
/** Nothing hurts or changes the citizen for a while. */
async function staysCitizen(s, wolf, ticks, when) {
  for (let i = 1; i <= ticks; i++) {
    await s.step(1);
    assert.ok(citizens(s)[0] === wolf && wolf.getId() === s.who.human && wolf.getHitpoints() === 60, `${when}: ${i} ticks on, an unhurt citizen`);
  }
}

test("left alone after one blow, the werewolf is a citizen again 499 ticks after the change, and changes again when attacked", async (t) => {
  const { s, wolf } = await werewolf(t);
  move(s, s.player, FAR_AWAY);
  await s.step(WEREWOLF_TICKS - 1);
  isWolf(s, wolf, "one tick early");
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  await staysCitizen(s, wolf, WEREWOLF_TICKS, "left alone");

  move(s, s.player, beside(wolf));
  await s.step(1);
  await change(s, wolf);
  await s.until(WEREWOLF_TICKS - 1);
  isWolf(s, wolf, "one tick early, the second time");
  await s.step(1);
  isCitizen(s, wolf, "the second time");
});

test("an Attack click that comes in late still finds the citizen, and the next change lasts its own 499 ticks", async (t) => {
  const { s, wolf } = await werewolf(t);
  move(s, s.player, FAR_AWAY);
  await s.until(WEREWOLF_TICKS - 2);
  move(s, s.player, [HOME[0] + 1, HOME[1]]);
  await s.step(2);
  attack(s, wolf);
  for (let i = 0; i < 20 && citizens(s)[0].getId() === BORIS.human; i++) await s.step(1);
  assert.equal(citizens(s)[0].getId(), BORIS.wolf, "the click attacks him");
  s.changed = s.core.World.getProcessCycle();
  await s.until(WEREWOLF_TICKS - 1, () => wolf.setHitpoints(100));
  isWolf(s, wolf, "one tick early");
  await s.step(1);
  isCitizen(s, wolf, "499 ticks after the second change");
});

test("an Attack click handled on the tick it turns back comes to nothing: it is elsewhere on that tick", async (t) => {
  const { s, wolf } = await werewolf(t);
  move(s, s.player, FAR_AWAY);
  await s.until(WEREWOLF_TICKS - 3);
  move(s, wolf, HOME);
  move(s, s.player, beside(wolf));
  await s.step(2);
  attack(s, wolf);
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  await staysCitizen(s, wolf, 20, "afterwards");
});

test("a fight that is still going ends there: blows in between, another player's too, don't put it off", async (t) => {
  const { s, wolf } = await werewolf(t);
  const { other } = s;
  PM.createApi("CanifisTurnBackTest").onCombatHitRoll((roll) => { if (roll.target === wolf) roll.forceAccurate = roll.forceMaxHit = true; });
  const wounds = [];
  const each = () => { wounds.push(100 - wolf.getHitpoints()); wolf.setHitpoints(100); };
  await s.step(200, each);
  assert.ok(wounds.some((wound) => wound > 0), "the first player wounds it");
  move(s, s.player, FAR_AWAY);
  await s.step(20);
  move(s, other, beside(wolf));
  await s.step(1);
  attack(s, wolf, other);
  wounds.length = 0;
  await s.step(WEREWOLF_TICKS - 222, each);
  assert.ok(wounds.some((wound) => wound > 0), "the second player wounds it");
  isWolf(s, wolf, "one tick early");
  assert.ok(other.getCombat().getTarget() === wolf && wolf.getCombat().getTarget() === other, "they are still fighting");
  const blow = new s.core.PendingHit(wolf, other, s.core.CombatFactory.getMethod(wolf), { damage: 50, delay: 0, rollAccuracy: false });
  other.getCombat().getHitQueue().addPendingHit(blow, s.core.World.getProcessCycle() + 2);

  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  assert.equal(other.getCombat().getHitQueue().hasPendingHit(blow), false, "nor does its last blow land");
  await staysCitizen(s, wolf, 20, "nobody goes on");
});

test("a werewolf far from home, at 1 hitpoint, running from its attacker and with everything on it that a fight leaves, comes back without any", async (t) => {
  const { s, wolf } = await werewolf(t);
  const { Skill, TimerKey, CombatFactory, ArceuusSpells: { DARK_LURE_UNTIL } } = s.core;
  move(s, s.player, FAR_AWAY);
  await s.until(WEREWOLF_TICKS - 1);
  move(s, wolf, [HOME[0] + 12, HOME[1] + 3]);
  move(s, s.player, beside(wolf));
  wolf.setHitpoints(1);
  CombatFactory.poisonEntity(wolf, 30, 2);
  CombatFactory.freezeTicks(wolf, 30);
  wolf.setAttribute(DARK_LURE_UNTIL, s.core.World.getProcessCycle() + 102);
  PM.emitCustomEvent("combat:burn", { attacker: s.player, target: wolf, damage: 10 });
  wolf.setCurrentLevels(Skill.DEFENCE, 1);
  wolf.setDefenceBonusOverrides([0, 0, 0, 0, 0]);
  wolf.getMovementCoordinator().retreatFrom(s.player);
  assert.ok(wolf.isVenomed() && wolf.getTimers().has(TimerKey.FREEZE) && wolf.getMovementCoordinator().getRetreatTarget() === s.player);
  const burning = () => { const event = { target: wolf, remaining: 0 }; PM.emitCustomEvent("combat:burn-remaining", event); return event.remaining > 0; };
  assert.ok(burning(), "alight");
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  assert.deepEqual([wolf.isPoisoned(), wolf.isVenomed(), burning(), wolf.getTimers().hasActive(), wolf.getMovementCoordinator().getRetreatTarget()],
    [false, false, false, false, null]);
  assert.equal(wolf.getCurrentLevel(Skill.DEFENCE), wolf.getMaxLevel(Skill.DEFENCE));
  assert.equal(wolf.defenceBonusOverrides, null);
  assert.equal(wolf.getAttribute(DARK_LURE_UNTIL) ?? null, null);
  await staysCitizen(s, wolf, 60, "afterwards");
});

test("upstairs, a citizen comes back upstairs", async (t) => {
  const { s, wolf } = await werewolf(t, {}, ALEXIS);
  move(s, s.player, FAR_AWAY);
  await s.until(WEREWOLF_TICKS - 1);
  move(s, wolf, HOME);
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
});

/** `tiles` north of Boris's home, with nothing in between. */
const north = (tiles) => [HOME[0], HOME[1] + tiles, HOME[2]];
/** What can be on its way to the werewolf as it turns back, and how many ticks before that it is sent. */
const ON_ITS_WAY = {
  "a deadly blow": {
    before: 1,
    send: (s, wolf) => wolf.getCombat().getHitQueue().addPendingDamage([new HitDamage(100, HitMask.RED)]),
    sent: (s, wolf) => wolf.getCombat().getHitQueue().getQueuedDamage() === 100,
  },
  "an arrow": { setup: { equipment: ["Shortbow", ["Bronze arrow", 1000]] }, from: north(6), before: 2, send: (s, wolf) => attack(s, wolf) },
  "a spell": {
    setup: { inventory: [["Mind rune", 100], ["Air rune", 100]] },
    from: north(6),
    before: 2,
    send: (s) => cast(s, "Wind Strike"),
  },
  "a cannonball": {
    from: north(6),
    before: 1,
    send: (s, wolf) => Cannon.shoot({ centre: new s.core.Location(...north(5)), granite: 0, steel: 30 }, s.player, wolf),
  },
  "a thrall's shot": {
    setup: { skills: { hitpoints: 99, magic: 99 } }, // a thrall stays for as many ticks as the Magic level
    // A greater ghost (ArceuusSpells), but one whose shot kills.
    ready: (s) => {
      s.shots = 0;
      PM.createApi("CanifisTurnBackTest").onCustomEvent("magic:thrall-attack", ({ player }) => { if (player === s.player) s.shots++; });
      ArceuusThralls.summon(s.player, 10880, 6, 1_000_000, 6, { rise: 13683, impact: 1903, kind: "ghostly", attack: 11101, travel: { id: 1907, start: 15, startHeight: 110 } });
    },
    before: 2,
    send: (s, wolf) => ArceuusThralls.noteOwnerHit(s.player, wolf),
    sent: (s) => s.shots === 1,
    after: (s) => assert.equal(s.shots, 1, "the thrall stops"),
  },
  "a dragon spear's shove": {
    setup: { skills: { hitpoints: 99, attack: 60 }, equipment: ["Dragon spear"] },
    before: 2,
    send: special,
    sent: (s, wolf) => wolf.getTimers().has(s.core.TimerKey.STUN),
  },
  "a sunlight spear's Sol Slam": {
    setup: { skills: { hitpoints: 99, attack: 99, strength: 99 }, equipment: ["Sunlight spear"] },
    before: 1,
    send: (s, wolf) => { GridWeapons.setStacks(s.player, 20); special(s, wolf); },
    sent: (s) => GridWeapons.stacks(s.player) === 13,
  },
  "a league guardian's shot": {
    ready: (s) => { join(s.player, 5); Guardian.summon(s.player); },
    before: 1,
    send: (s, wolf) => {
      const guardian = Guardian.guardians.get(s.player);
      guardian.style = "ranged";
      Guardian.attack(s.player, guardian, wolf, () => 0.5);
    },
    sent: () => true,
  },
  "a league minion's shot": {
    ready: (s, wolf) => {
      join(s.player, 6);
      Minion.summon(s.player);
      Minion.minions.get(s.player).attackIn = 100;
      wolf.setDefenceBonusOverrides([300, 300, 300, 300, -60]); // weakest to arrows
    },
    before: 5,
    send: (s, wolf) => { attack(s, wolf); Minion.minions.get(s.player).attackIn = 4; },
    sent: (s) => Minion.minions.get(s.player).attackIn > 1,
  },
};
for (const [name, { setup, from = north(1), ready = () => {}, before, send, sent, after = () => {} }] of Object.entries(ON_ITS_WAY)) {
  test(`${name} on its way as it turns back lands on nobody`, async (t) => {
    const { s, wolf } = await werewolf(t, setup);
    const deaths = [];
    PM.createApi("CanifisTurnBackTest").onNpcDeath(({ npc }) => { if (npc === wolf) deaths.push(npc.getId()); });
    move(s, s.player, FAR_AWAY);
    s.player.getCombat().reset();
    await s.until(WEREWOLF_TICKS - 10);
    wolf.getMovementCoordinator().setRadius(0); // stands still
    move(s, wolf, HOME);
    move(s, s.player, from);
    await s.step(1);
    ready(s, wolf);
    await s.until(WEREWOLF_TICKS - before);
    wolf.setHitpoints(100);
    t.mock.method(Math, "random", () => 0.5); // so that whatever is sent hits, for more than 0
    send(s, wolf);
    await s.until(WEREWOLF_TICKS - 1);
    assert.ok(sent ? sent(s, wolf) : wolf.getCombat().getHitQueue().hasPendingHitFrom(s.player), "on its way");
    isWolf(s, wolf, "one tick early");
    await s.step(1);
    isCitizen(s, wolf, "499 ticks");
    await staysCitizen(s, wolf, 20, "afterwards");
    after(s);
    assert.equal(wolf.getCombat().damageMapContains(s.player), false, "nor does it count towards a later kill");
    assert.deepEqual(deaths, []);
  });
}

test("the Demonic Pacts League's fire pact keeps a burn of its own, which goes out as well", async (t) => {
  const { s, wolf } = await werewolf(t, { skills: { hitpoints: 99, magic: 99 }, inventory: [["Fire rune", 100], ["Air rune", 100], ["Mind rune", 100]] });
  const { player } = s;
  const burns = [];
  const hooks = PM.createApi("CanifisTurnBackTest");
  hooks.onCustomEvent("league-pacts:burn", ({ target }) => { if (target === wolf) burns.push(s.core.World.getProcessCycle() - s.changed); });
  hooks.onCombatHitRoll((roll) => { if (roll.attacker === player) roll.forceAccurate = true; });
  move(s, player, FAR_AWAY);
  player.getCombat().reset();
  await s.until(WEREWOLF_TICKS - 25);
  wolf.getMovementCoordinator().setRadius(0); // stands still
  move(s, wolf, HOME);
  move(s, player, north(6));
  join(player, 6);
  Pacts.save(player, Pacts.nodes.filter((node) => node.varbit === "talent_fire_spell_burn_bounce").map((node) => node.index));
  for (const before of [24, 18, 12, 6]) {
    await s.until(WEREWOLF_TICKS - before, () => wolf.setHitpoints(100));
    cast(s, "Fire Strike");
  }
  await s.until(WEREWOLF_TICKS - 1, () => wolf.setHitpoints(100));
  assert.ok(burns.length === 4 && burns.at(-1) > WEREWOLF_TICKS - 6, `alight for 40 ticks each, from ${burns}`);
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  await staysCitizen(s, wolf, 60, "afterwards");
  assert.equal(wolf.getCombat().damageMapContains(player), false);
});

/** Specials that do more to either side some ticks after their hit: when they are used, how long after the turn back
 * that is due, and what. */
const LATER = {
  "an Ancient godsword's Blood Sacrifice": { weapon: "Ancient godsword", before: 5, due: 6, does: ["graphic 377", "heal", "damage"] },
  "a Thunder khopesh's lightning": { weapon: 30388 /* its own id: others share the name */, before: 4, due: 2, does: ["graphic 3031", "damage", "credit"] },
};
for (const [name, { weapon, before, due, does }] of Object.entries(LATER)) {
  for (const again of [false, true]) {
    test(`${name} from before it turned back does nothing to either side${again ? ", nor to a new werewolf" : ""}; one from a new fight does it all`, async (t) => {
      const { s, wolf } = await werewolf(t, { skills: { hitpoints: 99, attack: 99, strength: 99 }, equipment: [weapon] });
      const { player, other } = s;
      PM.createApi("CanifisTurnBackTest").onCombatHitRoll((roll) => { if (roll.attacker === player) roll.forceAccurate = roll.forceMaxHit = true; });
      const done = [];
      const note = (on, method, effect) => {
        const real = on[method];
        t.mock.method(on, method, function (...args) { done.push(effect(...args)); return real.apply(this, args); });
      };
      note(player, "heal", () => "heal");
      note(wolf, "performGraphic", (graphic) => `graphic ${graphic.getId()}`);
      note(wolf.getCombat().getHitQueue(), "addPendingDamage", ([hit]) => (hit.getSource() === player ? "damage" : "other"));
      note(wolf.getCombat(), "addDamage", (from, damage) => (from === player && damage > 0 ? "credit" : "other"));
      const did = () => does.filter((effect) => done.includes(effect));
      const keepAlive = () => wolf.setHitpoints(100);

      move(s, player, FAR_AWAY);
      player.getCombat().reset();
      await s.until(WEREWOLF_TICKS - 12);
      wolf.getMovementCoordinator().setRadius(0); // stands still
      move(s, wolf, HOME);
      move(s, player, north(1));
      move(s, other, beside(wolf));
      await s.until(WEREWOLF_TICKS - before, keepAlive);
      wolf.setHitpoints(100);
      special(s, wolf);
      await s.until(WEREWOLF_TICKS - 1, keepAlive);
      assert.ok(player.getSpecialPercentage() < 100 && wolf.getCombat().damageMapContains(player), "the special has hit");
      done.length = 0;
      await s.step(1);
      isCitizen(s, wolf, "499 ticks");
      if (again) {
        const back = s.core.World.getProcessCycle();
        await change(s, wolf, other);
        assert.ok(s.changed - back < due, "a new fight before it is due");
        await s.step(12, keepAlive);
      } else await staysCitizen(s, wolf, 12, "afterwards");
      assert.deepEqual(did(), []);
      assert.equal(wolf.getCombat().damageMapContains(player), false);

      move(s, other, FAR_AWAY);
      other.getCombat().reset();
      wolf.getCombat().reset();
      await s.step(20);
      done.length = 0;
      special(s, wolf);
      await s.step(14, keepAlive);
      assert.deepEqual(did(), does);
    });
  }
}

/** Ghostly Grasp's graphic when it binds its target, and when it doesn't (CombatSpells); it rolls that at the cast. */
const GRASP = { true: 1857, false: 1858 };
for (const binds of [true, false]) {
  test(`a Grasp that ${binds ? "binds" : "doesn't bind"} and is on its way as it turns back leaves nothing: the next one goes by its own roll`, async (t) => {
    const { s, wolf } = await werewolf(t, { skills: { hitpoints: 99, magic: 99 }, inventory: [["Chaos rune", 10], ["Air rune", 100]] });
    const { player } = s;
    PM.createApi("CanifisTurnBackTest").onCombatHitRoll((roll) => { if (roll.attacker === player) roll.forceAccurate = true; });
    player.setSpellbook(s.core.MagicSpellbook.ARCEUUS);
    const shown = [];
    const performGraphic = wolf.performGraphic;
    t.mock.method(wolf, "performGraphic", function (graphic) { shown.push(graphic.getId()); return performGraphic.call(this, graphic); });
    let frozen = false;
    const each = () => { frozen ||= wolf.getTimers().has(s.core.TimerKey.FREEZE); };
    const roll = t.mock.method(Math, "random", () => (binds ? 0.0001 : 0.99)).mock;

    move(s, player, FAR_AWAY);
    player.getCombat().reset();
    await s.until(WEREWOLF_TICKS - 5);
    wolf.getMovementCoordinator().setRadius(0); // stands still
    move(s, wolf, HOME);
    move(s, player, north(4));
    await s.until(WEREWOLF_TICKS - 2);
    cast(s, "Ghostly Grasp");
    await s.until(WEREWOLF_TICKS - 1);
    assert.ok(wolf.getCombat().getHitQueue().hasPendingHitFrom(player), "on its way");
    await s.step(1);
    isCitizen(s, wolf, "499 ticks");
    await staysCitizen(s, wolf, 10, "afterwards");
    assert.deepEqual(shown, [GRASP[binds]]);

    roll.mockImplementation(() => (binds ? 0.99 : 0.0001));
    shown.length = 0;
    cast(s, "Ghostly Grasp");
    await s.step(6, each);
    each();
    assert.deepEqual([shown[0], frozen], [GRASP[!binds], !binds]);
  });
}

test("only the end of a fight drops what is still to come: a hit queue cleared in between, as for a boss's next phase, doesn't", async (t) => {
  const { s, wolf } = await werewolf(t);
  const combat = wolf.getCombat();
  const first = combat.sameFight();
  combat.reset();
  combat.getHitQueue().clear();
  assert.equal(first(), true);
  await s.until(WEREWOLF_TICKS);
  const second = combat.sameFight();
  assert.deepEqual([first(), second()], [false, true]);
  s.core.World.getNpcs().remove(wolf);
  assert.equal(second(), false, "gone from the world");
});

test("damage done before it turned back earns nobody a later kill", async (t) => {
  const { s, wolf } = await werewolf(t);
  const killers = [];
  PM.createApi("CanifisTurnBackTest").onNpcDeath(({ npc, killer }) => { if (npc === wolf) killers.push(killer?.getUsername()); });
  await s.until(WEREWOLF_TICKS - 1, () => wolf.setHitpoints(100));
  wolf.getCombat().addDamage(s.player, 90);
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  assert.equal(wolf.getCombat().damageMapContains(s.player), false);
  move(s, s.player, FAR_AWAY);
  move(s, s.other, beside(wolf));
  await s.step(1);
  await change(s, wolf, s.other);
  wolf.getCombat().addDamage(s.other, 10);
  wolf.decrementHealth(new HitDamage(100, HitMask.RED));
  await s.step(6);
  assert.deepEqual(killers, [s.other.getUsername()]);
});

test("everybody near sees the same NPC jump home as a human on that tick; whoever only saw the werewolf loses sight of it", async (t) => {
  const s0 = await scenario(t, { at: FAR_AWAY, skills: { hitpoints: 99 } });
  const { s, wolf } = await werewolf(t);
  const late = s0.player;
  s.players.push(late);
  /** What a client has under the werewolf's index: the type and the tile, or null. */
  const seen = (player) => {
    const sync = player.getSession().npcSyncState;
    const tile = sync?.lastTiles.get(s.index);
    return tile ? [sync.typeIds.get(s.index), tile.x, tile.y, tile.level] : null;
  };
  late.getSession().addFrameTap(() => {});
  await s.until(WEREWOLF_TICKS - 5);
  const den = [HOME[0] + 12, HOME[1]];
  move(s, wolf, den);
  move(s, s.player, [HOME[0] + 5, HOME[1]]); // sees both places
  move(s, s.other, [HOME[0] + 20, HOME[1]]); // sees the werewolf, but not its home
  await s.until(WEREWOLF_TICKS - 1);
  assert.equal(seen(s.player)?.[0], BORIS.wolf);
  assert.equal(seen(s.other)?.[0], BORIS.wolf);
  assert.equal(seen(late), null);
  move(s, late, [HOME[0] - 2, HOME[1]]); // arrives on that very tick
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  assert.deepEqual(seen(s.player), [BORIS.human, ...HOME]);
  assert.equal(seen(s.other), null);
  await s.step(1);
  assert.equal(seen(late)?.[0], BORIS.human);

  // And it goes about as before, within 5 tiles of home.
  const visited = new Set();
  await s.step(150, () => visited.add(at(wolf).join()));
  assert.ok(visited.size > 3, "it walks about");
  for (const tile of visited) {
    const [x, y] = tile.split(",").map(Number);
    assert.ok(Math.max(Math.abs(x - HOME[0]), Math.abs(y - HOME[1])) <= 5, `${tile} is near home`);
  }
});

for (const before of [1, 2]) {
  test(`killed ${before} tick(s) before, it dies as a werewolf, once, and one citizen comes back`, async (t) => {
    const { s, wolf } = await werewolf(t);
    const deaths = [];
    PM.createApi("CanifisTurnBackTest").onNpcDeath((event) => { if (event.npc === wolf) deaths.push([event.npcId, event.killer?.getUsername()]); });
    await s.step(WEREWOLF_TICKS - before, () => wolf.setHitpoints(100));
    wolf.getCombat().addDamage(s.player, 100);
    wolf.decrementHealth(new HitDamage(100, HitMask.RED));
    assert.equal(wolf.getHitpoints(), 0);
    for (let i = 0; i < 6; i++) {
      await s.step(1);
      if (wolf.isRegistered()) isWolf(s, wolf, "dying");
      else assert.equal(citizens(s).length, 0, "nobody there until the respawn");
    }
    assert.deepEqual(deaths, [[BORIS.wolf, s.player.getUsername()]]);
    await s.step(100);
    assert.equal(citizens(s).length, 1);
    assert.equal(citizens(s)[0].getId(), BORIS.human, "one citizen after the respawn");
  });
}

test("a Wolfbane drawn after the change doesn't shorten it, and keeps the citizen human afterwards", async (t) => {
  const { s, wolf } = await werewolf(t, { skills: { hitpoints: 99, attack: 40 }, inventory: ["Wolfbane"] });
  const slot = s.player.getInventory().getSlotForItemId(s.core.ItemIdentifiers.WOLFBANE);
  dispatchClientMessages(s.player, [{ type: "inventory_action", widgetId: s.core.Inventory.INTERFACE_ID, slot, itemId: s.core.ItemIdentifiers.WOLFBANE, option: "Wield" }]);
  await s.step(2);
  assert.equal(s.player.getEquipment().getItems()[s.core.Equipment.WEAPON_SLOT].getId(), s.core.ItemIdentifiers.WOLFBANE, "drawn");
  attack(s, wolf);
  await s.step(WEREWOLF_TICKS - 3, () => wolf.setHitpoints(100));
  isWolf(s, wolf, "one tick early");
  await s.step(1);
  isCitizen(s, wolf, "499 ticks");
  move(s, s.player, beside(wolf));
  await s.step(1);
  attack(s, wolf);
  let hurt = false;
  await s.step(60, () => { hurt ||= wolf.getHitpoints() < 60; wolf.setHitpoints(60); });
  assert.ok(hurt, "fought with the Wolfbane");
  assert.equal(wolf.getId(), BORIS.human);
});
