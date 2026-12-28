// Run after `yarn build`: node --test tests/quest-rewards-between-steps.test.cjs
// A quest hand-in whose reward comes in a later box: closing the chat, a full inventory or a logout in between must not
// lose it. Real players and NPCs, talked to by packets.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TILE = [2660, 3700, 0];
const BESIDE = [2661, 3700, 0];
const COINS = 995;
const LOBSTER = 379;

before(async () => {
  h.key = "the_fremennik_isles";
  await h.setup([[2660, 3700]]);
});
after(() => h.teardown());

const held = (f, id) => f.player.getInventory().getAmount(id);
const onFloor = (f, id) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())
  .filter((ground) => ground.getItem().getId() === id)
  .reduce((sum, ground) => sum + ground.getItem().getAmount(), 0);
const fill = (f) => {
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(LOBSTER, 1);
};
const xpOf = (f, name) => f.player.getSkillManager().getExperience(h.core.Skill[name]);

function actor(t, options) {
  const f = h.actor(t, { at: TILE, done: [], ...options });
  t.after(() => {
    for (const ground of [...h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())]) h.core.ItemOnGroundManager.deregister(ground);
  });
  return f;
}

/** Talks to `npc` and continues until a line has `text`; without `text`, until the chat ends or a menu opens. */
async function talkTo(f, npc, text) {
  await h.talk(f, npc);
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (text ? line?.text.includes(text) : !line || line.who === "menu") return line;
    assert.ok(line, `"${text}" in ${JSON.stringify(f.said.slice(-4))}`);
    await h.continueLine(f);
  }
  assert.fail(JSON.stringify(f.said.slice(-4)));
}

function closeChat(f) {
  f.player.closeInterruptibleInterfaces();
  h.ticks(f, 2);
  assert.equal(h.shown(f) ?? null, null);
}

/** The player's own save, in a new player: a logout and the next login. */
function relog(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  f.player.onLogout();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const back = actor(t, {});
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(back.player);
  back.player.needsPlacement = false;
  h.ticks(back, 1);
  return back;
}

const KING_SORVOTT = 1897;
const SLUG = 1895;
const MAWNIS = 1878;
const QUIZ = [
  "Yes I have.", "They will be ready in two days.", "Seventeen militia have been trained.", "There are two bridges to repair.",
];
const TIN_ORE = 438;
const TROLL_HEAD = 10842;
const HELM = 10828;
const ORE_TASK = 3;
const ORES_DELIVERED = 4;
const HEAD_TAKEN = 20;
const ores = (f) => {
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, 1).setCurrentLevels(h.core.Skill.MINING, 1);
  f.player.getInventory().adds(TIN_ORE, 8);
};

test("The Fremennik Isles: the ore coins are there with the box that takes the ore (rsprox 243/970784 t2778)", async (t) => {
  const f = actor(t, { stage: ORE_TASK });
  ores(f);
  const king = h.spawn(f, KING_SORVOTT, BESIDE);
  await talkTo(f, king, "lumps of");
  assert.deepEqual([held(f, COINS), h.stage(f)], [5000, ORES_DELIVERED]);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /hands you 5000 coins/);
  assert.equal(held(f, COINS), 5000, "once");
  closeChat(f);
  await talkTo(f, king);
  assert.equal(held(f, COINS), 5000);
});

test("The Fremennik Isles: Slug's fee lies by a player with a full inventory", async (t) => {
  const f = actor(t, { stage: 6 });
  fill(f);
  const slug = h.spawn(f, SLUG, BESIDE);
  await talkTo(f, slug);
  for (let i = 0; i < 40 && h.stage(f) === 6; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, QUIZ.find((answer) => h.shown(f).text.includes(answer)));
    else await h.continueLine(f);
  }
  assert.deepEqual([held(f, COINS), onFloor(f, COINS), h.stage(f)], [0, 2500, 7]);
});

