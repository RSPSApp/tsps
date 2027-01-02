// Run after `yarn build`: node --test tests/doom-combat-achievements.test.cjs
//
// The Doom of Mokhaiotl's Combat Achievements that turn on how a delve was fought. Real engine: every plugin loaded,
// a real Player swinging, shooting and casting through the combat system, the world stepped a tick at a time, and each
// delve won by the blow that kills the Doom. Only the Doom's own turns are held back, so a test chooses what it does.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { Autocasting } = require("../dist/game/content/combat/magic/Autocasting");
const { ArceuusThralls } = require("../dist/game/content/combat/magic/ArceuusThralls");
require("../plugins/bosses/doom/Records.DoomOfMokhaiotl").resetWorld();

const ITEM = {
  MACE: 24417, DRAGONFIRE_SHIELD: 11283, DRAGON_DEFENDER: 12954, KNIFE: 868, GODSWORD: 11802, EMBERLIGHT: 29589, SCORCHING_BOW: 29591,
  DRAGON_ARROW: 11212, RING_OF_RECOIL: 2550, PRAYER_POTION: 2434, ROCK_CAKE: 7510, SLAYERS_STAFF: 4170,
};
const [FIRE_RUNE, CHAOS_RUNE] = [554, 562];
const RUN_TASKS = ["Grub Patrol", "Perfect Doom", "The Praying Mantis", "Duel of Mokhaiotl", "Darkness Is Your Ally?", "Mine's Better"];

let core, Run, Shared, Commands;
let players = 0;
/** Every hit that landed, as the engine reported it. */
const landed = [];

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  Run = require("../plugins/bosses/doom/Run.DoomOfMokhaiotl");
  Shared = require("../plugins/bosses/doom/Shared.DoomOfMokhaiotl");
  Commands = require("../plugins/bosses/doom/Commands.DoomOfMokhaiotl");
  const api = PM.createApi("doom-ca-landed");
  api.onCustomEvent("combat:damage-applied", (event) => landed.push(event));
  // The dragonfire shield needs Dragon Slayer I started.
  api.onCustomEvent("quest:is-started", (event) => { if (event.name === "Dragon Slayer I") event.started = true; });
});
after(() => PM.emitServerShutdown({}));

