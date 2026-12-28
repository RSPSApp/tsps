// Run after `yarn build`: node --test tests/current-affairs-items.test.cjs
// Current Affairs' items: one that is still the player's somewhere is not handed out again, one that does not fit is not handed over
// (nor its stage moved on), and each is checked again at the box that takes or gives it. Ours but for the Wiki's own refusals: no
// public recording shows a full pack or a lost item.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, box, setup, actor, begin, step, items, progress, TALKS, ANSWERED, BOUGHT, CHAINED, CHARTED,
  ARHEIN, HARRY, CATHERINE, COINS, CHARCOAL, TINY_NET, FORM, FORM2, SIGNED, BOWL, MAYOR, DUCK, CABINET, AQUARIUM, DOCKS, OFFICE, SHOP, TANK,
} = require("./helpers/current-affairs.cjs");

const FILLER = 1351, NO_ROOM = "You don't have enough inventory space.";
const HAND_OVER_VARBIT = 18289;
before(setup);
after(() => h.teardown());

const pack = (f, id) => f.player.getInventory().getAmount(id);
function fill(f, free = 0) {
  while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().add(new h.core.Item(FILLER, 1), false);
}
const empty = (f) => f.player.getInventory().deleteNumber(FILLER, 28);
/** The talk to its end; the lines said. */
async function play(f) {
  const from = f.said.length;
  while (await step(f));
  return f.said.slice(from).map(({ text }) => text);
}
/** A talk begun, its pack filled before the first box. */
async function talkTo(t, talk, free) {
  const f = actor(t, talk);
  if (free !== undefined) fill(f, free);
  h.tick(f);
  return again(f, talk);
}
async function again(f, talk) {
  f.picks = [...talk.picks];
  await h.talk(f, h.spawn(f, talk.npc, [talk.at[0] - 1, talk.at[1], talk.at[2]]));
  return f;
}
/** Where an item can be and still be the player's. */
const ELSEWHERE = {
  "the bank": (f, id) => {
    f.player.getInventory().deleteNumber(id, 1);
    f.player.getBank(0).add(new h.core.Item(id, 1), false);
  },
  "the ground": (f, id) => {
    f.player.getInventory().deleteNumber(id, 1);
    h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(id, 1));
  },
};

// Without room: the talk, what it would hand over, how many slots it needs, and what is said instead (null: the game message).
const FULL = {
  "Catherine, the form": [[FORM], 1, null],
  "Harry, the kit": [[BOWL, TINY_NET], 2, "I can sell you the whole kit for 50 coins. Just come back once you've got enough room."],
  "Harry, the kit lost": [[BOWL, TINY_NET], 2, "I think you dropped your net and fishbowl. Don't worry, I picked them up for you. Just make soom room for them and I'll give them back."],
  "Catherine, form 7r4-5h lost": [[FORM2], 1, "*sigh* Yes, I suppose everything is in order. I have a form here that needs signing by the mayor. Please make some room so that I am able to give it to you."],
  "Arhein, the duck": [[DUCK], 1, null],
  "Arhein, the duck lost": [[DUCK], 1, "Yes, I noticed. Luckily for us, he came wandering back to me. Make some room to hold him and I'll give him back."],
  "Arhein, the end without the mayor": [[MAYOR], 1, "I also have a little something else for you, but it appears you don't have space to take it. Please come back when you do."],
  "Arhein, after the quest": [[MAYOR], 1, null],
};
for (const [name, [given, slots, refusal]] of Object.entries(FULL)) {
  test(`${name}: with a full pack nothing is handed over and nothing moves on; with room it is`, async (t) => {
    const talk = TALKS[name], f = await talkTo(t, talk, slots - 1);
    const was = progress(f), had = items(f);
    const said = await play(f);
    assert.deepEqual(items(f), had);
    assert.deepEqual([progress(f).stage, progress(f).points, progress(f).xp], [was.stage, was.points, was.xp]);
    assert.equal(box(f)[0], -1);
    if (refusal) assert.equal(said.at(-1), refusal);
    else assert.ok(f.messages.some(({ text }) => text === NO_ROOM));
    assert.ok(!said.some((text) => /hands you|gives you|You buy/.test(text)), JSON.stringify(said));
    empty(f);
    await again(f, talk);
    await play(f);
    for (const id of given) assert.equal(pack(f, id), 1, `item ${id}`);
  });
}

test("the cabinet's charcoal needs a free slot", async (t) => {
  const f = actor(t, { at: OFFICE, stage: 10, items: [FORM] });
  fill(f);
  h.tick(f);
  await h.clickObject(f, CABINET, [2827, 3453]);
  assert.deepEqual([pack(f, CHARCOAL), h.shown(f), f.messages.at(-1)?.text], [0, null, NO_ROOM]);
  empty(f);
  await h.clickObject(f, CABINET, [2827, 3453]);
  assert.deepEqual([pack(f, CHARCOAL), h.shown(f).text], [1, "You search the cabinet and find some charcoal."]);
});

