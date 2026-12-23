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
  assert.deepEqual(menu(f), ["Who are you?", "Have you heard of Sherlock?", "So what are master clue scrolls anyway?",
    "Can you tell me about scroll boxes?"], "no clue carried, so nothing to hand over");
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
  for (const tier of TIERS.slice(0, 3)) assert.deepEqual(await use(f, tier), ["You hand over the clue scroll to Watson."]);
  assert.deepEqual(await use(f, "elite"), ["You hand over the clue scroll to Watson.", TOO_MANY]);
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
  await h.choose(f, "I have something for you.");
  assert.deepEqual(menu(f), ["Hand over medium clue.", "Hand over hard clue.", "Hand over elite clue.", "Hand over all."], "he has an easy clue already");
  assert.deepEqual(await pick(f, "Hand over medium clue."), ["You hand over the clue scroll to Watson."]);
  assert.equal(flags(f), "1100");
  await talk(f);
  await h.choose(f, "I have something for you.");
  assert.deepEqual(await pick(f, "Hand over all."), ["You hand over the clue scrolls to Watson.", NICE_WORK(f.name), HANDS_BOX]);
  assert.deepEqual(held(f).sort(), ["Clue scroll (easy)", MASTER_BOX]);
  assert.equal(flags(f), "0000");
  const again = visitor(t, { given: ["easy"], items: [CLUE("easy")] });
  await talk(again);
  await h.choose(again, "I have something for you.");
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