/** A maxed player by the gap with a one-handed mace and a shield, and what a test does with them. */
function delver(t) {
  const channel = { kind: "test", binaryTransport: true, isOpen: () => true, send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer(p);
  p.setUsername(`doomca${++players}`);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(1311, 9556, 0));
  p.setNeedsPlacement(false);
  p.setRunning(false);
  t.mock.method(p, "onAdd", () => {});
  t.mock.method(p, "onRemove", () => {});
  assert.equal(core.World.getPlayers().add(p), true);
  core.World.refreshActiveRegions();
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  t.after(() => { Run.runOf(p)?.end("exit"); core.World.getPlayers().remove(p); });

  const d = {
    p,
    get run() { return Run.runOf(p); },
    get boss() { return d.run.boss; },
    turn(n = 1) { for (let i = 0; i < n; i++) { core.World.process(); session.flushPackets(); } },
    /** Steps the world until `reached` holds. */
    until(reached, what, limit = 200) {
      for (let i = 0; i < limit; i++) { if (reached()) return; d.turn(); }
      assert.fail(`never: ${what}`);
    },
    /** Wears items from the backpack, which is empty again after. */
    wear(...ids) {
      for (const id of ids) {
        p.getInventory().setItem(0, new core.Item(id, core.ItemDefinition.forId(id).isStackable() ? 1000 : 1));
        EquipPacketListener.equip(p, id, 0, core.Inventory.INTERFACE_ID);
        assert.ok(p.getEquipment().getItems().some((item) => item.getId() === id), `wearing ${id}`);
        for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
      }
    },
    takeOff(slot) {
      p.getEquipment().setItem(slot, new core.Item(-1, 0));
      p.getEquipment().refreshItems();
      core.WeaponInterfaceManager.assign(p);
    },
    use(id) {
      p.getInventory().setItem(0, new core.Item(id, 1));
      const item = p.getInventory().getItems()[0];
      assert.equal(PM.emitItemAction({ player: p, item, itemId: id, slot: 0, clickType: 1, handled: false }), true, `used ${id}`);
    },
    moveTo(x, y) { p.getMovementQueue().reset(); p.moveTo(new core.Location(x, y, 0)); p.setNeedsPlacement(false); },
    /** The Doom's own turns wait, with the rock it throws as its shield breaks and the acid it sprays; the rest of the fight goes on. */
    hold() {
      Object.assign(d.run.attacks, { nextAt: Infinity, nextShockwaveAt: Infinity, rockThrow() {} });
      d.run.acid.spray = () => {};
    },
    /** Next to the Doom, to the south of its middle. */
    beside() { const at = d.boss.getLocation(); d.moveTo(at.getX() + 2, at.getY() - 1); },
    attack(npc = d.boss) { p.getCombat().attack(npc); },
    rest() { p.getCombat().reset(); p.getMovementQueue().reset(); },
    /** Hits the Doom until it has lost health to a blow, and leaves it standing. */
    hurtDoom() {
      const { boss } = d;
      boss.setHitpoints(500);
      d.attack();
      d.until(() => boss.getHitpoints() < 500, "the Doom hurt");
      d.rest();
      d.turn(3);
    },
    /** The killing blow: the Doom on 1 hitpoint, attacked until it falls. */
    kill() {
      const { run, boss } = d;
      boss.setHitpoints(1);
      d.attack();
      d.until(() => run.stage !== "fight", `delve ${run.level}'s Doom beaten`);
    },
    toHole() { d.until(() => d.run.stage === "hole", "the burrow hole"); },
    surface() {
      const { run } = d;
      d.until(() => { if (run.stage === "waiting") d.moveTo(p.getLocation().getX(), p.getLocation().getY() + 1); return run.stage === "fight"; }, "the Doom up");
      d.hold();
      d.beside();
      return d;
    },
    descend() {
      const { run } = d;
      const next = run.level + 1;
      run.descend();
      d.until(() => run.level === next, `delve ${next}`);
      return d.surface();
    },
    begin() { Run.start(p); return d.surface(); },
    done(task) { const ask = { player: p, task }; PM.emitCustomEvent("combat-achievements:has-task", ask); return ask.done === true; },
    /** The levels 1-8 tasks this player does not have. */
    get missing() { return RUN_TASKS.filter((task) => !d.done(task)); },
  };
  d.wear(ITEM.MACE, ITEM.DRAGONFIRE_SHIELD);
  return d;
}

/** Delves 1 to 8, each Doom beaten by a mace blow; `during` a delve's fight and `after` its kill, at the hole. */
function play(t, { d = delver(t), during = {}, after: at = {} } = {}) {
  if (d.run) d.surface();
  else d.begin();
  for (let level = 1; level <= 8; level++) {
    if (level > 1) d.descend();
    assert.equal(d.run.level, level);
    during[level]?.(d);
    if (d.run.stage === "fight") d.kill();
    d.toHole();
    at[level]?.(d);
  }
  return d;
}

/** A run straight to `level`, with the developer command. */
function delveAt(t, level) {
  const d = delver(t);
  Run.start(d.p);
  Commands.startAt({ player: d.p, parts: ["doomdelve", String(level)] });
  return d.surface();
}

/** A larva of this delve in the arena. */
function larva(d, options) {
  const before = new Set(d.run.hazards.larvae);
  d.run.hazards.spawnLarva(options);
  const spawned = [...d.run.hazards.larvae].find((npc) => !before.has(npc));
  assert.ok(spawned, "a larva");
  // Any style hurts it.
  Object.assign(spawned.__doomLarva, { protect: null, style: null });
  return spawned;
}

/** The larva stays on its tile, so a knife always reaches it first. */
function stop(npc) { npc.__doomLarva.movedAt = Infinity; }

/** Kills a larva with thrown knives and goes back to the mace. */
function knife(d, npc) {
  stop(npc);
  d.wear(ITEM.KNIFE);
  npc.setHitpoints(1);
  d.attack(npc);
  d.until(() => !d.run.hazards.larvae.has(npc), "the larva dead");
  d.rest();
  d.wear(ITEM.MACE);
}

const touching = (d, npc) => Shared.distanceTo(d.boss, npc.getLocation()) <= 1;

// ---------------------------------------------------------------- levels 1-8

