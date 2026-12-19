// Run after `yarn build`: node --test tests/purging-staff-special.test.cjs
//
// Scatter Ashes with real plugins, a real Player wielding the staff and real NPCs (public capture 235/03315 for the
// refusal lines): the demonbane spell choice and its runes, the cast's animation and graphic, spell range, both
// refusals, the kill's energy refund, 3-tick attack delay reduction and its `vfx_ignite_staff_01_2x2` /
// `ignited_staff_01` effect. The same rules are then checked as units against a stub core.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/quest-requirements-on.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  // The Wiki's monster attributes (demon, undead, ...) come with the NPC definitions.
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function armed(t) {
  const p = new Player(new BotPlayerSession());
  p.setUsername("purging");
  const messages = [];
  t.mock.method(p, "sendMessage", (m) => messages.push(m));
  p.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.PURGING_STAFF, 1));
  WeaponInterfaceManager.assign(p);
  p.setSpecialPercentage(100);
  p.setSpecialActivated(true);
  assert.ok(p.getCombatSpecial(), "the staff has its special");
  return { p, messages, method: p.getCombatSpecial().getCombatMethod() };
}
const npc = (id) => new core.NPC(id, new core.Location(3222, 3218, 0));

test("against a non-demon: refused with the recorded line, the special disarmed, no energy spent", (t) => {
  const f = armed(t);
  assert.equal(f.method.canAttack(f.p, npc(core.NpcIdentifiers.MAN)), false);
  assert.deepEqual(f.messages, ["You can't use this special attack against non-demon enemies."]);
  assert.equal(f.p.isSpecialActivated(), false);
  assert.equal(f.p.getSpecialPercentage(), 100);
});

/** A player who meets the Arceuus requirements: the spellbook, Magic level, runes and the quest. */
function ready(t, { spellbook = core.MagicSpellbook.ARCEUUS, magic = 99, runes = { 554: 100, 566: 100, 562: 100 }, akd = 150 } = {}) {
  const f = armed(t);
  f.p.setSpellbook(spellbook);
  if (magic > 1) {
    f.p.getSkillManager().setMaxLevel(core.Skill.MAGIC, magic);
    f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, magic);
  }
  for (const [id, amount] of Object.entries(runes)) {
    if (amount > 0) f.p.getInventory().add(new core.Item(Number(id), amount));
  }
  f.p.setAttribute("quest.a_kingdom_divided.stage", akd);
  return f;
}

const demon = () => new core.NPC(core.NpcIdentifiers.LESSER_DEMON, new core.Location(3222, 3218, 0));

test("against a demon the special is allowed, casting the best demonbane spell and paying its runes", (t) => {
  const f = ready(t);
  assert.equal(f.method.canAttack(f.p, demon()), true);
  assert.deepEqual(f.messages, []);
  assert.equal(f.p.isSpecialActivated(), true);
  assert.equal(f.p.getCombat().getCastSpell(), core.CombatSpells.DARK_DEMONBANE, "Dark Demonbane at Magic 99");
  assert.equal(f.p.getInventory().getAmount(554), 93, "7 fire runes paid");
  assert.equal(f.p.getInventory().getAmount(566), 98, "2 soul runes paid");
});

test("the cast drains 25% and starts the spell's cast animation and graphic", (t) => {
  const f = ready(t);
  const target = demon();
  assert.equal(f.method.canAttack(f.p, target), true);
  const animations = [];
  const graphics = [];
  t.mock.method(f.p, "performAnimation", (animation) => animations.push(animation.getId()));
  t.mock.method(f.p, "performGraphic", (graphic) => graphics.push(graphic.getId()));
  f.method.start(f.p, target);
  assert.equal(f.p.getSpecialPercentage(), 75);
  assert.deepEqual(animations, [8977], "human_spellcast_demonbane");
  assert.deepEqual(graphics, [1869], "dark_demonbane_cast_spotanim");
});

test("casts at spell range, not the staff's melee range", (t) => {
  const f = ready(t);
  assert.equal(f.method.attackDistance(f.p), 10);
  assert.equal(f.method.canPursue(f.p, demon()), true);
});

