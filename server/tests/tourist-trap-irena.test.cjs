// Run after `yarn build`: node --test tests/tourist-trap-irena.test.cjs
//
// The Tourist Trap: Irena at the Shantay Pass, the start and the end (rsprox.com c4d5249a, rev 243, ticks 14484-14534
// and 17339-17401), over real packets with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, PASS, setup, enter, has, saidAt, until, play, walk, letGo, LEAVING, QUEST_SCROLL, RATING_BOX } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const SAD_IRENA = 6233, HAPPY_IRENA = 6234, ANA = 6231;
const IRENA_TILE = [3303, 3113, 0], HAPPY_TILE = [3304, 3113, 0], ANA_TILE = [3303, 3111, 0];
const BUSY = 12393, IRENA_HAPPY = 2807, ANA_AT_PASS = 3733;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const at = (t, stage, items = [], more = {}) => enter(t, { stage, items, at: PASS, login: true, ...more });
const talk = async (f, id, tile, picks, stop) => { await h.talk(f, h.spawn(f, id, tile)); return play(f, picks, stop); };
const xp = (f, skill) => f.player.getSkillManager().getExperience(h.core.Skill[skill]);
const ANA_LINES = [/^Great! Thanks for getting me out of that mine!/, /^Oh! I nearly forgot! Here's a key/];
const THANKS = "Thank you very much for returning my daughter to me. I'm really very grateful... I would like to reward you for your bravery and daring.";
const LAST_LINE = "Okay, that's all the skills I can teach you!";
const JINGLE = 154;

test("the start: she cries in a box of its own before she speaks", async (t) => {
  const f = at(t, 0);
  const [box, line] = await talk(f, SAD_IRENA, IRENA_TILE, []);
  assert.deepEqual([box.who, box.text], ["StatementDialogue", "Irena seems to be very upset and cries as you approach her."]);
  assert.deepEqual([line.who, line.text], ["Irena", "Boo hoo! Oh dear, my only daughter...."]);
});

test("the start: the quest begins as the player asks where Ana went, not with the menu", async (t) => {
  const f = at(t, 0);
  const lines = await talk(f, SAD_IRENA, IRENA_TILE, ["What's the matter?", "Yes."]);
  const asks = lines.findIndex(({ text }) => text === "Do you have any ideas on where she may have gone?");
  assert.deepEqual([lines[asks].stage, lines[asks + 1].stage], [0, 1]);
  assert.match(lines[asks + 1].text, /^I did go looking for her myself/);
});

test("the start: walking off before that leaves the quest unstarted", async (t) => {
  const f = at(t, 0);
  await talk(f, SAD_IRENA, IRENA_TILE, ["What's the matter?", "Yes."], ({ text }) => text.startsWith("Oh thank you!"));
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 5);
  assert.equal(h.stage(f), 0);
});

/** The whole end, with what the client was sent. */
async function finish(t, stage = 26, items = ["ANA_IN_A_BARREL"], picks = ["Fletching.", "Thieving"]) {
  const f = at(t, stage, items);
  const sender = f.player.getPacketSender();
  f.scroll = [];
  for (const name of ["sendJingle", "sendItemOnInterfaces", "sendInterfacePosition", "sendInterface"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.scroll.push([name, ...args]); return send(...args); };
  }
  h.spawn(f, HAPPY_IRENA, HAPPY_TILE);
  f.lines = await talk(f, SAD_IRENA, IRENA_TILE, picks);
  return f;
}

test("the end: Ana leaves her barrel, gives the key in an item box, and each step has its stage", async (t) => {
  const f = await finish(t);
  const key = h.core.ItemIdentifiers.WROUGHT_IRON_KEY;
  const spoken = f.lines.filter(({ who }) => who !== "menu");
  assert.deepEqual(spoken.map(({ stage }) => stage), [26, 26, 26, 26, 26, 27, 27, 28, 29]);
  assert.match(spoken[2].text, ANA_LINES[0]);
  assert.match(spoken[3].text, ANA_LINES[1]);
  assert.deepEqual([spoken[4].text, spoken[4].item], ["Ana gives you a wrought iron key...", key]);
  assert.deepEqual(spoken.slice(5).map(({ text }) => text), [THANKS, "I can offer you increased knowledge in two of the following areas.", "Okay, now choose your second skill.", LAST_LINE]);
  assert.deepEqual([has(f, "ANA_IN_A_BARREL"), has(f, "WROUGHT_IRON_KEY"), h.stage(f)], [0, 1, 30]);
});

