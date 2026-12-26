// Run after `yarn build`: node --test tests/cox-tekton-swing-style.test.cjs
// A real solo raid: each of Tekton's swings rolls against the raider's defence bonus for that swing's own style (Wiki,
// Tekton: stab, slash and crush), not the best of the three. The style of each animation is read from its name.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SWINGS = { 7482: "STAB", 7483: "SLASH", 7484: "CRUSH", 7493: "STAB", 7494: "SLASH", 7492: "CRUSH" };
const DEFENCE = { STAB: 150, SLASH: 90, CRUSH: 10 };
let core;
let Raid;
let Parties;
let Shared;
const rolls = [];

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
  Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
});
after(() => h.teardown());

/** Tekton planted beside a raider whose stab, slash and crush defence all differ. */
function fight(t) {
  const { player } = h.actor(t, { at: [1234, 3566, 0], done: [] });
  for (const name of ["DEFENCE", "HITPOINTS"]) player.getSkillManager().setMaxLevels(core.Skill[name], 90, false).setCurrentLevel(core.Skill[name], 90, false);
  const party = new Parties.Party(player, { key: player.getUsername() });
  party.challenge = true; // its layout has every room
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(player);
  player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(player);
  raid.start();
  t.after(() => raid.destroy());
  const room = raid.rooms.find(({ key }) => key === "TEKTON");
  const tekton = room.tekton;
  tekton.setNeedsPlacement(false);
  const at = tekton.getLocation();
  player.moveTo(new core.Location(at.getX() - 1, at.getY(), at.getZ()));
  player.needsPlacement = false;
  const worn = player.getBonusManager().getDefenceBonus();
  for (const [style, bonus] of Object.entries(DEFENCE)) worn[core.BonusManager[`DEFENCE_${style}`]] = bonus;
  return { player, room, tekton };
}

for (const enraged of [false, true]) {
  test(`each ${enraged ? "enraged " : ""}swing rolls against the defence of its own style`, (t) => {
    const { player, room, tekton } = fight(t);
    const emit = core.PluginManager.emitCustomEvent;
    t.mock.method(core.PluginManager, "emitCustomEvent", function (name, event) {
      if (name === "combat:accuracy-rolled") rolls.push({ attacker: event.attacker, defence: event.defence });
      return emit.call(this, name, event);
    });
    const landing = [];
    t.mock.method(Shared, "later", (_raid, ticks, run) => landing.push({ ticks, run }));
    const seen = new Set();
    for (let picked = 0; picked < 3; picked++) {
      const random = t.mock.method(Shared, "random", () => picked);
      room.state = "fighting";
      room.enraged = enraged;
      room.wait = 0;
      room.swings = 0;
      room.swingLimit = 100;
      room.fight();
      random.mock.restore();
      const style = SWINGS[tekton.getAnimation().getId()];
      seen.add(style);
      const { ticks, run } = landing.pop();
      assert.equal(ticks, style === "SLASH" ? 2 : 1, `${style} lands`);
      rolls.length = 0;
      run();
      const { AccuracyFormulasDpsCalc, BonusManager } = core;
      const own = AccuracyFormulasDpsCalc.defenseMeleeRoll(player, BonusManager[`ATTACK_${style}`]);
      const against = rolls.filter(({ attacker }) => attacker === tekton).map(({ defence }) => defence);
      assert.deepEqual(against, [own], `${style} rolls against ${DEFENCE[style]}`);
    }
    assert.equal(seen.size, 3);
    // Outside a swing his rolls are core's again.
    const best = core.AccuracyFormulasDpsCalc.defenseMeleeRoll(player, core.BonusManager.ATTACK_STAB);
    assert.equal(core.AccuracyFormulasDpsCalc.specialRolls(tekton, player, core.CombatType.MELEE).defence, best);
  });
}
