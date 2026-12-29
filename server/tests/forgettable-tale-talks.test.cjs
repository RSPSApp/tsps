// Run after `yarn build`: node --test tests/forgettable-tale-talks.test.cjs
//
// Forgettable Tale...: its talks move the quest on with the lines rsprox.com 3038ef54154c46ea9989051591be23bb (A),
// f0da29f3acf84751a16bf9cf54d3e906 (B) and 327b24a21c014aa1ae5d4efdccc117b8 (C) have it with, and end with their player.
// Real plugins, packets and dialogues.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEY = "quest.forgettable_tale.";
const STAGE = 822, ASKED = { rowdy: 829, gauss: 830, khorvak: 831 }, GIVEN = { rowdy: 826, gauss: 827, khorvak: 828 }, BEER = 838, BOARDING = 825;
const ALL_SEEDS = 15, ROWDY_SEED = 2, GAUSS_SEED = 4, KHORVAK_SEED = 8;
const RED_AXE = "I need to know about the Red Axe...";
const AT = [2913, 10221, 0], BESIDE = [2914, 10221, 0];

let I, N;
before(async () => {
  h.key = "forgettable_tale";
  await h.setup([AT, [2853, 10203]]);
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const free = (f, from) => f.said.slice(from).map((line) => line.text);
function actor(t, stage, { attributes = {}, items = [], stack = [], done = ["giant_dwarf", "fishing_contest"] } = {}) {
  const f = h.actor(t, { at: AT, stage, done, items,
    attributes: Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key.includes(".") ? key : KEY + key, value])) });
  for (const [id, count] of stack) f.player.getInventory().add(new h.core.Item(id, count), false);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.COOKING, 30);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  return f;
}
/** Continues until `line` shows; false when the talk ends or asks first. */
async function until(f, line, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 120; i++) {
    const shown = h.shown(f);
    if (shown?.text.includes(line)) return true;
    if (!shown) { h.tick(f); if (i > 100) break; continue; }
    if (shown.who === "menu") {
      if (!queue.length) return false;
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  return false;
}
const talkTo = async (f, id) => { const npc = h.spawn(f, id, BESIDE); await h.talk(f, npc); return npc; };

test("the drunken dwarf: the stages come with his last line, the beer, and the seed (A t1573-1685, B t10539-10629)", async (t) => {
  const f = actor(t, 1);
  const dwarf = await talkTo(f, N.DRUNKEN_DWARF_2);
  await h.choose(f, RED_AXE);
  assert.ok(await until(f, "Have you ever considered to stop drinking?"));
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [1, 10]);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^I'll shtop, right after/);
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [2, 20]);
  await h.continueLine(f);

  f.player.getInventory().add(new h.core.Item(I.BEER, 1), false);
  await h.talk(f, dwarf);
  await h.choose(f, RED_AXE);
  assert.ok(await until(f, "Yes, here you go."));
  assert.deepEqual([amount(f, I.BEER), varbit(f, BEER)], [1, 0]);
  await h.continueLine(f);
  assert.deepEqual([amount(f, I.BEER), varbit(f, BEER), varbit(f, STAGE), amount(f, I.KELDA_SEED)], [0, 1, 20, 0]);
  assert.ok(await until(f, "You silly human! Silly shilly silly *hic* human."));
  assert.ok(await until(f, "Maybe that's just because I don't drink as much as you."));
  assert.deepEqual([varbit(f, STAGE), amount(f, I.KELDA_SEED)], [20, 0]);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), varbit(f, STAGE), amount(f, I.KELDA_SEED)], [3, 30, 1]);
});

test("a player who leaves between the beer and the seed gets the seed without another beer", async (t) => {
  const f = actor(t, 2, { items: [I.BEER] });
  const dwarf = await talkTo(f, N.DRUNKEN_DWARF_2);
  await h.choose(f, RED_AXE);
  assert.ok(await until(f, "What wash that?"));
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), amount(f, I.KELDA_SEED), amount(f, I.BEER)], [2, 0, 0]);
  f.player.getInventory().add(new h.core.Item(I.BEER, 1), false);
  await h.converse(f, () => h.talk(f, dwarf), [RED_AXE]);
  assert.deepEqual([h.stage(f), amount(f, I.KELDA_SEED), amount(f, I.BEER)], [3, 1, 1]);
});

