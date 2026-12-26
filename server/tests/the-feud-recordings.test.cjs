// Run after `yarn build`: node --test tests/the-feud-recordings.test.cjs
// The Feud beside public recordings of revision 243 on rsprox.com: 32902c15687f460da50b2f0ee1fc422e (R1, the whole quest),
// 286705da8ec644fab64464fb0646a753 (R2), fbaa54ea908c4aa683981e972b6369d3 (R3), 31fc40d3fe4b4b9091796079efe93855 (R4),
// 92150fad96c5444f91a2877889aa4589 (R5), 6952933b25c347328eddd6818c1dc87c (R6), 9a73aee775e04ed2b06b18d8efcc25be (R7) and
// 9f684417d73b4711b52816200cbd62cf (R8). Ticks in the names and comments are theirs.
// Real packets, tasks, maps and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
// The plugins keep the Math.random they load with, so the dice are loaded here, before them.
const chance = Math.random;
let rigged = null;
Math.random = () => (rigged ? rigged() : chance());
const rig = (t, value) => { rigged = () => value; t.after(() => { rigged = null; }); };
h.key = "the_feud";
require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
const { FIELDS, VARBIT } = require("../plugins/quests/thefeud/State.TheFeud");

const TOWN = [3352, 2960, 0], FIELD = [3300, 3100, 0];
const [COINS, BEER, GLOVES, VIAL, KEYS, JEWELS, HEADPIECE, BEARD, BLACKJACK, RECEIPT, POISON, CHARM, BASKET, BASKET_FULL, DISGUISE] =
  [995, 1917, 1059, 229, 4589, 4590, 4591, 4593, 4599, 4603, 4604, 4605, 4606, 4607, 4611];
const MORRISANE = 3533, DRUNK = 11871, HAG = 11880, URCHIN = 3539, LEADER = 6136, BOSS = 1974, BANDIT = 1975, THUG = 6138, VILLAGER = 6140, SNAKE = 3544;
const TOUGH_GUY = 3551, CHAMPION = 738;

before(() => h.setup([TOWN, FIELD, [3374, 2975], [3302, 3211]].map(([x, y]) => [x, y])));
after(() => h.teardown());

function actor(t, { stage = 0, at = TOWN, set = {}, items = [], agility = 99 } = {}) {
  const f = h.actor(t, { done: [], at, stage, attributes: { "the-feud:save-version": 2 } });
  const { Skill, Item } = h.core, skills = f.player.getSkillManager();
  for (const [skill, level] of [["THIEVING", 99], ["AGILITY", agility]]) skills.setMaxLevels(Skill[skill], level, false).setCurrentLevel(Skill[skill], level, false);
  skills.setExperience(Skill.THIEVING, 14_000_000);
  const fields = () => { for (const [field, value] of Object.entries(set)) f.player.setAttribute(FIELDS[field].attribute, value); };
  fields();
  h.quest().setStage(f.player, stage); // who shows follows the fields
  fields(); // starting the quest clears them
  for (const [id, amount = 1] of items) f.player.getInventory().add(new Item(id, amount), false);
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendEntityHint", "clearHintArrow", "sendJingle", "sendInterface", "sendInterfacePosition"]) {
    if (typeof sender[name] !== "function") continue;
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push({ tick: f.tick, name, args }); return original(...args); };
  }
  h.tick(f);
  return f;
}
const pack = (f) => f.player.getInventory();
const slotOf = (f, id) => pack(f).getItems().findIndex((item) => item?.getId() === id);
const tile = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const wear = (f, slot, id) => f.player.getEquipment().setItem(h.core.Equipment[slot], new h.core.Item(id, 1));
const varbit = (f, id) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === id).map(({ tick, args }) => ({ tick, value: args[1] }));
const until = (f, done, most = 25) => { for (let i = 0; i < most && !done(); i++) h.tick(f); return done(); };
const useOnNpc = async (f, id, npc) => { await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId: id, slot: slotOf(f, id), widgetId: 149 << 16 }]); };
const useOnLoc = async (f, itemId, id, x, y) => { await f.connection.dispatch([{ type: "item_on_object", itemId, objectId: id, x, y, widgetId: 149 << 16, slot: slotOf(f, itemId) }]); };
const click = async (f, npc, clickType) => { await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]); };
/** Continues until `text` is up. */
async function reach(f, text) {
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(text)) return line;
    if (line) await h.continueLine(f); else h.tick(f);
  }
  assert.fail(`"${text}" never came up: ${JSON.stringify(f.said.slice(-3))}`);
}

