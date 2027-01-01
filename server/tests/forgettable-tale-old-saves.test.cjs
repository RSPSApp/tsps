// Run after `yarn build`: node --test tests/forgettable-tale-old-saves.test.cjs
//
// Forgettable Tale...: a save made before the quest's talks and patch were live's goes on from where it was, through the real save, load and
// login, and so does one made in the middle of a talk now. The talks save nothing new.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const KEY = "quest.forgettable_tale.";
const AT = [2913, 10221, 0], BESIDE = [2914, 10221, 0];
const MINUTE = 60_000;
const VARBIT = { stage: 822, farming: 823, asked: [829, 830, 831], given: [826, 827, 828] };
const RED_AXE = "I need to know about the Red Axe...";
let I, N;
before(async () => {
  h.key = "forgettable_tale";
  await h.setup([AT, [2853, 10203]]);
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

/** `old` saved, loaded into a new player and logged in. */
function again(t, old) {
  const save = PlayerSave.fromPlayer(old.player), stage = h.stage(old), f = h.actor(t, { at: AT, stage: 0, done: [] });
  save.applyToPlayer(f.player);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  assert.equal(h.stage(f), stage);
  return f;
}
/** Saved with `attributes` as main left them, then loaded. */
function loaded(t, stage, attributes = {}, items = []) {
  const old = h.actor(t, { at: AT, stage, done: ["giant_dwarf", "fishing_contest"], items });
  for (const [key, value] of Object.entries(attributes)) old.player.setAttribute(KEY + key, value);
  return again(t, old);
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);

test("one who gave the beer and left before the seed gets the seed", async (t) => {
  const f = loaded(t, 3, { "beer-given": true });
  await h.converse(f, () => h.talk(f, h.spawn(f, N.DRUNKEN_DWARF_2, BESIDE)), [RED_AXE]);
  assert.deepEqual([f.player.getInventory().getAmount(I.KELDA_SEED), f.player.getAttribute(KEY + "seeds"), h.stage(f)], [1, 1, 3]);
});

test("the seeds asked for and given are known from what was saved", (t) => {
  const f = loaded(t, 3, { seeds: 1 | 4, "item-request": I.CABBAGE, "beer-given": true });
  assert.deepEqual([VARBIT.asked.map((id) => varbit(f, id)), VARBIT.given.map((id) => varbit(f, id))], [[1, 1, 0], [0, 1, 0]]);
});

test("hops planted before are as far as the time since, and harvested ones have their weeds back", (t) => {
  const growing = loaded(t, 6, { farming: 4, "plant-time": Date.now() - 12 * MINUTE });
  assert.ok([6, 7].includes(varbit(growing, VARBIT.farming)), `two or three growth ticks in twelve minutes: ${varbit(growing, VARBIT.farming)}`);
  const grown = loaded(t, 6, { farming: 8, "plant-time": Date.now() - 60 * MINUTE });
  assert.equal(varbit(grown, VARBIT.farming), 8);
  const bare = loaded(t, 7, { farming: 3, "plant-time": Date.now() - 60 * MINUTE }, [I.KELDA_HOPS]);
  assert.equal(varbit(bare, VARBIT.farming), 0);
});

test("a story heard before stays heard", (t) => {
  const f = loaded(t, 10, { "had-stout": true });
  assert.equal(varbit(f, VARBIT.stage), 70);
});


test("one who logs out in the middle of the tale gets another stout from the barmaid, and hears it all", async (t) => {
  const before = loaded(t, 9, { "had-stout": true }, [I.KELDA_STOUT]);
  await h.talk(before, h.spawn(before, N.DRUNKEN_DWARF_2, BESIDE));
  await h.choose(before, RED_AXE);
  for (let i = 0; i < 40 && before.player.getInventory().getAmount(I.KELDA_STOUT); i++) await h.continueLine(before);
  assert.deepEqual([h.stage(before), varbit(before, VARBIT.stage)], [9, 65]);
  const f = again(t, before);
  assert.equal(varbit(f, VARBIT.stage), 60);
  await h.converse(f, () => h.talk(f, h.spawn(f, N.BARMAID, [2912, 10221, 0])), ["I'd like a Kelda stout please."]);
  assert.equal(f.player.getInventory().getAmount(I.KELDA_STOUT), 1);
  await h.converse(f, () => h.talk(f, h.spawn(f, N.DRUNKEN_DWARF_2, BESIDE)), [RED_AXE]);
  h.ticks(f, 60); // his tale's glimpses, where they are played
  for (let i = 0; i < 60 && h.stage(f) === 9; i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  assert.equal(h.stage(f), 10);
});

test("one who has asked Khorvak and Gauss is told of it again after a login, and nothing else is lost", async (t) => {
  const before = loaded(t, 3, { seeds: 1, "beer-given": true });
  await h.converse(before, () => h.talk(before, h.spawn(before, N.KHORVAK_A_DWARVEN_ENGINEER, BESIDE)));
  assert.equal(varbit(before, 831), 1);
  const f = again(t, before);
  assert.deepEqual([varbit(f, 831), f.player.getAttribute(KEY + "seeds")], [0, 1]);
  f.player.getInventory().add(new h.core.Item(I.DWARVEN_STOUT, 1), false);
  await h.converse(f, () => h.talk(f, h.spawn(f, N.KHORVAK_A_DWARVEN_ENGINEER, BESIDE)), ["What if I offer you a drink?"]);
  assert.equal(f.player.getAttribute(KEY + "seeds"), 9);
});

const { amountAnywhere } = require("../plugins/quests/OwnedItems.Quests");
const SEEDS_LOST = "I'm having some problems with the seeds...";
/** Everything of the player's that is a Kelda seed, wherever it is. */
const seedsOf = (f) => amountAnywhere(h.PM.createApi("FTSeeds"), f.player, I.KELDA_SEED);
const LOSSES = {
  "destroyed": async (f) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.KELDA_SEED);
    await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, slot, itemId: I.KELDA_SEED });
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 584, "Drop asks whether to destroy them");
    await h.dispatch(f, { type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 });
    assert.equal(seedsOf(f), 0);
  },
  "one gone": async (f) => { f.player.getInventory().deleteNumber(I.KELDA_SEED, 1); },
  "in the bank": async (f) => {
    const amount = f.player.getInventory().getAmount(I.KELDA_SEED);
    f.player.getInventory().deleteNumber(I.KELDA_SEED, amount);
    f.player.getBank(0).add(new h.core.Item(I.KELDA_SEED, amount), false);
  },
  "a death": async (f) => { f.player.setHitpoints(0); f.player.appendDeath(); h.ticks(f, 12); f.player.moveTo(new h.core.Location(...AT)); h.ticks(f, 2); },
};
test("Kelda seeds lost at any stage before they are planted come back one a talk, to as many as were given and no more", async (t) => {
  for (const [stage, mask, given] of [[3, 1 | 4, 2], [4, 15, 4], [5, 15, 4]]) for (const [how, lose] of Object.entries(LOSSES)) for (const relog of [false, true]) {
    const what = `${how} at stage ${stage}${relog ? ", and a login" : ""}`;
    let f = loaded(t, stage, { "beer-given": true, seeds: mask });
    f.player.getInventory().add(new h.core.Item(I.KELDA_SEED, given), false);
    await lose(f);
    const left = seedsOf(f);
    if (relog && how !== "a death") f = again(t, f); // a grave is the server's, by the player it was made for
    const dwarf = h.spawn(f, N.DRUNKEN_DWARF_2, BESIDE);
    let back = 0;
    for (let i = 0; i < 7; i++) {
      const said = await h.converse(f, () => h.talk(f, dwarf), [RED_AXE]);
      if (said.includes(`PLAYER: ${SEEDS_LOST}`)) back++;
      assert.equal(seedsOf(f), left + back, what);
    }
    assert.deepEqual([left + back, h.stage(f)], [given, stage], what);
  }
});

