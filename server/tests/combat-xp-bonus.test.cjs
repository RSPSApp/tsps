// Run after yarn build: node --test tests/combat-xp-bonus.test.cjs
// The monster combat XP bonus (docs/combat-xp-bonus.md): the multiplier an NPC puts on the per-damage
// combat and Hitpoints XP a player gets for damaging it.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
let core, index = 7150;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218);
  core.GameConstants.EXPERIENCE_MULTIPLIER = 1;
});

function newPlayer(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername('XpBonus' + player.getIndex());
  player.setRights(core.PlayerRights.NONE); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(3222, 3218)); player.setNeedsPlacement(false);
  t.after(() => player.setRegistered(false));
  return player;
}

function spawn(t, gameval) {
  const id = typeof gameval === 'number' ? gameval : core.CacheDefinitions.getNpcId(gameval);
  const npc = PluginManager.spawnNpc({ id, x: 3223, y: 3218, z: 0, wanderRadius: 0 });
  assert.ok(npc?.isRegistered(), `spawned ${gameval}`); npc.setNeedsPlacement(false);
  t.after(() => { npc.getCombat().getHitQueue().clear(); PluginManager.removeNpc(npc); });
  return npc;
}

const skillIndex = (...skills) => skills.map(skill => core.Skill[skill].getIndex());
const METHODS = { melee: () => new core.MeleeCombatMethod(), ranged: () => new core.RangedCombatMethod(), magic: () => core.CombatFactory.MAGIC_COMBAT };

/** One landed hit of `damage` through the real constructor and queue, which pay its XP. */
function land(player, npc, style, damage, skills) {
  if (style === 'magic' && !player.getCombat().getCastSpell()) player.getCombat().setCastSpell(core.CombatSpells.FIRE_STRIKE);
  const hit = new core.PendingHit(player, npc, METHODS[style](), { damage, rollAccuracy: false, experienceSkills: skillIndex(...skills) });
  core.CombatFactory.addPendingHit(hit);
  return hit;
}

/** The XP, in tenths as stored (getExperience shows whole XP), each named skill gained while `act` ran. */
function gained(player, skills, act) {
  const stored = skill => player.getSkillManager().skills.experience[core.Skill[skill].getIndex()];
  const before = skills.map(stored);
  act();
  return Object.fromEntries(skills.map((skill, i) => [skill, Math.round((stored(skill) - before[i]) * 10) / 10]));
}

test('defensive autocast Defence XP takes the multiplier like the hit\'s other awards', t => {
  const player = newPlayer(t);
  const npc = spawn(t, core.NpcIdentifiers.SAND_CRAB);
  npc.setCombatXpMultiplier(1.5);
  assert.deepEqual(gained(player, ['MAGIC', 'DEFENCE', 'HITPOINTS'], () => land(player, npc, 'magic', 10, ['MAGIC', 'DEFENCE'])),
    { MAGIC: 20, DEFENCE: 15, HITPOINTS: 20 });
  npc.setCombatXpMultiplier(1);
  assert.deepEqual(gained(player, ['MAGIC', 'DEFENCE', 'HITPOINTS'], () => land(player, npc, 'magic', 3, ['MAGIC', 'DEFENCE'])),
    { MAGIC: 4, DEFENCE: 3, HITPOINTS: 4 }, 'unchanged without a bonus: 1.33 Magic and 1 Defence per damage');
});