test("levels 1-8 with a mace and a shield, untouched: all six, with delve 8 and not before", (t) => {
  const d = play(t, { after: { 7: (at) => assert.deepEqual(at.missing, RUN_TASKS, "none before delve 8") } });
  assert.deepEqual(d.missing, []);
});

test("a run that skipped delves with the developer command earns none of the levels 1-8 tasks", (t) => {
  const d = delveAt(t, 8);
  d.kill();
  assert.deepEqual(d.missing, RUN_TASKS);
});

test("nothing before delve 1's Doom surfaces counts", (t) => {
  const d = delver(t);
  d.wear(ITEM.EMBERLIGHT);
  d.takeOff(core.Equipment.SHIELD_SLOT);
  drainPrayer(d, 40);
  Run.start(d.p);
  // As over the gap: it waits while the prompt is up.
  Shared.statement(d.p, "You jump over the gap...");
  d.turn(3);
  assert.equal(d.run.stage, "waiting");
  // Drinking closes the prompt, so the Doom surfaces on the next tick.
  d.use(ITEM.PRAYER_POTION);
  assert.ok(prayer(d) > 40, "restored");
  d.wear(ITEM.MACE, ITEM.DRAGONFIRE_SHIELD);
  assert.deepEqual(play(t, { d }).missing, []);
});

test("a death starts the next run over: nothing broken in the last one counts", (t) => {
  const d = delver(t).begin();
  d.takeOff(core.Equipment.SHIELD_SLOT);
  orbHurts(d);
  assert.deepEqual([...d.run.achievements.broken].sort(), ["Mine's Better", "Perfect Doom"]);
  d.p.appendDeath();
  d.until(() => !d.run, "the run over");
  d.until(() => d.p.getHitpoints() > 0 && !d.p.getMovementQueue().isMovementBlocked?.(), "respawned");
  assert.deepEqual(d.missing, RUN_TASKS);
  d.moveTo(1311, 9556);
  d.wear(ITEM.MACE, ITEM.DRAGONFIRE_SHIELD);
  assert.deepEqual(play(t, { d }).missing, []);
});

// ---------------------------------------------------------------- Grub Patrol

test("a larva reaching the Doom ends Grub Patrol, and Perfect Doom with it", (t) => {
  const d = play(t, { during: { 3: (at) => {
    larva(at);
    at.until(() => at.run.hazards.charge === 1, "a larva absorbed");
  } } });
  assert.deepEqual(d.missing, ["Grub Patrol", "Perfect Doom"]);
});

test("a larva shot dead on its way ends neither", (t) => {
  const d = play(t, { during: { 3: (at) => {
    const grub = larva(at);
    const far = grub.getLocation();
    at.moveTo(far.getX() + 4, far.getY());
    knife(at, grub);
    at.beside();
  } } });
  assert.deepEqual(d.missing, []);
});

// ---------------------------------------------------------------- Perfect Doom

/** The Doom's orbs until a hit of its own costs health: a blocked one can still envenom. */
function orbHurts(d) {
  const { p, run, boss } = d;
  const from = landed.length;
  const hurt = () => landed.slice(from).some(({ target, hit }) => target === p && hit.getSource() === boss && hit.getHealthLost() > 0);
  while (!hurt()) {
    p.setHitpoints(99);
    run.attacks.orb("ranged");
    d.turn(8);
  }
}

for (const [what, hurt] of [
  ["an orb", orbHurts],
  ["a shockwave", (d) => { d.p.setHitpoints(99); d.run.attacks.startShockwave(); d.until(() => d.p.getHitpoints() < 99, "the shockwave hurt"); d.hold(); }],
  ["its beam", (d) => { d.p.setHitpoints(99); Shared.fireBeam(d.run, 20); d.until(() => d.p.getHitpoints() < 99, "the beam hurt"); }],
  ["a step in acid", (d) => { d.run.acid.place(Shared.tileOf(d.p)); d.turn(1); d.run.acid.clear(); }],
]) {
  test(`${what} ends Perfect Doom alone`, (t) => {
    assert.deepEqual(play(t, { during: { 4: hurt } }).missing, ["Perfect Doom"]);
  });
}