test("the third beer: the quest moves on with the player's answer, not the line before it (R1 t30178, t30182)", async (t) => {
  const f = actor(t, { stage: 1, set: { drink: 2 }, items: [[BEER]] });
  await useOnNpc(f, BEER, h.spawn(f, DRUNK, [TOWN[0] + 1, TOWN[1], 0]));
  await reach(f, "Anyway, is there any chance of another beer?");
  assert.equal(h.stage(f), 1);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f).text, h.stage(f)], ["What do you think?", 2]);
});

test("the camel idea: \"good will\" after the thug (R1 t30380), \"goodwill\" after the bandit (R5 t944; R8 t937)", async (t) => {
  for (const [npc, heard, words] of [[THUG, 1, "good will"], [BANDIT, 2, "goodwill"]]) {
    const f = actor(t, { stage: 2, set: { talkGangs: heard } });
    await h.talk(f, h.spawn(f, npc, [TOWN[0] + 1, TOWN[1], 0]));
    assert.match((await reach(f, "Maybe if I got both gangs a camel")).text, new RegExp(`the mutual ${words} to find`));
  }
});

test("chat heads: the recorded animation of every line, also where another quest's line is the same (R1 t30140-30182, t30223, t30309, t30476-30564)", async (t) => {
  const read = async (f) => {
    const heads = {}, lines = [], sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
    sender.sendInterfaceAnimation = (uid, animation) => { heads[uid >> 16] = animation; return animate(uid, animation); };
    return { lines, next: async () => {
      const line = h.shown(f);
      if (!line) { h.tick(f); return; }
      if (line.who !== "StatementDialogue") lines.push([heads[line.who === "PLAYER" ? 217 : 231], line.text]);
      await h.continueLine(f);
    } };
  };
  const cases = [
    [{ stage: 1, set: { drink: 2 }, items: [[BEER]] }, DRUNK, [[616, "Well if your lips are dry"], [614, "For the last time, where is"], [600, "Oh, I don't know."],
      [614, "Seriously?"], [603, "Wait, wait!"], [600, "Anyway, is there any chance"], [13963, "What do you think?"]]],
    [{ stage: 2 }, BANDIT, [[588, "Hello."], [554, "What do you want?"], [588, "What's it to you?"], [588, "I suppose so."]]],
    [{ stage: 2 }, THUG, [[588, "Hello."], [554, "What do you want?"], [588, "Well, I suppose so."]]],
    [{ stage: 4, items: [[RECEIPT, 2]] }, THUG, [[568, "Good news, the bandits have agreed"], [588, "Oh no... why do I bother?"]]],
    [{ stage: 4, items: [[RECEIPT, 2]] }, BANDIT, [[568, "Good news, the Menaphites have agreed"], [610, "Oh no... why do I bother?"]]],
  ];
  for (const [state, npc, wanted] of cases) {
    const f = actor(t, state), talk = await read(f);
    if (npc === DRUNK) await useOnNpc(f, BEER, h.spawn(f, DRUNK, [TOWN[0] + 1, TOWN[1], 0]));
    else await h.talk(f, h.spawn(f, npc, [TOWN[0] + 1, TOWN[1], 0]));
    for (let i = 0; i < 45; i++) await talk.next();
    for (const [animation, words] of wanted) {
      assert.deepEqual(talk.lines.filter(([, text]) => text.startsWith(words)).map(([id]) => id).slice(0, 1), [animation], `${words} ${JSON.stringify(talk.lines)}`);
    }
  }
});

