// Run after `yarn build`: node --test tests/npc-handovers-talk.test.cjs
// NPCs who said they handed something over and did not: each is talked to with real packets, and what
// changes hands is read from the inventory (DialogueHandouts, NavigationTools and ParamayaInn plugins).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SANDS = "Beneath Cursed Sands";
const HOME = [3223, 3214, 0];
let core, I, N;
before(async () => {
  h.key = "dragon_slayer_i";
  await h.setup([[3222, 3214]]);
  core = h.core; I = core.ItemIdentifiers; N = core.NpcIdentifiers;
});
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const finish = (f, name) => { const quest = h.QuestRuntime.questNamed(name); quest.setStage(f.player, quest.completionValue); };

function someone(t, items = {}) {
  const f = h.actor(t, { at: HOME, done: [] });
  for (const [id, n] of Object.entries(items)) f.player.getInventory().adds(Number(id), n);
  h.ticks(f, 3);
  return f;
}

/** Talks to the NPC, taking `picks` in turn; stops at a menu once they run out. Returns every line and menu shown. */
async function talk(f, id, picks = []) {
  const npc = f.talkedTo?.getId() === id ? f.talkedTo : (f.talkedTo = h.spawn(f, id, [3222, 3214, 0]));
  const seen = [], queue = [...picks];
  f.messages.length = 0;
  await h.talk(f, npc);
  for (let i = 0, idle = 0; i < 80 && idle < 3; i++) {
    const shown = h.shown(f);
    if (!shown) { idle++; h.tick(f); continue; }
    idle = 0;
    seen.push(shown.text);
    if (shown.who !== "menu") { await h.continueLine(f); continue; }
    if (!queue.length) break;
    const pick = queue.shift();
    assert.ok(shown.text.split("|").includes(pick), `"${pick}" is offered: ${shown.text}`);
    await h.choose(f, pick);
  }
  // A menu left open is closed, as walking off does, so the next talk starts afresh.
  f.player.closeInterruptibleInterfaces();
  h.ticks(f, 2);
  seen.push(...f.messages.map((message) => message.text));
  return seen.join("\n");
}

