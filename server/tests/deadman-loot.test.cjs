// Run after `yarn build`: node --test tests/deadman-loot.test.cjs
// Deadman's revenant artefact replacement and double dragon bones.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const attach = require("../plugins/modes/deadman/Loot.DeadmanMode");

function world(enabled) {
  const custom = {};
  attach({
    getPluginConfig: () => enabled,
    onCustomEvent: (name, handler) => (custom[name] = handler),
    core: { Wilderness: { isInLocation: (at) => at.wild } },
  });
  return custom;
}
const character = (profile) => ({ getProfile: () => profile });
const npc = (name, wild) => ({ getDefinition: () => ({ getName: () => name }), getLocation: () => ({ wild }) });

test("a Deadman killer's artefact rolls become seeds when skulled and a med helm when not; crystals stay", () => {
  const rolled = () => [{ itemId: 21807, amount: 1 }, { itemId: 21804, amount: 1 }, { itemId: 22305, amount: 1 }];
  const custom = world(true);
  for (const skulled of [true, false]) {
    const roll = rolled();
    custom["revenants:rolled"]({ player: character("deadman"), rolled: roll, skulled });
    assert.equal(roll[1].itemId, 21804);
    for (const each of [roll[0], roll[2]]) {
      if (skulled) assert.ok([5316, 5315].includes(each.itemId) && each.amount >= 2 && each.amount <= 6, JSON.stringify(each));
      else assert.deepEqual(each, { itemId: 1149, amount: 1 });
    }
  }
  const main = rolled();
  custom["revenants:rolled"]({ player: character("main"), rolled: main, skulled: false });
  assert.deepEqual(main, rolled());
});

test("bones double for Wilderness green and black dragons and for Vorkath, and nowhere else", () => {
  const custom = world(true);
  const kill = (profile, name, wild) => {
    const drops = [{ itemId: 536, amount: 1 }, { itemId: 22124, amount: 2 }, { itemId: 995, amount: 5 }];
    custom["npc-drops:add"]({ player: character(profile), npc: npc(name, wild), drops });
    return drops.map((drop) => drop.amount);
  };
  assert.deepEqual(kill("deadman", "Green dragon", true), [2, 4, 5]);
  assert.deepEqual(kill("deadman", "Black dragon", true), [2, 4, 5]);
  assert.deepEqual(kill("deadman", "Vorkath", false), [2, 4, 5]);
  assert.deepEqual(kill("deadman", "Black dragon", false), [1, 2, 5]);
  assert.deepEqual(kill("deadman", "Blue dragon", true), [1, 2, 5]);
  assert.deepEqual(kill("main", "Green dragon", true), [1, 2, 5]);
});

test("an ordinary world attaches nothing", () => {
  assert.deepEqual(Object.keys(world(false)), []);
});
