// Run after `yarn build`: node --test tests/plague-city-stages.test.cjs
//
// The line each stage of Plague City moves with, as six public rsprox.com recordings on normal worlds show it
// (docs/quests/plague-city/README.md, "Stages"). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const QUEST_VARP = 165, MILLI_CRY = 12039, KEY_ASKED_VARBIT = 9103;
const PLAGUE_HOUSE_DOOR = 37321, CELL_DOOR = 2526, REHNISONS_DOOR = 2537, NPC_HEAD = (231 << 16) | 2;
const [EDMOND, ALRENA, JETHICK, TED, MARTHA, MILLI, CLERK, ELENA] = [6204, 4249, 5312, 4263, 4264, 4266, 4255, 6206];
const ALRENA_MIXING = 4251, ALRENA_WITH_MASK = 4250, HERSELF = -1;
const I = (name) => h.core.ItemIdentifiers[name];

/** [name, how it starts, stage before, stage after, the line before, the line it moves with, menu picks, items]. */
const talkTo = (npcId, at, npcAt) => ({ at, start: async (f) => h.talk(f, h.spawn(f, npcId, npcAt)) });
const open = (id, at, tile) => ({ at, start: (f) => h.clickObject(f, id, tile) });
const TALKS = [
  ["Edmond, once the mask is made", talkTo(EDMOND, [2566, 3334, 0], [2566, 3335, 0]), 2, 3, /^Good stuff/, /^I've already tried digging/, []],
  ["Jethick", talkTo(JETHICK, [2539, 3304, 0], [2540, 3304, 0]), 10, 20, /^Ah yes\./, /^They live in the small timbered/, [], ["PICTURE"]],
  ["Martha", talkTo(MARTHA, [2532, 3330, 0], [2532, 3331, 0]), 21, 22, /^Yes she was staying here/, /^My daughter Milli/, []],
  ["Ted", talkTo(TED, [2532, 3330, 0], [2532, 3331, 0]), 21, 22, /^Yes she was staying here/, /^My daughter Milli/, []],
  ["Milli", talkTo(MILLI, [2532, 3331, 1], [2532, 3330, 1]), 22, 23, /^Which building\?/, /^It was the boarded up building/, []],
  ["the plague house's mourner", open(PLAGUE_HOUSE_DOOR, [2540, 3273, 0], [2540, 3273]), 23, 24, /^Well you'd need to apply/, /^I wouldn't get your hopes up/, ["I fear not a mere plague."]],
  ["the clerk", talkTo(CLERK, [2527, 3316, 0], [2527, 3315, 0]), 24, 25, /^Mr Bravek, there's a man here/, /^I suppose they can come in then/,
    ["I need permission to enter a plague house.", "This is urgent though! Someone's been kidnapped!"]],
];

before(async () => {
  h.key = "plague_city";
  await h.setup([[2566, 3332], [2574, 3336], [2531, 3328], [2529, 3303], [2540, 3273], [2539, 9672], [2528, 3316]], { definitions: true });
});
after(h.teardown);

const actor = (t, stage, at, items = []) => h.actor(t, { stage, at, items: items.map(I), done: [] });
const varps = (f, value) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === QUEST_VARP && c.args[1] === value);