// Araxxor (In combat): the Wiki's +67.5%, and rsprox 1087 (revision 237, ticks 1098-2096) shows
// x1.675 on melee and Hitpoints XP over 1,984 damage.
test('the formula gives Araxxor +67.5% on every style and on Hitpoints, before the per-award floor to tenths', t => {
  const player = newPlayer(t);
  const araxxor = spawn(t, core.NpcIdentifiers.ARAXXOR);
  assert.equal(araxxor.getCombatXpMultiplier(), 1.675);
  const all = ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC', 'HITPOINTS'];
  const only = (gains) => Object.fromEntries(Object.entries(gains).filter(([, xp]) => xp !== 0));
  assert.deepEqual(only(gained(player, all, () => land(player, araxxor, 'melee', 10, ['ATTACK']))),
    { ATTACK: 67, HITPOINTS: 22.3 }, 'accurate melee: 4 x 1.675 per damage, Hitpoints 4/3 x 1.675 floored to 22.3');
  assert.deepEqual(only(gained(player, all, () => land(player, araxxor, 'melee', 10, ['ATTACK', 'STRENGTH', 'DEFENCE']))),
    { ATTACK: 22.3, STRENGTH: 22.3, DEFENCE: 22.3, HITPOINTS: 22.3 }, 'controlled: a third each');
  assert.deepEqual(only(gained(player, all, () => land(player, araxxor, 'ranged', 10, ['RANGED', 'DEFENCE']))),
    { RANGED: 33.5, DEFENCE: 33.5, HITPOINTS: 22.3 }, 'longrange: half each');
  assert.deepEqual(only(gained(player, all, () => land(player, araxxor, 'magic', 10, ['MAGIC']))),
    { MAGIC: 33.5, HITPOINTS: 22.3 }, 'Magic damage XP (a spell or a powered staff): 2 x 1.675 per damage');
  assert.deepEqual(only(gained(player, all, () => land(player, araxxor, 'magic', 10, ['MAGIC', 'DEFENCE']))),
    { MAGIC: 22.3, DEFENCE: 16.7, HITPOINTS: 22.3 }, 'defensive autocast: 4/3 and 1 per damage, each x 1.675');
});

test('monsters too weak for a bonus give exactly 1, never less', t => {
  for (const id of [core.NpcIdentifiers.SAND_CRAB, core.NpcIdentifiers.CHICKEN]) {
    assert.equal(spawn(t, id).getCombatXpMultiplier(), 1, `npc ${id}`);
  }
});

test('the formula floors its defence average: the Shellbane gryphon\'s defence average of 23.3 counts as 23, so 0%', t => {
  // Wiki: Shellbane gryphon, both versions 0%; without the floor the formula gives 2.5%.
  for (const id of [core.NpcIdentifiers.SHELLBANE_GRYPHON, core.NpcIdentifiers.SHELLBANE_GRYPHON_2]) {
    assert.equal(spawn(t, id).getCombatXpMultiplier(), 1, `npc ${id}`);
  }
});

test("the bonus follows the instance's hitpoints, to the 2,000 cap: a raid's scaled Zebak gives more", t => {
  const zebak = spawn(t, core.NpcIdentifiers.ZEBAK_2);
  assert.equal(zebak.getCombatXpMultiplier(), 1.55, 'at its 580 HP: rsprox 14 (revision 223, ticks 355-542) shows x1.55');
  zebak.setMaxHitpoints(1500);
  assert.equal(zebak.getCombatXpMultiplier(), 2.075);
  zebak.setMaxHitpoints(2000);
  assert.equal(zebak.getCombatXpMultiplier(), 2.35);
  zebak.setMaxHitpoints(5000);
  assert.equal(zebak.getCombatXpMultiplier(), 2.35, 'hitpoints above 2,000 count as 2,000');
});

test("a transformed NPC gives its current form's bonus, and a combat override's stats count", t => {
  const warden = spawn(t, core.NpcIdentifiers.TUMEKENS_WARDEN_3);
  assert.equal(warden.getCombatXpMultiplier(), 1.075, "Tumeken's Warden (Active): Wiki +7.5%");
  warden.setNpcTransformationId(core.NpcIdentifiers.TUMEKENS_WARDEN_7);
  assert.equal(warden.getCombatXpMultiplier(), 1.1, 'Enraged: Wiki +10%, and rsprox 14 (ticks 4028-4506) shows x1.10');
  const stats = [...warden.getCurrentDefinition().getStats()];
  stats[5] = 0; stats[6] = 0;
  warden.setCombatOverride({ stats });
  assert.ok(warden.getCombatXpMultiplier() < 1.1, 'its override without the attack and strength bonuses gives less');
  warden.setCombatOverride(null);
  assert.equal(warden.getCombatXpMultiplier(), 1.1);
});

test("a plugin's own multiplier replaces the default, and a respawn goes back to the default", t => {
  const araxyte = spawn(t, core.NpcIdentifiers.MIRRORBACK_ARAXYTE);
  assert.equal(araxyte.getCombatXpMultiplier(), 1.075, 'Mirrorback Araxyte: Wiki +7.5%, rsprox 1087 shows x1.075');
  araxyte.setCombatXpMultiplier(2);
  assert.equal(araxyte.getCombatXpMultiplier(), 2, 'replaced, not 2 x 1.075');
  assert.equal(araxyte.clone().getCombatXpMultiplier(), 1.075);
  araxyte.setCombatXpMultiplier(null);
  assert.equal(araxyte.getCombatXpMultiplier(), 1.075);
});

