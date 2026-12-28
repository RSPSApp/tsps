// Run after `yarn build`: node --test tests/dig-site-recorded-scenes.test.cjs
// The Dig Site's scenes as its public recordings (docs/quests/the-dig-site/README.md) show them: what changes hands on
// which Continue, the messages, animations and sounds. Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_dig_site";

const EXAMINER = 3636, CURATOR = 5214;
const EXAM_CENTRE = [3362, 3341, 0], MUSEUM = [3258, 3447, 0];
const UNSTAMPED = 682, SEALED = 683;
const STAMPED = "quest.the_dig_site.letter_stamped";
const GREEN = 3632, ORANGE = 3633, PURPLE = 3634;
const TEDDY = 673, SKULL = 671, CUP = 672, UNCUT_OPAL = 1625, OPAL = 1609;
const STUDENT = (item) => `quest.the_dig_site.student.${item}`;
const TERRY = 3639, DOUG = 3629, TALISMAN = 681, ROPE = 954;
const MUSEUM_TALISMAN = 3644, MUSEUM_TABLET = 3643;
const TABLET = 699, KEY = 709, GOLD_BAR = 2357;
const TROWEL = 676, VIAL = 229, LIQUID = 702, NITROGLYCERIN = 703, POWDER = 700, NITRATE = 701;
const BARREL = 2547, BARREL_OPEN = "dig-site:barrel-open", BARREL_TILE = [3364, 3378], TENT = [3364, 3379, 0];
const FOUL = 705, FOULER = 706, COMPOUND = 707, GROUND_CHARCOAL = 704, ROOT = 708, TINDERBOX = 590;
const BRICKS = 2362, PLINTH_BARE = 2548;
const EXAMINER_LETTER = 2551, CURATOR_LETTER = 2552;

before(() => h.setup([[3362, 3341], [3258, 3447], [3357, 3372], [3376, 3380], [3352, 3417], [3370, 3428], [3369, 9827],
  [3352, 9817], [3354, 3332], [3374, 3438], [3378, 9825], [3373, 9747]], { definitions: true }));
after(() => h.teardown());

h.tick = h.worldTick;

const actor = (t, options = {}) => {
  const f = h.actor(t, { done: [], at: EXAM_CENTRE, ...options });
  const { Skill } = h.core, skills = f.player.getSkillManager();
  for (const [skill, level] of Object.entries({ THIEVING: 25, HERBLORE: 10, AGILITY: 10, ...options.levels })) {
    skills.setMaxLevels(Skill[skill], level);
    skills.setCurrentLevel(Skill[skill], level, false);
  }
  h.tick(f);
  f.messages.length = f.animations.length = f.calls.length = 0;
  return f;
};
const PLAYER_HEAD = (217 << 16) | 2;
/** Every head animation and sound the client is sent from here on. */
function watch(f) {
  const sender = f.player.getPacketSender(), seen = { heads: {}, sounds: [] };
  const animate = sender.sendInterfaceAnimation.bind(sender), sound = sender.sendSound.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { seen.heads[uid] = animation; return animate(uid, animation); };
  sender.sendSound = (id, ...rest) => { seen.sounds.push({ tick: f.tick, id }); return sound(id, ...rest); };
  return seen;
}
/** The object of the item box on screen, as [item, zoom]. */
const boxItem = (f) => f.calls.findLast(({ name }) => name === "sendItemOnInterfaces")?.args.slice(1, 3);
const count = (f, id) => f.player.getInventory().getAmount(id);
const bit = (f, id) => f.player.getPacketSender().getVarbit(id);
/** The chat's game messages, without the lines and boxes the chat repeats. */
const said = (f) => f.messages.filter(({ type }) => type === undefined).map(({ text }) => String(text));

/** Continues, taking `picks` from the menus, until a line starting with `text` is on screen. */
async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    assert.ok(line, `the chat closed before "${text}"`);
    if (line.text.startsWith(text)) return line;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  assert.fail(`never reached "${text}"`);
}
const beside = (f, id, [x, y, z]) => h.spawn(f, id, [x + 1, y, z]);