test("uses Superior and Inferior Demonbane when the Magic level does not allow Dark", (t) => {
  const superior = ready(t, { magic: 70 });
  assert.equal(superior.method.canAttack(superior.p, demon()), true);
  assert.equal(superior.p.getCombat().getCastSpell(), core.CombatSpells.SUPERIOR_DEMONBANE);
  const inferior = ready(t, { magic: 44 });
  assert.equal(inferior.method.canAttack(inferior.p, demon()), true);
  assert.equal(inferior.p.getCombat().getCastSpell(), core.CombatSpells.INFERIOR_DEMONBANE);
});

test("falls back to a lower demonbane spell when the better spell's runes are missing", (t) => {
  const f = ready(t, { runes: { 554: 100, 566: 0, 562: 100 } });
  assert.equal(f.method.canAttack(f.p, demon()), true);
  assert.equal(f.p.getCombat().getCastSpell(), core.CombatSpells.INFERIOR_DEMONBANE);
});

test("without A Kingdom Divided it casts Inferior Demonbane, which the quest leaves open, and says nothing about the lock", (t) => {
  const f = ready(t, { akd: 0 });
  assert.equal(f.method.canAttack(f.p, demon()), true);
  assert.deepEqual(f.messages, [], "the lock's line is not shown for a spell the special did not pick");
  assert.equal(f.p.getCombat().getCastSpell(), core.CombatSpells.INFERIOR_DEMONBANE);
  assert.equal(f.p.getInventory().getAmount(554), 97, "3 fire runes paid");
  assert.equal(f.p.getInventory().getAmount(562), 99, "1 chaos rune paid");
  assert.equal(f.p.getInventory().getAmount(566), 100, "no soul runes for Inferior Demonbane");
});

test("refused without the Arceuus spellbook: the recorded line, disarmed, no energy or runes spent", (t) => {
  const f = ready(t, { spellbook: core.MagicSpellbook.NORMAL });
  assert.equal(f.method.canAttack(f.p, demon()), false);
  assert.deepEqual(f.messages, ["You lack the requirements to cast a demonbane spell!"]);
  assert.equal(f.p.isSpecialActivated(), false);
  assert.equal(f.p.getSpecialPercentage(), 100);
  assert.equal(f.p.getInventory().getAmount(554), 100);
});

test("refused with no demonbane spell the player can cast (Magic level or runes)", (t) => {
  for (const options of [{ magic: 43 }, { runes: { 554: 0, 566: 0, 562: 0 } }]) {
    const f = ready(t, options);
    assert.equal(f.method.canAttack(f.p, demon()), false);
    assert.deepEqual(f.messages, ["You lack the requirements to cast a demonbane spell!"]);
    assert.equal(f.p.isSpecialActivated(), false);
    assert.equal(f.p.getSpecialPercentage(), 100);
  }
});

test("a killing hit refunds the 25% spent and brings the next attack 3 ticks forward", (t) => {
  const f = ready(t);
  const target = demon();
  assert.equal(f.method.canAttack(f.p, target), true);
  f.method.start(f.p, target);
  const hits = f.method.hits(f.p, target);
  assert.equal(f.p.getSpecialPercentage(), 75);
  f.p.getCombat().setAttackDelay(2);
  t.mock.method(target, "getHitpoints", () => 0);
  hits[0].getHits()[0].notifyApplied(65);
  assert.equal(f.p.getSpecialPercentage(), 100, "the 25 spent is refunded");
  assert.equal(f.p.getCombat().getAttackDelay(), 0, "2 - 3: ready at the landing tick");
});

test("the killing hit shows the staff's effect on the demon and the caster hears it", (t) => {
  const f = ready(t);
  const target = demon();
  assert.equal(f.method.canAttack(f.p, target), true);
  f.method.start(f.p, target);
  const hits = f.method.hits(f.p, target);
  const graphics = [];
  t.mock.method(target, "performGraphic", (graphic) => graphics.push(graphic.getId()));
  const sounds = [];
  t.mock.method(core.Sounds, "sendSound", (_player, sound) => sounds.push([sound.getId(), sound.getDelay()]));
  t.mock.method(target, "getHitpoints", () => 0);
  hits[0].getHits()[0].notifyApplied(65);
  assert.deepEqual(graphics, [2812], "vfx_ignite_staff_01_2x2 on the demon");
  assert.deepEqual(sounds, [[9315, 5]], "ignited_staff_01, delay 5");
});

