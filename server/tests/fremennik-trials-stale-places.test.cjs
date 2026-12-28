// Run after `yarn build`: node --test tests/fremennik-trials-stale-places.test.cjs
//
// The talks and message boxes a click on the world opens (Lalli's cauldron, Fossegrimen's altar, the backstage door, the pipe, Peer's
// house and its lock, the maze's ladders) and the townsfolk's talks after the quest: left at every line by every exit, then the line
// continued. Nothing may be handed out, enchanted, unlocked, passed, sold or carried out of Peer's house.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const lab = require("./helpers/fremennik-trials-interrupts.cjs");
const { h, KEY, REGIONS, INTERRUPTIONS, clickObject, useOnObject, startTalk, each, actor, send, widget, clicks, trial, at, amount, carried } = lab;
const { sweep } = require("./helpers/fremennik-trials-stale-talks.cjs");

let N, I;
before(async () => {
  await h.setup(REGIONS, { definitions: true });
  N = h.core.NpcIdentifiers;
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const CAULDRON = [4149, 2772, 3623], BY_CAULDRON = [2771, 3622, 0], ALTAR = [4141, 2626, 3598], BY_ALTAR = [2626, 3599, 0];
const STAGE_DOOR = [4148, 2667, 3683], BY_STAGE_DOOR = [2667, 3683, 0], PIPE = [4162, 2663, 3674], HUT_LADDER = [4187, 2667, 3694];
const ENTRANCE = [4165, 2631, 3667], OUTSIDE = [2631, 3667, 0], INSIDE = [2631, 3666, 0], EXIT = [4166, 2636, 3667];
const UNICORN = [4181, 2632, 3660], BULL = [4182, 2634, 3660], RANGE = [4172, 2629, 3663];
const SOUP = 0b111100, ONION_LEFT = 0b011100, RIDDLE = 1 << 9;
const BARD = { BARD: 1 }, SEER = { SEER: 1, MERCHANT: 2 };
const option = (object, clickType) => (f) => clickObject(f, object, clickType);
const use = (item, object) => (f) => useOnObject(f, I[item], object);

sweep({
  "Lalli's cauldron, a vegetable in": () => ({ at: BY_CAULDRON, trials: BARD, items: [I.ONION], start: use("ONION", CAULDRON) }),
  "Lalli's cauldron, the soup done": () => ({ at: BY_CAULDRON, trials: BARD, flags: ONION_LEFT, items: [I.ONION], start: use("ONION", CAULDRON), lines: 4 }),
  "Fossegrimen's altar given a shark": () => ({ at: BY_ALTAR, trials: BARD, items: [I.LYRE, I.RAW_SHARK], start: use("RAW_SHARK", ALTAR), lines: 1 }),
  "Fossegrimen summoned": () => ({ at: BY_ALTAR, trials: BARD, items: [I.LYRE, I.RAW_SHARK, I.RAW_MANTA_RAY], start: option(ALTAR), says: "Raw shark.", lines: 6 }),
  "Fossegrimen summoned after the quest": () => ({ at: BY_ALTAR, stage: 8, trials: { BARD: 2 }, items: [I.ENCHANTED_LYRE, I.RAW_SHARK], start: option(ALTAR), says: "Raw shark." }),
  "the bouncer at the door": () => ({ at: BY_STAGE_DOOR, trials: BARD, items: [I.ENCHANTED_LYRE], start: option(STAGE_DOOR), lines: 1 }),
  "the bouncer": () => ({ npc: N.LONGHALL_BOUNCER, trials: BARD, items: [I.ENCHANTED_LYRE], lines: 1 }),
  "the pipe": () => ({ at: [2663, 3674, 0], trials: { REVELLER: 1 }, items: [I.LIT_STRANGE_OBJECT], start: use("LIT_STRANGE_OBJECT", PIPE), lines: 1 }),
  "the hut ladder with a weapon": () => ({ at: [2666, 3694, 0], trials: { WARRIOR: 1 }, items: [I.BRONZE_DAGGER], start: option(HUT_LADDER, 2), lines: 1 }),
  "Peer's plaque": () => ({ at: OUTSIDE, trials: SEER, start: option(ENTRANCE), says: "Solve the riddle", lines: 5 }),
  "leaving Peer's house by its entrance": () => ({ at: INSIDE, trials: SEER, flags: RIDDLE, items: [I.EMPTY_JUG], keeps: true, start: option(ENTRANCE), says: "you will fail", lines: 1 }),
  "Peer at his exit": () => ({ at: [2636, 3666, 0], trials: SEER, flags: RIDDLE, items: [I.SEERS_KEY], keeps: true, start: option(EXIT), lines: 1 }),
  "the unicorn's head": () => ({ at: [2632, 3661, 2], trials: SEER, flags: RIDDLE, keeps: true, start: option(UNICORN) }),
  "the unicorn's head again": () => ({ at: [2632, 3661, 2], trials: SEER, flags: RIDDLE, items: [I.OLD_RED_DISK], keeps: true, start: option(UNICORN), lines: 1 }),
  "the bull's head": () => ({ at: [2634, 3661, 2], trials: SEER, flags: RIDDLE, keeps: true, start: option(BULL) }),
  "the herring cooked": () => ({ at: [2630, 3663, 2], trials: SEER, flags: RIDDLE, items: [I.RED_HERRING], keeps: true, start: use("RED_HERRING", RANGE), lines: 1 }),
  "Swensen at the maze's exit": () => ({ at: [2665, 10038, 0], trials: { NAVIGATOR: 1 }, start: option([4160, 2665, 10037]), says: "Thanks!" }),
  "Swensen at the maze's rope": () => ({ at: [2654, 10026, 0], trials: { NAVIGATOR: 1 }, start: option([4161, 2655, 10027]) }),
});

// ---- after the quest ----

const AFTER = ["BRUNDT_THE_CHIEFTAIN", "ELDGRIM", "BJORN", "THORA_THE_BARKEEP", "ASKELADDEN", "SIGLI_THE_HUNTSMAN", "INGA", "SKULGRIMEN", "THORVALD_THE_WARRIOR",
  "SIGMUND_THE_MERCHANT", "JARVALD", "HASKELL", "TORFINN", "AGNAR", "YRSA_2", "PEER_THE_SEER", "SWENSEN_THE_NAVIGATOR", "OLAF_THE_BARD", "MANNI_THE_REVELLER", "FISH_MONGER", "LALLI", "LONGHALL_BOUNCER"];
sweep(Object.fromEntries(AFTER.map((who) => [`after the quest, ${who.toLowerCase().replaceAll("_", " ")}`, () => {
  assert.ok(Number.isInteger(N[who]), who);
  return { npc: N[who], stage: 8, trials: { BARD: 2 }, items: [[I.COINS, 3000]], lines: 1, attributes: { [`${KEY}name`]: "Baldar" },
    ...(who === "LALLI" && { says: "Pay" }) };
}])));

// ---- the combination lock ----

const LOCK = 298, ENTER = 56, WIND = [["seera", 47, 4], ["seerb", 50, 8], ["seerc", 52, 13], ["seerd", 54, 3]];
/** The player's lock open and turned to the answer. */
async function openLock(t) {
  const f = actor(t, { at: OUTSIDE, trials: SEER, riddle: 6 });
  await clickObject(f, ENTRANCE);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  await h.continueLine(f);
  await h.choose(f, "Solve the riddle");
  assert.equal(f.player.getInterfaceId(), LOCK);
  for (const [, arrow, times] of WIND) for (let i = 0; i < times; i++) await send(f, widget(LOCK, arrow));
  return f;
}
const solved = (f) => (Number(f.player.getAttribute(`${KEY}flags`)) & RIDDLE) !== 0;

test("the lock turned to the answer: solved where it stands, and by nobody who was taken away or let it go", async () => {
  await each(async (t) => {
    const f = await openLock(t);
    await send(f, widget(LOCK, ENTER));
    assert.ok(solved(f), "at the door");
  });
  const exits = { ...INTERRUPTIONS, ...Object.fromEntries(["a walk", "Escape"].map((name) => [name, (f) => send(f, clicks(f)[name])])) };
  for (const [name, leave] of Object.entries(exits)) for (const wait of [0, 1, 3, 8]) await each(async (t) => {
    const f = await openLock(t);
    f.messages.length = 0;
    await leave(f);
    h.ticks(f, wait);
    await send(f, widget(LOCK, ENTER));
    h.ticks(f, 10);
    assert.equal(solved(f), false, `${name}, ${wait} ticks`);
    assert.equal(f.player.getInterfaceId() === LOCK, false, `${name}, ${wait} ticks: the lock is still open`);
    assert.ok(!f.messages.some(({ text }) => /riddle/.test(text)), name);
    assert.equal(trial(f, "SEER"), 1);
  });
});

// ---- the altar's menu on another quest's page ----

const EXILES = "the_fremennik_exiles", COMPONENTS = 50;
/** An exile with V's sigil, the strung lyre and a shark, at the altar's menu with `pick` on it, which that quest's own page plays. */
async function altarMenu(t, pick = "Raw shark.", by = /my lyre|single fish/i) {
  const f = actor(t, { stage: 8, trials: { BARD: 2 }, at: BY_ALTAR, items: [I.LYRE, I.RAW_SHARK, I.V_SIGIL] });
  h.quest(EXILES).setStage(f.player, COMPONENTS);
  await clickObject(f, ALTAR);
  h.tick(f);
  for (let i = 0; i < 20 && !h.shown(f)?.text.includes(pick); i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, h.shown(f).text.split("|").find((option) => by.test(option)) ?? h.shown(f).text.split("|")[0]);
    else await h.continueLine(f);
  }
  assert.ok(h.shown(f)?.text.includes(pick), h.shown(f)?.text);
  return f;
}
test("a shark picked from the altar's menu on The Fremennik Exiles' page enchants the lyre there, and nothing from anywhere else", async () => {
  await each(async (t) => {
    const f = await altarMenu(t);
    await h.choose(f, "Raw shark.");
    h.ticks(f, 2);
    assert.deepEqual([amount(f, I.LYRE), amount(f, I.RAW_SHARK)], [0, 0], "at the altar");
  });
  for (const [exit, interrupt] of Object.entries(INTERRUPTIONS)) await each(async (t) => {
    const f = await altarMenu(t), index = h.shown(f).text.split("|").indexOf("Raw shark.") + 1;
    interrupt(f);
    await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index });
    assert.equal(carried(f).filter((item) => [I.LYRE, I.RAW_SHARK].some((id) => item === `${id}x1`)).length, 2, exit);
    h.ticks(f, 12);
    if (exit !== "death") assert.deepEqual([amount(f, I.LYRE), amount(f, I.RAW_SHARK)], [1, 1], exit);
    assert.equal(h.shown(f), null, `${exit}: ${h.shown(f)?.text}`);
  });
});
test("fish offered for a permanent lyre from that page's menu are taken at the altar, and from nowhere else", async () => {
  const menu = (t) => altarMenu(t, "Present offering.", /my lyre|permanent/i);
  await each(async (t) => {
    const f = await menu(t);
    await h.choose(f, "Present offering.");
    assert.deepEqual([amount(f, I.LYRE), amount(f, I.RAW_SHARK)], [1, 0], "at the altar");
  });
  for (const [exit, interrupt] of Object.entries(INTERRUPTIONS)) await each(async (t) => {
    const f = await menu(t), index = h.shown(f).text.split("|").indexOf("Present offering.") + 1;
    interrupt(f);
    await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index });
    assert.ok(carried(f).includes(`${I.RAW_SHARK}x1`), exit);
    assert.equal(f.player.getAttribute("fossegrimen.permanent-offering")?.shark ?? 0, 0, exit);
    h.ticks(f, 12);
    assert.equal(h.shown(f), null, `${exit}: ${h.shown(f)?.text}`);
  });
});
