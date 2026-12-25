// Run after `yarn build`: node --test tests/treasure-trails-watson-native.test.cjs
// Watson's exchange by native Talk-to, Check, item-on-NPC and menu packets with every plugin loaded: the four clues are
// never lost, whatever the player can hold at the moment they hand over the last (Wiki "Watson", Transcript:Watson).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TILE = [1645, 3573, 0];
const TIERS = ["easy", "medium", "hard", "elite"];
const MASTER_BOX = "Scroll box (master)";
const TOO_MANY = "I have a master scroll box for you, but you already have too many of them! Finish them or discard them, I don't care which.";
const NICE_WORK = name => `Nice work ${name}, I've had one of each lower tier clue scroll from you.`;
const HANDS_BOX = "Watson hands you a master scroll box.";
const HANDED = "You hand over the clue scroll to Watson.";
const HANDED_ALL = "You hand over the clue scrolls to Watson.";
const THANKS = "Thank you very much.";
// His options: with no clue carried, all five on one page (rsprox 3931 tick 2934); with one, six on two (ticks 2914 and 2921).
const OPTIONS = ["Who are you?", "Have you heard of Sherlock?", "So what are master clue scrolls anyway?", "What is that noticeboard for?", "Can you tell me about scroll boxes?"];
const PAGE_ONE = [...OPTIONS.slice(0, 3), "More options..."];
const PAGE_TWO = ["I have something for you.", ...OPTIONS.slice(3), "Previous options..."];
const HEAD = (231 << 16) | 2;
let I, C;
before(async () => {
  h.key = "tai_bwo_wannai_trio"; // the harness's actor sets a quest stage
  await h.setup([TILE]);
  I = h.core.ItemIdentifiers;
  C = h.core.CacheDefinitions;
});
after(() => h.teardown());

const CLUE = tier => I[`CLUE_SCROLL_${tier.toUpperCase()}_`];
const slots = f => f.player.getInventory().getItems();
const held = f => slots(f).filter(item => item && item.getId() > 0).map(item => C.getItem(item.getId()).name);
const varbit = (f, name) => f.player.getPacketSender().getVarbit(C.getVarbitId(name));
const flags = f => TIERS.map(tier => varbit(f, `trail_watson_${tier}`)).join("");
const put = (f, ...ids) => ids.forEach(id => f.player.getInventory().add(new h.core.Item(id, 1), false));
const boxes = f => f.player.getInventory().getAmount(I.SCROLL_BOX_MASTER_);

function visitor(t, { given = [], items = [], attributes = {} } = {}) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] + 1, 0], done: ["x_marks_the_spot"],
    attributes: { ...attributes, ...Object.fromEntries(given.map(tier => [`treasure-trails:watson-${tier}`, true])) } });
  f.player.getInventory().resetItems();
  put(f, ...items);
  f.npc = h.spawn(f, C.getNpcId("trail_watson"), TILE);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  f.name = f.player.getUsername();
  // Every chathead sequence and boxed item the client is sent.
  f.heads = [];
  f.boxed = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender), item = sender.sendItemOnInterfaces.bind(sender);
  sender.sendInterfaceAnimation = (uid, id) => { if (uid === HEAD) f.heads.push(id); return animate(uid, id); };
  sender.sendItemOnInterfaces = (uid, id, amount) => { f.boxed.push([uid >>> 16, uid & 0xffff, id]); return item(uid, id, amount); };
  return f;
}

