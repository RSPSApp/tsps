// Run after `yarn build`: node --test tests/pvp-combat-sounds.test.cjs
//
// #9342: what the attacker, the struck player and someone watching each hear of a fight between players, counted
// packet by packet. Every plugin is loaded; the players are real, with real worn items, and the hits land through
// the real hit queue. Bots attack like players but get no packets themselves. docs/block-sounds.md,
// docs/special-attack-sounds.md.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const { blockSoundIds } = require("../plugins/combat/BlockSounds.PlayerHitSounds");

const SOUND_OPCODES = [encodeSound(1)[0], encodeSound(1, { x: 1, y: 1, level: 0, radius: 1 })[0]];
const RED_DHIDE_BODY = 2501, RUNE_KITESHIELD = 1201, RUNE_DEFENDER = 8850;
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load(); // attack styles
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const synth = (id, delay = 0) => encodeSound(id, { loops: 1, delay });
const area = (id, delay = 0, radius = 5) => encodeSound(id, { x: 3200, y: 3200, level: 0, loops: 1, delay, radius, attenuation: 0 });

let nextIndex = 1300;
function player(t, x, { bot = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  const frames = [];
  p.setIndex(nextIndex++);
  p.setUsername(`sound${p.getIndex()}`);
  p.setLocation(new core.Location(x, 3200, 0));
  p.setRegistered(true);
  p.setNeedsPlacement(false);
  p.setAutoRetaliate(false);
  p.setPlayerBot(bot);
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  p.setHitpoints(99);
  session.sendClientPacket = (frame) => { frames.push(Buffer.from(frame)); return true; };
  t.after(() => {
    p.setRegistered(false);
    p.getCombat().getHitQueue().clear();
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, sounds: () => frames.filter((frame) => SOUND_OPCODES.includes(frame[0])), clear: () => { frames.length = 0; } };
}

function fight(t, { bot = false, weapon, npcAttacker = false } = {}) {
  const attacker = player(t, 3200, { bot }), target = player(t, 3201), bystander = player(t, 3202);
  const all = [attacker, target, bystander];
  t.mock.method(core.World, "getPlayers", () => all.map((a) => a.p));
  t.mock.method(core.Misc, "getRandom", () => 0);
  if (weapon) {
    attacker.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
    WeaponInterfaceManager.assign(attacker.p);
  }
  let source = attacker.p;
  if (npcAttacker) {
    source = core.NPC.create(npcAttacker === true ? core.NpcIdentifiers.MAN : npcAttacker, new core.Location(3200, 3200));
    source.setIndex(nextIndex++); source.setRegistered(true); source.setNeedsPlacement(false);
    t.after(() => source.setRegistered(false));
  }
  const wear = (slot, id) => target.p.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));
  const clear = () => all.forEach((a) => a.clear());
  /** Lands one hit with these splats, as the hit queue does when it comes due. */
  const land = (values, method = { type: () => core.CombatType.MELEE, accuracyDefenceType: () => undefined }) => {
    const hit = new core.PendingHit(source, target.p, method, {
      damage: values[0], hitAmount: values.length, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
    });
    hit.getHits().forEach((part, i) => part.setDamage(values[i]));
    hit.updateTotalDamage();
    clear();
    target.p.getCombat().getHitQueue().addPendingHit(hit, core.World.processCycle + 1);
    core.World.processCycle++;
    target.p.getCombat().getHitQueue().process(core.World.processCycle);
  };
  const special = (victim = target.p) => {
    attacker.p.setSpecialPercentage(100);
    attacker.p.setSpecialActivated(true);
    clear();
    attacker.p.getCombatSpecial().getCombatMethod().start(attacker.p, victim);
  };
  return { attacker, target, bystander, source, wear, land, special };
}

const heard = ({ attacker, target, bystander }) => ({ attacker: attacker.sounds(), target: target.sounds(), bystander: bystander.sounds() });

test("a 0 on a player: their armour's block sound at delay 20 for them, at once for the attacker, nothing for anyone else", (t) => {
  const f = fight(t);
  f.land([0]);
  assert.deepEqual(heard(f), { attacker: [synth(511)], target: [synth(511, 20)], bystander: [] }, "nothing worn");
  f.wear("BODY_SLOT", RED_DHIDE_BODY);
  f.land([0]);
  assert.deepEqual(heard(f), { attacker: [synth(2811)], target: [synth(2811, 20)], bystander: [] }, "d'hide");
  f.wear("SHIELD_SLOT", RUNE_DEFENDER);
  f.land([0]);
  assert.deepEqual(heard(f), { attacker: [synth(2811)], target: [synth(2811, 20)], bystander: [] }, "a defender leaves it to the body");
  f.wear("SHIELD_SLOT", RUNE_KITESHIELD);
  f.land([0]);
  assert.deepEqual(heard(f), { attacker: [synth(2746)], target: [synth(2746, 20)], bystander: [] }, "a shield beats the body");
});