test("the quest starts, and the letter is written, on the Continue of \"Of course.\" (f363cd11 t605)", async (t) => {
  const f = actor(t);
  await h.talk(f, beside(f, EXAMINER, EXAM_CENTRE));
  await until(f, "Of course.", ["Can I take an exam?", "Yes."]);
  assert.equal(h.stage(f), 0, "not on Yes.");
  assert.equal(count(f, UNSTAMPED), 0);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Very well\. You can if you get this letter stamped/);
  assert.equal(h.stage(f), 1);
  assert.equal(count(f, UNSTAMPED), 1);
  assert.equal(bit(f, EXAMINER_LETTER), 1, "itexaminerletter from the start: varp 135 goes 0 to 256");
  assert.equal(said(f).filter((line) => line.includes("You've started a new quest")).length, 1);
});

test("closing the chat on \"Of course.\" starts nothing", async (t) => {
  const f = actor(t);
  await h.talk(f, beside(f, EXAMINER, EXAM_CENTRE));
  await until(f, "Of course.", ["Can I take an exam?", "Yes."]);
  f.player.closeInterruptibleInterfaces();
  h.ticks(f, 3);
  assert.equal(h.stage(f), 0);
  assert.equal(count(f, UNSTAMPED), 0);
});

test("low skills are warned of before the question and do not stop the start", async (t) => {
  const f = actor(t, { levels: { THIEVING: 1 } });
  await h.talk(f, beside(f, EXAMINER, EXAM_CENTRE));
  await until(f, "Before starting this quest, be aware that one or more of your skill levels", ["Can I take an exam?"]);
  await until(f, "Very well.", ["Yes."]);
  assert.equal(h.stage(f), 1);
  const able = actor(t);
  await h.talk(able, beside(able, EXAMINER, EXAM_CENTRE));
  await until(able, "Yes.|No.", ["Can I take an exam?"]);
  assert.ok(![...able.said, ...able.messages].some(({ text }) => /be aware/.test(text)), "no warning with the levels");
});

test("the curator stamps the letter as \"There you go\" shows (f363cd11 t716)", async (t) => {
  const f = actor(t, { stage: 1, items: [UNSTAMPED], at: MUSEUM });
  await h.talk(f, beside(f, CURATOR, MUSEUM));
  for (; !h.shown(f).text.startsWith("There you go, good luck student");) {
    assert.deepEqual([count(f, UNSTAMPED), count(f, SEALED), bit(f, CURATOR_LETTER)], [1, 0, 0], h.shown(f).text);
    await h.continueLine(f);
  }
  assert.deepEqual([count(f, UNSTAMPED), count(f, SEALED), bit(f, CURATOR_LETTER)], [0, 1, 1]);
});

test("the examiner takes the letter as the first exam begins (f363cd11 t909)", async (t) => {
  const f = actor(t, { stage: 1, items: [SEALED], attributes: { [STAMPED]: true } });
  await h.talk(f, beside(f, EXAMINER, EXAM_CENTRE));
  await until(f, "Good good, we will begin the exam...");
  assert.deepEqual([h.stage(f), count(f, SEALED)], [1, 1]);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Okay, we will start with the first exam/);
  assert.deepEqual([h.stage(f), count(f, SEALED)], [2, 0]);
});

for (const [name, npc, item, attribute, line, learnt] of [
  ["teddy (t1366)", PURPLE, TEDDY, "teddy", "Hey! My lucky mascot!", "Gloves and boots to be worn"],
  ["cup (t1450)", ORANGE, CUP, "special-cup", "Look what I found!", "All that have passed"],
  ["skull (t1536)", GREEN, SKULL, "animal-skull", "Oh wow! You've found it!", "The study of the earth"],
]) test(`a student takes the ${name} as "${line}" shows, and not when the chat is closed before`, async (t) => {
  const f = actor(t, { stage: 2, items: [item], attributes: { [STUDENT(attribute)]: 1 } });
  const student = beside(f, npc, EXAM_CENTRE);
  await h.talk(f, student);
  assert.equal(count(f, item), 1, h.shown(f).text);
  f.player.closeInterruptibleInterfaces();
  h.ticks(f, 3);
  assert.deepEqual([count(f, item), f.player.getAttribute(STUDENT(attribute))], [1, 1], "still owed");
  await h.talk(f, student);
  for (; !h.shown(f).text.startsWith(line);) {
    assert.equal(count(f, item), 1, h.shown(f).text);
    await h.continueLine(f);
  }
  assert.deepEqual([count(f, item), f.player.getAttribute(STUDENT(attribute))], [0, 2]);
  f.player.closeInterruptibleInterfaces();
  await h.talk(f, beside(f, EXAMINER, EXAM_CENTRE));
  for (let i = 0; i < 24 && !h.shown(f).text.includes(learnt); i++) {
    const line2 = h.shown(f);
    if (line2.who === "menu") await h.choose(f, line2.text.split("|").find((option) => option.startsWith("Yes,")) ?? line2.text.split("|")[0]);
    else await h.continueLine(f);
  }
  assert.ok(h.shown(f).text.includes(learnt), "the answer is offered from then on");
});