for (const end of ["closed chat", "logout"]) {
  test(`The Fremennik Isles: a ${end} after handing over the Troll King's head goes on from there`, async (t) => {
    let f = actor(t, { stage: HEAD_TAKEN, items: [TROLL_HEAD] });
    await talkTo(f, h.spawn(f, MAWNIS, BESIDE), "As a mark of my gratitude");
    assert.deepEqual([held(f, TROLL_HEAD), held(f, HELM)], [0, 0]);
    if (end === "logout") f = relog(t, f);
    else closeChat(f);
    fill(f);
    await h.talk(f, h.spawn(f, MAWNIS, BESIDE));
    assert.match(h.shown(f).text, /As a mark of my gratitude/);
    for (let i = 0; i < 40 && !h.quest().isComplete(f.player); i++) await h.continueLine(f);
    assert.ok(h.quest().isComplete(f.player));
    assert.equal(held(f, HELM) + onFloor(f, HELM), 1);
  });

  test(`The Fremennik Isles: a ${end} at the combat experience choice keeps it for Mawnis`, async (t) => {
    let f = actor(t, { stage: HEAD_TAKEN });
    h.quest().complete(f.player);
    h.ticks(f, 3);
    await h.dispatch(f, { type: "interface_close" }); // the scroll, which the choice waits for
    h.ticks(f, 1);
    const before = xpOf(f, "STRENGTH");
    await h.choose(f, "Strength");
    assert.equal(xpOf(f, "STRENGTH") - before, 10000);
    assert.equal(h.shown(f)?.who, "menu");
    if (end === "logout") f = relog(t, f);
    else closeChat(f);
    const mawnis = h.spawn(f, MAWNIS, BESIDE);
    assert.equal((await talkTo(f, mawnis)).who, "menu");
    await h.choose(f, "Defence");
    assert.equal(xpOf(f, "DEFENCE"), 10000);
    h.ticks(f, 2);
    await h.talk(f, mawnis);
    assert.notEqual(h.shown(f)?.who, "menu", "both lots taken");
  });
}

const GHOSTS_AHOY = "ghosts_ahoy";
const OLD_CRONE = 2996;
const MODEL_SHIP = 4253;

test("Ghosts Ahoy: with a full inventory the toy boat lies by the player", async (t) => {
  h.key = GHOSTS_AHOY;
  t.after(() => { h.key = "the_fremennik_isles"; });
  const f = actor(t, { stage: 4 });
  fill(f);
  const crone = h.spawn(f, OLD_CRONE, BESIDE);
  await talkTo(f, crone);
  await h.choose(f, "You are doing so much for me - is there anything I can do for you?");
  h.ticks(f, 1);
  for (let i = 0; i < 40 && !onFloor(f, MODEL_SHIP) && h.shown(f); i++) await h.continueLine(f);
  assert.equal(held(f, MODEL_SHIP) + onFloor(f, MODEL_SHIP), 1);
});

const DEATH_ON_THE_ISLE = "death_on_the_isle";
const CASE_FILE = 29922;

test("Death on the Isle: with a full inventory the case file lies by the player", async (t) => {
  h.key = DEATH_ON_THE_ISLE;
  t.after(() => { h.key = "the_fremennik_isles"; });
  const f = actor(t, { stage: 20 });
  fill(f);
  await talkTo(f, h.spawn(f, 13836, BESIDE));
  h.ticks(f, 12);
  assert.equal(h.stage(f), 22);
  assert.equal(held(f, CASE_FILE) + onFloor(f, CASE_FILE), 1);
});

const SERUM_208 = 3416;

test("Shades of Mort'ton: with a full inventory the coins for the permanent cure lie by the player", async (t) => {
  h.key = "shades_of_mortton";
  t.after(() => { h.key = "the_fremennik_isles"; });
  const f = actor(t, { stage: 10, items: [SERUM_208] });
  fill(f);
  const razmire = h.spawn(f, 1289, BESIDE);
  h.ticks(f, 2);
  const slot = f.player.getInventory().getSlotForItemId(SERUM_208);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: razmire.getIndex(), itemId: SERUM_208, slot, widgetId: 149 << 16 }]);
  h.ticks(f, 4);
  assert.equal(onFloor(f, COINS), 0, "he thanks the player first (local 1003264 t1207)");
  await h.continueLine(f);
  const coins = onFloor(f, COINS);
  assert.equal(held(f, COINS), 0);
  assert.ok(coins >= 180 && coins <= 220, `${coins}`);
});