test("headpiece on beard: the disguise in the beard's place, and no words (R1 t29927)", async (t) => {
  for (const [used, on] of [[HEADPIECE, BEARD], [BEARD, HEADPIECE]]) {
    const f = actor(t, { items: [[BEER], [BEARD], [HEADPIECE], [BEER]] });
    const [from, to] = [slotOf(f, used), slotOf(f, on)], messages = f.messages.length;
    h.PM.emitItemOnItem({ player: f.player, usedItemId: used, usedWithItemId: on, usedItemSlot: from, usedWithItemSlot: to,
      usedItem: pack(f).getItems()[from], usedWithItem: pack(f).getItems()[to], handled: false });
    assert.equal(slotOf(f, DISGUISE), to);
    assert.deepEqual([pack(f).getAmount(HEADPIECE), pack(f).getAmount(BEARD), pack(f).getAmount(BEER)], [0, 0, 2]);
    assert.deepEqual(f.messages.slice(messages), []);
  }
});

/** The urchin sends the player after `villager`, who is within his reach. */
async function distract(f, at) {
  await h.talk(f, h.spawn(f, URCHIN, at));
  await reach(f, "Okay, I see them. Here I go!");
  await h.continueLine(f);
}

test("the first two pockets: over the villager a tick on, 3 coins and then 5 (R1 t30714-30716, t30847-30849; R2 t43-45; R4 t3034-3036; R5 t1228-1230; R6 t60-62)", async (t) => {
  for (const [stage, coins] of [[6, 3], [7, 5]]) {
    const f = actor(t, { stage, at: FIELD });
    const villager = h.spawn(f, VILLAGER, [FIELD[0] + 1, FIELD[1], 0]);
    if (stage === 7) await distract(f, [FIELD[0], FIELD[1] - 1, 0]);
    const from = h.stage(f);
    await click(f, villager, 3);
    h.tick(f);
    assert.deepEqual(tile(f.player), FIELD.slice(0, 2), "the click");
    h.tick(f);
    assert.deepEqual([tile(f.player), h.stage(f)], [tile(villager), from], "the step");
    h.ticks(f, 2);
    assert.deepEqual([tile(f.player), h.stage(f), pack(f).getAmount(COINS)], [tile(villager), from + 1, coins], "the coins");
    for (const npc of f.npcs) h.core.World.getNpcs().remove(npc);
  }
});