test("orbs prayed against, the venom they carry and a rock cake leave Perfect Doom standing", (t) => {
  const d = play(t, { during: { 4: (at) => {
    const { PrayerHandler } = core;
    PrayerHandler.activatePrayerPrayerId(at.p, PrayerHandler.PROTECT_FROM_MISSILES);
    for (let orbs = 0; orbs < 6 || !at.p.isPoisoned(); orbs++) { at.run.attacks.orb("ranged"); at.turn(8); }
    PrayerHandler.deactivatePrayers(at.p);
    const venomed = at.p.getHitpoints();
    at.until(() => at.p.getHitpoints() < venomed, "venom hurt");
    at.p.setHitpoints(50);
    at.use(ITEM.ROCK_CAKE);
    at.until(() => at.p.getHitpoints() === 49, "the rock cake hurt", 3);
  } } });
  assert.deepEqual(d.missing, []);
});

// ---------------------------------------------------------------- The Praying Mantis

const drainPrayer = (d, to) => d.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, to, false);
const prayer = (d) => d.p.getSkillManager().getCurrentLevel(core.Skill.PRAYER);

test("a prayer potion between delves ends The Praying Mantis", (t) => {
  const d = play(t, { after: { 2: (at) => {
    drainPrayer(at, 40);
    at.use(ITEM.PRAYER_POTION);
    assert.ok(prayer(at) > 40, "restored");
  } } });
  assert.deepEqual(d.missing, ["The Praying Mantis"]);
});

/** A melee punish kill, the holy water's first splash on the player. */
function punishKill(d) {
  const random = Shared.random;
  const centre = core.Projectile.centreOf(d.boss);
  const first = [d.p.getLocation().getX() - centre.getX(), d.p.getLocation().getY() - centre.getY()];
  Shared.random = (min, max) => (min === -4 && max === 4 && first.length ? first.shift() : random(min, max));
  try {
    d.run.attacks.startCharge();
    d.kill();
    d.toHole();
    d.turn(10);
  } finally {
    Shared.random = random;
  }
}

test("holy water that restores Prayer ends The Praying Mantis; at the base level or above it doesn't", (t) => {
  for (const [level, missing] of [[50, ["The Praying Mantis"]], [99, []], [120, []]]) {
    const d = delver(t);
    drainPrayer(d, level);
    play(t, { d, during: { 3: (at) => {
      const from = prayer(at);
      punishKill(at);
      assert.equal(prayer(at) > from, level < 99, `holy water from ${level}`);
    } } });
    assert.deepEqual(d.missing, missing, `from ${level}`);
  }
});

// ---------------------------------------------------------------- Duel of Mokhaiotl

for (const [what, weapon, missing] of [
  ["a godsword", ITEM.GODSWORD, ["Duel of Mokhaiotl", "Mine's Better"]],
  ["thrown knives", ITEM.KNIFE, ["Duel of Mokhaiotl"]],
  ["bare fists", null, ["Duel of Mokhaiotl"]],
]) {
  test(`one hit on the Doom with ${what} ends the Duel of Mokhaiotl`, (t) => {
    const d = play(t, { during: { 2: (at) => {
      if (weapon) at.wear(weapon);
      else at.takeOff(core.Equipment.WEAPON_SLOT);
      at.hurtDoom();
      at.wear(ITEM.MACE, ITEM.DRAGONFIRE_SHIELD);
    } } });
    assert.deepEqual(d.missing, missing);
  });
}

test("the weapon counts as it was swung: a godsword's hit landing after the swap back still ends the Duel", (t) => {
  const d = delver(t);
  let swapped = 0;
  PM.createApi("doom-ca-swap").onPlayerDealtDamage(({ player }) => {
    if (player !== d.p || !swapped) return;
    swapped++;
    d.wear(ITEM.MACE, ITEM.DRAGONFIRE_SHIELD);
  });
  play(t, { d, during: { 2: (at) => {
    at.boss.setHitpoints(500);
    while (at.boss.getHitpoints() === 500) {
      swapped = 1;
      at.wear(ITEM.GODSWORD);
      at.attack();
      at.until(() => swapped === 2, "a swing");
      assert.equal(at.boss.getHitpoints(), 500, "the hit in the air");
      swapped = 0;
      at.rest();
      at.turn(2);
    }
  } } });
  assert.deepEqual(d.missing, ["Duel of Mokhaiotl", "Mine's Better"]);
});

