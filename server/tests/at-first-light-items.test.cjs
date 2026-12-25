// Run after `yarn build`: node --test tests/at-first-light-items.test.cjs
// At First Light's items at the box that takes or gives them, with the item gone or the pack full since the talk began.
// Ours: no public recording shows either, nor an item of the quest's lost.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const {
  h, partners, setup, click, progress, closed, begin, answer,
  WOLF, KIKO, ATZA, FOX, BED, PILE, HAMMER, WOUND, MOUSE, POULTICE, SAMPLE, FUR, REPORT, AMULET,
  FILLER, VARS, ASKED, BUILT, SAMPLED,
} = require("./helpers/at-first-light.cjs");

before(setup);
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const fill = (f) => { while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(FILLER, 1), false); };

/** The answers and the number of steps that bring up the box that `isBox` knows, whatever the menus on the way. */
async function reach(talk, isBox) {
  const paths = [[]];
  while (paths.length) {
    const picks = paths.shift(), f = await begin(talk), queue = [...picks];
    try {
      for (let step = 0, idle = 0; step < 80 && idle < 6; step++) {
        const line = h.shown(f);
        idle = line ? 0 : idle + 1;
        if (line && isBox(line)) return { picks, step };
        if (line?.who === "menu" && !queue.length) {
          if (picks.length < 4) for (const option of line.text.split("|")) paths.push([...picks, option]);
          break;
        }
        await answer(f, line?.who === "menu" ? queue.shift() : undefined);
      }
    } finally { f.leave(); }
  }
  return assert.fail("no such box");
}

/** A player at the step just before that box, and the click that would bring it up. */
async function beforeBox(t, talk, isBox) {
  const { picks, step } = await reach(talk, isBox);
  assert.ok(step > 0, "something comes before the box");
  const f = await begin(talk), queue = [...picks];
  t.after(() => f.leave());
  const next = () => answer(f, h.shown(f)?.who === "menu" ? queue.shift() : undefined);
  for (let i = 0; i < step - 1; i++) await next();
  return { f, next };
}

const HAND_INS = {
  "the wound mouse at the bed": [{ npc: KIKO, stage: 3, items: [WOUND, AMULET], start: click(BED) }, /check the cat's bed/i, WOUND],
  "Fox's poultice": [{ npc: FOX, stage: 5, items: [POULTICE] }, /poultice to Fox/i, POULTICE],
  "Atza's sample": [{ npc: ATZA, stage: 7, items: [SAMPLE] }, /fur sample to Atza/i, SAMPLE, "I don't seem to have it with me."],
};
for (const [name, [talk, box, item, instead]] of Object.entries(HAND_INS)) {
  test(`gone before its box, nothing is handed in: ${name}`, async (t) => {
    const { f, next } = await beforeBox(t, talk, (line) => box.test(line.text));
    f.player.getInventory().deleteNumber(item, 1);
    const was = progress(f), said = f.said.length;
    await next();
    h.ticks(f, 6);
    assert.deepEqual(progress(f), was);
    assert.deepEqual(f.said.slice(said).map(({ text }) => text), instead ? [instead] : [], "the Wiki's line for a player without it, where it has one");
    if (!instead) closed(f);
  });
  test(`still held, it is handed in once: ${name}`, async (t) => {
    const { f, next } = await beforeBox(t, talk, (line) => box.test(line.text));
    const was = progress(f);
    await next();
    for (let i = 0; i < 4 && !box.test(h.shown(f)?.text ?? ""); i++) h.tick(f);
    assert.match(h.shown(f).text, box);
    assert.equal(amount(f, item), 0);
    assert.notDeepEqual([h.stage(f), Number(f.player.getAttribute(VARS))], [was.stage, was.vars]);
  });
}

const HAND_OUTS = {
  "Wolf's mouse": [{ npc: WOLF, stage: 2 }, MOUSE],
  "Fox's sample": [{ npc: FOX, stage: 6 }, SAMPLE],
  "Fox's sample again": [{ npc: FOX, stage: 7, vars: SAMPLED }, SAMPLE],
  "Atza's fur at the pile": [{ npc: ATZA, stage: 8, vars: ASKED, items: [HAMMER], start: click(PILE) }, FUR],
  "Atza's fur after the pile": [{ npc: ATZA, stage: 8, vars: BUILT }, FUR],
  "Atza's fur again": [{ npc: ATZA, stage: 9 }, FUR],
  "Fox's report": [{ npc: FOX, stage: 9, items: [FUR] }, REPORT],
  "Fox's report again": [{ npc: FOX, stage: 10, items: [FUR] }, REPORT],
};
/** The talks' lines name the items too, so only the item box counts as the hand-out. */
const isItemBox = (line) => line?.who === "ItemStatementDialogue";
for (const [name, [talk, item]] of Object.entries(HAND_OUTS)) {
  test(`a pack filled before the box gets nothing, and the item is still there to be given: ${name}`, async (t) => {
    const { f, next } = await beforeBox(t, talk, isItemBox);
    fill(f);
    const was = progress(f);
    await next();
    h.ticks(f, 6);
    assert.equal(amount(f, item), 0);
    assert.deepEqual({ ...progress(f), stage: 0 }, { ...was, stage: 0 }, "no flag, item or drop");
    assert.ok(!isItemBox(h.shown(f)));
    f.player.getDialogueManager().reset();
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getInventory().deleteNumber(FILLER, 28);
    await h.talk(f, partners.get(talk.npc));
    for (let i = 0; i < 80 && amount(f, item) === 0; i++) await answer(f, h.shown(f)?.text.split("|")[0]);
    assert.equal(amount(f, item), 1, "given at the next talk");
  });
  test(`with room it is given once: ${name}`, async (t) => {
    const { f, next } = await beforeBox(t, talk, isItemBox);
    await next();
    for (let i = 0; i < 4 && !isItemBox(h.shown(f)); i++) h.tick(f);
    assert.equal(amount(f, item), 1);
  });
}

test("a pack filled before Atza asks for the material: she has no room to give the fur, and has it once there is", async (t) => {
  const { f, next } = await beforeBox(t, HAND_OUTS["Atza's fur at the pile"][0], (line) => /did you manage to find the material/.test(line.text));
  fill(f);
  const said = f.said.length;
  for (let i = 0; i < 30 && (i === 0 || h.shown(f)); i++) await next();
  assert.deepEqual(f.said.slice(said).map(({ text }) => text).slice(-2),
    ["Now that's done, did you manage to find the material?", "Yes, but you don't have enough room for it! Come back when you have space."]);
  closed(f);
  assert.deepEqual([h.stage(f), Number(f.player.getAttribute(VARS)), amount(f, FUR)], [8, BUILT, 0]);
  f.player.getInventory().deleteNumber(FILLER, 1);
  await h.talk(f, partners.get(ATZA));
  for (let i = 0; i < 80 && amount(f, FUR) === 0; i++) await answer(f, h.shown(f)?.text.split("|")[0]);
  assert.deepEqual([h.stage(f), amount(f, FUR)], [9, 1]);
});

const BANK = 12;
for (const [name, talk, box, spoil] of [
  ["the poultice gone", ...HAND_INS["Fox's poultice"].slice(0, 2), (f) => f.player.getInventory().deleteNumber(POULTICE, 1)],
  ["the pack filled", HAND_OUTS["Fox's report"][0], /gives you (a|his) report/i, fill],
]) test(`the talk's box does not show under the bank opened before it, and the bank stays: ${name}`, async (t) => {
  const { f } = await beforeBox(t, talk, (line) => box.test(line.text) || isItemBox(line));
  spoil(f);
  const was = progress(f), group = f.player.getPacketSender().getChatboxGroupId();
  f.player.getBank(0).open();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInterfaceId(), BANK);
  h.ticks(f, 6);
  assert.deepEqual([f.player.getInterfaceId(), h.shown(f), f.player.getDialogueManager().isActive()], [BANK, null, false]);
  assert.deepEqual(progress(f), was);
});