for (const [stage, room, fill] of [[6, 1, 0], [6, 0, 0], [6, 3, 3], [7, 4, 0], [7, 5, 1]]) {
  test(`pickpocket refuses a partial payout: stage ${stage}, room for ${room}, ${fill} added during the delay`, async (t) => {
    const initial = 2_147_483_647 - room;
    const f = actor(t, { stage, at: FIELD, items: [[COINS, initial]] });
    const villager = h.spawn(f, VILLAGER, [FIELD[0] + 1, FIELD[1], 0]);
    if (stage === 7) await distract(f, [FIELD[0], FIELD[1] - 1, 0]);
    const before = h.stage(f);
    const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.THIEVING);
    const had = xp();
    await click(f, villager, 3);
    h.tick(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), fill > 0, "only start if the whole payout fits");
    if (fill) pack(f).adds(COINS, fill);
    h.ticks(f, 5);
    assert.deepEqual([pack(f).getAmount(COINS), h.stage(f), xp()], [initial + fill, before, had]);
    assert.equal(f.messages.some(({ text }) => text === "You pick the villager's pocket."), false);
    assert.ok(f.messages.some(({ text }) => text === "Not enough space in your inventory."));
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("only the villager under the arrow, and only while it is there; the urchin does it again for nothing yet (R1 t30842-30849; R2 t39-45; R4 t3160-3169; R6 t51-62)", async (t) => {
  const f = actor(t, { stage: 7, at: FIELD, items: [[COINS, 50]] });
  const villager = h.spawn(f, VILLAGER, [FIELD[0] + 1, FIELD[1], 0]);
  await distract(f, [FIELD[0], FIELD[1] - 1, 0]);
  const other = h.spawn(f, VILLAGER, [FIELD[0], FIELD[1] + 1, 0]);
  await click(f, other, 3);
  h.ticks(f, 7);
  assert.deepEqual([h.stage(f), pack(f).getAmount(COINS), f.player.getTimers().has(h.core.TimerKey.STUN)], [8, 50, true], "another one: caught");
  f.player.getTimers().cancel(h.core.TimerKey.STUN);
  h.core.World.getNpcs().remove(other);
  h.ticks(f, 10);
  await click(f, villager, 3);
  h.ticks(f, 7);
  assert.deepEqual([h.stage(f), pack(f).getAmount(COINS)], [8, 50], "the moment gone: caught");
  f.player.getTimers().cancel(h.core.TimerKey.STUN);
  await h.talk(f, f.npcs.find((npc) => npc.getId() === URCHIN));
  await reach(f, "Okay, I see them. Here I go!");
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), pack(f).getAmount(COINS)], [8, 50], "not a word about his money");
  await click(f, villager, 3);
  assert.ok(until(f, () => h.stage(f) === 9, 8));
  assert.equal(pack(f).getAmount(COINS), 55);
  for (const npc of f.npcs) h.core.World.getNpcs().remove(npc);
});

test("the arrow over the distracted villager stays 15 ticks, however soon the pocket is picked (R1 t30842-30857; R2 t39-54)", async (t) => {
  const f = actor(t, { stage: 7 });
  const villager = h.spawn(f, VILLAGER, [TOWN[0] + 2, TOWN[1], 0]);
  await h.talk(f, h.spawn(f, URCHIN, [TOWN[0] + 1, TOWN[1], 0]));
  await reach(f, "Okay, I see them. Here I go!");
  await h.continueLine(f);
  const arrow = f.sent.find(({ name }) => name === "sendEntityHint");
  await click(f, villager, 3);
  assert.ok(until(f, () => h.stage(f) === 9, 8));
  const gone = () => f.sent.find(({ name, tick }) => name === "clearHintArrow" && tick > arrow.tick);
  assert.equal(gone(), undefined, "still there once the pocket is picked");
  h.ticks(f, 15);
  assert.equal(gone().tick - arrow.tick, 15);
  assert.deepEqual(varbit(f, 14192).filter(({ tick }) => tick >= arrow.tick), [
    { tick: arrow.tick, value: 7 }, { tick: arrow.tick + 15, value: 0 },
  ]);
});

test("the distraction expires without clearing Adventure Paths' fishing hint", async (t) => {
  const f = actor(t, { stage: 7, at: FIELD });
  const { CacheDefinitions: cache } = h.core;
  const { encodeHintArrow } = require("../dist/net/protocol/ClientProtocol");
  const packets = t.mock.method(f.player.getSession(), "sendClientPacket");
  const villager = h.spawn(f, VILLAGER, [FIELD[0] + 1, FIELD[1], 0]);
  await distract(f, [FIELD[0], FIELD[1] - 1, 0]);
  await click(f, villager, 3);
  assert.ok(until(f, () => h.stage(f) === 9, 8));

  f.player.setAttribute("tutorial-island:progress", 1000);
  f.player.setAttribute("tutorial-island:experience", "new");
  require("../plugins/achievements/adventurepaths/Interface.AdventurePaths").open(f.player);
  f.player.getPacketSender().sendConfig(cache.getVarpId("adventurepath_selected_task"), 16);
  const widgetId = cache.getComponentId("adventurepath:navigation");
  await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, buttonNum: 1 }]);
  h.ticks(f, 2);
  const fishing = encodeHintArrow(2, 3242, 3151, 0, 8);
  const hints = () => packets.mock.calls.map((call) => call.arguments[0]).filter((packet) => packet[0] === fishing[0]);
  assert.deepEqual(hints(), [encodeHintArrow(1, villager.getIndex(), 0, 0), fishing]);
  const state = varbit(f, 14192);
  h.ticks(f, 15);
  assert.deepEqual(hints().at(-1), fishing);
  assert.deepEqual(varbit(f, 14192), state);
});