for (const opal of [UNCUT_OPAL, OPAL]) test(`the opal ${opal} goes as the answer is given (f363cd11 t2241)`, async (t) => {
  const f = actor(t, { stage: 4, items: [opal], attributes: { "dig-site:opal-asked": true } });
  await h.talk(f, beside(f, PURPLE, EXAM_CENTRE));
  await until(f, "Wow, great, you've found one.");
  assert.equal(count(f, opal), 1);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Sample preparation: /);
  assert.equal(count(f, opal), 0);
  assert.equal(f.player.getAttribute("dig-site:learnt-purple"), 3);
});

test("the first exam's trowel lands before its certificate as the result shows (f363cd11 t1691)", async (t) => {
  const f = actor(t, { stage: 2, attributes: { [STUDENT("teddy")]: 2, [STUDENT("special-cup")]: 2, [STUDENT("animal-skull")]: 2 } });
  await h.talk(f, beside(f, EXAMINER, EXAM_CENTRE));
  await until(f, "Let's see how you did...", ["Yes, I certainly am.", "The study of the earth, its contents and history.",
    "All that have passed the appropriate Earth Sciences exam.", "Gloves and boots to be worn at all times; proper tools must be used."]);
  assert.equal(h.stage(f), 2);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^You got all/);
  assert.equal(h.stage(f), 3);
  assert.deepEqual([0, 1].map((slot) => f.player.getInventory().forSlot(slot).getId()), [676, 691]);
});

test("the bush gives the teddy, the player's line, then the box (f363cd11 t1023-1027)", async (t) => {
  const f = actor(t, { stage: 2, at: [3357, 3371, 0] }), seen = watch(f);
  await h.clickObject(f, 2358, [3357, 3372]);
  assert.deepEqual(said(f), ["You search the bush..."]);
  assert.equal(count(f, TEDDY), 1);
  assert.equal(f.animations.at(-1).id, 832);
  assert.deepEqual([h.shown(f).who, h.shown(f).text, seen.heads[PLAYER_HEAD]], ["PLAYER", "Hey, something has been dropped here...", 567]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "You find... something.");
  assert.deepEqual(boxItem(f), [TEDDY, 400]);
});

test("panning plays its sound, and the cup comes up covered in mud (f363cd11 t1111, t1140)", async (t) => {
  const f = actor(t, { stage: 2, items: [677], at: [3378, 3377, 0], attributes: { "dig-site:panning-permission": true } }), seen = watch(f);
  await h.dispatch(f, { type: "object_option", id: 2363, x: 3379, y: 3377, clickType: 1 });
  assert.deepEqual([f.animations.at(-1).id, seen.sounds.map(({ id }) => id)], [4593, [2377]]);
  h.ticks(f, 5);
  assert.equal(h.shown(f).text, "You lift the full tray from the water.");
  const inventory = f.player.getInventory(), slot = inventory.getSlotForItemId(679);
  t.mock.method(Math, "random", () => 19 / 40);
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 3, opId: 3, slot, itemId: 679 });
  assert.equal(h.shown(f).text, "You find a shiny cup covered in mud.");
  assert.deepEqual([count(f, CUP), boxItem(f)], [1, [CUP, 400]]);
});