test("the rowdy dwarf: asked with \"I might... oh yesh\", and names his item as live does (A t1753-1768, B t10678-10693)", async (t) => {
  for (const [item, phrase, answer] of [
    [I.BROKEN_GLASS_2, "some broken glass", "Sure, let me just get that from the bank!"],
    [I.WHITE_APRON, "a white apron", "What?? Where am I going to get that!"],
    [I.AMULET_MOULD, "an amulet mould", "What?? Where am I going to get that!"],
  ]) {
    const f = actor(t, 3, { attributes: { seeds: 1 } });
    t.mock.method(Math, "random", () => 0.5);
    const rowdy = await talkTo(f, N.ROWDY_DWARF);
    t.mock.restoreAll();
    assert.ok(await until(f, "Do you know where I can find any seeds?"));
    assert.equal(varbit(f, ASKED.rowdy), 0);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, "I might... oh yesh, I jusht might have a sheed like that.");
    assert.equal(varbit(f, ASKED.rowdy), 1);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 2);

    f.player.setAttribute(KEY + "item-request", item);
    f.player.setAttribute(KEY + "item-request-at", Date.now());
    f.player.getInventory().add(new h.core.Item(item, 1), false);
    await h.talk(f, rowdy);
    assert.ok(await until(f, "What wash it again?"));
    assert.equal(h.shown(f).text, `Where's my ehm... What wash it again? Oh yesh... ${phrase}.`);
    assert.ok(await until(f, "Shplendid!"));
    assert.deepEqual([amount(f, item), varbit(f, GIVEN.rowdy)], [1, 0]);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, "Now how about those seeds?");
    assert.deepEqual([amount(f, item), varbit(f, GIVEN.rowdy), amount(f, I.KELDA_SEED)], [0, 1, 1]);

    // The first request's answer: the same item asked for anew.
    const g = actor(t, 3, { attributes: { seeds: 1 } });
    const said = await h.converse(g, async () => {
      const other = h.spawn(g, N.ROWDY_DWARF, BESIDE);
      const { player } = g;
      const set = player.setAttribute.bind(player);
      player.setAttribute = (key, value) => set(key, key === KEY + "item-request" ? item : value);
      await h.talk(g, other);
    });
    assert.ok(said.includes(`Rowdy dwarf: Lemme think... oh yesh. Get me... ${phrase}.`), JSON.stringify(said));
    assert.ok(said.includes(`PLAYER: ${answer}`), JSON.stringify(said));
  }
});

test("Khorvak talks of the seeds at once, notes he is asked with his offer, and trades his seed for a stout (A t2272-2342, B t11133)", async (t) => {
  const f = actor(t, 3, { attributes: { seeds: 1 }, items: [I.DWARVEN_STOUT] });
  const khorvak = await talkTo(f, N.KHORVAK_A_DWARVEN_ENGINEER);
  assert.equal(h.shown(f).text, "Hello there. I'm looking for some Kelda hop seeds.");
  assert.ok(await until(f, "It sounds ghastly to me."));
  assert.equal(varbit(f, ASKED.khorvak), 0);
  assert.ok(await until(f, "Oh, I've got a sheed you might like to borrow!"));
  assert.equal(varbit(f, ASKED.khorvak), 1);
  assert.ok(await until(f, "Alright, you talked me into it.", ["What if I offer you a drink?"]));
  assert.deepEqual([amount(f, I.DWARVEN_STOUT), varbit(f, GIVEN.khorvak)], [1, 0]);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Hmm, that shtout was delicious/);
  assert.deepEqual([amount(f, I.DWARVEN_STOUT), varbit(f, GIVEN.khorvak), amount(f, I.KELDA_SEED)], [0, 1, 1]);

  const again = actor(t, 3, { attributes: { seeds: 1, "seeds-asked": KHORVAK_SEED } });
  await talkTo(again, N.KHORVAK_A_DWARVEN_ENGINEER);
  assert.equal(h.shown(again).text, "I'm still looking for some Kelda hop seeds.");
  void khorvak;
});

