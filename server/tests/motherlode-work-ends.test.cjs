// Run after `yarn build`: node --test tests/motherlode-work-ends.test.cjs
// Mining a vein, clearing a rockfall and hammering a strut in the Motherlode Mine end when any teleport begins, however
// short, and with a death, and nothing of them follows the player. Real players and clicks, every plugin loaded, whole
// World ticks. A tool that is dropped ends it too, and a strut pays by the current Smithing level.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const Machine = require("../plugins/areas/motherlode/Machine.MotherlodeMine");
const Rockfalls = require("../plugins/areas/motherlode/Rockfalls.MotherlodeMine");
const Mine = require("../plugins/areas/motherlode/State.MotherlodeMine");
const Veins = require("../plugins/areas/motherlode/Veins.MotherlodeMine");

const LOSES = 0.99, WINS = 0; // every roll of the dice

/** Somebody beside `object`, who clicks it, once the first swing has shown. */
async function worker(t, at, object, tools = {}) {
  let dice = LOSES;
  const s = await scenario(t, {
    at, skills: { mining: 99, smithing: 50, magic: 99 }, equipment: tools.worn ?? ["Dragon pickaxe"],
    inventory: [...(tools.packed ?? ["Hammer"]), "Varrock teleport", "Ectophial", "Law rune", "Fire rune", { item: "Air rune", amount: 3 }],
  });
  t.mock.method(Math, "random", () => dice);
  const { player, core } = s;
  const c = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  c.player = player;
  const shown = [];
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { shown.push(animation.getId()); return perform(animation); };
  const turn = async (count = 1) => { for (let n = 0; n < count; n++) { c.processTurnPackets(); await s.ticks(1); } };
  await c.dispatch([{ type: "object_option", id: object.id, x: object.x, y: object.y, clickType: 1 }]);
  for (let n = 0; n < 6 && !shown.length; n++) await turn();
  assert.ok(shown.length, "the work begins");
  return {
    ...s, c, turn, shown, swing: shown.at(-1),
    roll: (value) => { dice = value; },
    xp: () => player.getSkillManager().getExperience(core.Skill.MINING) + player.getSkillManager().getExperience(core.Skill.SMITHING),
  };
}

const use = (item) => ({ c, core, player }) => {
  const itemId = core.ItemIdentifiers[item], slot = player.getInventory().getSlotForItemId(itemId);
  return c.dispatch([{ type: "widget_action", groupId: 149, childId: 0, widgetId: 149 << 16, slot, itemId, buttonNum: 2 }]);
};
const drop = (item) => ({ c, core, player }) => {
  const itemId = core.ItemIdentifiers[item], slot = player.getInventory().getSlotForItemId(itemId);
  return c.dispatch([{ type: "widget_action", groupId: 149, childId: 0, widgetId: 149 << 16, slot, itemId, buttonNum: 7, opId: 7, option: "Drop" }]);
};
const cast = (spell) => ({ c, core }) => {
  const { widgetId } = core.CacheDefinitions.getSpellByName(spell);
  return c.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
};
/** What ends the work, and the animations it brings itself. */
const ENDINGS = {
  "a teleport tablet": { animations: [4069, 4071], end: use("VARROCK_TELEPORT") },
  "a teleport spell": { animations: [714], end: cast("Varrock Teleport") },
  // The two that nothing else marks as a teleport until they land.
  "the home teleport's cast": { animations: [4847, 4850, 4853, 4855, 4857], end: cast("Lumbridge Home Teleport") },
  "the Ectophial's pour": { animations: [878], end: use("ECTOPHIAL") },
  "a teleport of one tile": {
    animations: [],
    end: ({ core, player }) => {
      const at = player.getLocation();
      player.moveTo(new core.Location(at.getX(), at.getY() - 1, 0));
    },
  },
  "a death": { animations: [836], end: ({ player }) => { player.setHitpoints(0); player.appendDeath(); } },
};

/** The first rockfall in the mine with a free tile beside it: { object, beside }. */
function rockfall(core) {
  const { minX, maxX, minY, maxY } = Mine.MINE;
  for (let x = minX + 1; x < maxX; x++) for (let y = minY + 1; y < maxY; y++) for (const id of Rockfalls.ROCKFALLS) {
    if (!core.MapObjects.get(id, new core.Location(x, y, 0), null)) continue;
    const beside = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => [x + dx, y + dy])
      .find(([bx, by]) => core.RegionManager.getClipping(bx, by, 0, null) === 0);
    if (beside) return { object: { id, x, y }, beside };
  }
  throw new Error("no rockfall in the mine");
}

