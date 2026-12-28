// Run after `yarn build`: node --test tests/etceteria-queens-land.test.cjs
//
// Etceteria's farm and forest before and after Royal Trouble (rsprox 227/910508 tick 1863; the OSRS Wiki's
// transcripts of Farmer Fromund and Carpenter Kjallak, Teak tree and Mahogany tree). Real clicks, walking and ticks,
// with every plugin loaded. No client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const FARM = "Hey! This is the Queen's farm. You'll need her approval to make use of it.";
const FOREST = "Hey! This is the Queen's forest. You'll need her approval to make use of it.";
const COMPLETE = 30;
const MAPLES = [4535, 4674, 5126, 8435, 8436, 8437, 8438, 8439, 8440, 8441, 8442, 8443, 8444, 10832, 36681, 36682, 40754, 40755];
const WEEDY = { id: 15067, at: [2582, 3862], from: [2583, 3862, 0] };
const DRY = { id: 15071, at: [2580, 3859], from: [2580, 3861, 0] };
const BARREN = { id: 15074, at: [2582, 3866], from: [2582, 3865, 0] };
const TREES = [
  { id: 9036, at: [2593, 3893], log: "TEAK_LOGS", name: "teak logs" },
  { id: 9034, at: [2607, 3895], log: "MAHOGANY_LOGS", name: "mahogany logs" },
  { id: 15062, at: [2594, 3890], log: "TEAK_LOGS", name: "teak logs" },
];
let I;

before(async () => {
  h.key = "royal_trouble";
  await h.setup([[2550, 3870], [2560, 3840], [2600, 3890], [2620, 3860], [3222, 3218]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, at, stage, items = []) {
  const f = h.actor(t, { at, stage, items, done: [], farming: 99 });
  for (const skill of [h.core.Skill.WOODCUTTING, h.core.Skill.THIEVING]) {
    f.player.getSkillManager().setMaxLevels(skill, 99, false);
    f.player.getSkillManager().setCurrentLevels(skill, 99, false);
  }
  return f;
}

/** A free tile against a tree. */
function beside([x, y]) {
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1], [0, 2], [2, 0], [1, 2], [2, 1], [1, -1], [-1, 1]]) {
    if (!h.core.RegionManager.blocked(new h.core.Location(x + dx, y + dy, 0), null)) return [x + dx, y + dy, 0];
  }
  return assert.fail(`no tile beside ${x}, ${y}`);
}

const click = (f, { id, at: [x, y] }) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const use = (f, itemId, { id, at: [x, y] }) => h.dispatch(f, {
  type: "item_on_object", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, objectId: id, x, y,
});

test("raking, watering or composting the Queen's patches is refused until Royal Trouble is complete", async (t) => {
  const work = [
    ["Rake", WEEDY, "RAKE", (f) => click(f, WEEDY)],
    ["a rake used", WEEDY, "RAKE", (f) => use(f, I.RAKE, WEEDY)],
    ["water", DRY, "WATERING_CAN_8_", (f) => use(f, I.WATERING_CAN_8_, DRY)],
    ["compost", BARREN, "COMPOST", (f) => use(f, I.COMPOST, BARREN)],
    ["supercompost", BARREN, "SUPERCOMPOST", (f) => use(f, I.SUPERCOMPOST, BARREN)],
  ];
  for (const [name, patch, item, act] of work) {
    for (const [stage, line] of [[0, FARM], [20, FARM], [COMPLETE, null]]) {
      assert.ok(I[item] > 0, item);
      const f = actor(t, patch.from, stage, [I[item]]);
      await act(f);
      h.ticks(f, 6);
      const shown = h.shown(f);
      assert.equal(shown?.text ?? null, line, `${name}, stage ${stage}`);
      if (line) assert.equal(shown.npcId, 3659, "Farmer Fromund says it");
      assert.equal(f.player.getInventory().getAmount(I[item]), 1, "nothing is used up");
    }
  }
});

test("any other item on the patches still does nothing", async (t) => {
  const f = actor(t, BARREN.from, 0, [I.SPADE]);
  await use(f, I.SPADE, BARREN);
  h.ticks(f, 6);
  assert.equal(h.shown(f), null);
});

test("the forest's teak and mahogany can't be cut until Royal Trouble is complete", async (t) => {
  for (const tree of TREES) {
    for (const stage of [0, 20, COMPLETE]) {
      const f = actor(t, beside(tree.at), stage, [I.RUNE_AXE]);
      const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.WOODCUTTING);
      const start = xp();
      await click(f, tree);
      if (stage === COMPLETE) {
        for (let i = 0; i < 200 && xp() === start; i++) h.tick(f);
        assert.ok(xp() > start, `${tree.id} is cut after the quest`);
        assert.equal(f.player.getInventory().getAmount(I[tree.log]), 0, "experience only (Wiki: Etceteria)");
        assert.ok(f.messages.some((m) => m.text === `You get some ${tree.name} and give them to Carpenter Kjallak.`), JSON.stringify(f.messages));
        assert.ok(!f.said.some((line) => line.text === FOREST));
        continue;
      }
      h.ticks(f, 4);
      assert.equal(h.shown(f)?.text, FOREST, `${tree.id}, stage ${stage}`);
      assert.equal(h.shown(f).npcId, 3658, "Carpenter Kjallak says it");
      h.ticks(f, 40);
      assert.equal(f.player.getInventory().getAmount(I[tree.log]), 0);
      assert.equal(xp(), start, "no experience");
    }
  }
});

