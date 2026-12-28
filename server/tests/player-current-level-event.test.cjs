const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { Player } = require('../dist/game/entity/impl/player/Player');
const { Skill } = require('../dist/game/model/Skill');
const { SkillManager } = require('../dist/game/content/skill/SkillManager');
const { PluginManager } = require('../dist/plugins/PluginManager');

function fixture(t) {
  const player = new Player(null), events = [];
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => {
    if (name === 'skills:current-level-changed') events.push({ ...event, observed: player.getSkillManager().getCurrentLevel(event.skill) });
  });
  return { player, skills: player.getSkillManager(), events };
}

test('both current-level setters emit one generic event after assignment, including refresh=false', t => {
  const { player, skills, events } = fixture(t);
  assert.equal(skills.setCurrentLevel(Skill.RANGED, 7, false), skills);
  assert.equal(skills.setCurrentLevels(Skill.RANGED, 8), skills);
  assert.equal(events.length, 2);
  assert.ok(events.every(event => event.player === player && event.skill === Skill.RANGED));
  assert.deepEqual(events.map(({ previous, current, observed }) => [previous, current, observed]), [[1, 7, 7], [7, 8, 8]]);
});

test('same effective values are silent, negative levels report clamped zero and immediate recovery is observed', t => {
  const { player, skills, events } = fixture(t);
  const maximum = skills.getMaxLevel(Skill.HITPOINTS), xp = skills.getExperience(Skill.HITPOINTS);
  skills.setCurrentLevel(Skill.HITPOINTS, -5, false);
  skills.setCurrentLevels(Skill.HITPOINTS, -2, false);
  skills.setCurrentLevel(Skill.HITPOINTS, 0, false);
  skills.setCurrentLevels(Skill.HITPOINTS, 10, false);
  assert.deepEqual(events.map(({ previous, current }) => [previous, current]), [[10, 0], [0, 10]]);
  assert.equal(player.getHitpoints(), 10);
  assert.equal(skills.getMaxLevel(Skill.HITPOINTS), maximum);
  assert.equal(skills.getExperience(Skill.HITPOINTS), xp);
});

test('a rise that nobody caused says why: natural restoration and a level gained, but not a heal or a boost', t => {
  const { player, skills, events } = fixture(t);
  const causes = () => events.splice(0).map(({ skill, previous, current, cause }) => [skill, previous, current, cause]);
  skills.setMaxLevels(Skill.HITPOINTS, 99, false).setCurrentLevel(Skill.HITPOINTS, 50, false);
  skills.setMaxLevels(Skill.RANGED, 20, false).setCurrentLevel(Skill.RANGED, 18, false);
  player.processStatRestoration(1); // starts both countdowns
  events.length = 0;
  player.processStatRestoration(1 + Player.STAT_RESTORE_TICKS);
  assert.deepEqual(causes(), [[Skill.RANGED, 18, 19, 'regeneration'], [Skill.HITPOINTS, 50, 51, 'regeneration']]);
  skills.addExperience(Skill.COOKING, SkillManager.getExperienceForLevel(3), false);
  assert.deepEqual(causes(), [[Skill.COOKING, 1, 3, 'level-up']]);
  player.heal(1);
  skills.increaseCurrentLevelMax(Skill.RANGED, 4);
  skills.decreaseCurrentLevel(Skill.RANGED, 1, 0);
  assert.deepEqual(causes(), [[Skill.HITPOINTS, 51, 52, undefined], [Skill.RANGED, 19, 23, undefined], [Skill.RANGED, 23, 22, undefined]]);
});

test('actual Player healing and damage in the same tick expose both HP transitions exactly once', t => {
  const { player, skills, events } = fixture(t);
  skills.setMaxLevels(Skill.HITPOINTS, 99, false);
  player.setHitpoints(25);
  events.length = 0;
  player.heal(5);
  player.setHitpoints(25);
  assert.equal(player.getHitpoints(), 25);
  assert.deepEqual(events.map(({ previous, current, observed }) => [previous, current, observed]), [[25, 30, 30], [30, 25, 25]]);
});