test("the end: Ana stands at the pass from her barrel to two ticks after the key, then Irena greets her", async (t) => {
  const f = at(t, 26, ["ANA_IN_A_BARREL"]);
  const happy = h.spawn(f, HAPPY_IRENA, HAPPY_TILE);
  const greeting = [];
  t.mock.method(happy, "forceChat", (text) => greeting.push([f.tick, text]));
  await talk(f, SAD_IRENA, IRENA_TILE, [], ({ text }) => ANA_LINES[0].test(text));
  assert.deepEqual([varbit(f, ANA_AT_PASS), varbit(f, IRENA_HAPPY), has(f, "ANA_IN_A_BARREL")], [1, 0, 0]);
  await play(f, [], ({ text }) => text.startsWith("Ana gives you"));
  await h.continueLine(f);
  const waved = saidAt(f, "Ana spots Irena and waves...");
  until(f, () => h.shown(f)?.text === THANKS);
  const sent = (id, value) => f.calls.find(({ name, args, tick }) => name === "sendVarbit" && args[0] === id && args[1] === value && tick >= waved)?.tick;
  assert.deepEqual([sent(IRENA_HAPPY, 1) - waved, sent(ANA_AT_PASS, 0) - waved, greeting[0][0] - waved, f.tick - waved], [0, 2, 3, 4]);
  assert.deepEqual(greeting.map(([, text]) => text), ["Hi Ana!"]);
});

test("the end: 4,650 XP in each skill chosen, said as live says it", async (t) => {
  const f = await finish(t);
  assert.deepEqual([xp(f, "FLETCHING"), xp(f, "THIEVING"), xp(f, "SMITHING")], [4650, 4650, 0]);
  assert.ok(saidAt(f, "You advance your stat in Fletching.") > 0 && saidAt(f, "You advance your stat in Thieving.") > 0);
});

test("the end: the same skill can be chosen twice", async (t) => {
  const f = await finish(t, 26, ["ANA_IN_A_BARREL"], ["Agility.", "Agility."]);
  assert.equal(xp(f, "AGILITY"), 9300);
});

test("the end: the scroll shows a bronze dart where live puts it, with its jingle and its five reward lines", async (t) => {
  const f = await finish(t);
  const model = (QUEST_SCROLL << 16) | 5;
  assert.deepEqual(f.scroll.filter(([name]) => name === "sendJingle").at(-1).slice(0, 2), ["sendJingle", JINGLE]);
  assert.deepEqual(f.scroll.find(([name, uid]) => name === "sendItemOnInterfaces" && uid === model), ["sendItemOnInterfaces", model, h.core.ItemIdentifiers.BRONZE_DART, 400]);
  assert.deepEqual(f.scroll.find(([name, uid]) => name === "sendInterfacePosition" && uid === model), ["sendInterfacePosition", model, 78, 128]);
  const rewards = [9, 10, 11, 12, 13].map((child) => f.calls.filter(({ name, args }) => name === "sendString" && args.includes((QUEST_SCROLL << 16) | child)).at(-1)?.args.find((arg) => typeof arg === "string"));
  assert.deepEqual(rewards, ["2 Quest Points", "Desert Mining Camp Access", "Ability to make Throwing Darts", "2 lots of 4,650 XP in Agility,", "Fletching, Smithing or Thieving"]);
});