test("an npc's 0 sounds the same for the struck player, and for nobody else", (t) => {
  const f = fight(t, { npcAttacker: true });
  f.wear("SHIELD_SLOT", RUNE_KITESHIELD);
  f.land([0]);
  assert.deepEqual(heard(f), { attacker: [], target: [synth(2746, 20)], bystander: [] });
});

for (const [name, npc, id] of [["an aberrant spectre's goo", 2, 273], ["a thrower troll's rock", 4136, 860], ["an ice troll female's rock", 5830, 860],
  ["a frenzied ice troll female's rock", 5825, 860], ["a deviant spectre's goo", 7279, 273], ["a giant snail's acid", 5628, 1184]]) {
  test(`${name} lands with its own sound, and no block sound or hurt voice`, (t) => {
    const f = fight(t, { npcAttacker: npc });
    f.wear("SHIELD_SLOT", RUNE_KITESHIELD);
    // The npc's own attack, as the game picks it.
    const method = core.CombatFactory.getMethod(f.source);
    for (const damage of [0, 3]) {
      f.land([damage], method);
      assert.deepEqual(heard(f), { attacker: [], target: [synth(id)], bystander: [] }, `damage ${damage}`);
    }
  });
}

test("a frenzied ice troll female's melee, if it lands one, has the ordinary sounds", (t) => {
  const f = fight(t, { npcAttacker: 5825 });
  f.wear("SHIELD_SLOT", RUNE_KITESHIELD);
  f.land([0]);
  assert.deepEqual(f.target.sounds(), [synth(2746, 20)]);
});

test("two rocks landing together: one makes the impact sound, the other the ordinary one (rsprox 243/970784 tick 7415)", (t) => {
  const f = fight(t, { npcAttacker: 5825 });
  f.wear("SHIELD_SLOT", 10826); // Neitiznot shield, as recorded
  const method = core.CombatFactory.getMethod(f.source);
  const queue = f.target.p.getCombat().getHitQueue();
  const landTogether = (...damages) => {
    f.target.clear();
    for (const damage of damages) {
      queue.addPendingHit(new core.PendingHit(f.source, f.target.p, method, {
        damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false }), core.World.processCycle + 1);
    }
    core.World.processCycle++;
    queue.process(core.World.processCycle);
    return f.target.sounds();
  };
  assert.deepEqual(landTogether(0, 0), [synth(860), synth(1980, 20)]);
  const [rock, hurt, ...more] = landTogether(3, 3);
  assert.deepEqual([rock, more], [synth(860), []]);
  assert.notDeepEqual(hurt, synth(860), "the second is the hurt voice");
  assert.deepEqual(landTogether(0), [synth(860)], "the next tick's rock has its sound again");
});

test("an ordinary hit landing first beside a rock: the impact replaces the first splat's sound, whoever dealt it (rsprox 227/00083 tick 5940)", (t) => {
  const f = fight(t, { npcAttacker: 5825 });
  f.wear("SHIELD_SLOT", RUNE_KITESHIELD);
  const rock = core.CombatFactory.getMethod(f.source);
  const melee = { type: () => core.CombatType.MELEE, accuracyDefenceType: () => undefined };
  const queue = f.target.p.getCombat().getHitQueue();
  const landTogether = (...hits) => {
    [f.attacker, f.target].forEach((a) => a.clear());
    for (const [source, method, damage] of hits) {
      queue.addPendingHit(new core.PendingHit(source, f.target.p, method, {
        damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false }), core.World.processCycle + 1);
    }
    core.World.processCycle++;
    queue.process(core.World.processCycle);
    return f.target.sounds();
  };
  const block = synth(2746, 20), hurt = synth(518, 20);
  assert.deepEqual(landTogether([f.source, melee, 0], [f.source, rock, 3]), [synth(860), hurt]);
  assert.deepEqual(landTogether([f.source, melee, 3], [f.source, rock, 0]), [synth(860), block]);
  assert.deepEqual(landTogether([f.source, rock, 3], [f.source, melee, 0]), [synth(860), block]);
  assert.deepEqual(landTogether([f.attacker.p, melee, 0], [f.source, rock, 3]), [synth(860), hurt]);
  assert.deepEqual(f.attacker.sounds(), [synth(2746)], "a player who dealt the first splat still hears it");
});

