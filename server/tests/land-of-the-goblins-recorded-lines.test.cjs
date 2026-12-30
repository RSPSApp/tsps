// Run after `yarn build`: node --test tests/land-of-the-goblins-recorded-lines.test.cjs
// Land of the Goblins' recorded chat lines and boxes, from rsprox 1694 (the whole quest) and 1702 (the potion after it),
// both revision 226. Every plugin is loaded, on the real cache and map, and each click is the client's own packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const POTION_STAGE = 16, TEMPLE_STAGE = 22, KEYS_STAGE = 34;
const SELECTION = 739, CONFIRM = 30, INVENTORY = 3214;
const AUTO_SMASH_SETTING = 380, AUTO_SMASH_VARBIT = 5668;
const BIGHEAD = 11267, AGGIE_OUTSIDE = 4284;
const CRATE = 43085, CRATE_ANIMATION = 9293, CRATE_SOUND = 2581;
const GOBLIN_FORM_BIT = 1 << 6;
let core, I;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[3744, 4320], [2582, 9850], [3084, 3260]]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

/** `mail`: the player is a goblin wearing it, as an enclave of the temple requires. */
function actor(t, { mail, ...options }) {
  const f = h.actor(t, { done: [], ...options, attributes: {
    "land-of-the-goblins:migration": 3, ...(mail && { "quest.land_of_the_goblins.bits": GOBLIN_FORM_BIT }),
  } });
  if (mail) f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(mail, 1));
  h.tick(f);
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
async function drink(f, id) {
  await f.connection.dispatch([{ type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: INVENTORY, option: "Drink" }]);
  h.tick(f);
}
async function confirm(f) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (SELECTION << 16) | CONFIRM, groupId: SELECTION, childId: CONFIRM, buttonNum: 1 }]);
  h.tick(f);
}

test("each drink of the goblin potion sends its two lines as spam", async (t) => {
  const f = actor(t, { stage: POTION_STAGE, at: [2582, 9849, 0], items: [I.GOBLIN_POTION_4_] });
  for (const [dose, next, line] of [
    [I.GOBLIN_POTION_4_, I.GOBLIN_POTION_3_, "You have 3 doses of potion left."],
    [I.GOBLIN_POTION_3_, I.GOBLIN_POTION_2_, "You have 2 doses of potion left."], // 1694 tick 951, 1702 tick 4726
    [I.GOBLIN_POTION_2_, I.GOBLIN_POTION_1_, "You have 1 dose of potion left."], // 1694 tick 1661
    [I.GOBLIN_POTION_1_, I.VIAL, "You have finished your potion."], // 1702 tick 4529
  ]) {
    f.messages.length = 0;
    await drink(f, dose);
    await confirm(f);
    assert.deepEqual(f.messages.map(({ type, text }) => [type, text]), [
      [core.ChatType.SPAM, "You drink some of your goblin transmogrification potion."], [core.ChatType.SPAM, line],
    ]);
    assert.deepEqual([count(f, dose), count(f, next)], [0, 1]);
  }
});

/** A player past the Barcrawl who clicks the "Automatically smash empty vials" setting `clicks` times. */
function smasher(t, items, clicks) {
  const f = actor(t, { stage: POTION_STAGE, at: [2582, 9849, 0], items, done: ["alfred-grimhands-barcrawl"] });
  for (let i = 0; i < clicks; i++) h.PM.emitCustomEvent("settings:setting-clicked", { player: f.player, settingId: AUTO_SMASH_SETTING });
  assert.equal(f.player.getPacketSender().getVarbit(AUTO_SMASH_VARBIT), clicks % 2);
  f.messages.length = 0;
  return f;
}
const spamLines = (...lines) => lines.map((line) => [core.ChatType.SPAM, line]);
const DRINK_LINE = "You drink some of your goblin transmogrification potion.";

test("with automatic vial smashing on, the last dose leaves no vial and says so", async (t) => {
  const f = smasher(t, [I.GOBLIN_POTION_1_], 1);
  await drink(f, I.GOBLIN_POTION_1_);
  await confirm(f);
  // 1702 tick 4529: the three lines in this order, and the potion's slot is empty.
  assert.deepEqual(f.messages.map(({ type, text }) => [type, text]), spamLines(DRINK_LINE, "You have finished your potion.",
    "You quickly smash the empty vial using the trick a Barbarian taught you."));
  assert.deepEqual([count(f, I.GOBLIN_POTION_1_), count(f, I.VIAL), f.player.getInventory().getFreeSlots()], [0, 0, 28]);
});