test("the urchin's villager is kept by which of the three it is (R1 t30839: 1; R2 t36: 2)", async (t) => {
  for (const [id, kind] of [[6139, 1], [6140, 2], [6141, 3]]) {
    const f = actor(t, { stage: 7, at: FIELD });
    h.spawn(f, id, [FIELD[0] + 2, FIELD[1], 0]);
    await h.talk(f, h.spawn(f, URCHIN, [FIELD[0] + 1, FIELD[1], 0]));
    await reach(f, "Okay, I see them. Here I go!");
    assert.equal(Number(f.player.getAttribute(FIELDS.closestVillager.attribute)), kind);
    for (const npc of f.npcs) h.core.World.getNpcs().remove(npc);
  }
});

test("off the unconscious villager: over it, one pocket, and no second (R1 t31276-31278; R2 t113-116; R3 t2014-2016; R7 t991-993)", async (t) => {
  const f = actor(t, { stage: 10, at: FIELD });
  wear(f, "WEAPON_SLOT", BLACKJACK);
  const villager = h.spawn(f, VILLAGER, [FIELD[0] + 1, FIELD[1], 0]);
  rig(t, 0);
  await click(f, villager, 5);
  assert.ok(until(f, () => h.stage(f) === 11, 4));
  rigged = null;
  await click(f, villager, 3);
  assert.ok(until(f, () => h.stage(f) === 12, 8));
  assert.deepEqual(tile(f.player), tile(villager));
  assert.equal(pack(f).getAmount(COINS), 5);
  await click(f, villager, 3);
  h.ticks(f, 3);
  assert.equal(f.messages.at(-1).text, "You fail to pick the villager's pocket.");
  h.ticks(f, 6);
  assert.equal(pack(f).getAmount(COINS), 5);
  assert.equal(f.player.getTimers().has(h.core.TimerKey.STUN), false, "it can't hit back");
});

test("a villager wakes with the words of their kind (R3 t2021; R7 t998; R1 t31282, R2 t121)", async (t) => {
  for (const [id, words] of [[6139, "My head hurts."], [6140, "Ow, my poor head."], [6141, "Ouch, my head."]]) {
    const f = actor(t, { stage: 10, at: FIELD });
    wear(f, "WEAPON_SLOT", BLACKJACK);
    const villager = h.spawn(f, id, [FIELD[0] + 1, FIELD[1], 0]), said = [];
    const chat = villager.forceChat.bind(villager);
    villager.forceChat = (text) => { said.push(text); return chat(text); };
    rig(t, 0);
    await click(f, villager, 5);
    assert.ok(until(f, () => h.stage(f) === 11, 4));
    rigged = null;
    h.ticks(f, 15);
    assert.equal(said.at(-1), words);
    h.core.World.getNpcs().remove(villager);
  }
});

test("behind the cactus: the words as the player gets there, the box a tick on (R1 t31404-31405; R2 t224-225)", async (t) => {
  const f = actor(t, { stage: 13, at: [3362, 2967, 0] });
  wear(f, "HANDS_SLOT", GLOVES);
  wear(f, "HEAD_SLOT", DISGUISE);
  await f.connection.dispatch([{ type: "object_option", id: 6277, x: 3363, y: 2967, clickType: 1 }]);
  assert.ok(until(f, () => f.animations.some(({ id }) => id === 1897), 2), "as they get there");
  assert.equal(h.shown(f), null);
  h.tick(f);
  assert.deepEqual([h.shown(f)?.text, h.stage(f)], ["The coast is clear, nobody's home.", 14]);
});