for (const [name, shut, open, loc, at] of [["south", 17302, 17303, [3354, 3332], [3354, 3333, 0]], ["north", 17300, 17301, [3355, 3337], [3355, 3336, 0]]]) {
  for (const [arrival, swing] of [["standing there: the swing with the message (996209c9 t3935-3937)", 0],
    ["walking up: the swing a tick after the message (f363cd11 t2522-2525, t2532-2535)", 1]]) test(`the ${name} cupboard, ${arrival}, open the tick after`, async (t) => {
    const f = actor(t, { at: swing ? [at[0] + 2, at[1], 0] : at }), seen = watch(f);
    t.after(() => { for (let i = 0; i < 300; i++) h.core.TaskManager.process(); }); // back to the map's own
    const place = new h.core.Location(loc[0], loc[1], 0);
    await f.connection.dispatch([{ type: "object_option", id: shut, x: loc[0], y: loc[1], clickType: 1 }]);
    for (let i = 0; i < 6 && !said(f).length; i++) h.tick(f);
    assert.deepEqual(said(f), ["You open the cupboard."]);
    const from = f.tick;
    assert.deepEqual([f.animations.length, seen.sounds.length], swing ? [0, 0] : [1, 1]);
    for (let i = 0; i < 6 && !h.core.MapObjects.get(open, place); i++) h.tick(f);
    assert.deepEqual([f.animations.at(-1).id, f.animations.at(-1).tick - from], [536, swing]);
    assert.deepEqual([seen.sounds.at(-1).id, seen.sounds.at(-1).tick - from], [58, swing]);
    assert.equal(f.tick - from, swing + 1, "the open cupboard");
  });
}

test("a full pack digs nothing (f363cd11 t2668)", async (t) => {
  const tools = [676, 669, 670];
  const f = actor(t, { stage: 5, at: [3374, 3437, 0], items: [...tools, ...Array(25).fill(1205)] });
  const dig = async () => {
    await f.connection.dispatch([{ type: "item_on_object", widgetId: 149 << 16, objectId: 2377, itemId: 676, slot: 0, x: 3374, y: 3438 }]);
    h.ticks(f, 9);
  };
  const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.MINING);
  const before = xp();
  await dig();
  assert.deepEqual(said(f), ["You don't have enough space in your inventory to do that."]);
  assert.deepEqual([xp() - before, f.animations.length], [0, 0]);
  f.player.getInventory().deleteNumber(1205, 1);
  await dig();
  assert.ok(said(f).includes("You dig through the earth..."), "with one free slot");
  assert.equal(xp() - before, 8);
});

test("the workman's pocket names each find, the skull in a box (f363cd11 t1166-1297)", async (t) => {
  const lines = { 995: "You steal some money.", 670: "You find a specimen brush.", 954: "You steal some rope.", 1925: "You steal a bucket.",
    1059: "You steal a pair of leather gloves.", 952: "You steal a spade.", 671: "You steal an animal skull." };
  const slots = [[995, 0], [670, 1], [954, 4], [1925, 5], [1059, 6], [952, 7], [671, 8]]; // the table in elevenths
  for (const [item, slot] of slots) {
    const f = actor(t, { stage: 2, levels: { THIEVING: 99 } });
    const workman = beside(f, 3631, EXAM_CENTRE);
    const values = [0, (slot + 0.5) / 11];
    const random = t.mock.method(Math, "random", () => values.length > 1 ? values.shift() : values[0]);
    const clickType = workman.getCurrentDefinition(f.player).getActions().indexOf("Steal-from") + 1;
    await f.connection.dispatch([{ type: "npc_option", index: workman.getIndex(), clickType }]);
    for (let i = 0; i < 8 && said(f).length < 2; i++) h.tick(f);
    random.mock.restore();
    assert.deepEqual(said(f).slice(0, 2), ["You attempt to pick the workman's pocket...", "You pick the workman's pocket..."]);
    assert.equal(count(f, item), item === 995 ? 10 : 1, lines[item]);
    if (item === SKULL) {
      assert.equal(h.shown(f).text, lines[item]);
      assert.deepEqual(boxItem(f), [SKULL, 400]);
    } else assert.equal(said(f)[2], lines[item]);
  }
});

