// Run after `yarn build`: node --test tests/tourist-trap-forge.test.cjs
//
// The Tourist Trap: the experimental anvil, the feathers and handing the dart in (rsprox.com c4d5249a, rev 243, ticks
// 16119-16122, 16167-16195, 16202-16217 and 16246-16319), over real packets with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { h, setup, enter, where, has, writtenAt, until, play, walk, roll, train, LEAVING, useOnLoc, useOnItem } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const AL_SHABIM = 4637, ANVIL = 2672, ANVIL_TILE = [3171, 3048], AT_ANVIL = [3171, 3047, 0], SHABIM_TILE = [3172, 3026, 0];
const BUSY = 12393, SMITHING = 898;
const MATERIALS = ["TECHNICAL_PLANS", "HAMMER", "BRONZE_BAR"];
const YES = "Yes. I'd like to try.";
const PLANS_BOX = "Do you want to follow the technical plans ?";
const EXPERIMENT = "You begin experimenting in forging the weapon...";
const TIP_BOX = "You follow the plans carefully, and after some careful work, you finally manage to forge a sharp, pointed... dart tip.";
const busy = (f) => f.player.getPacketSender().getVarbit(BUSY);
const item = (name) => h.core.ItemIdentifiers[name];
const strikes = (f) => f.animations.filter(({ id }) => id === SMITHING).map(({ tick }) => tick);
const openChat = (f) => f.player.getPacketSender().getChatboxGroupId();

function atAnvil(t, options = {}) {
  const f = enter(t, { stage: 13, items: MATERIALS, at: AT_ANVIL, ...options });
  train(f, "SMITHING", 99);
  train(f, "FLETCHING", 99);
  return f;
}

/** The bar on the anvil and yes to the plans: the first strike falls on the tick this returns on. */
async function startForging(f) {
  await useOnLoc(f, "BRONZE_BAR", ANVIL, ANVIL_TILE);
  until(f, () => h.shown(f));
  await h.continueLine(f);
  await h.choose(f, YES);
  until(f, () => strikes(f).length > 0);
}

test("the anvil: the plans in a box, three strikes, then the tip in a box and stage 14", async (t) => {
  const f = atAnvil(t);
  roll(t, 0);
  await useOnLoc(f, "BRONZE_BAR", ANVIL, ANVIL_TILE);
  const lines = await play(f, [YES]);
  const [at, ...later] = strikes(f);
  assert.deepEqual(later, [at + 3, at + 6]);
  assert.deepEqual([lines[0].text, lines[0].item], [PLANS_BOX, item("TECHNICAL_PLANS")]);
  const tip = lines.find((line) => line.text === TIP_BOX);
  assert.deepEqual([tip.item, tip.stage], [item("PROTOTYPE_DART_TIP"), 13]);
  assert.ok(tip.tick - at >= 9 && tip.tick - at <= 10, `the tip's box ${tip.tick - at} ticks after the first strike`);
  assert.deepEqual([has(f, "BRONZE_BAR"), has(f, "PROTOTYPE_DART_TIP"), h.stage(f)], [0, 1, 14]);
  assert.match(lines.at(-1).text, /^You study the technical plans even more/);
  assert.equal(lines.at(-1).who, "StatementDialogue");
});

test("the anvil: the player is busy and stands still from the first strike to the result", async (t) => {
  const f = atAnvil(t);
  roll(t, 0);
  await startForging(f);
  assert.equal(busy(f), 1);
  await walk(f, [3170, 3047]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), AT_ANVIL);
  until(f, () => h.shown(f)?.text === TIP_BOX, 12);
  assert.equal(busy(f), 0);
});