test('the Desert Treasure II Ancient Guardian pays x1.00 in its shield and body forms, as rsprox 1703 shows', t => {
  const api = PluginManager.createApi('CombatXpBonusDt2Test');
  const opening = require('../plugins/quests/dt2/Opening.DesertTreasureII')(api, {});
  const { GUARDIAN } = opening;
  const body = spawn(t, GUARDIAN.body);
  body.setMaxHitpoints(GUARDIAN.bodyMax);
  assert.equal(body.getCombatXpMultiplier(), 1.025, 'the formula on the body\'s 200 hitpoints, which live does not pay');
  const player = newPlayer(t);
  const queue = core.World.getAddNPCQueue();
  const guardian = opening.spawnGuardian(player, { add() {} }, new core.Location(3223, 3219));
  t.after(() => queue.splice(queue.indexOf(guardian), 1));
  assert.equal(guardian.getCombatXpMultiplier(), 1, 'shield (12337) at 100');
  // The hit that would empty the shield turns it into the body (Opening.modifyHit).
  const hit = new core.PendingHit(player, guardian, new core.MeleeCombatMethod(), { damage: GUARDIAN.shieldMax, rollAccuracy: false });
  opening.modifyHit({ npc: guardian, hit }, () => false);
  assert.equal(guardian.getNpcTransformationId(), GUARDIAN.body);
  assert.equal(guardian.getMaxHitpoints(), GUARDIAN.bodyMax);
  assert.equal(guardian.getCombatXpMultiplier(), 1, 'body (12336) at 200');
});

test("Vardorvis keeps his listed levels' bonus while his Strength and Defence move with his hitpoints", t => {
  const Common = require('../plugins/bosses/vardorvis/Common.Vardorvis');
  Common.init(PluginManager.createApi('CombatXpBonusVardorvisTest'));
  const { spawnBoss } = require('../plugins/bosses/vardorvis/Fight.Vardorvis');
  const session = { player: newPlayer(t), awakened: true, quest: false, ended: false, spawn: id => spawn(t, id) };
  t.after(() => { session.ended = true; });
  // Wiki (Vardorvis): Awakened +95%, Post-quest +55%. An awakened kill's respawn is a post-quest fight on a new NPC.
  for (const [awakened, bonus] of [[true, 1.95], [false, 1.55]]) {
    session.awakened = awakened;
    spawnBoss(session);
    const { fight } = session;
    const boss = fight.boss;
    const max = boss.getMaxHitpoints();
    assert.equal(boss.getCombatXpMultiplier(), bonus, `${awakened ? 'awakened' : 'post-quest'} at full hitpoints`);
    // The formula on these levels gives 2.5 points more (57.5% and 97.5%).
    for (const hitpoints of [max / 2, 1]) {
      boss.setHitpoints(hitpoints);
      fight.scaleStats();
      assert.equal(boss.getCombatXpMultiplier(), bonus, `at ${hitpoints} of ${max} hitpoints`);
    }
    assert.equal(boss.getCurrentDefinition().getStats()[1], fight.stats.strength[1], 'his Strength did rise');
  }
});

test("a spell's base XP is not multiplied, only its damage XP", t => {
  const player = newPlayer(t);
  const araxyte = spawn(t, core.NpcIdentifiers.MIRRORBACK_ARAXYTE);
  const spell = core.CombatSpells.FIRE_STRIKE;
  t.mock.method(spell, 'startCast', () => {});
  player.getCombat().setCastSpell(spell);
  const xp = gained(player, ['MAGIC'], () => {
    core.CombatFactory.MAGIC_COMBAT.start(player, araxyte);
    // What hits() does once it has rolled the main target's hit.
    core.MagicCombatMethod.payBaseExperience(player, araxyte, spell, true);
    land(player, araxyte, 'magic', 4, ['MAGIC']);
  });
  assert.equal(xp.MAGIC, 11.5 + 8.6, 'Fire Strike: 11.5 base, then 2 x 1.075 per damage');
});