const ELUNED = 8766;
const TELEPORT_CRYSTAL = 6099;

test("Mourning's End Part I: with a full inventory Eluned's teleport crystal lies by the player", async (t) => {
  h.key = "mournings_end_part_i";
  t.after(() => { h.key = "the_fremennik_isles"; });
  const f = actor(t, { done: ["roving_elves", "big_chompy_bird_hunting", "sheep_herder"] });
  fill(f);
  await h.talk(f, h.spawn(f, ELUNED, BESIDE));
  for (let i = 0; i < 80 && h.stage(f) < 1 && h.shown(f); i++) {
    if (h.shown(f).who === "menu") await h.choose(f, h.shown(f).text.split("|").find((option) => /skip|begin|Yes/.test(option)) ?? h.shown(f).text.split("|")[0]);
    else await h.continueLine(f);
  }
  h.ticks(f, 2);
  assert.ok(h.stage(f) >= 1);
  assert.equal(held(f, TELEPORT_CRYSTAL) + onFloor(f, TELEPORT_CRYSTAL), 1);
});

const RAGNAR = 1374;
const NECKLACE = 4489;

test("Mountain Daughter: Ragnar keeps the necklace for a player with no room, and gives it once there is", async (t) => {
  h.key = "mountain_daughter";
  t.after(() => { h.key = "the_fremennik_isles"; });
  const f = actor(t, { stage: 60 });
  fill(f);
  const ragnar = h.spawn(f, RAGNAR, BESIDE);
  await talkTo(f, ragnar);
  closeChat(f);
  assert.equal(held(f, NECKLACE), 0);
  f.player.getInventory().deleteNumber(LOBSTER, 1);
  await talkTo(f, ragnar);
  assert.equal(held(f, NECKLACE), 1);
});

const ULSQUIRE = 1288;
const OLIVE_OIL = 3424;

test("Shades of Mort'ton: with a full inventory Ulsquire's olive oil lies by the player", async (t) => {
  h.key = "shades_of_mortton";
  t.after(() => { h.key = "the_fremennik_isles"; });
  const f = actor(t, { stage: 55, attributes: { "shades-of-mortton:perm-ulsquire": true } });
  fill(f);
  await talkTo(f, h.spawn(f, ULSQUIRE, BESIDE));
  await h.choose(f, "What should I do when the temple is built?");
  for (let i = 0; i < 20 && !onFloor(f, OLIVE_OIL) && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  assert.equal(held(f, OLIVE_OIL) + onFloor(f, OLIVE_OIL), 1);
});

/** The test's actor belongs to quest `key`. */
function useQuest(t, key) {
  h.key = key;
  t.after(() => { h.key = "the_fremennik_isles"; });
}

/** Talks to `npc`, taking `answers` where they are offered, until a line starts with `text` or, without one, the chat ends. */
async function talkUntil(f, npc, answers, text) {
  await h.talk(f, npc);
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (!line || (text && line.text.startsWith(text))) return line;
    if (line.who === "menu") {
      const answer = answers.find((option) => line.text.split("|").includes(option));
      assert.ok(answer, line.text);
      await h.choose(f, answer);
      h.ticks(f, 1);
    } else await h.continueLine(f);
  }
  assert.fail(JSON.stringify(f.said.slice(-4)));
}

for (const where of ["gone", "banked"]) {
  test(`Mountain Daughter: a necklace given before and now ${where}`, async (t) => {
    useQuest(t, "mountain_daughter");
    const f = actor(t, { stage: 60, attributes: { "mountain-daughter:has-necklace": true } });
    if (where === "banked") f.player.getBank(0).add(new h.core.Item(NECKLACE, 1), false);
    const ragnar = h.spawn(f, RAGNAR, BESIDE);
    await talkUntil(f, ragnar, ["Thank you. I will make sure she's given a proper burial now."]);
    assert.equal(held(f, NECKLACE), where === "gone" ? 1 : 0);
    await talkUntil(f, ragnar, []);
    assert.equal(held(f, NECKLACE), where === "gone" ? 1 : 0, "no second one");
  });
}