test("a larva bursting on the Doom itself ends the Duel, though it takes the Doom's last hitpoint", (t) => {
  const blast = (hitpoints) => (at) => {
    const grub = larva(at);
    at.until(() => touching(at, grub), "a larva at the Doom");
    at.boss.setHitpoints(hitpoints);
    knife(at, grub);
    at.turn(2);
    at.beside();
  };
  assert.deepEqual(play(t, { during: { 2: blast(500) } }).missing, ["Duel of Mokhaiotl"]);
  const d = play(t, { during: { 8: (at) => { blast(1)(at); assert.notEqual(at.run?.stage, "fight", "the blast killed it"); } } });
  assert.deepEqual(d.missing, ["Duel of Mokhaiotl"]);
});

/** The Doom's shield up, its beam and its own larvae held back. */
function shielded(d) {
  d.run.attacks.raiseShield();
  d.until(() => d.run.shield.up, "the shield up");
  Object.assign(d.run.shield, { nextLarvaAt: Infinity, firesAt: Infinity });
}

/** What is left of the shield goes, and the Doom is held again. */
function dropShield(d) {
  d.run.shield.damage(1000);
  d.hold();
  d.beside();
}

function hitShield(d) {
  const { points } = d.run.shield;
  d.attack();
  d.until(() => d.run.shield.points < points, "the shield hurt");
  d.rest();
  dropShield(d);
}

test("a larva bursting on the shield doesn't end the Duel", (t) => {
  const d = play(t, { during: { 3: (at) => {
    shielded(at);
    const grub = larva(at, { shield: true, from: [-1, 1] });
    at.until(() => touching(at, grub), "a larva at the shield");
    knife(at, grub);
    assert.equal(at.run.shield.points, 400, "it took 100");
    dropShield(at);
  } } });
  assert.deepEqual(d.missing, []);
});

test("the shield hurt with Emberlight ends only Darkness Is Your Ally?, with a scorching bow the Duel too", (t) => {
  for (const [weapons, missing] of [
    [[ITEM.EMBERLIGHT], ["Darkness Is Your Ally?"]],
    [[ITEM.SCORCHING_BOW, ITEM.DRAGON_ARROW], ["Duel of Mokhaiotl", "Darkness Is Your Ally?", "Mine's Better"]],
  ]) {
    const d = play(t, { during: { 3: (at) => {
      shielded(at);
      at.wear(...weapons);
      hitShield(at);
      at.wear(ITEM.MACE, ITEM.DRAGONFIRE_SHIELD);
    } } });
    assert.deepEqual(d.missing, missing);
  }
});

test("an autocast demonbane spell on the shield ends the Duel, not Darkness Is Your Ally?", (t) => {
  const d = play(t, { during: { 3: (at) => {
    shielded(at);
    const { points } = at.run.shield;
    at.wear(ITEM.SLAYERS_STAFF);
    at.p.setSpellbook(core.MagicSpellbook.ARCEUUS);
    [FIRE_RUNE, CHAOS_RUNE].forEach((rune, slot) => at.p.getInventory().setItem(slot, new core.Item(rune, 1000)));
    Autocasting.setAutocast(at.p, core.CombatSpells.INFERIOR_DEMONBANE);
    at.attack();
    at.until(() => at.run.shield.points < points, "the shield hurt by the spell", 10);
    Autocasting.setAutocast(at.p, null);
    dropShield(at);
    at.wear(ITEM.MACE);
  } } });
  assert.deepEqual(d.missing, ["Duel of Mokhaiotl"]);
});

test("a zombified thrall may hurt the Doom in a Duel, a ghostly one ends it", (t) => {
  const kinds = { 10886: { rise: 13685, impact: 1905, kind: "zombified", attack: 13681 }, 10880: { rise: 13683, impact: 1903, kind: "ghostly", attack: 11101 } };
  for (const [id, reach, missing] of [[10886, 1, []], [10880, 6, ["Duel of Mokhaiotl"]]]) {
    let thrall = 0;
    const seen = PM.createApi(`doom-ca-thrall-${id}`);
    seen.onCustomEvent("combat:damage-applied", ({ hit }) => { if (hit.getOrigin() === "thrall") thrall += hit.getHealthLost(); });
    const d = play(t, { during: { 2: (at) => {
      ArceuusThralls.summon(at.p, id, 6, 3, reach, kinds[id]);
      at.boss.setHitpoints(500);
      at.attack();
      at.until(() => { at.boss.setHitpoints(500); return thrall > 0; }, "the thrall hurt the Doom");
      at.rest();
      ArceuusThralls.dismiss(at.p);
      at.turn(4);
    } } });
    assert.deepEqual(d.missing, missing, kinds[id].kind);
  }
});