/** Reads the open chat to its end or its next menu. */
async function rest(f) {
  const seen = [];
  for (let line = h.shown(f); line && line.who !== "menu"; line = h.shown(f)) {
    seen.push(line.text);
    assert.ok(seen.length < 20, `stuck on: ${line.text}`);
    await h.continueLine(f);
  }
  return seen;
}
const menu = f => h.shown(f)?.who === "menu" ? h.shown(f).text.split("|") : null;
/** The options his present form offers this player. */
const options = f => f.npc.getCurrentDefinition(f.player).getActions().filter(Boolean);
async function talk(f) { await h.talk(f, f.npc, 1); return rest(f); }
async function check(f) {
  assert.ok(options(f).includes("Check"), "he offers Check");
  await h.talk(f, f.npc, 3);
  return rest(f);
}
/** The player walks off from an open menu. */
const close = f => { f.player.getPacketSender().sendInterfaceRemoval(); h.tick(f); };
async function pick(f, option) { await h.choose(f, option); return rest(f); }
/** Talks to him and opens his hand-over menu. */
async function something(f) {
  await talk(f);
  await h.choose(f, "More options...");
  await h.choose(f, "I have something for you.");
}
async function use(f, tier) {
  // A clue's first use rolls it into its step's own item.
  const slot = slots(f).findIndex(item => item && C.getItem(item.getId())?.name === `Clue scroll (${tier})`);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: f.npc.getIndex(), itemId: slots(f)[slot].getId(), slot, widgetId: 149 << 16 });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  return pick(f, `Hand over ${tier} clue.`);
}

test("the first talk answers \"Who are you?\" and gives him the Check option, which lasts", async t => {
  const f = visitor(t);
  assert.deepEqual(options(f), ["Talk-to"]);
  assert.equal(varbit(f, "trail_watson_spoken"), 0);
  const said = await talk(f);
  assert.equal(said[0], "Who are you?");
  assert.equal(said.at(-1), "I will remember which ones you have given me though. I expect you'll find that useful.");
  assert.deepEqual(menu(f), OPTIONS, "no clue carried, so nothing to hand over");
  close(f);
  assert.equal(varbit(f, "trail_watson_spoken"), 1);
  assert.deepEqual(options(f), ["Talk-to", "Check"]);
  assert.deepEqual(await check(f), ["I still need an easy clue, a medium clue, a hard clue and an elite clue from you before I give you a master clue scroll."]);
  assert.deepEqual(await talk(f), [`Hello there ${f.name}.`]);
  // The flag is read from the save at the next login.
  f.player.getPacketSender().sendVarbit(C.getVarbitId("trail_watson_spoken"), 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.name });
  assert.equal(varbit(f, "trail_watson_spoken"), 1);
});

test("with no room for a master clue he keeps the four clues, says so, and pays out at the next Check", async t => {
  const f = visitor(t, { items: [...TIERS.map(CLUE), I.CLUE_SCROLL_MASTER_, I.SCROLL_BOX_MASTER_] });
  assert.equal(boxes(f), 1);
  for (const tier of TIERS.slice(0, 3)) assert.deepEqual(await use(f, tier), [HANDED, THANKS]);
  assert.deepEqual(await use(f, "elite"), [HANDED, TOO_MANY]);
  assert.ok(menu(f).includes("Who are you?"), "his menu follows, as in the transcript");
  close(f);
  assert.equal(flags(f), "1111");
  assert.equal(boxes(f), 1, "nothing is handed over past the limit");
  assert.deepEqual(await check(f), [TOO_MANY]);
  assert.deepEqual(await talk(f), [TOO_MANY]);
  close(f);
  // Room again: the unfinished master clue is gone.
  f.player.getInventory().delete(I.CLUE_SCROLL_MASTER_, 1);
  assert.deepEqual(await check(f), [NICE_WORK(f.name), HANDS_BOX]);
  assert.equal(boxes(f), 2);
  assert.equal(flags(f), "0000");
  close(f);
  assert.deepEqual(await check(f), ["I still need an easy clue, a medium clue, a hard clue and an elite clue from you before I give you a master clue scroll."]);
  assert.equal(boxes(f), 2, "paid once");
});