test("a hit that does not kill refunds and speeds up nothing", (t) => {
  const f = ready(t);
  const target = demon();
  assert.equal(f.method.canAttack(f.p, target), true);
  f.method.start(f.p, target);
  const hits = f.method.hits(f.p, target);
  f.p.getCombat().setAttackDelay(2);
  const graphics = [];
  t.mock.method(target, "performGraphic", (graphic) => graphics.push(graphic.getId()));
  const sounds = [];
  t.mock.method(core.Sounds, "sendSound", (_player, sound) => sounds.push(sound.getId()));
  t.mock.method(target, "getHitpoints", () => 100);
  hits[0].getHits()[0].notifyApplied(30);
  assert.equal(f.p.getSpecialPercentage(), 75);
  assert.equal(f.p.getCombat().getAttackDelay(), 2);
  assert.deepEqual(graphics, [], "no kill effect");
  assert.deepEqual(sounds, [], "no kill sound");
});

const ARCEUUS = Symbol("arceuus");
const STANDARD = Symbol("standard");
const MAGIC = Symbol("magic");

function item(id, amount) {
  return { id, amount, getId: () => id, getAmount: () => amount };
}

function setup() {
  let registered = null;
  const log = { drains: [], updates: [], superCanAttack: [], superStart: 0, superHits: 0, baseHits: null, sounds: [] };
  const spells = {
    DARK_DEMONBANE: { name: "dark", level: 82, levelRequired() { return this.level; },
      itemsRequired: () => [item(554, 7), item(566, 2)], itemsToConsume(_p, items) { return items; }, getSpellbook: () => ARCEUUS, spellId: () => 20400 },
    SUPERIOR_DEMONBANE: { name: "superior", level: 62, levelRequired() { return this.level; },
      itemsRequired: () => [item(554, 5), item(566, 1)], itemsToConsume(_p, items) { return items; }, getSpellbook: () => ARCEUUS, spellId: () => 20399 },
    INFERIOR_DEMONBANE: { name: "inferior", level: 44, levelRequired() { return this.level; },
      itemsRequired: () => [item(554, 3), item(562, 1)], itemsToConsume(_p, items) { return items; }, getSpellbook: () => ARCEUUS, spellId: () => 20398 },
  };
  class MagicCombatMethod {
    canPursue() { return true; }
    canAttack() { log.superCanAttack.push(true); return !log.refuseSuper; }
    start() { log.superStart++; }
    hits() { log.superHits++; return log.baseHits ?? []; }
    type() { return MAGIC; }
    attackDistance() { return 10; }
  }
  class Graphic {
    constructor(id) { this.id = id; }
    getId() { return this.id; }
  }
  class Sound {
    constructor(id, loops = 1, delay = 0, volume = 0) {
      Object.assign(this, { id, loops, delay, volume });
    }
    getId() { return this.id; }
    getDelay() { return this.delay; }
  }
  const core = {
    CombatSpecial: {
      drain: (character, amount) => {
        log.drains.push(amount);
        character.setSpecialPercentage(character.getSpecialPercentage() - amount);
      },
      updateBar: (player) => log.updates.push(player.getSpecialPercentage()),
    },
    CombatSpells: spells,
    Graphic,
    ItemIdentifiers: { PURGING_STAFF: 29594, PURGING_STAFF_2: 29595 },
    MagicCombatMethod,
    MagicSpellbook: { ARCEUUS, NORMAL: STANDARD },
    Skill: { MAGIC: 6 },
    Sound,
    Sounds: { sendSound: (_player, sound) => log.sounds.push([sound.getId(), sound.getDelay()]) },
    Spell: { inventoryShortfall: (player, items) => items.filter((i) => player.inventory[i.id] < i.amount) },
    PluginManager: {
      checkSpellRuneSource: (player, missing) => player.runeSourceCovers === true && missing.length > 0,
      // A Kingdom Divided's lock, as ArceuusQuestLock answers it: the refusal line is the hook's own.
      emitSpellDisabled: (player, spellbook, spellId, spell) => {
        if (!player.lockedSpells.includes(spell.name)) return false;
        player.sendMessage("You need to complete A Kingdom Divided to cast this spell.");
        return true;
      },
    },
  };
  require("../plugins/combat/specials/PurgingStaff.SpecialAttack")({
    core,
    registerCombatSpecial: (definition) => { registered = definition; },
  });

  function makePlayer({ magic = 99, spellbook = ARCEUUS, energy = 100, inventory = {}, runeSourceCovers = false, lockedSpells = [] } = {}) {
    let delay = 2;
    const combat = {
      castSpell: null,
      resets: 0,
      getCastSpell() { return this.castSpell; },
      setCastSpell(spell) { this.castSpell = spell; },
      reset() { this.resets++; },
      getAttackDelay: () => delay,
      setAttackDelay(ticks) { delay = Math.max(0, ticks | 0); },
    };
    const player = {
      magic, spellbook, energy, inventory: { 554: 100, 566: 100, 562: 100, ...inventory }, runeSourceCovers, lockedSpells,
      specialActivated: true, messages: [], combat,
      isPlayer: () => true,
      getAsPlayer() { return this; },
      getSpellbook: () => player.spellbook,
      getSkillManager: () => ({ getCurrentLevel: () => player.magic }),
      getSpecialPercentage: () => player.energy,
      setSpecialPercentage: (value) => { player.energy = value; },
      incrementSpecialPercentage: (amount) => { player.energy = Math.min(100, player.energy + amount); },
      isSpecialActivated: () => player.specialActivated,
      setSpecialActivated: (on) => { player.specialActivated = on; },
      sendMessage: (text) => player.messages.push(text),
      getCombat: () => combat,
    };
    return player;
  }

  function makeTarget({ demon = true, hitpoints = 140 } = {}) {
    const target = {
      hitpoints,
      graphics: [],
      isNpc: () => true,
      getAsNpc: () => ({ getCurrentDefinition: () => ({ hasAttribute: (name) => name === "demon" && demon }) }),
      getHitpoints: () => target.hitpoints,
      performGraphic(graphic) { target.graphics.push(graphic.getId()); },
    };
    return target;
  }

  /** A rolled hit whose splats take the health off the target, then run the onApplied observers. */
  function makeHit(target, damages = [65]) {
    const splats = damages.map((damage) => {
      const observers = [];
      return {
        damage,
        onApplied(observer) { observers.push(observer); return this; },
        land() {
          const taken = Math.min(target.hitpoints, damage);
          target.hitpoints -= taken;
          for (const observer of observers) observer(taken);
        },
      };
    });
    return { getHits: () => splats, splats };
  }

  return { special: registered, method: registered.combatMethod, spells, log, makePlayer, makeTarget, makeHit };
}