test("Selim sells a Keris dagger for 20,000 coins and a partisan for 60,000, and refuses without them", async (t) => {
  const ask = ["Could you sell me another Keris?"];
  const f = someone(t, { [I.COINS]: 85000 });
  finish(f, SANDS);
  await talk(f, 11489, []);
  await talk(f, 11489, [...ask, "A dagger.", "I'll take one."]);
  assert.deepEqual([amount(f, I.KERIS), amount(f, I.COINS)], [1, 65000]);
  await talk(f, 11489, [...ask, "A partisan.", "I'll take one."]);
  assert.deepEqual([amount(f, I.KERIS_PARTISAN), amount(f, I.COINS)], [1, 5000]);
  const seen = await talk(f, 11489, [...ask, "A dagger.", "I'll take one."]);
  assert.match(seen, /don't seem to have enough money/);
  assert.deepEqual([amount(f, I.KERIS), amount(f, I.COINS)], [1, 5000]);
});

test("Selim offers no Keris before Beneath Cursed Sands, with Contact! done or not", async (t) => {
  for (const done of [[], ["Contact!"]]) {
    const f = someone(t, { [I.COINS]: 85000 });
    for (const name of done) finish(f, name);
    for (const visit of ["first", "second"]) assert.doesNotMatch(await talk(f, 11489), /another Keris/, visit);
    finish(f, SANDS);
    assert.match(await talk(f, 11489), /Could you sell me another Keris\?/);
  }
});

test("Leon makes 12 bolts from a spike and his fee, and names what is missing", async (t) => {
  const ask = ["Tell me about the ammo for your crossbow.", "Okay, can you make ammo for me?"];
  const f = someone(t, { [I.KEBBIT_SPIKE]: 1, [I.LONG_KEBBIT_SPIKE]: 1, [I.COINS]: 65 });
  await talk(f, 1502, [...ask, "(1) 6 kebbit bolts"]);
  assert.deepEqual([I.KEBBIT_SPIKE, I.KEBBIT_BOLTS, I.COINS].map((id) => amount(f, id)), [0, 12, 45]);
  await talk(f, 1502, [...ask, "(2) 6 long kebbit bolts"]);
  assert.deepEqual([I.LONG_KEBBIT_SPIKE, I.LONG_KEBBIT_BOLTS, I.COINS].map((id) => amount(f, id)), [0, 12, 5]);
  const seen = await talk(f, 1502, [...ask, "(1) 6 kebbit bolts"]);
  assert.match(seen, /You need 1 kebbit spike and 20 coins/);
  assert.deepEqual([amount(f, I.KEBBIT_BOLTS), amount(f, I.COINS)], [12, 5]);
});

test("Malignius spares a brown apron after Swan Song, one at a time", async (t) => {
  const ask = "Could you spare me a brown apron?";
  const f = someone(t);
  assert.ok(!(await talk(f, N.MALIGNIUS_MORTIFER)).includes(ask), "not before Swan Song");
  finish(f, "Swan Song");
  await talk(f, N.MALIGNIUS_MORTIFER, [ask]);
  assert.equal(amount(f, I.BROWN_APRON), 1);
  assert.ok(!(await talk(f, N.MALIGNIUS_MORTIFER)).includes(ask), "not while carrying one");
});

test("the Apothecary replaces a lost Tail of Two Cats hat, and only a lost one", async (t) => {
  const ask = "Talk about A Tail of Two Cats.";
  for (const [hat, item] of [["Nurse's Hat", I.NURSE_HAT], ["Doctor's Hat", I.DOCTORS_HAT]]) {
    const f = someone(t);
    assert.ok(!(await talk(f, N.APOTHECARY)).includes(ask), "not before the quest");
    finish(f, "A Tail of Two Cats");
    f.player.getInventory().deleteNumber(I.NURSE_HAT, 1);
    f.player.getInventory().deleteNumber(I.DOCTORS_HAT, 1);
    await talk(f, N.APOTHECARY, [ask, hat]);
    assert.equal(amount(f, item), 1, hat);
    f.player.getInventory().deleteNumber(item, 1);
    f.player.getBank(0).adds(item, 1);
    assert.ok(f.player.getBank(0).contains(item));
    assert.ok(!(await talk(f, N.APOTHECARY)).includes(ask), "not with one in the bank");
  }
});

test("Junior Jim replaces a lost captain's log once", async (t) => {
  const ask = ["More options...", "Could I have another captain's log?"];
  const f = someone(t);
  finish(f, "Pandemonium");
  f.player.getInventory().deleteNumber(I.CAPTAINS_LOG_2, 1);
  await talk(f, N.JUNIOR_JIM, ask);
  assert.equal(amount(f, I.CAPTAINS_LOG_2), 1);
  assert.match(await talk(f, N.JUNIOR_JIM, ask), /Looks like you've got one already/);
  assert.equal(amount(f, I.CAPTAINS_LOG_2), 1);
});

test("Kaleb Paramaya sells a jug of wine for 1 coin and two beers for 2, offered once each", async (t) => {
  const f = someone(t, { [I.COINS]: 4 });
  const menu = await talk(f, N.KALEB_PARAMAYA, ["Have you anything for sale?"]);
  assert.equal(menu.split("Buy some wine: 1 coin").length, 2, menu);
  await talk(f, N.KALEB_PARAMAYA, ["Have you anything for sale?", "Buy some wine: 1 coin"]);
  assert.deepEqual([amount(f, I.JUG_OF_WINE), amount(f, I.COINS)], [1, 3]);
  await talk(f, N.KALEB_PARAMAYA, ["Have you anything for sale?", "Buy some beer: 2 coins"]);
  assert.deepEqual([amount(f, I.BEER), amount(f, I.COINS)], [2, 1]);
  assert.match(await talk(f, N.KALEB_PARAMAYA, ["Have you anything for sale?", "Buy some beer: 2 coins"]), /do not have enough money for that, Bwana/);
  assert.deepEqual([amount(f, I.BEER), amount(f, I.COINS)], [2, 1]);
  const full = someone(t, { [I.COINS]: 10, [I.BUCKET]: 27 });
  assert.match(await talk(full, N.KALEB_PARAMAYA, ["Have you anything for sale?", "Buy some beer: 2 coins"]), /do not have space for that, Bwana/);
  assert.equal(amount(full, I.COINS), 10);
});

test("the professor's chart leads to Murphy's sextant, and each replaces only a lost one", async (t) => {
  const f = someone(t);
  finish(f, "Observatory Quest");
  assert.doesNotMatch(await talk(f, N.MURPHY), /sextant/, "Murphy has nothing to say of it before the chart");
  await talk(f, N.OBSERVATORY_PROFESSOR, ["Talk about Treasure Trails."]);
  assert.equal(amount(f, I.CHART), 1);
  assert.match(await talk(f, N.MURPHY), /his old sextant/);
  assert.equal(amount(f, I.SEXTANT), 1);
  assert.doesNotMatch(await talk(f, N.MURPHY), /given you/, "one sextant");
  const lost = ["Talk about Treasure Trails.", "I've lost my chart."];
  assert.match(await talk(f, N.OBSERVATORY_PROFESSOR, lost), /you've got one stored somewhere/);
  f.player.getInventory().deleteNumber(I.CHART, 1);
  f.player.getInventory().deleteNumber(I.SEXTANT, 1);
  await talk(f, N.OBSERVATORY_PROFESSOR, lost);
  assert.match(await talk(f, N.MURPHY), /given you a sextant/);
  assert.deepEqual([amount(f, I.CHART), amount(f, I.SEXTANT)], [1, 1]);
});

test("a full inventory gets no chart, and no goods are paid for", async (t) => {
  const f = someone(t, { [I.BUCKET]: 28 });
  assert.match(await talk(f, N.OBSERVATORY_PROFESSOR, ["Talk about Treasure Trails."]), /don't have enough space for the chart/);
  assert.equal(amount(f, I.CHART), 0);
  const buyer = someone(t, { [I.COINS]: 20001, [I.BUCKET]: 27 });
  finish(buyer, SANDS);
  await talk(buyer, 11489, []);
  await talk(buyer, 11489, ["Could you sell me another Keris?", "A dagger.", "I'll take one."]);
  assert.deepEqual([amount(buyer, I.KERIS), amount(buyer, I.COINS)], [0, 20001]);
});