test("with Between a Rock... asking for his schematics too, Khorvak offers both, and each leads to its quest's talk", async (t) => {
  const SCHEMATICS = "Talk about multicannon schematics.", ASK = /^PLAYER: I'm looking for schematics to modify/;
  for (const asked of [0, KHORVAK_SEED]) {
    const f = actor(t, 3, { attributes: { seeds: 1, "seeds-asked": asked, "quest.between_a_rock.stage": 80 } });
    const khorvak = await talkTo(f, N.KHORVAK_A_DWARVEN_ENGINEER);
    assert.equal(h.shown(f).text, `${SCHEMATICS}|Talk about Kelda hop seeds.`);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 2);
    const said = await h.converse(f, () => h.talk(f, khorvak), [SCHEMATICS, "No, I've had enough of buying drinks for people!"]);
    assert.ok(said.some((line) => ASK.test(line)), JSON.stringify(said));
    assert.equal(amount(f, I.SCHEMATICS_2), 1, "his schematic");
    const after = await h.converse(f, () => h.talk(f, khorvak), [SCHEMATICS]);
    assert.deepEqual(after.filter((line) => !line.startsWith("MENU")), ["PLAYER: Thanks for that schematic.", "Khorvak, a dwarven engineer: Sho have you been shot out of a cannon yet?", "PLAYER: No, fortunately not."]);
    f.player.getInventory().add(new h.core.Item(I.DWARVEN_STOUT, 1), false);
    await h.converse(f, () => h.talk(f, khorvak), ["Talk about Kelda hop seeds.", "What if I offer you a drink?"]);
    assert.equal(varbit(f, GIVEN.khorvak), 1, "and his seed after it");
  }
});

test("Gauss: asked with the player's answer, and his second talk leads to the toast too (A t2553-2572, B t11403-11420)", async (t) => {
  const f = actor(t, 3, { attributes: { seeds: 1 } });
  const gauss = await talkTo(f, N.GAUSS);
  assert.ok(await until(f, "Have a toast to our good health with me"));
  assert.equal(varbit(f, ASKED.gauss), 0);
  await h.continueLine(f);
  assert.equal(varbit(f, ASKED.gauss), 1);
  assert.equal(h.shown(f).text, "I don't have anything suitable to toast with.");
  await h.continueLine(f);
  await h.continueLine(f);
  f.player.getInventory().add(new h.core.Item(I.BEER_GLASS, 1), false);
  const from = f.said.length;
  await h.converse(f, () => h.talk(f, gauss));
  const said = free(f, from);
  assert.equal(said[0], "So did you have any Kelda seeds?");
  assert.ok(said.includes("Drinking is bad for you, but I'll make an exception this time."), JSON.stringify(said));
  assert.equal(said.at(-1), "That was fun! Here, I've got one Kelda seed left. A sociable human like you is more than welcome to it.");
  assert.deepEqual([varbit(f, GIVEN.gauss), amount(f, I.KELDA_SEED), amount(f, I.BEER_GLASS)], [1, 1, 1]);
});

test("Rind gives leave with the player's thanks, not before (A t2640, B t11483)", async (t) => {
  const f = actor(t, 4, { attributes: { seeds: ALL_SEEDS }, stack: [[I.KELDA_SEED, 4]] });
  const rind = await talkTo(f, N.RIND_THE_GARDENER);
  assert.ok(await until(f, "Just take care of the weed in the patch"));
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [4, 30]);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  await h.talk(f, rind);
  assert.ok(await until(f, "Thank you! Your advice is much appreciated!"), "told again until then");
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [5, 40]);
});

test("the stout is 65 and the tale's last line 70; one who leaves in between hears the tale without another stout (C t187-289)", async (t) => {
  const f = actor(t, 9, { items: [I.KELDA_STOUT], attributes: { "had-stout": true } });
  assert.equal(varbit(f, STAGE), 60);
  const dwarf = await talkTo(f, N.DRUNKEN_DWARF_2);
  assert.ok(await until(f, "Here you go then.", [RED_AXE]));
  assert.deepEqual([h.stage(f), varbit(f, STAGE), amount(f, I.KELDA_STOUT)], [9, 65, 0]);
  assert.ok(await until(f, "Ooooh, THAT'sh the good shtuff!"));
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await h.talk(f, dwarf);
  assert.match(h.shown(f).text, /^The Red Axe\? You want to know about them/);
  assert.ok(await until(f, "South of the cart station"));
  assert.equal(varbit(f, STAGE), 65);
  assert.ok(await until(f, "If you shay sho..."));
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [10, 70]);
  const barmaid = actor(t, 9, { attributes: { "had-stout": true, "tale-begun": true } });
  await h.converse(barmaid, () => talkTo(barmaid, N.BARMAID), ["I'd like a Kelda stout please."]);
  assert.equal(amount(barmaid, I.KELDA_STOUT), 0, "nothing lost for the barmaid to replace");
});