test("registers the purging staff and inherits the magic method (spell range, Magic type)", () => {
  const { special, method } = setup();
  assert.equal(special.id, "purging_staff");
  assert.deepEqual(special.itemIds, [29594, 29595]);
  assert.equal(special.drainAmount, 25);
  assert.equal(method.type(), MAGIC);
  assert.equal(method.attackDistance(), 10, "casts at spell range, not the staff's melee 1");
});

test("uses the best demonbane spell the player can cast", () => {
  const { method, spells, makePlayer, makeTarget } = setup();
  const target = makeTarget();
  for (const [magic, expected] of [[99, spells.DARK_DEMONBANE], [82, spells.DARK_DEMONBANE],
    [81, spells.SUPERIOR_DEMONBANE], [62, spells.SUPERIOR_DEMONBANE],
    [61, spells.INFERIOR_DEMONBANE], [44, spells.INFERIOR_DEMONBANE]]) {
    const player = makePlayer({ magic });
    assert.equal(method.canAttack(player, target), true);
    assert.equal(player.getCombat().getCastSpell(), expected, `Magic ${magic}`);
  }
});

test("falls back to a lower demonbane spell when the better spell's runes are missing", () => {
  const { method, spells, makePlayer, makeTarget } = setup();
  const player = makePlayer({ magic: 99, inventory: { 566: 0 } });
  assert.equal(method.canAttack(player, makeTarget()), true);
  assert.equal(player.getCombat().getCastSpell(), spells.INFERIOR_DEMONBANE);
});