test("the Whisperer's ranged and magic attacks: her impact sound alone", (t) => {
  const Common = require("../plugins/bosses/whisperer/Common.Whisperer");
  const { Fight } = require("../plugins/bosses/whisperer/Fight.Whisperer");
  const f = fight(t, { npcAttacker: Common.data.npcs.boss });
  f.wear("SHIELD_SLOT", RUNE_KITESHIELD);
  const encounter = Object.assign(Object.create(Fight.prototype), { boss: f.source, player: f.target.p, alive: () => true });
  for (const [style, id] of [["ranged", 7316], ["magic", 7343]]) {
    for (const damage of [0, 3]) {
      t.mock.method(core.CombatFactory, "applyStyleDamage", (hit) => { hit.getHits()[0].setDamage(damage); hit.updateTotalDamage(); });
      f.target.clear();
      core.World.processCycle++;
      f.target.p.getCombat().getHitQueue().process(core.World.processCycle); // areas run after the hit queue
      const before = f.target.p.getHitpoints();
      encounter.impact(style);
      assert.equal(before - f.target.p.getHitpoints(), damage, "it landed");
      assert.deepEqual(f.target.sounds().map((frame) => frame.toString("hex")), [synth(id).toString("hex")], `${style}, damage ${damage}`);
    }
  }
});

test("the Tok-Xil's spines and the Ice Troll King's rock: the impact sound alone, once", (t) => {
  for (const [npc, id] of [[core.NpcIdentifiers.TOK_XIL_4, 1184], [core.NpcIdentifiers.ICE_TROLL_KING, 860]]) {
    const f = fight(t, { npcAttacker: npc });
    f.source.setLocation(new core.Location(3193, 3200)); // out of melee reach
    const method = core.CombatFactory.getMethod(f.source);
    method.start(f.source, f.target.p);
    for (const damage of [0, 3]) {
      const [hit] = method.hits(f.source, f.target.p);
      hit.getHits().forEach((part) => part.setDamage(damage));
      hit.updateTotalDamage();
      [f.attacker, f.target, f.bystander].forEach((a) => a.clear());
      f.target.p.getCombat().getHitQueue().addPendingHit(hit, core.World.processCycle + 1);
      core.World.processCycle++;
      f.target.p.getCombat().getHitQueue().process(core.World.processCycle);
      assert.deepEqual(heard(f), { attacker: [], target: [synth(id)], bystander: [] }, `npc ${npc}, damage ${damage}`);
    }
  }
});

test("a bot's hits are heard by the player it strikes: a hurt voice for damage, a block for a 0, once each", (t) => {
  const f = fight(t, { bot: true });
  f.land([7]);
  assert.equal(f.target.p.getHitpoints(), 92);
  assert.deepEqual(heard(f), { attacker: [], target: [synth(518, 20)], bystander: [] });
  f.land([0]);
  assert.deepEqual(heard(f), { attacker: [], target: [synth(511, 20)], bystander: [] });
});

test("a bot's own dragon dagger special, swung and landed by the game, sounds once per event for each listener", (t) => {
  const f = fight(t, { bot: true, weapon: 1215 });
  const { CombatFactory } = core;
  t.mock.method(CombatFactory, "canAttackByPolicy", () => require("../dist/game/content/combat/CombatFactory").CanAttackResponse.CAN_ATTACK);
  t.mock.method(CombatFactory, "canAttack", () => require("../dist/game/content/combat/CombatFactory").CanAttackResponse.CAN_ATTACK);
  const combat = f.attacker.p.getCombat();
  f.attacker.p.setSpecialPercentage(100);
  f.attacker.p.setSpecialActivated(true);
  combat.attack(f.target.p);
  [f.attacker, f.target, f.bystander].forEach((a) => a.clear());
  assert.equal(combat.performNewAttack(true), true, "the special went off");
  for (let i = 0; i < 3; i++) {
    core.World.processCycle++;
    f.target.p.getCombat().getHitQueue().process(core.World.processCycle);
  }
  const sounds = f.target.sounds();
  assert.deepEqual(sounds[0], synth(2537));
  assert.equal(sounds.length, 3, "the special and one sound for each of its two splats");
  for (const frame of sounds.slice(1)) assert.ok([synth(511, 20), synth(518, 20)].some((s) => s.equals(frame)));
  assert.deepEqual(f.attacker.sounds(), []);
  assert.deepEqual(f.bystander.sounds(), []);
});