test("the cart conductor's word counts as his talk closes, he says it differently a second time, and has his own talk for the rest (C t327-357)", async (t) => {
  const f = actor(t, 10);
  const conductor = await talkTo(f, N.CART_CONDUCTOR_8);
  assert.ok(await until(f, "Perhaps you have an influential friend?", ["Ask about closed off tunnel."]));
  assert.equal(varbit(f, STAGE), 70);
  await h.continueLine(f);
  assert.equal(varbit(f, STAGE), 80);
  const said = await h.converse(f, () => h.talk(f, conductor), ["Ask about closed off tunnel."]);
  assert.ok(said.includes("PLAYER: I really need to go through that tunnel."), JSON.stringify(said));
  await h.talk(f, conductor);
  await h.choose(f, "Ask any other question.");
  h.ticks(f, 1);
  assert.ok(h.shown(f), "his own talk");
  assert.ok(!h.shown(f).text.includes("Ask about closed off tunnel."), h.shown(f).text);
});

test("the company director greets by name, under his own name, and the boarding goes with the player's thanks (C t429-465, A t6167-6201)", async (t) => {
  for (const [roll, greeting] of [[0, "Hello again, NAME, come in!"], [0.3, "Come in, come in my friend!"], [0.6, "The Blue Opal is pleased to see you again!"],
    [0.9, "Welcome back, NAME, it's great to see you again!"]]) {
    const g = actor(t, 10, { attributes: { "quest.giant_dwarf.company": 3 } });
    t.mock.method(Math, "random", () => roll);
    await talkTo(g, N.BLUE_OPAL_DIRECTOR_2);
    t.mock.restoreAll();
    assert.deepEqual([h.shown(g).who, h.shown(g).text], ["Blue Opal Director", greeting.replace("NAME", g.player.getDisplayName())]);
  }
  const f = actor(t, 10, { attributes: { conductor: true, "quest.giant_dwarf.company": 3 } });
  await talkTo(f, N.BLUE_OPAL_DIRECTOR_2);
  const honour = actor(t, 10, { attributes: { "quest.giant_dwarf.company": 3 } });
  const usual = await h.converse(honour, () => talkTo(honour, N.BLUE_OPAL_DIRECTOR_2), ["It's an honour to meet you!", "Thank you for your time."]);
  assert.ok(usual.includes("PLAYER: It's an honour to meet you!"), JSON.stringify(usual));
  assert.ok(usual.filter((line) => line.startsWith("Blue Opal Director: ")).length >= 2, JSON.stringify(usual));
  assert.ok(await until(f, "Forthwith,", ["Can you help me with a boarded up tunnel?"]));
  assert.deepEqual([h.stage(f), varbit(f, STAGE), varbit(f, BOARDING)], [10, 80, 0]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Thanks! I'll investigate the tunnel immediately!");
  assert.deepEqual([h.stage(f), varbit(f, STAGE), varbit(f, BOARDING)], [12, 100, 1]);
});

test("what was asked and given is sent again at the login", (t) => {
  const f = actor(t, 3, { attributes: { seeds: 1 | GAUSS_SEED, "seeds-asked": KHORVAK_SEED, "item-request": I_CABBAGE() } });
  assert.deepEqual([ASKED, GIVEN].map((of) => [varbit(f, of.rowdy), varbit(f, of.gauss), varbit(f, of.khorvak)]), [[1, 1, 1], [0, 1, 0]]);
  void ROWDY_SEED;
});
const I_CABBAGE = () => I.CABBAGE;

test("a seed, the hops or the stout in the bank is not lost", async (t) => {
  const cases = [
    [4, N.DRUNKEN_DWARF_2, { attributes: { seeds: ALL_SEEDS }, stack: [[() => I.KELDA_SEED, 3]] }, () => I.KELDA_SEED, [RED_AXE], /problems with the seeds/],
    [7, N.RIND_THE_GARDENER, {}, () => I.KELDA_HOPS, [], /seem to have mislaid them/],
    [9, N.BARMAID, { attributes: { "had-stout": true } }, () => I.KELDA_STOUT, ["I'd like a Kelda stout please."], /just enough for a glass/],
  ];
  for (const [stage, npc, setup, item, picks, asks] of cases) for (const banked of [true, false]) {
    const f = actor(t, stage, { ...setup, stack: (setup.stack ?? []).map(([id, n]) => [id(), n]) });
    if (banked) f.player.getBank(0).add(new h.core.Item(item(), 1), false);
    const before = amount(f, item());
    const said = await h.converse(f, () => talkTo(f, npc), picks);
    assert.equal(said.some((line) => asks.test(line)), !banked, JSON.stringify(said));
    assert.equal(amount(f, item()) - before, banked ? 0 : 1);
  }
});

test("Veldaban hears of the kebabs, and the quest moves on with the player's last words (C t1841-1872)", async (t) => {
  const f = actor(t, 16);
  await talkTo(f, N.COMMANDER_VELDABAN_2);
  assert.ok(await until(f, "Mmm, yes, I'll be perfectly alright..."));
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [16, 120]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Watch out kebabs, I come for you!");
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [17, 130]);
});