test("a player who lost four clues to him before gets the master clue: Check is there at login, and Talk-to pays too", async t => {
  for (const [way, act] of [["Check", check], ["Talk-to", talk]]) {
    const f = visitor(t, { given: TIERS });
    assert.equal(flags(f), "1111");
    assert.deepEqual(options(f), ["Talk-to", "Check"], "no talk needed first");
    assert.deepEqual(await act(f), [NICE_WORK(f.name), HANDS_BOX], way);
    assert.deepEqual(held(f), [MASTER_BOX]);
    assert.equal(flags(f), "0000");
  }
});

test("a full inventory at Check keeps the master clue waiting instead of dropping or losing it", async t => {
  const f = visitor(t, { given: TIERS, items: Array(28).fill(I.BRONZE_DAGGER) });
  assert.deepEqual(await check(f), ["You don't have enough space for it."]);
  assert.equal(flags(f), "1111");
  assert.equal(boxes(f), 0);
  f.player.getInventory().delete(I.BRONZE_DAGGER, 1);
  assert.deepEqual(await check(f), [NICE_WORK(f.name), HANDS_BOX]);
  assert.equal(boxes(f), 1);
});

test("the space can go while he speaks: the master clue is still owed", async t => {
  const f = visitor(t, { given: TIERS, items: Array(27).fill(I.BRONZE_DAGGER) });
  await h.talk(f, f.npc, 3);
  assert.equal(h.shown(f).text, NICE_WORK(f.name));
  put(f, I.BRONZE_DAGGER);
  assert.deepEqual(await rest(f), [NICE_WORK(f.name), "You don't have enough space for it."]);
  assert.equal(flags(f), "1111");
  assert.equal(boxes(f), 0);
});

test("\"I have something for you.\" takes one clue, or all of them at once, and pays out", async t => {
  const f = visitor(t, { given: ["easy"], items: ["easy", "medium", "hard", "elite"].map(CLUE) });
  await talk(f);
  assert.deepEqual(f.heads, [588], "chatneu1 for his greeting");
  assert.deepEqual(menu(f), PAGE_ONE);
  await h.choose(f, "More options...");
  assert.deepEqual(menu(f), PAGE_TWO);
  await h.choose(f, "Previous options...");
  assert.deepEqual(menu(f), PAGE_ONE);
  await h.choose(f, "More options...");
  await h.choose(f, "I have something for you.");
  assert.deepEqual(menu(f), ["Hand over medium clue.", "Hand over hard clue.", "Hand over elite clue.", "Hand over all."], "he has an easy clue already");
  assert.deepEqual(await pick(f, "Hand over medium clue."), [HANDED, THANKS]);
  assert.equal(flags(f), "1100");
  await something(f);
  assert.deepEqual(await pick(f, "Hand over all."), [HANDED_ALL, NICE_WORK(f.name), HANDS_BOX]);
  assert.deepEqual(held(f).sort(), ["Clue scroll (easy)", MASTER_BOX]);
  assert.deepEqual(menu(f), PAGE_ONE, "he still has a clue to offer (3929 tick 162)");
  assert.equal(flags(f), "0000");
  const again = visitor(t, { given: ["easy"], items: [CLUE("easy")] });
  await something(again);
  assert.deepEqual(await rest(again), [`You need to bring me clue scroll you haven't already given me ${again.name}.`]);
  assert.deepEqual(held(again), ["Clue scroll (easy)"]);
});

test("Astral Contact reaches him once he has been spoken to and answers as Check does (rsprox 4045 tick 716)", async t => {
  const f = visitor(t, { given: ["easy", "hard", "elite"] });
  const ask = async () => {
    const request = { player: f.player, name: "Watson", contactId: 16, handled: false };
    h.PM.emitCustomEvent("magic:npc-contact-selected", request);
    assert.equal(request.handled, true);
    return rest(f);
  };
  assert.deepEqual(await ask(), ["I still need a medium clue from you before I give you a master clue scroll."]);
  f.player.setAttribute("treasure-trails:watson-medium", true);
  assert.deepEqual(await ask(), [NICE_WORK(f.name)]);
  assert.equal(boxes(f), 0, "he hands it over in person");
  assert.deepEqual(await check(f), [NICE_WORK(f.name), HANDS_BOX]);
});