test("the safe opens as the box about the picture closes (R1 t31447; R2 t267)", async (t) => {
  const f = actor(t, { stage: 14, set: { mayorsDoor: 1 }, at: [3374, 2975, 1] });
  await f.connection.dispatch([{ type: "object_option", id: 6276, x: 3374, y: 2974, clickType: 1 }]);
  assert.ok(until(f, () => h.shown(f)));
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.connection.processTurnPackets();
  assert.deepEqual([f.player.getInterfaceId(), f.player.getPacketSender().getChatboxGroupId()], [330, -1]);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), 330);
});

test("the charmer's kit: the flute, then the basket (R1 t32076; R2 t690)", async (t) => {
  const f = actor(t, { stage: 17, at: [3355, 2954, 0], items: [[COINS, 5]] });
  await useOnLoc(f, COINS, 6230, 3355, 2953);
  await reach(f, "If you're that desperate to try");
  assert.deepEqual([slotOf(f, CHARM), slotOf(f, BASKET)], [1, 2]);
});

test("a snake that won't be charmed: up to the tile south of it, the box two ticks on, and nothing else (R1 t32121-32123, t32176-32178, t32231-32233; R7 t1786-1788)", async (t) => {
  for (const [dx, dy, steps] of [[-1, 0, 1], [0, -1, 0], [0, 1, 2]]) {
    const f = actor(t, { stage: 17, at: [FIELD[0] + dx, FIELD[1] + dy, 0], items: [[CHARM], [BASKET]] });
    const snake = h.spawn(f, SNAKE, FIELD), south = [FIELD[0], FIELD[1] - 1];
    rig(t, 0.9999);
    await useOnNpc(f, CHARM, snake);
    h.tick(f);
    h.ticks(f, Math.max(1, steps));
    assert.deepEqual([tile(f.player), h.shown(f)], [south, null]);
    assert.equal(snake.getMovementQueue().isMovementBlocked(), true, "held still");
    h.tick(f);
    assert.equal(h.shown(f), null);
    h.tick(f);
    rigged = null;
    assert.equal(h.shown(f)?.text, "Your snake charming skills are insufficient to pacify the creature.");
    assert.equal(snake.getMovementQueue().isMovementBlocked(), false);
    h.ticks(f, 8);
    assert.equal(f.animations.some(({ id }) => id === 1878), false, "without a note played");
    assert.equal(snake.getCombat().getTarget?.() === f.player, false, "and the snake never notices");
    assert.deepEqual([pack(f).getAmount(BASKET), h.stage(f)], [1, 17]);
    h.core.World.getNpcs().remove(snake);
  }
});

test("walked or moved away from a snake that won't be charmed: no box (ours)", async (t) => {
  const { Location } = h.core;
  for (const leave of [(f) => f.player.moveTo(new Location(...TOWN)), (f) => f.connection.dispatch([{ type: "move", worldX: FIELD[0] - 3, worldY: FIELD[1], modifierFlags: 0, run: false }])]) {
    for (const on of [0, 1, 2]) {
      const f = actor(t, { stage: 17, at: [FIELD[0] - 1, FIELD[1], 0], items: [[CHARM], [BASKET]] });
      const snake = h.spawn(f, SNAKE, FIELD);
      rig(t, 0.9999);
      await useOnNpc(f, CHARM, snake);
      h.ticks(f, 1 + on);
      rigged = null;
      await leave(f);
      h.ticks(f, 6);
      assert.equal(f.said.length, 0, `tick ${on}`);
      assert.equal(snake.getMovementQueue().isMovementBlocked(), false);
      h.core.World.getNpcs().remove(snake);
    }
  }
});