test("with automatic vial smashing turned off again, the last dose leaves its vial", async (t) => {
  const f = smasher(t, [I.GOBLIN_POTION_1_], 2);
  await drink(f, I.GOBLIN_POTION_1_);
  await confirm(f);
  assert.deepEqual(f.messages.map(({ type, text }) => [type, text]), spamLines(DRINK_LINE, "You have finished your potion."));
  assert.deepEqual([count(f, I.GOBLIN_POTION_1_), count(f, I.VIAL)], [0, 1]);
});

test("with automatic vial smashing on, an earlier dose smashes nothing", async (t) => {
  const f = smasher(t, [I.GOBLIN_POTION_2_], 1);
  await drink(f, I.GOBLIN_POTION_2_);
  await confirm(f);
  assert.deepEqual(f.messages.map(({ type, text }) => [type, text]), spamLines(DRINK_LINE, "You have 1 dose of potion left."));
  assert.deepEqual([count(f, I.GOBLIN_POTION_2_), count(f, I.GOBLIN_POTION_1_), count(f, I.VIAL)], [0, 1, 0]);
});

test("the potion with something worn answers with a box", async (t) => {
  const f = actor(t, { stage: POTION_STAGE, at: [2582, 9849, 0], items: [I.GOBLIN_POTION_3_] });
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.BRONZE_DAGGER, 1));
  await drink(f, I.GOBLIN_POTION_3_);
  const box = h.shown(f);
  assert.equal(box.who, "StatementDialogue");
  assert.equal(box.text, "You must unequip all of your items before transforming into a goblin so that they don't get damaged.");
  assert.notEqual(f.player.getInterfaceId(), SELECTION);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

test("the sphere crate plays its search and shows the sphere, once", async (t) => {
  const f = actor(t, { stage: TEMPLE_STAGE, at: [3757, 4340, 0], mail: I.BLACK_GOBLIN_MAIL });
  await h.clickObject(f, CRATE, [3757, 4342]);
  const { who, text } = h.shown(f);
  assert.deepEqual([who, text], ["ItemStatementDialogue", "You find one of Oldak's moving-over-distance spheres in the crate."]);
  assert.equal(f.player.getDialogueManager().getCurrent().itemId, I.DORGESH_KAAN_SPHERE);
  assert.deepEqual(f.animations.at(-1), { tick: f.tick, id: CRATE_ANIMATION });
  assert.ok(f.calls.some((call) => call.name === "sendSoundEffect" && call.args[0] === CRATE_SOUND && call.tick === f.tick));
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  await h.clickObject(f, CRATE, [3757, 4342]);
  assert.equal(h.shown(f), null);
  assert.equal(count(f, I.DORGESH_KAAN_SPHERE), 1);
});