test('Slayer XP is not multiplied: an on-task Mirrorback Araxyte gives its 58 hitpoints', t => {
  require('../plugins/skills/Slayer.plugin').register(PluginManager.createApi('CombatXpBonusSlayerTest'));
  const Data = require('../plugins/skills/slayer/Data.Slayer');
  const State = require('../plugins/skills/slayer/State.Slayer');
  const player = newPlayer(t);
  const araxyte = spawn(t, core.NpcIdentifiers.MIRRORBACK_ARAXYTE);
  const taskId = Data.npcTaskId(araxyte.getId());
  assert.ok(Number.isInteger(taskId) && taskId > 0, 'araxytes are a Slayer task');
  State.setVarp(player, 'slayer_target', taskId);
  State.setVarp(player, 'slayer_count', 10);
  const xp = gained(player, ['SLAYER', 'ATTACK'], () => {
    land(player, araxyte, 'melee', 58, ['ATTACK']);
    PluginManager.emitNpcDeath({ killer: player, npc: araxyte, npcId: araxyte.getId() });
  });
  // rsprox 1087 (revision 237): every araxyte kill at ticks 1135-1996 gave Slayer +58 while its combat XP
  // showed x1.075. The Wiki's Combat and Slayer pages say Slayer XP is multiplied too; the recording wins.
  assert.deepEqual(xp, { SLAYER: 58, ATTACK: 249.4 });
});

const OVERRIDES = require('../data/definitions/npc-combat-xp-bonuses.json');

test("hand-set bonuses replace the formula: the Wiki's quest NPCs at -97.5%, Vorkath at 0%", t => {
  const skeleton = spawn(t, core.NpcIdentifiers.SKELETON_16);
  assert.equal(skeleton.getCombatXpMultiplier(), 0.025, 'Skeleton (The Restless Ghost): -97.5%');
  const player = newPlayer(t);
  assert.deepEqual(gained(player, ['ATTACK', 'HITPOINTS'], () => land(player, skeleton, 'melee', 10, ['ATTACK'])),
    { ATTACK: 1, HITPOINTS: 0.3 });
  assert.equal(spawn(t, core.NpcIdentifiers.COUNT_DRAYNOR).getCombatXpMultiplier(), 0.025, 'Count Draynor: -97.5%');
  assert.equal(spawn(t, core.NpcIdentifiers.VORKATH_5).getCombatXpMultiplier(), 1, 'Vorkath (Post-quest): 0%, the formula gives 20%');
  assert.equal(spawn(t, core.NpcIdentifiers.SLAGILITH).getCombatXpMultiplier(), 1.03, 'Slagilith: the infobox says 3%');
});

test('a recording wins over the Wiki: Zebak keeps the formula; the Wardens\' core phase pays on the Core at 4 per damage', t => {
  assert.equal(OVERRIDES.npcs[core.NpcIdentifiers.ZEBAK_2], undefined, 'the Wiki\'s 62.5% is not imported');
  assert.equal(spawn(t, core.NpcIdentifiers.ZEBAK_2).getCombatXpMultiplier(), 1.55);
  assert.equal(spawn(t, core.NpcIdentifiers.ELIDINIS_WARDEN_5).getCombatXpMultiplier(), 1.05, 'the Wiki\'s 5%; no XP-paying hit reaches it');
  // rsprox 14 (revision 223): every hit of the core phase targets the Core, and ticks 4004-4005 pay 192
  // Attack XP for a 48 on the Core while the Warden loses 240.
  const coreNpc = spawn(t, 11771);
  coreNpc.setMaxHitpoints(1000); coreNpc.setHitpoints(1000);
  assert.equal(coreNpc.getCombatXpMultiplier(), 1);
  const player = newPlayer(t);
  assert.deepEqual(gained(player, ['ATTACK'], () => land(player, coreNpc, 'melee', 48, ['ATTACK'])), { ATTACK: 192 });
});

test('a hand-set bonus follows transforms and survives a respawn', t => {
  const queen = spawn(t, core.NpcIdentifiers.KALPHITE_QUEEN_2);
  assert.equal(queen.getCombatXpMultiplier(), 1.05, 'Kalphite Queen (Crawling): the formula\'s 5%');
  queen.setNpcTransformationId(core.NpcIdentifiers.KALPHITE_QUEEN_3);
  assert.equal(queen.getCombatXpMultiplier(), 1.05, 'Airborne: the Wiki\'s hand-set 5%, where the formula gives 12.5%');
  const count = spawn(t, core.NpcIdentifiers.COUNT_DRAYNOR);
  const respawned = count.clone();
  assert.equal(respawned.getCombatXpMultiplier(), 0.025);
});