const DELIVER = "Alright, I'll deliver that letter for you.", STAY = "I'd rather just sit here and stare at this patch, thanks.";
const OFFER = /deliver this letter to a friend in Falador/, ASKS = /Have you been able to deliver that letter yet/;
/** At the patch with Rind's leave, the seeds raked in and planted by packets, and Rind beside it. */
async function planted(t) {
  const f = actor(t, 5, { attributes: { seeds: ALL_SEEDS }, items: [I.RAKE, I.SEED_DIBBER], stack: [[I.KELDA_SEED, 4]] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.FARMING, 30).setCurrentLevel(h.core.Skill.FARMING, 30, false);
  f.player.moveTo(new h.core.Location(2852, 10203, 0));
  h.ticks(f, 2);
  for (let i = 0; i < 3; i++) await h.dispatch(f, { type: "object_option", id: 8877, x: 2853, y: 10203, clickType: 1 });
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.KELDA_SEED);
  await h.dispatch(f, { type: "item_on_object", itemId: I.KELDA_SEED, slot, widgetId: 149 << 16, objectId: 8877, x: 2853, y: 10203 });
  h.ticks(f, 3);
  assert.equal(h.stage(f), 6);
  f.rind = h.spawn(f, N.RIND_THE_GARDENER, [2851, 10203, 0]);
  return f;
}
const rind = (f, ...picks) => h.converse(f, () => h.talk(f, f.rind), picks);
const says = (said, words) => said.some((line) => words.test(line));

test("Rind offers his letter first, again after a no, and gives it with the yes (the Wiki's words; not recorded)", async (t) => {
  const f = await planted(t);
  assert.ok(says(await rind(f, STAY), OFFER));
  const again = await rind(f, STAY);
  assert.ok(says(again, OFFER) && !says(again, ASKS), JSON.stringify(again));
  // The yes, broken off before he hands it over: he offers it again.
  await h.talk(f, f.rind);
  assert.ok(await until(f, "Happy to hear that!", [DELIVER]));
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 2);
  assert.equal(amount(f, I.LETTER_3), 0);
  assert.ok(says(await rind(f, DELIVER), OFFER));
  assert.equal(amount(f, I.LETTER_3), 1);
  assert.ok(says(await rind(f, "No, I haven't been to Falador yet, but I will soon."), ASKS));
  assert.equal(amount(f, I.LETTER_3), 1);
});