const WORK = {
  "mining a vein": () => {
    if (!Veins.veins.size) Veins.spawnAll(); // the helper starts the server before the map is there
    // One nobody has mined that faces east, mined from the tile it faces.
    const { oreId: id, tile: [x, y] } = [...Veins.veins.values()].find((vein) => !vein.upper && vein.face === 2 && !vein.depleted && vein.depletesAt < 0);
    return { object: { id, x, y }, beside: [x + 1, y], untouched: () => true };
  },
  "clearing a rockfall": (core) => {
    const place = rockfall(core);
    const { id, x, y } = place.object;
    return { ...place, untouched: () => core.MapObjects.get(id, new core.Location(x, y, 0), null) !== null };
  },
  "hammering a strut": (core, player) => {
    const [strut] = Machine.struts;
    if (!strut.broken) Machine.forceBreak({ player });
    return { object: { id: Machine.BROKEN_STRUT, x: strut.strut[0], y: strut.strut[1] }, beside: [3741, 5669], untouched: () => strut.broken };
  },
};

for (const [work, find] of Object.entries(WORK)) {
  test(`${work} goes on while the player stays`, async (t) => {
    const { core, player } = await scenario(t, { at: [3741, 5669] });
    const { object, beside, untouched } = find(core, player);
    const w = await worker(t, beside, object);
    const before = w.xp();
    w.roll(WINS);
    await w.turn(8);
    assert.ok(w.xp() > before, "it pays");
    if (work !== "mining a vein") assert.equal(untouched(), false, "it is done");
  });
  for (const [ending, { end, animations }] of Object.entries(ENDINGS)) {
    test(`${ending} ends ${work}`, async (t) => {
      const { core, player } = await scenario(t, { at: [3741, 5669] });
      const { object, beside, untouched } = find(core, player);
      const w = await worker(t, beside, object);
      const before = w.xp(), packed = w.player.getInventory().getAmount(Mine.PAY_DIRT);
      w.shown.length = 0;
      await end(w);
      w.roll(WINS);
      await w.turn(30);
      assert.equal(w.xp(), before, "no experience");
      assert.equal(w.player.getInventory().getAmount(Mine.PAY_DIRT), packed, "no pay-dirt");
      assert.equal(untouched(), true, "nothing is cleared or repaired");
      assert.equal(w.shown.includes(w.swing), false, "no further swing");
      const own = w.shown.indexOf(animations[0]);
      if (animations.length) assert.deepEqual(w.shown.slice(own, own + animations.length), animations, "and nothing cuts the ending's own animation short");
    });
  }
}

for (const [work, tools, item, line] of [
  // The click on an item in the pack ends the mining by itself, so there is nothing left to say.
  ["mining a vein", { worn: [], packed: ["Dragon pickaxe"] }, "DRAGON_PICKAXE", null],
  ["clearing a rockfall", { worn: [], packed: ["Dragon pickaxe"] }, "DRAGON_PICKAXE", "You need a pickaxe to mine this rock."],
  ["hammering a strut", {}, "HAMMER", "You need a hammer to repair the strut."],
]) {
  test(`dropping the tool ends ${work}`, async (t) => {
    const { core, player } = await scenario(t, { at: [3741, 5669] });
    const { object, beside, untouched } = WORK[work](core, player);
    const w = await worker(t, beside, object, tools);
    const before = w.xp(), said = [];
    t.mock.method(w.player, "sendMessage", (text) => { said.push(text); });
    w.shown.length = 0;
    await drop(item)(w);
    w.roll(WINS);
    await w.turn(12);
    assert.equal(w.player.getInventory().getAmount(core.ItemIdentifiers[item]), 0, "it is dropped");
    assert.equal(w.xp(), before, "no experience");
    assert.equal(w.player.getInventory().getAmount(Mine.PAY_DIRT), 0, "no pay-dirt");
    assert.equal(untouched(), true, "nothing is cleared or repaired");
    assert.equal(w.shown.includes(w.swing), false, "no further swing");
    assert.deepEqual(said.filter((text) => /^You need a (pickaxe|hammer)/.test(text)), line ? [line] : [], "told once, as at the click");
  });
}

test("a strut pays 1.5 times the current Smithing level, boosted or drained", async (t) => {
  for (const [level, xp] of [[50, 75], [54, 81], [40, 60]]) {
    const { core, player } = await scenario(t, { at: [3741, 5669] });
    const { object, beside, untouched } = WORK["hammering a strut"](core, player);
    const w = await worker(t, beside, object);
    w.player.getSkillManager().setCurrentLevel(core.Skill.SMITHING, level, true);
    const before = w.xp();
    w.roll(WINS);
    await w.turn(8);
    assert.equal(untouched(), false, "it is repaired");
    assert.equal((w.xp() - before) / GameConstants.EXPERIENCE_MULTIPLIER, xp, `level ${level}`);
  }
});