test("Aggie bleaches the mail and the box shows it white", async (t) => {
  const f = actor(t, { stage: KEYS_STAGE, at: [3084, 3260, 0], items: [I.BLACK_GOBLIN_MAIL, I.WHITEFISH] });
  f.player.getInventory().add(new core.Item(I.COINS, 6), false);
  const aggie = h.spawn(f, AGGIE_OUTSIDE, [3084, 3261, 0]);
  await f.connection.dispatch([{
    type: "inventory_use_on", slot: slotOf(f, I.BLACK_GOBLIN_MAIL), itemId: I.BLACK_GOBLIN_MAIL, target: { kind: "npc", id: aggie.getIndex() },
  }]);
  for (let i = 0; i < 20 && h.shown(f)?.who !== "ItemStatementDialogue"; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  const { who, text } = h.shown(f);
  assert.deepEqual([who, text], ["ItemStatementDialogue", "You hand the goblin mail, whitefish, and payment to Aggie. " +
    "She uses the whitefish to remove the dye from the goblin mail and then hands it back to you."]);
  assert.equal(f.player.getDialogueManager().getCurrent().itemId, I.WHITE_GOBLIN_MAIL);
  assert.deepEqual([I.WHITE_GOBLIN_MAIL, I.BLACK_GOBLIN_MAIL, I.WHITEFISH, I.COINS].map((id) => count(f, id)), [1, 0, 0, 1]);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(h.shown(f), null, "the talk is over");
});

test("passing Bighead's test ends the same talk with the pass line, straight after the victory line (1694 t1219-t1220)", async (t) => {
  const f = actor(t, { stage: 28, at: [3744, 4327, 0] });
  const bighead = [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === BIGHEAD);
  assert.ok(bighead, "Bighead is spawned for the talk");
  const said = await h.converse(f, () => h.talk(f, bighead), [
    "I understand Big High War God.", "True.", "Big High War God commands it.", "False.",
    "Goblins not mighty warriors before he chose us.", "False.", "That one of the commandments.",
    "Lead goblins to victory over whole world.",
  ]);
  const victory = said.findIndex((line) => line.includes("war will end in victory and victory last forever!"));
  assert.ok(victory >= 0, said.join("\n"));
  assert.match(said[victory + 1] ?? "", /You have passed test\. Now I answer your questions\./,
    "the pass line follows the victory line in the same talk, with no new click");
  assert.equal(h.stage(f), 30, "passing the test advances to STAGE_TEST");
  await h.talk(f, bighead);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.notEqual(h.shown(f)?.text, "You have passed test. Now I answer your questions.",
    "the next talk goes straight to the questions");
});

test("the first Bighead talk at stage 28 still offers Where Zanik? (the quiz branch must not consume it)", async (t) => {
  const f = actor(t, { stage: 28, at: [3744, 4327, 0] });
  f.player.setAttribute("quest.land_of_the_goblins.bits", 1 << 16); // BIT_ASK_ABOUT_ZANIK
  const bighead = [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === BIGHEAD);
  assert.ok(bighead, "Bighead is spawned for the talk");
  const said = await h.converse(f, () => h.talk(f, bighead), ["She Dorgeshuun goblin."]);
  assert.ok(said.some((line) => line.includes("Where Zanik?")), said.join("\n"));
  assert.ok(said.some((line) => line.includes("Zanik? Who is Zanik?")), said.join("\n"));
  assert.equal(h.stage(f), 28, "the first talk does not start the quiz");
});

test("closing the dialogue on the pass line keeps the completed test (stage 30)", async (t) => {
  const f = actor(t, { stage: 28, at: [3744, 4327, 0] });
  const bighead = [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === BIGHEAD);
  assert.ok(bighead, "Bighead is spawned for the talk");
  const picks = ["I understand Big High War God.", "True.", "Big High War God commands it.", "False.",
    "Goblins not mighty warriors before he chose us.", "False.", "That one of the commandments.",
    "Lead goblins to victory over whole world."];
  await h.talk(f, bighead);
  for (let idle = 0, i = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.text?.includes("You have passed test. Now I answer your questions.")) {
      await f.connection.dispatch([{ type: "interface_close" }]);
      break;
    }
    if (line.who === "menu") { await h.choose(f, picks.shift()); continue; }
    await h.continueLine(f);
  }
  assert.equal(h.stage(f), 30, "the completion action ran before the pass line, so Escape keeps it");
});

test("High Priest Bighead stands at 3744,4328", async (t) => {
  const f = actor(t, { stage: TEMPLE_STAGE, at: [3744, 4310, 0] });
  const [bighead] = [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.getId() === BIGHEAD);
  assert.deepEqual([bighead.getLocation().getX(), bighead.getLocation().getY()], [3744, 4328]);
});

test("Aggie is asked about black or white dye once the priests' keys are wanted, and tells of the whitefish", async (t) => {
  const picks = ["Can you make dyes for me please?", "Can you make black or white dye?"];
  const ask = async (stage) => {
    const f = actor(t, { stage, at: [3084, 3260, 0] });
    const aggie = h.spawn(f, AGGIE_OUTSIDE, [3085, 3260, 0]);
    const said = await h.converse(f, () => h.talk(f, aggie), picks.slice(0, 1));
    const menu = said.filter((line) => line.startsWith("MENU")).at(-1);
    if (!menu.includes(picks[1])) return { f, menu, said };
    return { f, menu, said: await h.converse(f, async () => {}, picks.slice(1)) };
  };
  const { f, menu, said } = await ask(KEYS_STAGE);
  assert.match(menu, /blue dye\?.*Can you make black or white dye\?/, "live asks it at stage 34");
  assert.ok(said.some((line) => /just bring me a Hemenster Whitefish and five coins/.test(line)), JSON.stringify(said));
  assert.equal(f.player.getPacketSender().getVarbit(13602), 1, "lotg_know_about_fish, with that line");
  assert.ok(!(await ask(TEMPLE_STAGE)).menu.includes(picks[1]), "before the keys she only has her dyes");
});