test('every row of npc-combat-xp-bonuses.json reaches its NPC, except nameless multi-NPC parents', () => {
  const nameless = [];
  for (const [id, row] of Object.entries(OVERRIDES.npcs)) {
    const name = core.CacheDefinitions.getNpc(Number(id)).name;
    if (name === 'null' && !row.page.startsWith('Ocellus')) { nameless.push(Number(id)); continue; }
    assert.equal(core.NpcDefinition.forId(Number(id)).getCombatXpBonus(), row.bonus, `${id} ${row.page} (cache: ${name})`);
  }
  // Their forms carry the value (16271-16273 for the monks), which a player resolves.
  assert.deepEqual(nameless, [3484, 3485, 3486, 8369, 10847], 'Monk of Zamorak (Paterdomus) and Verzik Vitur phase 1');
});

test('a nameless multi-NPC parent gives the bonus of the form its attacker sees', t => {
  const monk = spawn(t, 3484);
  const player = newPlayer(t);
  assert.equal(monk.getCombatXpMultiplier(), 1, 'the parent itself has neither a value nor stats');
  assert.equal(monk.getCombatXpMultiplier(player), 0.25, 'Monk of Zamorak (Paterdomus, 16271): -75%');
  assert.deepEqual(gained(player, ['ATTACK'], () => land(player, monk, 'melee', 10, ['ATTACK'])), { ATTACK: 10 });
});

test('a plugin\'s own value beats a hand-set one, and a combat override keeps the hand-set value', t => {
  const count = spawn(t, core.NpcIdentifiers.COUNT_DRAYNOR);
  count.setCombatXpMultiplier(2);
  assert.equal(count.getCombatXpMultiplier(), 2);
  count.setCombatXpMultiplier(null);
  assert.equal(count.getCombatXpMultiplier(), 0.025);
  const duke = spawn(t, core.NpcIdentifiers.DUKE_SUCELLUS_3);
  duke.setCombatOverride({ stats: [435, 500, 316, 0, 465] });
  assert.equal(duke.getCombatXpMultiplier(), 1.525, 'his awakened levels still give the Wiki\'s 52.5%');
});

test('ids whose Wiki versions share one value keep it, ids the data has no stats for get theirs, the CoX exceptions', t => {
  const doom = spawn(t, 14707); // Doom of Mokhaiotl
  doom.setMaxHitpoints(675);
  assert.equal(doom.getCombatXpMultiplier(), 1.625, 'the Doom of Mokhaiotl: 62.5% on every delve, where the formula grows to 70%');
  assert.equal(spawn(t, core.CacheDefinitions.getNpcId('tfa_ocellus_p2_sword_hitbox')).getCombatXpMultiplier(), 1.125,
    'The Blade (16676), Ocellus\' second phase: the Wiki\'s 12.5%, without stats in the generated data');
  const Monsters = require('../plugins/minigames/cox/Monsters.ChambersOfXeric');
  const demon = spawn(t, 7584); // the frozen Ice demon, which turns into 7585 in both modes
  Monsters.apply(demon, { size: 1, maxCombat: 126, maxHitpoints: 99, challenge: false });
  demon.setNpcTransformationId(7585);
  assert.equal(demon.getCombatXpMultiplier(), 1.025, 'Ice demon (Normal): the formula gives the Wiki\'s 2.5%');
  for (const id of [7550, 7551, 7552]) {
    const olm = spawn(t, id);
    Monsters.apply(olm, { size: 5, maxCombat: 126, maxHitpoints: 99, challenge: true });
    assert.equal(olm.getCombatXpMultiplier(), 1, `Great Olm ${id}: "no bonus experience despite its high stats" (Combat)`);
  }
});