const open = (f) => [f.player.getInterfaceId(), f.player.getPacketSender().getChatboxGroupId()];
const press = (f, widgetId) => f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
for (const [how, leave] of Object.entries({
  "walks off": (f) => walk(f, [3302, 3110]),
  "presses Escape": (f) => f.connection.dispatch([{ type: "interface_close" }]),
  "closes the scroll": (f) => press(f, (QUEST_SCROLL << 16) | 16),
  "closes the box": (f) => press(f, (RATING_BOX << 16) | 14),
  "picks a number": (f) => press(f, (RATING_BOX << 16) | 8),
  "clicks Irena": () => {},
})) {
  test(`the end: the rating box holds nobody, takes no line left over, and a player who ${how} is done with it`, async (t) => {
    for (const stage of [26, 29]) {
      const f = at(t, stage, stage === 26 ? ["ANA_IN_A_BARREL"] : []);
      const irena = h.spawn(f, HAPPY_IRENA, HAPPY_TILE);
      if (stage === 26) await talk(f, SAD_IRENA, IRENA_TILE, ["Fletching.", "Thieving"]);
      else { await h.talk(f, irena); await play(f); }
      const paid = [h.stage(f), xp(f, "FLETCHING"), xp(f, "THIEVING")];
      assert.deepEqual([...open(f), paid[0]], [QUEST_SCROLL, RATING_BOX, 30], `stage ${stage}`);
      letGo(f, "the scroll");
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]);
      h.ticks(f, 3);
      assert.deepEqual(open(f), [QUEST_SCROLL, RATING_BOX], "a continue of the line before it");
      await leave(f);
      h.ticks(f, 3);
      if (how !== "clicks Irena") assert.deepEqual(open(f), [-1, -1], `stage ${stage}`);
      await h.talk(f, irena);
      assert.match(h.shown(f)?.text ?? "", /^Thanks so much for returning my daughter to me\./);
      await play(f);
      assert.deepEqual([...open(f), h.stage(f), xp(f, "FLETCHING"), xp(f, "THIEVING")], [-1, -1, ...paid]);
    }
  });
}

test("a player who left the end part-way takes it up where they were, and is paid once", async (t) => {
  const freed = at(t, 26, [], { attributes: { "the-tourist-trap:ana-freed": true } });
  const irena = await talk(freed, SAD_IRENA, IRENA_TILE, []);
  assert.match(irena[0].text, /she has something else to say to you though!$/);
  const ana = await talk(freed, ANA, ANA_TILE, ["Smithing.", "Smithing."]);
  assert.match(ana[0].text, ANA_LINES[0]);
  assert.deepEqual([h.stage(freed), has(freed, "WROUGHT_IRON_KEY"), xp(freed, "SMITHING")], [30, 1, 9300]);

  const keyed = at(t, 27);
  await talk(keyed, HAPPY_IRENA, HAPPY_TILE, ["Smithing.", "Agility."]);
  assert.deepEqual([h.stage(keyed), xp(keyed, "SMITHING"), xp(keyed, "AGILITY")], [30, 4650, 4650]);

  const once = at(t, 28);
  await talk(once, HAPPY_IRENA, HAPPY_TILE, ["Agility."]);
  assert.deepEqual([h.stage(once), xp(once, "AGILITY")], [30, 4650]);

  const both = at(t, 29);
  assert.deepEqual(await talk(both, HAPPY_IRENA, HAPPY_TILE, []), [], "nothing is said again (8292afa5 ticks 7078-7081)");
  assert.equal(h.stage(both), 30);
});

test("Ana dropped before her line is continued stops the end with nothing changed", async (t) => {
  const f = at(t, 26, ["ANA_IN_A_BARREL"]);
  await talk(f, SAD_IRENA, IRENA_TILE, [], ({ text }) => /You show Irena the barrel/.test(text));
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.ANA_IN_A_BARREL, 1);
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "WROUGHT_IRON_KEY"), varbit(f, ANA_AT_PASS)], [26, 0, 0]);
});

for (const [how, leave] of Object.entries(LEAVING)) {
  test(`Ana's goodbye: a player who ${how} on any of its ticks keeps the key and can go on`, async (t) => {
    for (let ticks = 0; ticks < 4; ticks++) {
      const f = at(t, 26, ["ANA_IN_A_BARREL"]);
      await talk(f, SAD_IRENA, IRENA_TILE, [], ({ text }) => text.startsWith("Ana gives you"));
      await h.continueLine(f);
      h.ticks(f, ticks);
      leave(f);
      h.ticks(f, 10);
      assert.deepEqual([h.stage(f), has(f, "WROUGHT_IRON_KEY"), varbit(f, BUSY), f.player.getMovementQueue().isMovementBlocked()], [27, 1, 0, false], `tick ${ticks}`);
    }
  });
}