test("Rind's letter: a lost one is copied and a banked one is not, it is delivered once, and pays once", async (t) => {
  const f = await planted(t), LOST = "No, sorry, I've lost your letter.";
  await rind(f, DELIVER);
  f.player.getInventory().deleteNumber(I.LETTER_3, 1);
  f.player.getBank(0).add(new h.core.Item(I.LETTER_3, 1), false);
  await h.talk(f, f.rind);
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu");
  assert.ok(!h.shown(f).text.includes(LOST), h.shown(f).text);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  f.player.getBank(0).deleteNumber(I.LETTER_3, 1);
  assert.ok(says(await rind(f, LOST), /I've got a copy/));
  assert.equal(amount(f, I.LETTER_3), 1);
  const elstan = h.spawn(f, N.ELSTAN, [2852, 10202, 0]);
  assert.ok(says(await h.converse(f, () => h.talk(f, elstan)), /Most enlightening/));
  assert.equal(amount(f, I.LETTER_3), 0);
  assert.ok(says(await rind(f), /have these two seeds as a reward/));
  assert.equal(amount(f, I.MARRENTILL_SEED), 2);
  for (let i = 0; i < 2; i++) {
    const said = await rind(f);
    assert.ok(says(said, /growing your seeds into hops/) && !says(said, OFFER), JSON.stringify(said));
  }
  assert.deepEqual([amount(f, I.MARRENTILL_SEED), amount(f, I.LETTER_3)], [2, 0]);

  const g = await planted(t);
  await rind(g, DELIVER);
  assert.ok(says(await rind(g, "No, I've decided not to deliver it after all."), /sad to hear that/));
  assert.equal(amount(g, I.LETTER_3), 0);
  assert.ok(!says(await rind(g), OFFER), "not offered after that (Wiki)");
});

test("the quest starts at level 1 Cooking and Farming, and the seeds ask for level 17 as they are planted, a boost counting (Wiki)", async (t) => {
  const { FARMING, COOKING } = h.core.Skill;
  const level = (f, skill, base, now = base) => f.player.getSkillManager().setMaxLevels(skill, base).setCurrentLevel(skill, now, false);
  const f = actor(t, 0);
  level(f, COOKING, 1);
  level(f, FARMING, 1);
  await h.converse(f, () => talkTo(f, N.COMMANDER_VELDABAN_2), ["Very interested!", "No.", "Yes."]);
  assert.equal(h.stage(f), 1);
  for (const [base, now, grows] of [[16, 16, false], [16, 17, true], [17, 17, true], [17, 16, false]]) {
    const g = actor(t, 5, { attributes: { seeds: ALL_SEEDS, farming: 3 }, items: [I.SEED_DIBBER], stack: [[I.KELDA_SEED, 4]] });
    level(g, FARMING, base, now);
    g.player.moveTo(new h.core.Location(2852, 10203, 0));
    h.ticks(g, 2);
    const slot = g.player.getInventory().getItems().findIndex((item) => item?.getId() === I.KELDA_SEED);
    await h.dispatch(g, { type: "item_on_object", itemId: I.KELDA_SEED, slot, widgetId: 149 << 16, objectId: 8877, x: 2853, y: 10203 });
    h.ticks(g, 3);
    assert.deepEqual([h.stage(g), amount(g, I.KELDA_SEED)], grows ? [6, 0] : [5, 4], `${now} of ${base}`);
    assert.equal(g.messages.some(({ text }) => text === "You need level 17 Farming to plant that."), !grows);
  }
});

test("the horsey request survives walking away from menu 219, both replies and a return with the item (D, F)", async (t) => {
  const item = I.BROWN_TOY_HORSEY, f = actor(t, 3, { attributes: { seeds: 1, "item-request": item, "item-request-at": Date.now() - 18_599_400 } });
  const npc = h.spawn(f, N.ROWDY_DWARF, BESIDE);
  const choices = ["I'm still looking for that.", "I really don't know where to look."];
  for (const choice of [null, ...choices]) {
    await h.talk(f, npc);
    await h.continueLine(f);
    assert.match(h.shown(f).text, /a brown toy horsey[.]$/);
    await h.continueLine(f);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 219);
    assert.equal(h.shown(f).text, choices.join("|"));
    if (!choice) {
      await h.dispatch(f, { type: "move", worldX: 2912, worldY: 10221, modifierFlags: 0, run: false });
      h.ticks(f, 3);
      assert.equal(f.player.getLocation().getX(), 2912);
    } else {
      await h.choose(f, choice);
      assert.equal(h.shown(f).text, choice);
      await h.continueLine(f);
      if (choice === choices[0]) {
        assert.equal(h.shown(f).text, "Look a little harder!");
        await h.continueLine(f);
      }
    }
    assert.ok(!h.shown(f));
    assert.deepEqual([f.player.getAttribute(KEY + "item-request"), varbit(f, GIVEN.rowdy)], [item, 0]);
  }
  f.player.getInventory().add(new h.core.Item(item, 1), false);
  await h.talk(f, npc);
  assert.ok(await until(f, "Shplendid!"));
  await h.continueLine(f);
  assert.deepEqual([amount(f, item), amount(f, I.KELDA_SEED), varbit(f, GIVEN.rowdy)], [0, 1, 1]);
});

const letterState = (f) => f.player.getAttribute(KEY + "letter");
async function bankLetter(f, deposit) {
  const bank = f.player.getBank(0), itemId = I.LETTER_3;
  bank.open();
  const [groupId, childId] = deposit ? [15, 3] : [12, 12];
  const slot = (deposit ? f.player.getInventory() : bank).getSlotForItemId(itemId);
  await h.dispatch(f, { type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot, itemId, buttonNum: 1, opId: 1 });
  assert.deepEqual([amount(f, itemId), bank.getAmount(itemId)], deposit ? [0, 1] : [1, 0]);
  await h.dispatch(f, { type: "interface_close" });
}

test("a banked letter withdrawn after refusal and a spare after payment cannot restart delivery, even after login", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  for (const paid of [false, true]) {
    const f = await planted(t);
    await rind(f, DELIVER);
    if (paid) {
      await h.converse(f, () => h.talk(f, h.spawn(f, N.ELSTAN, [2852, 10202, 0])));
      await rind(f);
      assert.equal(amount(f, I.MARRENTILL_SEED), 2);
      f.player.getInventory().add(new h.core.Item(I.LETTER_3, 1), false); // spare fixture
    } else {
      await bankLetter(f, true);
      await rind(f, "No, I've decided not to deliver it after all.");
      assert.equal(letterState(f), 2);
      await bankLetter(f, false);
    }
    const saved = PlayerSave.fromPlayer(f.player), g = actor(t, 0);
    saved.applyToPlayer(g.player);
    h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
    h.PM.emitCustomEvent("player:bootstrap-complete", { player: g.player });
    for (const who of [f, g]) {
      who.player.moveTo(new h.core.Location(2852, 10203, 0));
      h.ticks(who, 2);
      who.rind ??= h.spawn(who, N.RIND_THE_GARDENER, [2851, 10203, 0]);
      const elstan = h.spawn(who, N.ELSTAN, [2852, 10202, 0]);
      const said = await rind(who);
      assert.ok(says(said, /growing your seeds into hops/) && !says(said, ASKS), JSON.stringify(said));
      assert.ok(!says(await h.converse(who, () => h.talk(who, elstan)), /Are you Elstan|Most enlightening/));
      await h.dispatch(who, { type: "interface_close" });
      await rind(who);
      assert.deepEqual([letterState(who), amount(who, I.LETTER_3), amount(who, I.MARRENTILL_SEED)], [paid ? 3 : 2, 1, paid ? 2 : 0]);
    }
  }
});