test("the last clue shows its box, his thanks, the scroll box and his options again (rsprox 3929 ticks 120-160, 3931 ticks 2924-2934)", async t => {
  const master = C.getObjId("trail_clue_master"), one = visitor(t, { given: ["easy", "hard", "elite"], items: [CLUE("medium")] });
  assert.deepEqual(await use(one, "medium"), [HANDED, NICE_WORK(one.name), HANDS_BOX]);
  assert.deepEqual(one.boxed, [[193, 1, master], [193, 1, I.SCROLL_BOX_MASTER_]]);
  assert.deepEqual(one.heads, [568], "chathap2");
  assert.deepEqual(menu(one), OPTIONS);
  const all = visitor(t, { items: TIERS.map(CLUE) });
  await something(all);
  assert.deepEqual(menu(all), [...TIERS.map(tier => `Hand over ${tier} clue.`), "Hand over all."]);
  all.boxed = [];
  all.heads = [];
  await h.choose(all, "Hand over all.");
  assert.equal(flags(all), "1111", "his with the first box");
  assert.deepEqual(await rest(all), [HANDED_ALL, NICE_WORK(all.name), HANDS_BOX]);
  assert.deepEqual(all.boxed, [[11, 1, master], [11, 3, master], [193, 1, I.SCROLL_BOX_MASTER_]]);
  assert.deepEqual(all.heads, [568], "chathap2");
  assert.equal(flags(all), "0000");
  assert.deepEqual(menu(all), OPTIONS);
});

test("Check and Astral Contact: chatneu2 on two lines, chatneu3 on three (rsprox 3929 ticks 70 and 235, 4045 tick 716)", async t => {
  const f = visitor(t, { given: ["easy", "hard", "elite"] });
  await check(f);
  assert.deepEqual(f.heads.splice(0), [589]);
  const none = visitor(t, { attributes: { "treasure-trails:watson-spoken": true } });
  await check(none);
  assert.deepEqual(none.heads.splice(0), [590]);
  h.PM.emitCustomEvent("magic:npc-contact-selected", { player: none.player, name: "Watson", contactId: 16, handled: false });
  assert.deepEqual(none.heads, [590]);
});

test("every mix of tiers given and carried, with room for a master clue and without", async t => {
  const f = visitor(t, { attributes: { "treasure-trails:watson-spoken": true } });
  const subsets = Array.from({ length: 16 }, (_, bits) => TIERS.filter((_, i) => bits >> i & 1));
  const article = { easy: "an", medium: "a", hard: "a", elite: "an" };
  for (const room of [true, false]) for (const given of subsets) for (const carried of subsets) {
    const label = `room ${room}, given [${given}], carried [${carried}]`;
    f.player.getInventory().resetItems();
    for (const tier of TIERS) f.player.setAttribute(`treasure-trails:watson-${tier}`, given.includes(tier));
    put(f, ...carried.map(CLUE), ...(room ? [] : [I.CLUE_SCROLL_MASTER_, I.SCROLL_BOX_MASTER_]));
    const had = boxes(f), wanted = carried.filter(tier => !given.includes(tier));
    const paid = room ? [NICE_WORK(f.name), HANDS_BOX] : [TOO_MANY];
    const said = await talk(f);
    if (given.length === 4) assert.deepEqual(said, paid, label);
    else {
      assert.deepEqual(said, [`Hello there ${f.name}.`], label);
      if (carried.length) {
        await h.choose(f, "More options...");
        await h.choose(f, "I have something for you.");
        const full = given.length + wanted.length === 4;
        if (!wanted.length) assert.deepEqual(await rest(f), [`You need to bring me clue scroll you haven't already given me ${f.name}.`], label);
        else if (wanted.length === 1) assert.deepEqual(await pick(f, `Hand over ${wanted[0]} clue.`), [HANDED, ...(full ? paid : [THANKS])], label);
        else assert.deepEqual(await pick(f, "Hand over all."), [HANDED_ALL, ...(full ? paid : [])], label);
      } else assert.deepEqual(menu(f), OPTIONS, label);
    }
    if (menu(f)) close(f);
    const now = [...given, ...wanted], done = now.length === 4;
    assert.equal(boxes(f), had + (done && room ? 1 : 0), label);
    assert.deepEqual(TIERS.filter(tier => slots(f).some(item => item?.getId() === CLUE(tier) || C.getItem(item?.getId() ?? -1)?.name === `Clue scroll (${tier})`)),
      TIERS.filter(tier => carried.includes(tier) && !wanted.includes(tier)), label);
    const missing = done && room ? TIERS : TIERS.filter(tier => !now.includes(tier));
    const list = missing.map(tier => `${article[tier]} ${tier} clue`).join(", ").replace(/, ([^,]*)$/, " and $1");
    assert.deepEqual(await check(f), [missing.length ? `I still need ${list} from you before I give you a master clue scroll.` : TOO_MANY], label);
  }
});