test("the museum's talisman case fills as Terry takes it (f363cd11 t3469: varp 1011 goes 0 to 2)", async (t) => {
  const f = actor(t, { stage: 5, items: [TALISMAN] });
  await h.talk(f, beside(f, TERRY, EXAM_CENTRE));
  await until(f, "You obviously have a keen eye.");
  assert.deepEqual([bit(f, MUSEUM_TALISMAN), bit(f, MUSEUM_TABLET)], [0, 0]);
  await h.continueLine(f);
  assert.deepEqual(said(f), ["The expert hands you a letter."]);
  assert.deepEqual([bit(f, MUSEUM_TALISMAN), bit(f, MUSEUM_TABLET)], [1, 0]);
});

const WINCHES = [
  ["west", 2350, [3352, 3417], [3352, 3416, 0], "You tie the rope to the bucket.", ["You try to climb down the rope.", "You lower yourself into the shaft."], [3369, 9827]],
  ["north-east", 2351, [3370, 3428], [3370, 3427, 0], "You tie the rope to the bucket...", ["You try to climb down the rope...", "You lower yourself into the shaft..."], [3352, 9817]],
];
for (const [name, id, loc, at, tied, climbing, landing] of WINCHES) test(`the ${name} winch: tying the rope, 2 Agility XP on the way down, and the climb's animation on landing (f363cd11 t3561-3694)`, async (t) => {
  const f = actor(t, { stage: 6, at, items: [ROPE] });
  await f.connection.dispatch([{ type: "item_on_object", widgetId: 149 << 16, objectId: id, itemId: ROPE, slot: 0, x: loc[0], y: loc[1] }]);
  h.ticks(f, 4);
  assert.deepEqual(said(f), [tied]);
  assert.deepEqual([count(f, ROPE), f.animations.map((animation) => animation.id)], [0, [832]]);
  const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.AGILITY), before = xp();
  f.messages.length = f.animations.length = 0;
  await h.dispatch(f, { type: "object_option", id, x: loc[0], y: loc[1], clickType: 1 });
  h.ticks(f, 6);
  assert.deepEqual(said(f).slice(0, 2), climbing);
  assert.equal(xp() - before, 2);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], landing);
  f.animations.length = 0;
  const rope = id === 2350 ? [2353, 3369, 9826] : [2352, 3352, 9816];
  await f.connection.dispatch([{ type: "object_option", id: rope[0], x: rope[1], y: rope[2], clickType: 1 }]);
  for (let i = 0; i < 8 && !f.animations.length; i++) h.tick(f);
  assert.deepEqual([f.animations[0]?.id, f.player.getLocation().getY() < 4000], [828, true], "animated on the surface");
  assert.equal(xp() - before, 2, "none on the way up");
});

test("Doug's key and Terry's gold bars come in boxes, and the quest completes on the Continue of the second (f363cd11 t3683, t4306-4311)", async (t) => {
  const f = actor(t, { stage: 6 });
  await h.talk(f, beside(f, DOUG, EXAM_CENTRE));
  await until(f, "Doug hands you a key.", ["How could I move a large pile of rocks?"]);
  assert.deepEqual([boxItem(f), count(f, KEY)], [[KEY, 400], 1]);
  const g = actor(t, { stage: 8, items: [TABLET] });
  const terry = beside(g, TERRY, EXAM_CENTRE);
  await g.connection.dispatch([{ type: "item_on_npc", widgetId: 149 << 16, itemId: TABLET, slot: 0, targetIndex: terry.getIndex() }]);
  for (let i = 0; i < 5 && !h.shown(g); i++) h.tick(g);
  await until(g, "The expert gives you 2 gold bars as payment.");
  assert.deepEqual(boxItem(g), [GOLD_BAR, 400]);
  assert.deepEqual([h.stage(g), count(g, TABLET), count(g, GOLD_BAR)], [8, 1, 0]);
  await h.continueLine(g);
  assert.deepEqual([h.stage(g), count(g, TABLET), count(g, GOLD_BAR)], [9, 0, 2]);
});