test("Elstan needs acceptance before harvest, both on Talk-to and on the handover line", async (t) => {
  const f = await planted(t);
  await rind(f, DELIVER);
  h.PM.emitCustomEvent("agent:advance-time", { player: f.player, ms: 25 * 60_000, handledBy: [] });
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: 8877, x: 2853, y: 10203, clickType: 1 });
  h.ticks(f, 6);
  assert.equal(h.stage(f), 7);
  const missing = actor(t, 6, { items: [I.LETTER_3] });
  for (const who of [missing, f]) {
    who.player.moveTo(new h.core.Location(...AT));
    h.ticks(who, 2);
    assert.ok(!says(await h.converse(who, () => talkTo(who, N.ELSTAN)), /Are you Elstan|Most enlightening/));
    assert.equal(amount(who, I.LETTER_3), 1);
  }
  for (const [stage, letter] of [[7, 0], [6, 2], [6, 3]]) {
    const g = actor(t, 6, { attributes: { letter: 0 }, items: [I.LETTER_3] });
    await talkTo(g, N.ELSTAN);
    assert.ok(await until(g, "Of course."));
    h.quest().setStage(g.player, stage);
    g.player.setAttribute(KEY + "letter", letter);
    await h.continueLine(g);
    assert.deepEqual([letterState(g), amount(g, I.LETTER_3)], [letter, 1]);
  }
});