/** Continues to the first line matching `wanted`, answering menus from `picks`; every line before it is seen by `each`. */
async function playTo(f, wanted, picks, each = () => {}) {
  for (let i = 0; i < 30; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk ended before ${wanted}: ${JSON.stringify(f.said.slice(-3))}`);
    if (wanted.test(line.text)) return;
    each(line);
    if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.fail(`${wanted} was never said`);
}

for (const [name, { at, start }, from, to, beforeLine, moving, picks, items] of TALKS) {
  test(`${name}: stage ${to} comes with its own line`, async (t) => {
    const f = actor(t, from, at, items);
    await start(f);
    const answers = [...picks];
    const still = () => assert.equal(h.stage(f), from, h.shown(f)?.text);
    await playTo(f, beforeLine, answers, still);
    still();
    await playTo(f, moving, answers, still);
    assert.equal(h.stage(f), to);
    assert.equal(varps(f, to).length, 1);
    assert.equal(varps(f, to)[0].tick, f.said.find((line) => moving.test(line.text)).tick, "on the line's tick");
  });

  test(`${name}: leaving on the line before keeps the stage, and the talk can be had again`, async (t) => {
    for (const [how, leave] of [
      ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
      ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
      ["walking off", (f) => h.dispatch(f, { type: "move", worldX: at[0], worldY: at[1] - 1, modifierFlags: 0 })],
    ]) {
      const f = actor(t, from, at, items);
      await start(f);
      await playTo(f, beforeLine, [...picks]);
      await leave(f);
      await h.continueLine(f);
      h.ticks(f, 3);
      assert.equal(h.stage(f), from, how);
      if (how !== "walking off") continue;
      f.player.moveTo(new h.core.Location(...at));
      h.ticks(f, 2);
      await start(f);
      await playTo(f, moving, [...picks]);
      assert.equal(h.stage(f), to, how);
    }
  });
}

async function alrena(t, filler = 0) {
  const f = actor(t, 1, [2574, 3336, 0], [...Array(filler).fill("BUCKET"), "DWELLBERRIES"]);
  const npc = h.spawn(f, ALRENA, [2575, 3336, 0]);
  await h.talk(f, npc);
  return { f, npc, slot: filler };
}

test("Alrena: the berries become the mask in their slot, with the stage, on \"There we go, all done.\"", async (t) => {
  const { f, npc, slot } = await alrena(t, 3);
  const inventory = f.player.getInventory();
  inventory.deleteAtSlot(0, 1); // a lower free slot
  const still = () => assert.deepEqual([h.stage(f), inventory.get(slot).getId()], [1, I("DWELLBERRIES")]);
  await playTo(f, /^Alrena crushes the berries/, [], still);
  still();
  await playTo(f, /^There we go, all done/, []);
  assert.deepEqual([h.stage(f), inventory.get(slot).getId(), inventory.getAmount(I("DWELLBERRIES"))], [2, I("GAS_MASK"), 0]);
  assert.equal(npc.getNpcTransformationId(), ALRENA_WITH_MASK);
  const head = () => f.calls.findLast((c) => c.name === "sendNpcHeadOnInterface" && c.args[1] === NPC_HEAD)?.args[0];
  assert.equal(head(), ALRENA_WITH_MASK, "4d03aefa t589");
  await playTo(f, /^I'll make a spare mask/, []);
  assert.equal(head(), ALRENA, "t595");
  assert.equal(inventory.getAmount(I("GAS_MASK")), 1);
});

test("Alrena: a chat left on the paste box spends nothing, and one without the berries stops at the next step", async (t) => {
  const left = await alrena(t);
  await playTo(left.f, /^Alrena crushes the berries/, []);
  await h.dispatch(left.f, { type: "move", worldX: 2574, worldY: 3337, modifierFlags: 0 });
  h.ticks(left.f, 3);
  assert.deepEqual([h.stage(left.f), left.f.player.getInventory().getAmount(I("DWELLBERRIES"))], [1, 1]);

  // The berries dropped with each step up: neither the next one nor her look with the mask comes.
  for (const [up, next] of [[/^Yes he told me/, /^Yes I've got some here/], [/^Yes I've got some here/, /^You give the dwellberries/],
    [/^You give the dwellberries/, /^Alrena crushes/], [/^Alrena crushes/, /^There we go/]]) {
    const { f, npc } = await alrena(t);
    await playTo(f, up, []);
    f.player.getInventory().deleteNumber(I("DWELLBERRIES"), 1);
    await h.continueLine(f);
    assert.equal(h.shown(f), null, `${next}`);
    assert.equal(f.said.some(({ text }) => next.test(text)), false, `${next}`);
    assert.notEqual(npc.getNpcTransformationId(), ALRENA_WITH_MASK);
    h.ticks(f, 6);
    assert.deepEqual([h.stage(f), f.player.getInventory().getAmount(I("GAS_MASK")), npc.getNpcTransformationId()], [1, 0, HERSELF]);
  }
});

test("Jethick's picture and Ted's book: dropped before they are handed over, the talk stops there", async (t) => {
  const jethick = actor(t, 10, [2539, 3304, 0], ["PICTURE"]);
  await h.talk(jethick, h.spawn(jethick, JETHICK, [2540, 3304, 0]));
  await playTo(jethick, /^East Ardougnian women/, []);
  jethick.player.getInventory().deleteNumber(I("PICTURE"), 1);
  await h.continueLine(jethick);
  assert.deepEqual([h.shown(jethick), h.stage(jethick)], [null, 10]);

  const ted = actor(t, 20, [2531, 3328, 0], ["BOOK_2"]);
  await h.clickObject(ted, REHNISONS_DOOR, [2531, 3328]);
  await playTo(ted, /^Oh\.\.\. Why didn't you say/, []);
  ted.player.getInventory().deleteNumber(I("BOOK_2"), 1);
  await h.continueLine(ted);
  h.ticks(ted, 4);
  assert.deepEqual([h.shown(ted), h.stage(ted), ted.player.getLocation().getY()], [null, 20, 3328], "and his door stays shut");
});

test("Alrena: each of her two looks lasts four ticks, also when the player is slow", async (t) => {
  const { f, npc } = await alrena(t);
  await playTo(f, /^Alrena crushes the berries/, []);
  const looks = () => Array.from({ length: 5 }, () => { const id = npc.getNpcTransformationId(); h.tick(f); return id; });
  assert.deepEqual(looks(), [...Array(4).fill(ALRENA_MIXING), HERSELF]);
  await playTo(f, /^There we go, all done/, []);
  assert.deepEqual(looks(), [...Array(4).fill(ALRENA_WITH_MASK), HERSELF]);
});

test("Milli cries on her \"*sniff*\", not as the talk opens", async (t) => {
  const f = actor(t, 22, [2532, 3331, 1]);
  const milli = h.spawn(f, MILLI, [2532, 3330, 1]);
  const cries = [];
  const animate = milli.performAnimation.bind(milli);
  milli.performAnimation = (animation) => { cries.push(animation.getId()); return animate(animation); };
  await h.talk(f, milli);
  assert.match(h.shown(f).text, /^Hello\. Your parents/);
  assert.deepEqual(cries, []);
  await playTo(f, /^\*sniff\*/, []);
  assert.deepEqual(cries, [MILLI_CRY]);
});

test("the key is asked about on Elena's own line, not at the locked box", async (t) => {
  const f = actor(t, 27, [2539, 9671, 0]);
  const asked = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === KEY_ASKED_VARBIT && c.args[1] === 1).length;
  await h.clickObject(f, CELL_DOOR, [2539, 9672]);
  await playTo(f, /^I would do but I don't have a key/, [], () => assert.equal(asked(), 0));
  assert.equal(asked(), 0);
  await playTo(f, /^I think there may be one around/, []);
  assert.equal(asked(), 1);
});