// Still the player's elsewhere: the talk, the item, and what must not be given again.
const OWNED = {
  "form cr-4p": [{ npc: CATHERINE, at: OFFICE, stage: 10, items: [FORM], picks: ["Yes, I have it here."] }, FORM],
  "the fishbowl": [{ npc: HARRY, at: SHOP, stage: 20, items: [TINY_NET, BOWL], attributes: { ...ANSWERED, ...BOUGHT }, picks: ["I'm here about the mayor."] }, BOWL],
  "the tiny net": [{ npc: HARRY, at: SHOP, stage: 20, items: [TINY_NET, BOWL], attributes: { ...ANSWERED, ...BOUGHT }, picks: ["I'm here about the mayor."] }, TINY_NET],
  "the mayor, to Harry": [{ npc: HARRY, at: SHOP, stage: 20, items: [TINY_NET, MAYOR], attributes: { ...ANSWERED, ...BOUGHT }, picks: ["I'm here about the mayor."] }, MAYOR],
  "form 7r4-5h": [{ npc: CATHERINE, at: OFFICE, stage: 30, items: [MAYOR, FORM2], attributes: CHAINED, picks: [] }, FORM2],
  "the signed form": [{ npc: CATHERINE, at: OFFICE, stage: 30, items: [MAYOR, SIGNED], attributes: CHAINED, picks: [] }, SIGNED],
  "the duck": [{ npc: ARHEIN, at: DOCKS, stage: 40, items: [MAYOR, DUCK], attributes: CHAINED, picks: ["About that duck..."] }, DUCK],
  "the mayor, at the end": [{ npc: ARHEIN, at: DOCKS, stage: 40, items: [MAYOR, DUCK], attributes: CHARTED, picks: ["I've charted the currents!"] }, MAYOR],
};
for (const [name, [talk, id]] of Object.entries(OWNED)) for (const [place, put] of Object.entries(ELSEWHERE)) {
  test(`${name} in ${place} is not handed out again`, async (t) => {
    const f = actor(t, talk);
    put(f, id);
    h.tick(f);
    const before = [FORM, FORM2, SIGNED, BOWL, TINY_NET, MAYOR, DUCK].map((item) => pack(f, item));
    await again(f, talk);
    await play(f);
    assert.deepEqual([FORM, FORM2, SIGNED, BOWL, TINY_NET, MAYOR, DUCK].map((item) => pack(f, item)), before);
  });
}