test("a ring of recoil's rebound on the Doom doesn't end the Duel", (t) => {
  const d = play(t, { during: { 2: (at) => {
    at.wear(ITEM.RING_OF_RECOIL);
    at.boss.setHitpoints(500);
    orbHurts(at);
    at.until(() => at.boss.getHitpoints() < 500, "the recoil");
    at.takeOff(core.Equipment.RING_SLOT);
  } } });
  assert.deepEqual(d.missing, ["Perfect Doom"]);
});

// ---------------------------------------------------------------- worn items

test("a demonbane weapon worn for a tick between delves ends Darkness Is Your Ally?", (t) => {
  const d = play(t, { after: { 4: (at) => { at.wear(ITEM.EMBERLIGHT); at.turn(1); at.wear(ITEM.MACE); } } });
  assert.deepEqual(d.missing, ["Darkness Is Your Ally?"]);
});

test("the shield off for a tick, or a defender in its place, ends Mine's Better", (t) => {
  const off = play(t, { after: { 4: (at) => { at.takeOff(core.Equipment.SHIELD_SLOT); at.turn(1); at.wear(ITEM.DRAGONFIRE_SHIELD); } } });
  assert.deepEqual(off.missing, ["Mine's Better"]);
  const defender = play(t, { during: { 6: (at) => { at.wear(ITEM.DRAGON_DEFENDER); at.turn(1); at.wear(ITEM.DRAGONFIRE_SHIELD); } } });
  assert.deepEqual(defender.missing, ["Mine's Better"]);
});

/** What wearing `id` in `slot` breaks, on a run that has broken nothing. */
function breaks(d, slot, id) {
  const { achievements } = d.run;
  achievements.broken.clear();
  const item = d.p.getEquipment().getItems()[slot];
  d.p.getEquipment().setItem(slot, new core.Item(id, 1));
  d.turn(1);
  d.p.getEquipment().setItem(slot, item);
  return [...achievements.broken];
}