test("the completion scroll shows item 9628 at zoom 400, placed at 78,128, with jingle 152 (f363cd11 t4311, 97746f92 t1222)", async (t) => {
  const f = actor(t, { stage: 8 }), sender = f.player.getPacketSender(), jingles = [], places = [];
  const jingle = sender.sendJingle.bind(sender), place = sender.sendInterfacePosition.bind(sender);
  sender.sendJingle = (id, ...rest) => { jingles.push([id, ...rest]); return jingle(id, ...rest); };
  sender.sendInterfacePosition = (...args) => { places.push(args); return place(...args); };
  h.quest().complete(f.player);
  h.ticks(f, 2);
  assert.deepEqual(jingles, [[152, 6325]]);
  assert.deepEqual(boxItem(f), [9628, 400]);
  assert.deepEqual(places, [[(153 << 16) | 5, 78, 128]]);
  const text = f.calls.filter(({ name }) => name === "sendString").map(({ args }) => args[0]);
  for (const line of ["You have completed The Dig Site!", "2 Quest Points", "15,300 Mining XP", "2,000 Herblore XP", "2 Gold Bars"]) assert.ok(text.includes(line), line);
});

/** The item in `slot` used on a loc, up to the first chatbox. */
async function useOnLoc(f, slot, id, [x, y]) {
  const itemId = f.player.getInventory().forSlot(slot).getId();
  await f.connection.dispatch([{ type: "item_on_object", widgetId: 149 << 16, objectId: id, itemId, slot, x, y }]);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
}
const inSlot = (f, slot) => f.player.getInventory().forSlot(slot)?.getId() ?? -1;

test("the barrel opens after \"Great! It's opened.\" and shuts with its message (97746f92 t860-881)", async (t) => {
  const f = actor(t, { stage: 6, at: TENT, items: [TROWEL, 1205, VIAL] });
  await useOnLoc(f, 0, 2359, BARREL_TILE);
  assert.match(h.shown(f).text, /^Great! It's opened/);
  assert.equal(bit(f, BARREL), 0);
  await h.continueLine(f);
  assert.equal(bit(f, BARREL), 1);
  f.player.getInventory().deleteNumber(1205, 1); // a free slot before the vial's
  await useOnLoc(f, 2, 2359, BARREL_TILE);
  assert.equal(h.shown(f).text, "You fill the vial with the liquid.");
  assert.deepEqual([boxItem(f), inSlot(f, 2), bit(f, BARREL)], [[LIQUID, 400], LIQUID, 1]);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^I'm not sure what this stuff is/);
  assert.equal(bit(f, BARREL), 1);
  f.messages.length = 0;
  await h.continueLine(f);
  assert.deepEqual([said(f), bit(f, BARREL)], [["You put the lid back on the barrel just in case it's dangerous."], 0]);
});

test("grinding charcoal under the vial's box closes it, and the barrel stays open (f363cd11 t3788-3793, still open at t4311)", async (t) => {
  const f = actor(t, { stage: 6, at: TENT, items: [VIAL, 233, 973], attributes: { [BARREL_OPEN]: true } });
  await useOnLoc(f, 0, 2359, BARREL_TILE);
  assert.equal(h.shown(f).text, "You fill the vial with the liquid.");
  await h.dispatch(f, { type: "inventory_use_on", slot: 1, itemId: 233, widgetId: 149 << 16, target: { kind: "inventory", slot: 2, itemId: 973, widgetId: 149 << 16 } });
  h.ticks(f, 3);
  assert.deepEqual([h.shown(f), inSlot(f, 0), count(f, GROUND_CHARCOAL), f.player.getAttribute(BARREL_OPEN)], [null, LIQUID, 1, true]);
  assert.ok(!said(f).some((text) => /lid/.test(text)));
});

test("the chest's key turns as the player arrives, the lid lifts a tick later (f363cd11 t3739-3743)", async (t) => {
  const f = actor(t, { stage: 6, at: [3371, 3378, 0], items: [709] }), seen = watch(f);
  await f.connection.dispatch([{ type: "item_on_object", widgetId: 149 << 16, objectId: 2361, itemId: 709, slot: 0, x: 3374, y: 3378 }]);
  for (let i = 0; i < 8 && !f.messages.length; i++) h.tick(f);
  const turned = f.tick, lid = () => h.core.MapObjects.get(2360, new h.core.Location(3374, 3378, 0)) != null;
  assert.deepEqual([said(f), seen.sounds, f.animations], [["You use the key in the chest."], [{ tick: turned, id: 2402 }], []]);
  h.tick(f);
  assert.deepEqual([f.animations, seen.sounds.slice(1), count(f, 709), lid()], [[{ tick: turned + 1, id: 536 }], [{ tick: turned + 1, id: 52 }], 1, false]);
  h.tick(f);
  assert.deepEqual([count(f, 709), lid()], [0, true]);
});

test("a player who walks off after filling the vial leaves the barrel open (f363cd11 t3788)", async (t) => {
  const f = actor(t, { stage: 6, at: TENT, items: [VIAL], attributes: { [BARREL_OPEN]: true } });
  await useOnLoc(f, 0, 2359, BARREL_TILE);
  f.player.closeInterruptibleInterfaces();
  h.ticks(f, 3);
  assert.deepEqual([inSlot(f, 0), f.player.getAttribute(BARREL_OPEN)], [LIQUID, true]);
});

for (const [item, named, slot, line, tick] of [[POWDER, NITRATE, 2, "Really, you do find the most unusual items.", 3858], [LIQUID, NITROGLYCERIN, 1, "This is a VERY dangerous liquid", 3881]]) {
  test(`Terry names item ${item} on the Continue of the last line, in its own slot (f363cd11 t${tick})`, async (t) => {
    const f = actor(t, { stage: 6, items: [1205, ...Array(slot - 1).fill(1205), item] });
    f.player.getInventory().deleteAtSlot(0); // a free slot before it
    const terry = beside(f, TERRY, EXAM_CENTRE);
    const use = async () => {
      await f.connection.dispatch([{ type: "item_on_npc", widgetId: 149 << 16, itemId: item, slot, targetIndex: terry.getIndex() }]);
      for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
    };
    await use();
    await until(f, line);
    assert.equal(inSlot(f, slot), item);
    f.player.closeInterruptibleInterfaces();
    h.ticks(f, 2);
    assert.equal(inSlot(f, slot), item, "closed before the Continue");
    await use();
    await until(f, line);
    await h.continueLine(f);
    assert.equal(inSlot(f, slot), named);
  });
}

/** The item in one slot used on the item in another. */
async function mix(f, slot, target) {
  await h.dispatch(f, { type: "inventory_use_on", slot, itemId: inSlot(f, slot), widgetId: 149 << 16,
    target: { kind: "inventory", slot: target, itemId: inSlot(f, target), widgetId: 149 << 16 } });
  h.tick(f);
}
const herbloreXp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.HERBLORE);
/**
 * The slots of each recording's reagents, the click of each mix (used, target) and where its product went, then the
 * whole points of Herblore experience the client was sent with each, from a total with that many tenths.
 */