// ------------------------------------------------------------------ lost for good

const at = (id) => new h.core.Item(id, 1);
/** Where an item can still be the player's, besides the pack. */
const ELSEWHERE = {
  "in the bank": (f, id) => f.player.getBank(0).add(at(id), false),
  "in the grave": (f, id) => f.player.setAttribute("gravestones:grave", { x: 3222, y: 3218, z: 0, items: [{ id, amount: 1 }] }),
  "at Death's Office": (f, id) => f.player.setAttribute("gravestones:office", [null, { id, amount: 1 }]),
  "on the ground": (f, id) => h.PM.createApi("AtFirstLightItems").getItemOnGroundManager().registerLocation(f.player, at(id), new h.core.Location(3222, 3218, 0)),
};
const REPLACED = {
  "Fox's sample": [{ npc: FOX, stage: 7, vars: SAMPLED }, SAMPLE],
  "Atza's fur": [{ npc: ATZA, stage: 9 }, FUR],
  "Fox's report": [{ npc: FOX, stage: 10, items: [FUR] }, REPORT],
};
/** Plays the talk with every first answer, and gives how many of the item came of it. */
async function replacements(t, talk, item, put) {
  const f = await begin({ ...talk, start: async (g, npc) => { put?.(g, item); await h.talk(g, partners.get(npc)); } });
  t.after(() => f.leave());
  for (let i = 0, idle = 0; i < 80 && idle < 6; i++) {
    idle = h.shown(f) ? 0 : idle + 1;
    await answer(f, h.shown(f)?.text.split("|")[0]);
  }
  assert.ok(f.said.length > 0, "the talk opens");
  return amount(f, item);
}
for (const [name, [talk, item]] of Object.entries(REPLACED)) {
  test(`gone for good, it is replaced: ${name}`, async (t) => assert.equal(await replacements(t, talk, item), 1));
  for (const [place, put] of Object.entries(ELSEWHERE)) {
    test(`${place}, it is not given again: ${name}`, async (t) => assert.equal(await replacements(t, talk, item, put), 0));
  }
}