test("a seed lost after Rind's leave: the talk broken off gives none, the next one, and the four are planted", async (t) => {
  const f = loaded(t, 5, { "beer-given": true, seeds: 15 }, [I.RAKE, I.SEED_DIBBER]);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.FARMING, 30).setCurrentLevel(h.core.Skill.FARMING, 30, false);
  f.player.getInventory().add(new h.core.Item(I.KELDA_SEED, 3), false);
  const dwarf = h.spawn(f, N.DRUNKEN_DWARF_2, BESIDE), held = () => f.player.getInventory().getAmount(I.KELDA_SEED);
  await h.talk(f, dwarf);
  await h.choose(f, RED_AXE);
  for (let i = 0; i < 20 && h.shown(f)?.text !== SEEDS_LOST; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, SEEDS_LOST);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 2);
  assert.equal(held(), 3);
  await h.converse(f, () => h.talk(f, dwarf), [RED_AXE]);
  assert.equal(held(), 4);
  f.player.moveTo(new h.core.Location(2852, 10203, 0));
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: 8877, x: 2853, y: 10203, clickType: 1 });
  h.ticks(f, 14);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.KELDA_SEED);
  await h.dispatch(f, { type: "item_on_object", itemId: I.KELDA_SEED, slot, widgetId: 149 << 16, objectId: 8877, x: 2853, y: 10203 });
  h.ticks(f, 3);
  assert.deepEqual([held(), h.stage(f)], [0, 6]);
});