for (const [how, leave] of Object.entries(LEAVING)) {
  for (const ticks of [0, 1, 3, 5, 7, 8]) {
    test(`the anvil: a player who ${how} ${ticks} ticks into the strikes keeps the bar and gets nothing`, async (t) => {
      const f = atAnvil(t);
      roll(t, 0);
      await startForging(f);
      h.ticks(f, ticks);
      leave(f);
      h.ticks(f, 14);
      assert.deepEqual([has(f, "BRONZE_BAR"), has(f, "PROTOTYPE_DART_TIP"), h.stage(f), busy(f)], [1, 0, 13, 0]);
      if (how === "logs out") return; // no client left to close the box on
      assert.equal(openChat(f), -1);
      assert.equal(h.shown(f), null);
    });
  }
}

test("the anvil: without the permission of stage 13 nothing is offered", async (t) => {
  const f = atAnvil(t, { stage: 12 });
  await useOnLoc(f, "BRONZE_BAR", ANVIL, ANVIL_TILE);
  h.ticks(f, 6);
  assert.equal(h.shown(f), null);
  assert.equal(has(f, "BRONZE_BAR"), 1);
});

test("the feathers: three boxes, and three ticks later the dart, 10 Fletching XP and stage 15", async (t) => {
  const f = atAnvil(t, { stage: 14, items: ["PROTOTYPE_DART_TIP"] });
  f.player.getInventory().adds(item("FEATHER"), 1850);
  roll(t, 0);
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.FLETCHING);
  await useOnItem(f, "FEATHER", "PROTOTYPE_DART_TIP");
  const lines = await play(f, [], (line) => line.text.startsWith("You successfully"));
  assert.deepEqual(lines.map(({ text, item: shown }) => [text, shown]), [
    ["You try to attach feathers to the bronze dart tip.", item("FEATHER")],
    ["Following the plans is tricky, but you persevere.", undefined],
    ["You successfully attach the feathers to the dart tip.", item("PROTOTYPE_DART")],
  ]);
  await h.continueLine(f);
  h.ticks(f, 1);
  assert.deepEqual([h.stage(f), has(f, "PROTOTYPE_DART_TIP"), busy(f)], [14, 1, 1]);
  until(f, () => h.stage(f) === 15, 4);
  assert.deepEqual([has(f, "FEATHER"), has(f, "PROTOTYPE_DART_TIP"), has(f, "PROTOTYPE_DART"), busy(f)], [1840, 0, 1, 0]);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.FLETCHING) - xp, 10);
});

const HAND_IN = [
  ["Al Shabim", "Hello Effendi!"],
  ["Al Shabim", "Wonderful, I see you have made the new weapon!"],
  ["PROTOTYPE_DART", "You show Al Shabim the prototype dart."],
  ["Al Shabim", "This is truly fantastic Effendi!"],
  ["Al Shabim", "We will take the technical plans for the weapon as well."],
  ["TECHNICAL_PLANS", "You hand over the technical plans for the weapon."],
  ["Al Shabim", "We are forever grateful for this gift. My advisors have discovered some secrets which we will share with you."],
  [undefined, "Al Shabim's advisors show you some advanced techniques for making the new weapon."],
  ["Al Shabim", "Please accept this selection of six bronze throwing darts as a token of our appreciation."],
  ["BRONZE_DART", "You receive six bronze throwing darts from Al Shabim."],
  ["Al Shabim", "I'll take that key off your hands as well effendi! Many thanks!"],
  ["PROTOTYPE_DART", "*** Dart Construction *** Congratulations! You can now construct darts."],
  ["Al Shabim", "Oh, and here is your pineapple!"],
  ["TENTI_PINEAPPLE", "You receive a tasty looking pineapple from Al Shabim."],
];
const plain = (text) => text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");
const told = (lines) => lines.map((line) => [line.item === undefined ? (line.who === "Al Shabim" ? line.who : undefined) : line.item, plain(line.text)]);
const expected = (lines) => lines.map(([who, text]) => [who === "Al Shabim" || who === undefined ? who : item(who), text]);

async function toShabim(t, items = ["PROTOTYPE_DART", "TECHNICAL_PLANS", "BEDABIN_KEY"], options = {}) {
  const f = enter(t, { stage: 15, items, at: SHABIM_TILE, ...options });
  await h.talk(f, h.spawn(f, AL_SHABIM, [3172, 3025, 0]));
  return f;
}