test("a spell the world locks is skipped silently and the next one cast", () => {
  const { method, spells, makePlayer, makeTarget } = setup();
  const player = makePlayer({ magic: 99, lockedSpells: ["dark", "superior"] });
  assert.equal(method.canAttack(player, makeTarget()), true);
  assert.equal(player.getCombat().getCastSpell(), spells.INFERIOR_DEMONBANE);
  assert.deepEqual(player.messages, [], "the lock's line is not shown for a spell the special did not pick");
});

test("a rune pouch counts as the runes", () => {
  const { method, spells, makePlayer, makeTarget } = setup();
  const player = makePlayer({ magic: 99, inventory: { 554: 0, 566: 0 }, runeSourceCovers: true });
  assert.equal(method.canAttack(player, makeTarget()), true);
  assert.equal(player.getCombat().getCastSpell(), spells.DARK_DEMONBANE);
});

test("refuses a non-demon target: message, disarmed, nothing spent, target given up", () => {
  const { method, log, makePlayer, makeTarget } = setup();
  const player = makePlayer();
  assert.equal(method.canAttack(player, makeTarget({ demon: false })), false);
  assert.deepEqual(player.messages, ["You can't use this special attack against non-demon enemies."]);
  assert.equal(player.isSpecialActivated(), false);
  assert.equal(player.getCombat().resets, 1);
  assert.equal(player.getCombat().getCastSpell(), null);
  assert.deepEqual(log.drains, []);
});

test("refuses without the Arceuus spellbook", () => {
  const { method, makePlayer, makeTarget } = setup();
  const player = makePlayer({ spellbook: STANDARD });
  assert.equal(method.canAttack(player, makeTarget()), false);
  assert.deepEqual(player.messages, ["You lack the requirements to cast a demonbane spell!"]);
  assert.equal(player.isSpecialActivated(), false);
  assert.equal(player.getCombat().getCastSpell(), null);
});

test("refuses with no demonbane spell the player can cast (level or runes)", () => {
  const { method, makePlayer, makeTarget } = setup();
  for (const options of [{ magic: 43 }, { inventory: { 554: 0, 562: 0 } }]) {
    const player = makePlayer(options);
    assert.equal(method.canAttack(player, makeTarget()), false);
    assert.deepEqual(player.messages, ["You lack the requirements to cast a demonbane spell!"]);
    assert.equal(player.isSpecialActivated(), false);
  }
});

test("the superclass refusing clears the temporary cast spell", () => {
  const { method, makePlayer, makeTarget, log } = setup();
  const player = makePlayer();
  log.refuseSuper = true;
  assert.equal(method.canAttack(player, makeTarget()), false);
  assert.equal(log.superCanAttack.length, 1, "the spell's own canCast decided");
  assert.equal(player.getCombat().getCastSpell(), null);
});

test("pursuit never refuses: canAttack owns the refusal line", () => {
  const { method } = setup();
  assert.equal(method.canPursue(), true);
});

test("cast drains 25% and starts the spell cast", () => {
  const { method, log, makePlayer, makeTarget } = setup();
  const player = makePlayer({ energy: 55 });
  const target = makeTarget();
  method.canAttack(player, target);
  method.start(player, target);
  assert.deepEqual(log.drains, [25]);
  assert.equal(player.getSpecialPercentage(), 30);
  assert.equal(log.superStart, 1, "the spell's cast animation, graphic and runes run through MagicCombatMethod.start");
  assert.equal(log.superHits, 0);
});