test("Mountain Daughter: Ragnar refuses a second necklace while the first lies dropped, and gives one once it is gone", async (t) => {
  useQuest(t, "mountain_daughter");
  const f = actor(t, { stage: 60, items: [NECKLACE], attributes: { "mountain-daughter:has-necklace": true } });
  const ragnar = h.spawn(f, RAGNAR, BESIDE);
  f.player.getInventory().deleteNumber(NECKLACE, 1);
  h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(NECKLACE, 1));
  assert.equal(onFloor(f, NECKLACE), 1);
  await talkUntil(f, ragnar, []);
  assert.equal(held(f, NECKLACE), 0);
  assert.ok(f.messages.some((message) => message.text === "You only need one piece of jewelry."), JSON.stringify(f.messages));
  for (const ground of h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())) h.core.ItemOnGroundManager.deregister(ground);
  await talkUntil(f, ragnar, ["Thank you. I will make sure she's given a proper burial now."]);
  assert.equal(held(f, NECKLACE), 1);
});

test("Mountain Daughter: Ragnar has no other necklace once Asleif is buried", async (t) => {
  useQuest(t, "mountain_daughter");
  const f = actor(t, { stage: 60, attributes: { "mountain-daughter:has-necklace": true, "mountain-daughter:buried": true } });
  await talkUntil(f, h.spawn(f, RAGNAR, BESIDE), []);
  assert.equal(held(f, NECKLACE), 0);
});

const APOTHECARY = 5036;
const AIRTIGHT_POT = 4436;
const BREATHING_SALTS = 4442;

test("One Small Favour: the Apothecary takes the airtight pot with the salts (rsprox 243/970399 t1684)", async (t) => {
  useQuest(t, "one_small_favour");
  const f = actor(t, { stage: 235, items: [AIRTIGHT_POT] });
  const apothecary = h.spawn(f, APOTHECARY, BESIDE);
  const answers = ["Talk about One Small Favour.", "I have an airtight pot for you."];
  await talkUntil(f, apothecary, answers, "The Apothecary busily fills");
  closeChat(f);
  assert.deepEqual([held(f, AIRTIGHT_POT), held(f, BREATHING_SALTS)], [1, 0]);
  await talkUntil(f, apothecary, answers, "The Apothecary gives you a pot");
  assert.deepEqual([held(f, AIRTIGHT_POT), held(f, BREATHING_SALTS), h.stage(f)], [0, 1, 240]);
});

const SHEARS = 1735;

test("Sheep Shearer: a start cut short before the shears, then Fred's reminder gives them", async (t) => {
  useQuest(t, "sheep_shearer");
  const f = actor(t, {});
  const fred = h.spawn(f, 732, BESIDE);
  await talkUntil(f, fred, ["I'm looking for a quest.", "Yes."], "Good! Now one more thing");
  closeChat(f);
  assert.deepEqual([h.stage(f), held(f, SHEARS)], [1, 0]);
  await talkUntil(f, fred, ["I need to talk to you about shearing these sheep!", "How do I shear sheep, again?", "Yes, I know how to spin wool."]);
  assert.equal(held(f, SHEARS), 1);
});

const EMPTY_BUCKET = 1925;

test("Rum Deal: Braindeath's bucket comes with the line that names it", async (t) => {
  useQuest(t, "rum_deal");
  const f = actor(t, { stage: 7 });
  await talkUntil(f, h.spawn(f, 603, BESIDE), [], "Don't ferget yer bucket!");
  closeChat(f);
  assert.deepEqual([h.stage(f), held(f, EMPTY_BUCKET)], [8, 1]);
});

for (const [who, npcId, itemId, line] of [
  ["Franklin's tinderbox", 4292, 590, "Anyway, take this tinderbox"], ["Arnold's net", 4293, 303, "I'll need a net"],
]) {
  test(`Swan Song: ${who} is still offered after a chat closed just before it`, async (t) => {
    useQuest(t, "swan_song");
    const f = actor(t, { stage: 65 });
    const npc = h.spawn(f, npcId, BESIDE);
    assert.ok(await talkUntil(f, npc, [], line));
    closeChat(f);
    assert.equal(held(f, itemId), 0);
    await talkUntil(f, npc, []);
    assert.equal(held(f, itemId), 1);
  });
}