test("which weapons are demonbane and which off-hands are shields (Wiki, each task's page)", (t) => {
  const d = delver(t).begin();
  const { WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
  const name = (id) => core.CacheDefinitions.getItem(id).name;
  // Silverlight (and dyed), Darklight, Arclight (and inactive), Emberlight, burning claws, scorching bow, purging staff, holy water.
  for (const id of [2402, 6745, 6746, 19675, 30305, 29589, 29577, 29591, 29594, 732]) {
    assert.ok(breaks(d, WEAPON_SLOT, id).includes("Darkness Is Your Ally?"), name(id));
  }
  // Inquisitor's mace, twisted bow, thunder khopesh, slayer's staff, eye of ayak.
  for (const id of [24417, 20997, 30388, 4170, 31113]) assert.ok(!breaks(d, WEAPON_SLOT, id).includes("Darkness Is Your Ally?"), name(id));
  // Rondache, dragonfire shield, toktz-ket-xil, crystal shield, elysian spirit shield, twisted buckler, Elidinis' ward (f).
  for (const id of [34719, 11283, 6524, 23991, 12817, 21000, 27251]) assert.deepEqual(breaks(d, SHIELD_SLOT, id), [], name(id));
  // Avernic and dragon defenders, a god book, the antler guard, the aquanite hopper, a tome.
  for (const id of [22322, 12954, 12608, 31081, 32879, 20714]) assert.deepEqual(breaks(d, SHIELD_SLOT, id), ["Mine's Better"], name(id));
});

// ---------------------------------------------------------------- one delve

test("Exposed Doom: a kill during the melee charge, by the hit that stops it or its bonus; not one outside it", (t) => {
  const plain = delver(t).begin();
  plain.kill();
  assert.equal(plain.done("Exposed Doom"), false, "no charge");

  const hit = delver(t).begin();
  hit.run.attacks.startCharge();
  hit.kill();
  assert.equal(hit.done("Exposed Doom"), true, "the hit that stops it");

  // The bonus is a fifth of the Strength bonus, a tick after the hit: the mace's 89 and the shield's 7 give 19.
  const bonus = delver(t).begin();
  const { run, boss } = bonus;
  boss.setHitpoints(500);
  run.attacks.startCharge();
  bonus.attack();
  bonus.until(() => Number.isFinite(run.punishedAt), "the charge stopped");
  boss.setHitpoints(5);
  bonus.rest();
  bonus.until(() => run.stage !== "fight", "the bonus killed it", 3);
  assert.equal(bonus.done("Exposed Doom"), true, "the bonus");

  const late = delver(t).begin();
  late.boss.setHitpoints(500);
  late.run.attacks.startCharge();
  late.attack();
  late.until(() => Number.isFinite(late.run.punishedAt), "the charge stopped");
  late.rest();
  late.turn(3);
  late.kill();
  assert.equal(late.done("Exposed Doom"), false, "after the punish");
});

/** Delve `level` with the Doom burrowed, or out of it again. */
function burrowed(t, level, { out = false } = {}) {
  const d = delveAt(t, level);
  shielded(d);
  // Nothing it does hurts: the player only has to be there when it falls.
  d.run.hurt = () => {};
  d.run.attacks.orbLands = () => {};
  d.run.shield.damage(1000);
  assert.equal(d.run.attacks.phase, "burrow");
  if (out) d.until(() => d.run.attacks.phase !== "burrow", "the Doom out of its burrow");
  else d.turn(8);
  return d;
}

test("Mokhaiotl Drift: delve 8 or deeper, up to the Doom surfacing from its first burrow", (t) => {
  for (const [level, earned] of [[7, false], [8, true], [9, true]]) {
    const d = burrowed(t, level);
    d.kill();
    assert.equal(d.done("Mokhaiotl Drift"), earned, `burrowed at delve ${level}`);
  }
  const before = delveAt(t, 8);
  before.kill();
  assert.equal(before.done("Mokhaiotl Drift"), true, "before it ever burrows");

  for (const [ticks, earned] of [[0, true], [4, true], [5, false]]) {
    const d = burrowed(t, 8, { out: true });
    d.hold();
    d.turn(ticks);
    d.run.boss.setHitpoints(0);
    assert.equal(d.run.stage, "burrowing");
    assert.equal(d.done("Mokhaiotl Drift"), earned, `${ticks} ticks after it surfaces`);
  }
});

/** An earthen shield walking `tiles` tiles east over acid on its first `acid` of them; two volatile earth destroyed by hits. */
function earthenShield(d, tiles, acid) {
  const { run } = d;
  const { hazards } = run;
  hazards.clearVolatileEarth();
  const at = (x) => run.tile({ x: 1302 + x, y: 9563, z: 0 });
  for (let x = 0; x < acid; x++) run.acid.place(at(x));
  for (const tile of [at(tiles - 1), at(0)]) {
    const earth = run.spawnNpc(Shared.NPC.VOLATILE_EARTH, tile);
    earth.__doomEarth = true;
    hazards.earth.add(earth);
    earth.setHitpoints(0);
  }
  assert.ok(hazards.shield, "an earthen shield");
  return hazards.shield;
}

test("Mopping up: at once when one earthen shield clears its eighth tile of acid", (t) => {
  const d = delveAt(t, 4);
  d.moveTo(1311 + Shared.DEEP.dx, 9580 + Shared.DEEP.dy);
  for (let i = 0; i < 2; i++) {
    const shield = earthenShield(d, 12, 7);
    d.until(() => d.run.hazards.shield === null, "the shield gone");
    assert.equal(shield.splatsCleared, 7);
  }
  assert.equal(d.done("Mopping up"), false, "seven each from two shields");

  const shield = earthenShield(d, 12, 12);
  d.until(() => shield.splatsCleared === 7, "seven cleared");
  assert.equal(d.done("Mopping up"), false, "seven");
  d.until(() => shield.splatsCleared === 8, "eight cleared");
  assert.equal(d.done("Mopping up"), true, "eight, the Doom still up");
  assert.equal(d.run.stage, "fight");
});