test("a killing hit refunds the energy spent and makes the next attack 3 ticks sooner", () => {
  const { method, log, makePlayer, makeTarget, makeHit } = setup();
  const player = makePlayer({ energy: 70 });
  const target = makeTarget({ hitpoints: 60 });
  const hit = makeHit(target, [65]);
  log.baseHits = [hit];
  method.canAttack(player, target);
  method.start(player, target);
  assert.deepEqual(method.hits(player, target), [hit]);
  assert.equal(log.superHits, 1);
  assert.equal(player.getSpecialPercentage(), 45);
  assert.equal(player.getCombat().getAttackDelay(), 2, "2 ticks left of the 5-tick cast (the hit lands at cast+3)");
  hit.splats[0].land();
  assert.equal(target.getHitpoints(), 0, "the demon died");
  assert.equal(player.getSpecialPercentage(), 70, "the 25 spent is refunded");
  assert.equal(player.getCombat().getAttackDelay(), 0, "2 - 3: ready at the hit's landing tick, speed 3");
  assert.deepEqual(log.updates.slice(-1), [70]);
  assert.deepEqual(target.graphics, [2812], "vfx_ignite_staff_01_2x2 on the demon");
  assert.deepEqual(log.sounds, [[9315, 5]], "ignited_staff_01, delay 5");
});

test("a hit that does not kill refunds and speeds up nothing", () => {
  const { method, log, makePlayer, makeTarget, makeHit } = setup();
  const player = makePlayer({ energy: 70 });
  const target = makeTarget({ hitpoints: 140 });
  const hit = makeHit(target, [30]);
  log.baseHits = [hit];
  method.canAttack(player, target);
  method.start(player, target);
  method.hits(player, target);
  hit.splats[0].land();
  assert.equal(player.getSpecialPercentage(), 45);
  assert.equal(player.getCombat().getAttackDelay(), 2);
  assert.deepEqual(target.graphics, [], "no kill effect");
  assert.deepEqual(log.sounds, [], "no kill sound");
});

test("a splash does no damage and nothing is refunded", () => {
  const { method, log, makePlayer, makeTarget, makeHit } = setup();
  const player = makePlayer({ energy: 70 });
  const target = makeTarget({ hitpoints: 140 });
  const hit = makeHit(target, [0]);
  log.baseHits = [hit];
  method.canAttack(player, target);
  method.start(player, target);
  method.hits(player, target);
  hit.splats[0].land();
  assert.equal(player.getSpecialPercentage(), 45);
  assert.equal(player.getCombat().getAttackDelay(), 2);
});

test("only the hit that brings the demon to 0 rewards, even with two splats", () => {
  const { method, log, makePlayer, makeTarget, makeHit } = setup();
  const player = makePlayer({ energy: 70 });
  const target = makeTarget({ hitpoints: 140 });
  const hit = makeHit(target, [30, 130]);
  log.baseHits = [hit];
  method.canAttack(player, target);
  method.start(player, target);
  method.hits(player, target);
  hit.splats[0].land();
  assert.equal(target.getHitpoints(), 110);
  assert.equal(player.getSpecialPercentage(), 45, "not dead yet");
  hit.splats[1].land();
  assert.equal(target.getHitpoints(), 0);
  assert.equal(player.getSpecialPercentage(), 70, "refunded once");
  assert.equal(player.getCombat().getAttackDelay(), 0);
});

test("after a cast that does not kill, the player keeps the target and the temporary cast is cleared", (t) => {
  const f = ready(t);
  const target = demon();
  const combat = f.p.getCombat();
  assert.equal(f.method.canAttack(f.p, target), true);
  const spell = combat.getCastSpell();
  combat.attack(target);
  f.method.start(f.p, target);
  f.method.hits(f.p, target);
  f.method.finished(f.p, target);
  assert.equal(combat.getTarget(), target, "live 235/03323 tick 6418: the staff keeps fighting in melee");
  assert.equal(combat.getCastSpell(), null, "the one-off demonbane cast is not kept");
  assert.equal(combat.getPreviousCast(), spell, "recorded for the cast's effects");
});