test("maples cut on Miscellania go to Lumberjack Leif, whose thanks come with the approval (rsprox 227/910508 ticks 2764-7704)", async (t) => {
  const tree = [];
  for (let x = 2540; x <= 2556; x++) for (let y = 3860; y <= 3878; y++) {
    for (const id of MAPLES) if (h.core.MapObjects.get(id, new h.core.Location(x, y, 0), null)) tree.push({ id, at: [x, y] });
  }
  assert.ok(tree.length, "the map has Leif's maples");
  const f = actor(t, beside(tree[0].at), COMPLETE, [I.RUNE_AXE]);
  require("../plugins/quests/QuestRuntime").getRegisteredQuests().findLast((q) => q.key === "throne_of_miscellania").setStage(f.player, 100);
  const leif = h.spawn(f, 3653, [2550, 3869, 0]);
  h.core.World.updateLocalNpcs(f.player, [...h.core.World.getNpcs()]);
  const said = [];
  leif.forceChat = (text) => said.push(text);
  const approval = [];
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  t.mock.method(h.PM, "emitCustomEvent", (name, event) => { if (name === "miscellania:approval-changed") approval.push(event.value); return emit(name, event); });
  const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.WOODCUTTING);
  const start = xp();
  await click(f, tree[0]);
  for (let i = 0; i < 400 && !said.length; i++) { h.tick(f); if (i % 40 === 39) await click(f, tree[i % tree.length]); }
  assert.ok(xp() > start, "the experience is the player's");
  assert.equal(f.player.getInventory().getAmount(I.MAPLE_LOGS), 0, "the logs are not");
  assert.ok(f.messages.some((m) => m.text === "You get some maple logs and give them to Lumberjack Leif."), JSON.stringify(f.messages));
  assert.ok(!f.messages.some((m) => m.text === "You get some maple logs."));
  // The kingdom and the quest each report a point, so count the values.
  assert.deepEqual(said, [...new Set(approval)].map(() => "Thanks!"), "thanked once for each point");
});

test("Carpenter Kjallak warns the player off until the quest is complete, then greets royalty", async (t) => {
  for (const [stage, first] of [[0, `Carpenter Kjallak: ${FOREST}`], [COMPLETE, "PLAYER: Good day. What are you doing?"]]) {
    const f = actor(t, [2595, 3891, 0], stage);
    const npc = h.spawn(f, 3658, [2595, 3892, 0]);
    const said = await h.converse(f, () => h.talk(f, npc));
    assert.equal(said[0], first);
    assert.equal(said.length, stage === 0 ? 1 : 4);
  }
});

test("before the quest the bush and spirit tree patches, the stalls and the evergreens stay open", async (t) => {
  const bush = actor(t, [2590, 3863, 0], 0, [I.RAKE]);
  await click(bush, { id: 7579, at: [2591, 3863] });
  for (let i = 0; i < 60 && !bush.player.getInventory().getAmount(I.WEEDS); i++) h.tick(bush);
  assert.ok(bush.player.getInventory().getAmount(I.WEEDS) > 0, "the bush patch is raked");

  const spirit = actor(t, [2612, 3856, 0], 0, [I.RAKE]);
  await click(spirit, { id: 8382, at: [2612, 3857] });
  for (let i = 0; i < 60 && !spirit.player.getInventory().getAmount(I.WEEDS); i++) h.tick(spirit);
  assert.ok(spirit.player.getInventory().getAmount(I.WEEDS) > 0, "the spirit tree patch is raked");

  const thief = actor(t, beside([2600, 3876]), 0);
  const xp = thief.player.getSkillManager().getExperience(h.core.Skill.THIEVING);
  await h.dispatch(thief, { type: "object_option", id: 4708, x: 2600, y: 3876, clickType: 2 });
  h.ticks(thief, 8);
  assert.ok(thief.player.getSkillManager().getExperience(h.core.Skill.THIEVING) > xp, "the vegetable stall is stolen from");

  const cutter = actor(t, beside([2590, 3876]), 0, [I.RUNE_AXE]);
  await click(cutter, { id: 2092, at: [2590, 3876] });
  const cut = () => cutter.player.getSkillManager().getExperience(h.core.Skill.WOODCUTTING);
  const before = cut();
  for (let i = 0; i < 60 && cut() === before; i++) h.tick(cutter);
  assert.ok(cut() > before, "the evergreen is cut");
  assert.equal(cutter.player.getInventory().getAmount(I.LOGS), 0, "its logs go to Kjallak");
  assert.ok(cutter.messages.some((m) => m.text === "You get some logs and give them to Carpenter Kjallak."), JSON.stringify(cutter.messages));
  for (const f of [bush, spirit, thief, cutter]) assert.ok(!f.said.some((line) => /Queen's/.test(line.text)));
});
