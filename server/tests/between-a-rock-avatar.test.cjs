// The Avatars' own numbers and the Avatar of Magic's Fire Strike, with the NPC definitions loaded: without them every
// NPC's maximum hit reads 1. Run after `yarn build`.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const Mine = require("../plugins/quests/betweenarock/Mine.BetweenARock");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { CombatType } = require("../dist/game/content/combat/CombatType");
before(async () => {
  await H.boot();
  new NpcDefinitionLoader().load();
});
after(() => H.shutdown());

const LEVELS = { melee: "ATTACK", ranged: "RANGED", magic: "MAGIC" };
const avatar = f => [...H.core.World.getNpcs()].find(n => n?.getOwner() === f.player && n.getId() >= 1227 && n.getId() <= 1235);

/** In the mine with `ore` gold, the Being's speech done and its Avatar up. `best`: the player's best combat skill. */
async function summon(t, { ore = 6, best = "melee" } = {}) {
  const f = H.actor(t, { stage: 90, worn: [4567], items: Array(ore).fill(444), at: [2374, 4956, 0] });
  const { Skill } = H.core, skills = f.player.getSkillManager();
  for (const skill of [Skill[LEVELS[best]], Skill.HITPOINTS]) skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  Mine.startTimer(f.player);
  await H.objectOption(f, 5980, [2374, 4957], 2);
  for (let i = 0; i < 20 && !avatar(f); i++) await H.continueLine(f);
  f.boss = avatar(f);
  assert.ok(f.boss);
  f.summoned = f.tick;
  return f;
}

/** The hits of `count` attacks, rolled but not landed. */
function rolls(f, count) {
  const { CombatFactory } = H.core, hits = [];
  for (let i = 0; i < count; i++) {
    const method = CombatFactory.getMethod(f.boss);
    method.start(f.boss, f.player);
    hits.push(...method.hits(f.boss, f.player));
    method.finished(f.boss, f.player);
  }
  return hits;
}

// OSRS Wiki, the three Avatars' pages: maximum hit of the blue, level 125 and level 75 form.
const WIKI = { melee: [[1233, 15], [1234, 13], [1235, 8]], ranged: [[1227, 14], [1228, 11], [1229, 7]], magic: [[1230, 17], [1231, 14], [1232, 9]] };
for (const [best, forms] of Object.entries(WIKI)) for (const [strength, [id, maximum]] of forms.entries()) {
  test(`Avatar ${id} hits up to ${maximum} every four ticks`, async t => {
    const f = await summon(t, { ore: [5, 6, 15][strength], best });
    assert.equal(f.boss.getId(), id);
    const method = H.core.CombatFactory.getMethod(f.boss);
    assert.equal(method.type(), [CombatType.MAGIC, CombatType.MELEE, CombatType.RANGED][Object.keys(WIKI).indexOf(best)]);
    assert.equal(method.attackSpeed(f.boss), 4);
    assert.equal(Math.max(...rolls(f, 700).map(hit => hit.getTotalDamage())), maximum);
  });
}
