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

// rsprox.net recording 3170: ticks 4682-4760, 4823-4941, 4984-4996, 5108-5118, 5171-5254, 5270-5280 and 4656.
test("Selim's menu and Keris talk have live's chathead animations", async (t) => {
  const f = someone(t);
  finish(f, SANDS);
  const heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, id, ...rest) => { heads.push(id); return animate(uid, id, ...rest); };
  const ASK = "Could you sell me another Keris?";
  const visits = [
    [["I'm good, thanks."], [554, 588]],
    [[ASK, "Actually, I'm good."], [554, 554, 554, 588]],
    [[ASK, "A dagger.", "That's too much."], [554, 554, 554, 554, 592, 610, 592]],
    [[ASK, "A partisan.", "That's too much."], [554, 554, 554, 554, 592, 610, 592]],
    [[ASK, "A dagger.", "I'll take one."], [554, 554, 554, 554, 592, 588, 575]],
  ];
  await talk(f, 11489, []); // A first meeting, if there is one, is not this test's.
  for (const [picks, expected] of visits) {
    heads.length = 0;
    await talk(f, 11489, picks);
    assert.deepEqual(heads, expected, picks.join(" > "));
  }
  f.player.getInventory().adds(I.COINS, 80000);
  for (const kind of ["A dagger.", "A partisan."]) {
    heads.length = 0;
    await talk(f, 11489, [ASK, kind, "I'll take one."]);
    assert.deepEqual(heads, [554, 554, 554, 554, 592, 588], kind);
  }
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

test("the Varrock tramp and Charlie each take the coin they thank for, and none from empty pockets", async (t) => {
  const TRAMP = 3255;
  const f = someone(t, { [I.COINS]: 2 });
  assert.match(await talk(f, TRAMP, ["Yes, I can spare a little money."]), /Thanks, mate!/);
  assert.equal(amount(f, I.COINS), 1);
  assert.match(await talk(f, N.CHARLIE_THE_TRAMP, ["Ok. Here you go."]), /You give a coin to Charlie\.\nHey, thanks a lot!/);
  assert.equal(amount(f, I.COINS), 0);
  assert.match(await talk(f, TRAMP), /I haven't got any\.\nYeah, right/);
  assert.match(await talk(f, N.CHARLIE_THE_TRAMP, ["Ok. Here you go."]), /I haven't got any, sorry\.\nThanks anyway\./);
});

// rsprox 232/03216 (normal world 367): turned down at ticks 2626 and 2832, he shouts the refuser's name every 25 ticks
// from 2841, asks them "I know I've asked you before..." in place of his greeting, then the coin menu (2629-2632) or,
// with no coin, "I haven't got any." / "Yeah, right, they all say that." (2890-2893), and, paid, forgets them (2632,
// then 2829). The next player hears the name he is shouting (Leagues V 227/20241127T174836 ticks 2149-2156,
// 20241209T073519 2340-2365).
test("the Varrock tramp shouts about the last player who turned him down, names them to others, and asks them again", async (t) => {
  const TRAMP = 3255;
  const ASKED = "I know I've asked you before, but have you any spare change this time?";
  const refuser = someone(t);
  refuser.player.getAppearance().setPronouns(1);
  const name = refuser.player.getDisplayName();
  assert.match(await talk(refuser, TRAMP), /^Got any spare change, mate\?\nI haven't got any\.\nYeah, right, they all say that\./);
  const twice = await talk(refuser, TRAMP);
  assert.ok(twice.startsWith(`${ASKED}\nI haven't got any.\nYeah, right, they all say that.`), twice);
  const tramp = refuser.talkedTo;
  const shouts = [];
  const say = tramp.forceChat.bind(tramp);
  tramp.forceChat = (text) => { shouts.push([h.core.World.getProcessCycle(), text]); return say(text); };
  const beats = (ticks) => { shouts.length = 0; h.ticks(refuser, ticks); return shouts.map(([, text]) => text); };

  let roll = 0.99;
  t.mock.method(Math, "random", () => roll);
  const stingy = `Don't ask ${name} for anything - she's stingy!`;
  assert.deepEqual(beats(50), [stingy, stingy], "a shout every 25 ticks");
  assert.ok(shouts.every(([tick]) => tick % 25 === 0));
  roll = 0.5;
  assert.deepEqual(beats(25), [`${name} is mean!`]);

  const other = someone(t, { [I.COINS]: 5 });
  other.talkedTo = tramp;
  const named = await talk(other, TRAMP, ["Yes, I can spare a little money."]);
  assert.ok(named.startsWith(`Got any spare change, mate? That stingy ${name} wouldn't give me anything.\n`), named);
  assert.equal(amount(other, I.COINS), 4);
  assert.deepEqual(beats(25), [`${name} is mean!`], "another player's coin doesn't change whom he shouts about");

  refuser.player.getInventory().adds(I.COINS, 1);
  const choose = h.choose, titles = [];
  t.mock.method(h, "choose", async (f, text) => { titles.push(h.shown(f)?.title); return choose(f, text); });
  const again = await talk(refuser, TRAMP, ["Yes, I can spare a little money."]);
  assert.ok(again.startsWith(`${ASKED}\n`), again);
  assert.deepEqual(titles, ["What would you like to say?"], "the asked-again line leads to his coin menu");
  assert.match(again, /Yes, I can spare a little money\.\nThanks, mate!/);
  assert.equal(amount(refuser, I.COINS), 0);
  assert.deepEqual(beats(50), [], "paid, he forgets them");
  const plain = await talk(other, TRAMP, ["Sorry, you'll have to earn it yourself, just like I did."]);
  assert.ok(plain.startsWith("Got any spare change, mate?\n"), plain);
  assert.match(plain, /Please yourself\./);
  assert.deepEqual(beats(25), [`${other.player.getDisplayName()} is mean!`], "the newest refusal is the one he shouts");
  other.player.setDisplayName(`${other.player.getDisplayName()}x`);
  const renamed = other.player.getDisplayName();
  assert.deepEqual(beats(25), [`${renamed} is mean!`], "he shouts the name the player goes by now");
  const told = await talk(refuser, TRAMP);
  assert.ok(told.startsWith(`Got any spare change, mate? That stingy ${renamed} wouldn't give me anything.\n`), told);
});

test("Gunnhild sells a rake and an iron sickle for 15 coins each, and says so without them", async (t) => {
  const f = someone(t, { [I.COINS]: 40 });
  finish(f, "Throne of Miscellania");
  assert.match(await talk(f, N.GARDENER_GUNNHILD, ["I'd like a rake, please."]), /Thank you! Here you go\./);
  await talk(f, N.GARDENER_GUNNHILD, ["I'd like an iron sickle, please."]);
  assert.deepEqual([I.RAKE, I.IRON_SICKLE, I.COINS].map((id) => amount(f, id)), [1, 1, 10]);
  const seen = await talk(f, N.GARDENER_GUNNHILD, ["I'd like a rake, please."]);
  assert.match(seen, /Oh, I'm sorry, I don't have enough money\./);
  assert.doesNotMatch(seen, /Here you go/);
  assert.deepEqual([amount(f, I.RAKE), amount(f, I.COINS)], [1, 10]);
});

test("Stankers hands over his poison chalice, and nothing to a full inventory", async (t) => {
  const f = someone(t);
  await talk(f, N.STANKERS, ["Hello Mr. Stankers.", "Yes please."]);
  assert.equal(amount(f, I.POISON_CHALICE), 1);
  f.player.getInventory().adds(I.LOBSTER, f.player.getInventory().getFreeSlots());
  assert.match(await talk(f, N.STANKERS, ["Hello Mr. Stankers.", "Yes please."]), /enough inventory space/);
  assert.equal(amount(f, I.POISON_CHALICE), 1);
});

test("Bast's league stew is not offered", async (t) => {
  const f = someone(t, { [I.COINS]: 50 });
  const seen = await talk(f, N.BAST);
  assert.match(seen, /I'll have a pint\./);
  assert.doesNotMatch(seen, /something to eat/);
});

test("Asyff offers his spare priest gown only while Biohazard needs it, once", async (t) => {
  const ask = "Do you have a spare Priest Gown?";
  const quest = h.QuestRuntime.questNamed("Biohazard");
  const f = someone(t);
  assert.ok(!(await talk(f, N.ASYFF)).includes(ask), "not before");
  quest.setStage(f.player, quest.completionValue);
  assert.ok(!(await talk(f, N.ASYFF)).includes(ask), "not after");
});

test("Elise replaces a lost blessing of the highest claimed tier, and only a lost one", async (t) => {
  const { BY_NPC } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
  const diary = BY_NPC.get("Elise");
  const blessing = (tier) => diary.tiers[tier].rewardItems[0];
  const ask = ["Can I have another Rada's blessing?"];
  const f = someone(t);
  await talk(f, N.ELISE, ask);
  assert.equal(f.player.getInventory().getValidItems().length, 0, "none before a tier is claimed");
  for (const tier of ["easy", "medium"]) Progress.claimTier(f.player, diary, tier);
  assert.match(await talk(f, N.ELISE, ask), /Elise gives you another Rada's blessing\./);
  assert.deepEqual([amount(f, blessing("easy")), amount(f, blessing("medium"))], [0, 1]);
  await talk(f, N.ELISE, ask);
  assert.equal(amount(f, blessing("medium")), 1, "not while one is owned");
  f.player.getInventory().deleteNumber(blessing("medium"), 1);
  f.player.getInventory().adds(I.LOBSTER, 28);
  assert.match(await talk(f, N.ELISE, ask), /Not unless you free up some space\./);
  assert.equal(amount(f, blessing("medium")), 0);
});

test("Thurgo eats a pie after the quest, and makes another sword from the ore and bars", async (t) => {
  const pie = "Would you like a redberry pie?", sword = "Can you make me another of Sir Vyvin's swords?";
  const f = someone(t, { [I.REDBERRY_PIE]: 1 });
  finish(f, "The Knight's Sword");
  f.talkedTo = h.spawn(f, N.THURGO, [3222, 3214, 0]);
  await h.talk(f, f.talkedTo);
  await h.choose(f, pie);
  for (let i = 0; i < 3; i++) await h.continueLine(f);
  assert.match(h.shown(f).text, /^You hand over the pie\./);
  assert.equal(amount(f, I.REDBERRY_PIE), 0);
  h.ticks(f, 10);
  assert.match(h.shown(f).text, /Thurgo pats his stomach\.$/);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /THAT was good pie!/);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.ok(h.shown(f).text.includes(sword), "back at his menu");
  f.player.closeInterruptibleInterfaces(); // the next click's talk starts a tick later: no pick from this menu
  assert.ok(!(await talk(f, N.THURGO)).includes(pie), "no pie to offer");
  assert.match(await talk(f, N.THURGO, [sword]), /Okay, I'll go and find that\./);
  assert.equal(amount(f, I.BLURITE_SWORD), 0);
  f.player.getInventory().adds(I.BLURITE_ORE, 1);
  f.player.getInventory().adds(I.IRON_BAR, 3);
  await talk(f, N.THURGO, [sword]);
  assert.deepEqual([I.BLURITE_SWORD, I.BLURITE_ORE, I.IRON_BAR].map((id) => amount(f, id)), [1, 0, 1]);
});

test("the Strange Old Man's book arrives in the talk that begins with it", async (t) => {
  const f = someone(t);
  const books = [];
  for (let i = 0; i < 40 && !books.length; i++) if (/didn't ask for a book/.test(await talk(f, N.STRANGE_OLD_MAN))) books.push(amount(f, I.CRUMBLING_TOME));
  assert.deepEqual(books, [1]);
});