test("Chambers of Xeric scaling: Tekton gives the Wiki's 35 / 52.5 / 50 / 77.5% at each version's stats", t => {
  const Monsters = require('../plugins/minigames/cox/Monsters.ChambersOfXeric');
  // A solo raider on 99 Hitpoints and 126 combat scales Tekton to the stats the Wiki lists for each version.
  const solo = (challenge) => ({ size: 1, maxCombat: 126, maxHitpoints: 99, challenge });
  for (const [challenge, normal, enraged] of [[false, 1.35, 1.525], [true, 1.5, 1.775]]) {
    const tekton = spawn(t, core.NpcIdentifiers.TEKTON);
    Monsters.apply(tekton, solo(challenge));
    assert.equal(tekton.getCombatXpMultiplier(), normal, `Tekton (Normal${challenge ? ', Challenge Mode' : ''})`);
    Monsters.restat(tekton, core.NpcIdentifiers.TEKTON_ENRAGED_, solo(challenge));
    assert.equal(tekton.getCombatXpMultiplier(), enraged, `Tekton (Enraged${challenge ? ', Challenge Mode' : ''})`);
  }
  const party = spawn(t, core.NpcIdentifiers.TEKTON);
  Monsters.apply(party, { size: 5, maxCombat: 126, maxHitpoints: 99, challenge: false });
  assert.ok(party.getCombatXpMultiplier() > 1.35, 'a bigger party scales its stats and its bonus up');
});

test("the awakened Whisperer keeps her bonuses: the formula gives the Wiki's stats' 150%, post-quest 82.5%", t => {
  const Common = require('../plugins/bosses/whisperer/Common.Whisperer');
  Common.init(PluginManager.createApi('CombatXpBonusWhispererTest'));
  const whisperer = spawn(t, Common.data.npcs.boss);
  assert.equal(whisperer.getCombatXpMultiplier(), 1.825);
  whisperer.setCombatOverride({ stats: Common.awakenedStats(Common.data.awakened) });
  whisperer.setMaxHitpoints(Common.data.awakened.hitpoints);
  assert.deepEqual(whisperer.getCurrentDefinition().getStats().slice(5, 13), [140, 30, 190, 0, 160, 180, 300, 220]);
  assert.equal(whisperer.getDefenceBonus(1), 300, 'her slash defence counts in combat again');
  assert.equal(whisperer.getCombatXpMultiplier(), 2.5);
});

test("the plugins' former hand-set values come from the data now, and Demonic Brutus from the formula", t => {
  const multiplier = id => spawn(t, id).getCombatXpMultiplier();
  assert.equal(multiplier(core.NpcIdentifiers.SULPHUR_NAGUA_2), 1.05, 'Sulphur Nagua: the formula gives the Wiki\'s 5%');
  assert.equal(multiplier(core.NpcIdentifiers.BRUTUS), 2, 'Brutus: +100%, rsprox 4153 (revision 238, ticks 545-605) shows 4 Magic XP per damage from a powered staff');
  assert.equal(multiplier(core.NpcIdentifiers.DEMONIC_BRUTUS), 1.325, 'Demonic Brutus: no infobox value, so the formula');
  assert.equal(multiplier(core.NpcIdentifiers.GEMSTONE_CRAB), 0.875);
  assert.equal(multiplier(core.NpcIdentifiers.SKELETON_16), 0.025);
  assert.equal(multiplier(core.NpcIdentifiers.COUNT_DRAYNOR), 0.025);
  for (let id = 1861; id <= 1866; id++) assert.equal(multiplier(id), 0.025, `Enchanted Valley tree spirit ${id}`);
});

test("against a player the bonus is the Wiki's PvP one: 2.5% per 20 of their combat levels, at most 12.5%", t => {
  const player = newPlayer(t);
  const opponent = newPlayer(t);
  const fight = (levels) => {
    for (const skill of core.Skill.values()) opponent.getSkillManager().setMaxLevel(skill, skill === core.Skill.HITPOINTS ? Math.max(10, levels) : levels);
    return gained(player, ['ATTACK', 'HITPOINTS'], () => land(player, opponent, 'melee', 10, ['ATTACK']));
  };
  assert.deepEqual(fight(1), { ATTACK: 40, HITPOINTS: 13.3 }, 'combat level 3: +0%');
  assert.equal(opponent.getSkillManager().getCombatLevel(), 3);
  assert.deepEqual(fight(40), { ATTACK: 42, HITPOINTS: 14 }, 'combat level 51: +5%');
  assert.equal(opponent.getSkillManager().getCombatLevel(), 51);
  assert.deepEqual(fight(99), { ATTACK: 45, HITPOINTS: 15 }, 'combat level 126: +12.5%, the cap');
  assert.equal(opponent.getSkillManager().getCombatLevel(), 126);
});