const MIXES = [
  ["f363cd11 t3885-3905", { 4: NITROGLYCERIN, 7: NITRATE, 10: GROUND_CHARCOAL, 6: ROOT }, [[7, 4, 4], [4, 10, 4], [4, 6, 4]], [2, 3, 3], 0.5],
  ["28086fb8 t14520-14540", { 7: NITROGLYCERIN, 2: NITRATE, 10: GROUND_CHARCOAL, 1: ROOT }, [[7, 2, 2], [2, 10, 2], [2, 1, 1]], [2, 2, 3], 0],
  ["97746f92 t986-1012", { 2: NITROGLYCERIN, 4: NITRATE, 11: GROUND_CHARCOAL, 3: ROOT }, [[2, 4, 2], [11, 2, 2], [3, 2, 2]], [2, 2, 3], 0],
  ["996209c9 t5800-5828", { 3: NITROGLYCERIN, 2: NITRATE, 0: GROUND_CHARCOAL, 1: ROOT }, [[3, 2, 2], [0, 2, 0], [1, 0, 0]], [2, 3, 3], 0.5],
];
for (const [name, reagents, clicks, gains, tenths] of MIXES) test(`each mixture takes the first free slot; the compound is made, and pays, on the Continue of its line (${name})`, async (t) => {
  const f = actor(t, { stage: 6, items: Array.from({ length: 12 }, (_, slot) => reagents[slot] ?? 1205) });
  f.player.getSkillManager().setExperience(h.core.Skill.HERBLORE, 1200 + tenths);
  for (const [i, [used, target, product]] of clicks.entries()) {
    const other = used === product ? target : used, before = herbloreXp(f), parts = [inSlot(f, used), inSlot(f, target)];
    await mix(f, used, target);
    if (i === 2) {
      assert.equal(h.shown(f).text, "Excellent! This looks just right!");
      assert.deepEqual([inSlot(f, used), inSlot(f, target), herbloreXp(f)], [...parts, before]);
      await h.continueLine(f);
    }
    assert.deepEqual([inSlot(f, product), inSlot(f, other)], [[FOUL, FOULER, COMPOUND][i], -1]);
    assert.equal(herbloreXp(f) - before, gains[i], "the whole points the client was sent");
  }
});