test("a charmed one: the player steps onto its tile and scoops it up (R1 t32309-32322; R2 t725-738)", async (t) => {
  const f = actor(t, { stage: 17, at: FIELD, items: [[CHARM], [BEER], [BASKET]] });
  pack(f).deleteNumber(BEER, 1); // a free slot before the basket's
  const snake = h.spawn(f, SNAKE, [FIELD[0] + 1, FIELD[1], 0]);
  rig(t, 0);
  await useOnNpc(f, CHARM, snake);
  assert.ok(until(f, () => f.animations.some(({ id }) => id === 1878), 6));
  rigged = null;
  const from = f.tick, there = tile(snake);
  h.ticks(f, 9);
  assert.deepEqual(tile(f.player), [FIELD[0], FIELD[1]]);
  until(f, () => h.shown(f), 6);
  assert.deepEqual([h.shown(f)?.text, f.tick - from], ["You successfully charm and capture the snake!", 13]);
  assert.deepEqual(tile(f.player), there);
  assert.deepEqual([slotOf(f, BASKET_FULL), pack(f).getAmount(BASKET)], [2, 0], "the full basket where the empty one was");
});

test("the hag, met with the snake already caught, takes it in the same talk (R1 t32367-32531)", async (t) => {
  const f = actor(t, { stage: 17, items: [[BASKET_FULL]] });
  await h.talk(f, h.spawn(f, HAG, [TOWN[0] + 1, TOWN[1], 0]));
  await reach(f, "Sheesh! You'd make a terrible hag.");
  const said = [];
  for (let i = 0; i < 4; i++) { await h.continueLine(f); if (h.shown(f)?.text !== said.at(-1)) said.push(h.shown(f)?.text); }
  assert.deepEqual(said.filter((text) => !text.startsWith("charmer")).slice(0, 3), ["Well then, I'm one step ahead of you, I have a venomous snake right here.",
    "You're not as useless as I thought. Hand it over!", "I have the snake. What else do you need?"]);
  await reach(f, "You hand the basket with the charmed snake over to the old hag.");
  assert.deepEqual([h.stage(f), pack(f).getAmount(BASKET_FULL)], [18, 0]);

  const without = actor(t, { stage: 17 });
  await h.talk(without, h.spawn(without, HAG, [TOWN[0] + 1, TOWN[1], 0]));
  await reach(without, "Sheesh! You'd make a terrible hag.");
  for (let i = 0; i < 3; i++) if (h.shown(without)) await h.continueLine(without);
  assert.equal(h.shown(without), null);
  assert.equal(without.said.some(({ text }) => text.startsWith("Well then")), false);
});

test("the poison: poured at once, the vial in its place four ticks on (R1 t32623-32627; R2 t1114-1118)", async (t) => {
  const f = actor(t, { stage: 22, at: [3355, 2957, 0], items: [[BEER], [POISON], [BEER]] });
  await useOnLoc(f, POISON, 6246, 3356, 2957);
  assert.ok(until(f, () => h.stage(f) === 23, 6));
  const poured = f.tick;
  assert.deepEqual([slotOf(f, POISON), pack(f).getAmount(VIAL)], [1, 0]);
  assert.ok(until(f, () => pack(f).getAmount(VIAL) === 1, 8));
  assert.deepEqual([f.tick - poured, slotOf(f, VIAL), pack(f).getAmount(POISON)], [4, 1, 0]);
  assert.equal(f.messages.at(-1).text, "You poison the drink.");
});

test("the fighters come up a tile or two from the player (R1 t32757, t33022; R2 t1216, t1420; R3 t3153, t3367)", async (t) => {
  for (const [boss, stage, set, id, last] of [[LEADER, 24, {}, TOUGH_GUY, "Fool! You'll never get to me."], [BOSS, 25, { talkVillager: 1 }, CHAMPION, "Start packing your bags!"]]) {
    const here = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === boss)
      ?? h.spawn({ npcs: [] }, boss, [TOWN[0], TOWN[1], 0]);
    const [x, y] = tile(here);
    h.core.RegionManager.loadMapFiles(x, y);
    const f = actor(t, { stage, set, at: [x, y - 1, 0] });
    await h.talk(f, here);
    await reach(f, last);
    await h.continueLine(f);
    const fighter = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id);
    assert.ok(fighter, "sent");
    const [dx, dy] = [tile(fighter)[0] - tile(f.player)[0], tile(fighter)[1] - tile(f.player)[1]].map(Math.abs);
    assert.ok(Math.max(dx, dy) >= 1 && Math.max(dx, dy) <= 2, `${dx}, ${dy}`);
    h.core.World.getNpcs().remove(fighter);
  }
});