test("a save with Rind's letter taken on is asked about it, and one that never spoke of it is offered it", async (t) => {
  for (const [letter, words] of [[0, /Have you been able to deliver that letter yet/], [undefined, /deliver this letter to a friend in Falador/]]) {
    const f = loaded(t, 6, { seeds: 15, farming: 4, "plant-time": Date.now(), ...(letter !== undefined && { letter }) }, letter === 0 ? [I.LETTER_3] : []);
    const said = await h.converse(f, () => h.talk(f, h.spawn(f, N.RIND_THE_GARDENER, BESIDE)));
    assert.ok(said.some((line) => words.test(line)), `${letter}: ${JSON.stringify(said)}`);
  }
});

const invalid = [{ toString: null }, -1, [8], 8.5, true, Number.MAX_SAFE_INTEGER + 1];

test("invalid farming stages and library masks cannot grant progress on load or resave", (t) => {
  for (const value of [...invalid, 16]) {
    const f = loaded(t, 14, { farming: value, library: value });
    const back = again(t, f);
    for (const key of ["farming", "library"]) assert.equal(back.player.getAttribute(KEY + key), 0);
    assert.deepEqual([823, 833, 834, 835].map(id => varbit(back, id)), [0, 0, 0, 0]);
  }
  const valid = again(t, loaded(t, 14, { library: 14 }));
  assert.deepEqual([833, 834, 835].map(id => varbit(valid, id)), [1, 1, 1]);
});

test("whole numbers saved as text count as before", (t) => {
  const old = String(Date.now() - 60 * MINUTE);
  assert.equal(varbit(loaded(t, 6, { farming: "8", "plant-time": old }), 823), 8, "a grown crop");
  assert.equal(varbit(loaded(t, 6, { farming: "4", "plant-time": old }), 823), 8, "a crop grown since");
  assert.deepEqual([833, 834, 835].map((id) => varbit(loaded(t, 14, { library: "14" }), id)), [1, 1, 1]);
  assert.deepEqual(VARBIT.given.map((id) => varbit(loaded(t, 3, { seeds: "15" }), id)), [1, 1, 1]);
  for (const text of [" 8 ", "+8", "-8", "8.5", "0x8", "8e0", ""]) assert.equal(varbit(loaded(t, 6, { farming: text }), 823), 0, text);
});

test("invalid crop clocks restart growth without losing the planted crop", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  for (const value of [...invalid, 0, null, Number.MAX_SAFE_INTEGER]) {
    const f = loaded(t, 6, { farming: 4, "plant-time": value });
    assert.equal(f.player.getAttribute(KEY + "plant-time"), now);
    assert.equal(varbit(f, 823), 4);
    now += 21 * MINUTE;
    assert.equal(varbit(again(t, f), 823), 8);
  }
});