test("a mixture goes to a free slot before both of its parts", async (t) => {
  const f = actor(t, { stage: 6, items: [1205, NITRATE, NITROGLYCERIN] });
  f.player.getInventory().deleteAtSlot(0);
  await mix(f, 1, 2);
  assert.deepEqual([0, 1, 2].map((slot) => inSlot(f, slot)), [FOUL, -1, -1]);
});

test("the compound asks for level 10 Herblore again on the Continue, and takes the two items clicked", async (t) => {
  const f = actor(t, { stage: 6, items: [FOULER, FOULER, ROOT] }), { Skill } = h.core;
  const herblore = (level) => f.player.getSkillManager().setCurrentLevel(Skill.HERBLORE, level, false);
  await mix(f, 1, 2);
  herblore(9);
  const before = herbloreXp(f);
  await h.continueLine(f);
  assert.deepEqual([0, 1, 2].map((slot) => inSlot(f, slot)), [FOULER, FOULER, ROOT], "the boost ran out");
  assert.equal(said(f).at(-1), "You need a Herblore level of 10 to mix these.");
  assert.equal(herbloreXp(f), before);
  herblore(10);
  await mix(f, 1, 2);
  await h.continueLine(f);
  assert.deepEqual([0, 1, 2].map((slot) => inSlot(f, slot)), [FOULER, COMPOUND, -1]);
  await mix(f, 0, 1);
  assert.equal(h.shown(f), null);
});

test("pouring the compound on the bricks gives the empty vial back, in the first free slot (f363cd11 t4010, 97746f92 t1051)", async (t) => {
  const f = actor(t, { stage: 6, at: [3378, 9825, 0], items: [1205, COMPOUND] });
  f.player.getInventory().deleteAtSlot(0);
  await useOnLoc(f, 1, BRICKS, [3378, 9824]);
  assert.deepEqual([inSlot(f, 0), inSlot(f, 1), h.stage(f)], [VIAL, -1, 7]);
});

test("the plinth stays bare as Terry takes the tablet, and stays so past the end (f363cd11 t4311, 97746f92 t1222); the next way down has it back, our choice", async (t) => {
  const f = actor(t, { stage: 8, at: [3373, 9747, 0] });
  await h.clickObject(f, 17367, [3373, 9746]);
  assert.deepEqual([count(f, TABLET), bit(f, PLINTH_BARE)], [1, 1]);
  f.player.moveTo(new h.core.Location(...EXAM_CENTRE));
  h.tick(f);
  const terry = beside(f, TERRY, EXAM_CENTRE);
  await f.connection.dispatch([{ type: "item_on_npc", widgetId: 149 << 16, itemId: TABLET, slot: f.player.getInventory().getSlotForItemId(TABLET), targetIndex: terry.getIndex() }]);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  for (let i = 0; i < 40 && h.stage(f) < 9; i++) await h.continueLine(f);
  assert.deepEqual([h.stage(f), count(f, TABLET), bit(f, PLINTH_BARE)], [9, 0, 1]);
  f.player.closeInterruptibleInterfaces();
  f.player.moveTo(new h.core.Location(3352, 3416, 0));
  f.player.getInventory().adds(ROPE, 1);
  h.tick(f);
  await useOnLoc(f, f.player.getInventory().getSlotForItemId(ROPE), 2350, [3352, 3417]);
  assert.equal(bit(f, PLINTH_BARE), 0);
});