test("a save that gave him all four keeps Check after he pays out", async t => {
  const f = visitor(t, { given: TIERS });
  assert.deepEqual(await check(f), [NICE_WORK(f.name), HANDS_BOX]);
  close(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.name });
  assert.equal(flags(f), "0000");
  assert.deepEqual(options(f), ["Talk-to", "Check"]);
});

const PAY = "Pay Watson 500 coins for a S.T.A.S.H blueprint?";
const BOARD = ["What is that noticeboard for?", "It lets you view any of your S.T.A.S.H units that you have built around Gielinor.",
  "Oh that seems really useful! It's a bit of a shame I need to come here everytime to check though.",
  "Well it's just a board with some notes on it. I'm sure you could figure something out.",
  "I suppose you're right, I don't suppose you have a spare one I could buy off you to save me the hassle?",
  "No, but I could write down the instructions to make one. Then all you'd need is a house with a study to build it in, and a bolt of cloth."];
test("he explains the noticeboard and sells the S.T.A.S.H blueprint for 500 coins (rsprox 2804 ticks 5081-5101)", async t => {
  const ask = async (coins, filler, answer) => {
    const f = visitor(t, { attributes: { "treasure-trails:watson-spoken": true }, items: Array(filler).fill(I.BRONZE_DAGGER) });
    if (coins) f.player.getInventory().add(new h.core.Item(I.COINS, coins), false);
    await talk(f);
    f.heads = [];
    assert.deepEqual(await pick(f, "What is that noticeboard for?"), BOARD);
    assert.deepEqual(f.heads, [589, 576, 564], "his chatheads");
    assert.deepEqual([h.shown(f).title, menu(f)], [PAY, ["Yes", "No"]]);
    f.answer = await pick(f, answer);
    assert.equal(h.shown(f), null);
    f.has = [f.player.getInventory().getAmount(I.COINS), f.player.getInventory().getAmount(I.S_T_A_S_H_BLUEPRINT)];
    return f;
  };
  const bought = await ask(1200, 0, "Yes");
  assert.deepEqual([bought.answer, bought.has, bought.heads.at(-1)], [["Here you go."], [700, 1], 588]);
  const poor = await ask(499, 0, "Yes");
  assert.deepEqual([poor.answer, poor.has], [["I'm not giving it away for free, 500 coins is just covering my expenses!"], [499, 0]]);
  const full = await ask(1200, 27, "Yes");
  assert.deepEqual([full.answer, full.has], [["You don't have enough space for it."], [1200, 0]]);
  const no = await ask(1200, 0, "No");
  assert.deepEqual([no.answer, no.has], [["Alright, feel free to carry on using mine."], [1200, 0]]);
});