test("a two-hit special sounds once for each splat shown, a 0 beside damage too", (t) => {
  const f = fight(t);
  f.wear("BODY_SLOT", RED_DHIDE_BODY);
  f.land([0, 0]);
  assert.deepEqual(heard(f), { attacker: [synth(2811), synth(2811)], target: [synth(2811, 20), synth(2811, 20)], bystander: [] });
  f.land([5, 0]);
  assert.deepEqual(heard(f), { attacker: [synth(518, 20), synth(2811)], target: [synth(518, 20), synth(2811, 20)], bystander: [] });
});

test("no splat, no block sound: a player's splash, and a poison or venom 0", (t) => {
  const f = fight(t);
  const splash = { type: () => core.CombatType.MAGIC, accuracyDefenceType: () => undefined };
  const isAccurate = t.mock.method(core.PendingHit.prototype, "isAccurate", () => false);
  f.land([0], splash);
  assert.deepEqual(heard(f), { attacker: [], target: [], bystander: [] }, "splash");
  isAccurate.mock.restore();
  for (const mask of ["GREEN", "YELLOW"]) {
    f.target.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(0, core.HitMask[mask])]);
    core.World.processCycle++;
    f.target.p.getCombat().getHitQueue().process(core.World.processCycle);
  }
  assert.deepEqual(heard(f), { attacker: [], target: [], bystander: [] }, "poison and venom");
});

for (const [name, weapon, id] of [["dragon dagger", 1215, 2537], ["granite maul", 4153, 2715]]) {
  test(`the ${name} special is private to the attacker and the player struck`, (t) => {
    const f = fight(t, { weapon });
    f.special();
    assert.deepEqual(heard(f), { attacker: [synth(id)], target: [synth(id)], bystander: [] });
    f.special(core.NPC.create(core.NpcIdentifiers.MAN, new core.Location(3201, 3200)));
    assert.deepEqual(heard(f), { attacker: [synth(id)], target: [], bystander: [] }, "on an npc: the attacker's alone");
    const botFight = fight(t, { weapon, bot: true });
    botFight.special();
    assert.deepEqual(heard(botFight), { attacker: [], target: [synth(id)], bystander: [] }, "a bot's special reaches the player it strikes");
  });
}

test("the whip special stays the attacker's own: no recording shows it from the other side", (t) => {
  const f = fight(t, { weapon: 4151 });
  f.special();
  assert.deepEqual(heard(f), { attacker: [synth(2713)], target: [], bystander: [] });
});

test("the Voidwaker special is heard around on a player, and private on an npc", (t) => {
  const f = fight(t, { weapon: core.ItemIdentifiers.VOIDWAKER });
  f.special();
  const both = [area(5027), area(6182, 30)];
  assert.deepEqual(heard(f), { attacker: both, target: both, bystander: both });
  f.special(core.NPC.create(core.NpcIdentifiers.MAN, new core.Location(3201, 3200)));
  assert.deepEqual(heard(f), { attacker: [synth(5027), synth(6182, 30)], target: [], bystander: [] });
});

test("the halberd sweep is the attacker's own sound", (t) => {
  const f = fight(t, { weapon: core.ItemIdentifiers.DRAGON_HALBERD });
  f.special();
  assert.deepEqual(heard(f), { attacker: [synth(2533)], target: [], bystander: [] });
});

test("block sounds: recorded items, their families, and 511 for armour no recording shows", () => {
  const first = (shield, body) => blockSoundIds(shield, body)[0];
  assert.equal(first(null, "Verac's brassard"), 2811, "undamaged Barrows armour like its worn states");
  assert.equal(first("Adamant kiteshield (t)", null), 2948, "a metal's kiteshields and square shields share a sound");
  assert.equal(first("Spectral spirit shield", "Bandos chestplate"), 2841, "spirit shields leave it to the body");
  assert.equal(first("Avernic defender (l)", "Dragon chainbody"), 2796);
  assert.equal(first("Tome of Fire", "Splitbark body"), 2756, "something held that is no shield");
  assert.equal(first("Broodoo shield (10)", "Bandos chestplate"), 511, "an unrecorded shield");
  assert.equal(first(null, "Steel platebody"), 511, "an unrecorded body");
  assert.equal(first(null, "Mystic robe top"), 511);
  assert.equal(first("Elemental shield", "Rune platebody"), 2751);
  assert.equal(first("Bandos kiteshield", null), 2746, "a god kiteshield is a rune one");
  assert.equal(first("Neitiznot shield", null), 1980);
  assert.equal(first("Arcane grimoire", "Shayzien body (5)"), 2816);
  assert.equal(first(null, "Varrock armour 4"), 2772);
});