test("a mayor kept through a real death is not handed out again", async (t) => {
  const talk = { npc: HARRY, at: SHOP, stage: 20, items: [MAYOR, BOWL, TINY_NET], attributes: { ...ANSWERED, ...BOUGHT }, picks: ["I'm here about the mayor."] };
  const f = actor(t, talk);
  // Three pricier items are what a death keeps, so the quest's go to the grave.
  for (const id of [4151, 11802, 13652]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  h.tick(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 15);
  assert.equal(pack(f, MAYOR), 0, "the death took him");
  f.player.moveTo(new h.core.Location(...SHOP));
  h.tick(f);
  await again(f, talk);
  await play(f);
  assert.deepEqual([pack(f, BOWL), pack(f, TINY_NET), pack(f, MAYOR)], [0, 0, 0]);
});

test("a duck out at sea is not lost", async (t) => {
  const talk = TALKS["Arhein, the duck lost"], f = actor(t, talk);
  const DUCK_RESET_VARP = 5038, minutes = Math.ceil(Date.now() / 60000);
  f.player.getPacketSender().sendConfig(DUCK_RESET_VARP, minutes + 5);
  h.tick(f);
  await again(f, talk);
  assert.ok((await play(f)).includes("What do I need to do with him?"));
  assert.equal(pack(f, DUCK), 0);
  f.player.getPacketSender().sendConfig(DUCK_RESET_VARP, minutes - 5);
  await again(f, talk);
  await play(f);
  assert.equal(pack(f, DUCK), 1, "once his time is up he is");
});

test("Harry gives back only what is lost of the kit", async (t) => {
  const talk = { ...TALKS["Harry, the kit lost"], items: [BOWL] }, f = await talkTo(t, talk, 1);
  await play(f);
  assert.deepEqual([pack(f, BOWL), pack(f, TINY_NET)], [1, 1]);
});

test("form 7r4-5h not taken for want of room is handed over later, not as a lost one", async (t) => {
  const talk = TALKS["Catherine, the audit"], f = await talkTo(t, talk, 0);
  assert.match((await play(f)).at(-1), /Please make some room so that I am able to give it to you\.$/);
  const sender = f.player.getPacketSender();
  assert.deepEqual([h.stage(f), pack(f, FORM2), sender.getVarbit(HAND_OVER_VARBIT)], [30, 0, 0]);
  empty(f);
  await again(f, { ...talk, picks: [] });
  const said = [h.shown(f).text, ...await play(f)];
  assert.deepEqual(said, [
    "Welcome to the Catherby Council Office. Your views are important to us. How can I help you today?",
    "Can we finally get on with this by-law change now?",
    "*sigh* Yes, I suppose everything is in order. I just need this form signing by the mayor.",
    "Councillor Catherine hands you a form.",
    "Right... How does the mayor sign forms usually, given his lack of hands?",
    "Simply dip the form into his bowl and he will give it a nibble. We consider that to be his signature.",
    "Fair enough.",
  ]);
  assert.deepEqual([pack(f, FORM2), sender.getVarbit(HAND_OVER_VARBIT)], [1, 1]);
});

test("with form 7r4-5h in a full pack Catherine explains how it is signed", async (t) => {
  const f = await talkTo(t, { npc: CATHERINE, at: OFFICE, stage: 30, items: [MAYOR, FORM2], attributes: CHAINED, picks: [] }, 0);
  const said = await play(f);
  assert.ok(said.some((text) => text.startsWith("I suppose so. You just need to get that form signed by the mayor.")), JSON.stringify(said));
});

// What each box takes or shows, gone when the talk gets there.
const GONE = {
  "Harry, the kit": COINS, "Catherine, the form handed in": FORM, "the form filled in": CHARCOAL, "Arhein, the chain": MAYOR, "Catherine, the signed form": SIGNED,
};
for (const [name, id] of Object.entries(GONE)) {
  test(`${name}: with item ${id} gone midway nothing is given or moved on`, async (t) => {
    const f = await begin(t, TALKS[name]);
    const was = progress(f);
    f.player.getInventory().deleteNumber(id, 1000);
    const had = items(f);
    await play(f);
    assert.deepEqual(items(f), had);
    const now = progress(f);
    assert.deepEqual([now.stage, now.saved, now.chained], [was.stage, was.saved, was.chained]);
    assert.equal(box(f)[0], -1);
  });
}

test("the mayor cannot be caught before Arhein has asked for him", async (t) => {
  const f = actor(t, { at: SHOP, stage: 15, items: [TINY_NET, BOWL], attributes: ANSWERED });
  h.tick(f);
  await h.clickObject(f, AQUARIUM, TANK);
  assert.deepEqual([pack(f, MAYOR), pack(f, BOWL), h.stage(f)], [0, 1, 15]);
});

test("no second mayor is caught while one is in the bank", async (t) => {
  const f = actor(t, { at: SHOP, stage: 20, items: [TINY_NET, BOWL], attributes: { ...ANSWERED, ...BOUGHT } });
  f.player.getBank(0).add(new h.core.Item(MAYOR, 1), false);
  h.tick(f);
  await h.clickObject(f, AQUARIUM, TANK);
  assert.deepEqual([pack(f, MAYOR), pack(f, BOWL)], [0, 1]);
});

const { use, slotOf } = require("./helpers/current-affairs.cjs");

for (const stage of [40, 45]) test(`dismissed duck stays in tools at ${stage}`, async (t) => {
  const talk = { ...TALKS["Arhein, the duck lost"], stage, items: [DUCK] }, f = actor(t, talk);
  await use(f, DUCK, "Dismiss");
  assert.ok(f.player.getSailing().tools.includes(2));
  await again(f, talk);
  if (stage === 45) f.picks = [];
  for (let i = 0; i < 20 && await step(f); i++);
  if (stage === 45) assert.doesNotMatch(h.shown(f).text, /About that duck/);
  assert.equal(pack(f, DUCK), 0);
});

for (const stage of [20, 45]) test(`a mayor in the menagerie counts at ${stage}`, async (t) => {
  const talk = { ...TALKS["Arhein, after the quest"], stage, at: stage === 20 ? SHOP : DOCKS,
    items: [DUCK, TINY_NET, BOWL], attributes: { "construction:menagerie-extras": [MAYOR] } };
  const f = actor(t, talk);
  h.tick(f);
  if (stage === 20) await h.clickObject(f, AQUARIUM, TANK);
  else {
    await again(f, talk);
    await step(f);
    const menu = h.MultiChatboxPrompt.getPending(f.player);
    assert.ok(menu);
    assert.ok(!menu.options.includes(talk.picks[0]));
  }
  assert.equal(pack(f, MAYOR), 0);
});

for (const way of ["Feed", "Use"]) test(`two ${way} packets feed the mayor once`, async (t) => {
  const food = 272, f = actor(t, { at: SHOP, stage: 20, items: [MAYOR, food, food] });
  h.tick(f);
  const click = (slot) => way === "Feed"
    ? { type: "inventory_action", itemId: MAYOR, slot: slotOf(f, MAYOR), widgetId: 3214, option: way }
    : { type: "inventory_use_on", widgetId: 3214, slot, itemId: food,
        target: { kind: "inventory", slot: slotOf(f, MAYOR), itemId: MAYOR } };
  await f.connection.dispatch([click(1), click(2)]);
  f.connection.processTurnPackets();
  assert.equal(pack(f, food), 1);
  assert.equal(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[1] === MAYOR).length, 1);
});

test("a save missing the four original attributes gets their starting values", (t) => {
  const { player } = actor(t, { stage: 0, at: DOCKS });
  require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave.applyAttributeDefaults(player);
  assert.deepEqual(["form-answers", "kit-bought", "mayor-chained", "mayors-asked"].map((key) =>
    player.getAttribute("current-affairs:" + key)), ["", false, false, 0]);
});