test("the fighters' swings are heard: 2498 for the Tough Guy, 2500 for the champion", (t) => {
  for (const [id, swing] of [[TOUGH_GUY, 2498], [CHAMPION, 2500]]) {
    const f = actor(t, { stage: 24, at: FIELD }), sender = f.player.getPacketSender(), heard = [];
    const send = sender.sendSoundEffect.bind(sender);
    sender.sendSoundEffect = (sound, ...rest) => { heard.push(sound); return send(sound, ...rest); };
    f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99, false).setCurrentLevel(h.core.Skill.HITPOINTS, 99, false);
    const fighter = h.spawn(f, id, [FIELD[0] + 1, FIELD[1], 0]);
    fighter.getCombat().attack(f.player);
    for (let i = 0; i < 12 && !heard.includes(swing); i++) { fighter.process(); h.tick(f); }
    assert.ok(heard.includes(swing), `${id}: heard ${heard}`);
    h.core.World.getNpcs().remove(fighter);
  }
});

test("the end: jingle 152, and the blackjack at 78, 128 on the scroll (R1 t33468; R2 t1752; R3 t3756)", async (t) => {
  const f = actor(t, { stage: 27, items: [[COINS, 100]] });
  await h.talk(f, h.spawn(f, MORRISANE, [TOWN[0] + 1, TOWN[1], 0]));
  await reach(f, "Now that we both agree on that");
  while (h.shown(f)?.who !== "menu") await h.continueLine(f);
  await h.choose(f, "No, I'm really too busy.");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 28);
  assert.deepEqual(f.sent.filter(({ name }) => name === "sendJingle").map(({ args }) => args), [[152, 6325]]);
  assert.deepEqual(f.sent.find(({ name, args }) => name === "sendInterfacePosition" && args[0] >> 16 === 153)?.args, [(153 << 16) | 5, 78, 128]);
});

test("the lines two of them say, a thought, and a line over two boxes have their own heads (R1 t33088, t33362, t33391-33401)", async (t) => {
  const heads = (f) => {
    const seen = [], sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
    sender.sendInterfaceAnimation = (uid, animation) => { if ([217, 231].includes(uid >> 16)) seen.push(animation); return animate(uid, animation); };
    return seen;
  };
  const end = actor(t, { stage: 27, items: [[COINS, 100]] }), ending = heads(end);
  await h.talk(end, h.spawn(end, MORRISANE, [TOWN[0] + 1, TOWN[1], 0]));
  await reach(end, "..but take the reward anyway.");
  assert.equal(ending.at(-1), -1);
  await reach(end, "No, now hang on");
  assert.equal(ending.at(-1), 591);
  await h.continueLine(end);
  assert.equal(ending.at(-1), 588, "its second box");

  const boss = actor(t, { stage: 26 }), sending = heads(boss);
  await h.talk(boss, h.spawn(boss, BOSS, [TOWN[0] + 1, TOWN[1], 0]));
  await reach(boss, "I'll go talk to a villager now, just to prove you wrong. Now get out of here before I really get angry with you!");
  assert.equal(sending.at(-1), 616);
});

test("every recorded head is one the chatbox takes, -1 for a thought", () => {
  const heads = require("../plugins/quests/data/the-feud-chatheads.json");
  const valid = (id) => Number.isInteger(id) && id >= -1;
  let count = 0;
  for (const [who, lines] of Object.entries(heads)) if (typeof lines === "object") for (const [text, animation] of Object.entries(lines)) {
    count++;
    assert.ok(valid(animation), `${who}: ${text}`);
  }
  assert.ok(count >= 335, String(count));
});