test("the hand-in: every line and box, with the plans, six darts, the dart, the key and the pineapple changing hands", async (t) => {
  const f = await toShabim(t);
  const before = [];
  const lines = await play(f, [], (line) => { before.push([has(f, "TECHNICAL_PLANS"), has(f, "BRONZE_DART"), has(f, "PROTOTYPE_DART"), has(f, "BEDABIN_KEY"), has(f, "TENTI_PINEAPPLE"), h.stage(f)]); return false; });
  assert.deepEqual(told(lines), expected(HAND_IN));
  assert.ok(writtenAt(f, "<col=000080>*** Dart Construction *** <br> Congratulations! You can now construct darts.") > 0);
  assert.deepEqual(before[5], [1, 0, 1, 1, 0, 15]);
  assert.deepEqual(before[6], [0, 0, 1, 1, 0, 15]);
  assert.deepEqual(before[9], [0, 0, 1, 1, 0, 15]);
  assert.deepEqual(before[10], [0, 6, 1, 1, 0, 15]);
  assert.deepEqual(before[11], [0, 6, 0, 0, 0, 16]);
  assert.deepEqual(before[12], [0, 6, 0, 0, 1, 16]);
  assert.ok(lines[6].tick - lines[5].tick >= 4, "the chat stays closed while the plans change hands");
});

test("the hand-in without the plans goes from the dart straight to the thanks", async (t) => {
  const f = await toShabim(t, ["PROTOTYPE_DART", "BEDABIN_KEY"]);
  assert.deepEqual(told(await play(f)), expected(HAND_IN.filter((_, i) => i !== 4 && i !== 5)));
});

test("the hand-in left after the six darts and played again gives no second six", async (t) => {
  const f = await toShabim(t);
  await play(f, [], (line) => line.text.startsWith("I'll take that key"));
  await walk(f, [3170, 3027]);
  h.ticks(f, 4);
  assert.deepEqual([h.stage(f), has(f, "BRONZE_DART")], [15, 6]);
  await h.talk(f, h.spawn(f, AL_SHABIM, [3170, 3026, 0]));
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "BRONZE_DART"), has(f, "TENTI_PINEAPPLE")], [16, 6, 1]);
});

test("the hand-in ends with nothing changed when the dart is dropped before it is taken", async (t) => {
  const f = await toShabim(t);
  await play(f, [], (line) => line.text.startsWith("I'll take that key"));
  f.player.getInventory().deleteNumber(item("PROTOTYPE_DART"), 1);
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "BEDABIN_KEY"), has(f, "TENTI_PINEAPPLE")], [15, 1, 0]);
});

for (const [box, plans] of [["You hand over the technical plans for the weapon.", 1], ["You receive six bronze throwing darts from Al Shabim.", 0]]) {
  test(`the hand-in stops where the dart is dropped under a box, and that box does nothing: ${box}`, async (t) => {
    const f = await toShabim(t);
    await play(f, [], ({ text }) => text === box);
    assert.equal(h.shown(f)?.text, box);
    f.player.getInventory().deleteNumber(item("PROTOTYPE_DART"), 1);
    assert.deepEqual((await play(f)).slice(1), [], "nothing more is said");
    assert.deepEqual([f.player.getPacketSender().getChatboxGroupId(), h.stage(f), has(f, "TECHNICAL_PLANS"), has(f, "BRONZE_DART"), has(f, "BEDABIN_KEY"), has(f, "TENTI_PINEAPPLE")], [-1, 15, plans, 0, 1, 0]);
  });
}

test("a player who agreed to the dart under an earlier build still has the tent's permission", async (t) => {
  const f = enter(t, { stage: 12 });
  f.player.setAttribute("the-tourist-trap:stage-version", 1);
  f.player.setAttribute("the-tourist-trap:tent-permission", true);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 13);
});
