// Run after `yarn build`: node --test tests/cold-war-stuck-talks.test.cjs
// Cold War's two talks that set a stage and go on: the zoo penguin (40, then 45 with the report) and the debriefing (95, then
// 100). Broken off in between they can be had again, and a lost zoo report can be asked for. Real packets, dialogue and plugins.
// Menus and lines: rsprox.com 07d147fd384b410589451d29498965ee t1150-1151, t1846, t2128-2133 and 300c2e36841f43ea9c1ae44288bc0a0e t2221-2224.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const SUIT = 10595, PENGUIN = 846, LARRY = { ZOO: 827, ICEBERG: 829 }, ZOO_PENGUIN = 845, AGENT = 841;
const REPORT = { ZOO: 10597, LUMBRIDGE: 10598, FAKE: 10599 };
const ZOO = [2595, 3266, 0], ICEBERG = [2666, 3985, 1], ROOM = [2650, 10384, 0];
const COD = 341, HAMMER = 2347;
const MOVES = [4, 1, 6];
const LOST = "I lost your mission report. Can I have another?";
const BANKED = "You have the report in your bank. How did you get a bank account comrade?";
const CARELESS = "Do not be so careless again, comrade. What if our reports fell into the wrong hands?";
const NO_REPORT = "You do not have the Zoo mission report.";

let codec;
require("../plugins/persistence/JsonPlayerPersistence.plugin").register({
  getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
  setPlayerPersistence: (backend) => { codec = backend; }, log() {},
});

before(async () => {
  h.key = "cold_war";
  h.tick = h.worldTick;
  await h.setup([[2660, 3989], [2595, 3266], [2650, 10384], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

const pack = (f) => f.player.getInventory();
const reports = (f) => Object.values(REPORT).map((id) => pack(f).getAmount(id));
const open = (f) => h.shown(f) !== null;
const flights = (f) => Number(f.player.getAttribute("cold-war:flights")) || 0;

function login(f) {
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.ticks(f, 2);
}
function actor(t, stage, { at = ZOO, carry = [], done = ["between_a_rock", "enlightened_journey"] } = {}) {
  const f = h.actor(t, { stage, at, done, attributes: { "cold-war:save-version": 2, "cold-war:greeting": MOVES.join(","), "cold-war:kgp": 1 } });
  for (const id of carry) pack(f).adds(id, 1);
  login(f);
  return f;
}
/** The player logs out for good, and a new one comes in from the save. */
function relog(t, f) {
  f.player.onLogout();
  const data = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const g = h.actor(t, { at: ZOO, done: [] });
  codec.hydratePlayerSave(JSON.parse(data, codec.reviver.bind(codec))).applyToPlayer(g.player);
  login(g);
  return g;
}
function go(f, [x, y, z]) {
  f.player.moveTo(new h.core.Location(x, y, z));
  h.ticks(f, 2);
}
/** Into the suit by Larry's Tuxedo-time, at the zoo or on the iceberg. */
async function dress(f, place = ZOO) {
  go(f, place);
  if (f.player.getNpcTransformationId() === PENGUIN) return;
  if (!pack(f).getAmount(SUIT)) pack(f).adds(SUIT, 1);
  await h.talk(f, h.spawn(f, place === ZOO ? LARRY.ZOO : LARRY.ICEBERG, [place[0], place[1] - 1, place[2]]), 3);
  for (let i = 0; i < 40 && f.player.getNpcTransformationId() !== PENGUIN; i++) open(f) ? await h.continueLine(f) : h.tick(f);
  assert.equal(f.player.getNpcTransformationId(), PENGUIN, "in the suit");
  h.ticks(f, 2);
}
const toPenguin = async (f) => { go(f, ZOO); await h.talk(f, h.spawn(f, ZOO_PENGUIN, [ZOO[0] + 1, ZOO[1], 0])); };
const toAgent = async (f) => { go(f, ROOM); await h.talk(f, h.spawn(f, AGENT, [ROOM[0] + 1, ROOM[1], 0])); };

/** Goes on with the talk, the greeting included, until `until` or its end. Returns what was shown. */
async function play(f, picks = [], until = () => false) {
  const said = [], queue = [...picks], moves = [...MOVES];
  for (let i = 0, idle = 0; i < 200 && idle < 8 && !until(f); i++) {
    const line = h.shown(f);
    idle = line ? 0 : idle + 1;
    if (line && said.at(-1) !== line.text) said.push(line.text);
    if (line?.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else if (line) await h.continueLine(f);
    else if (f.player.getPacketSender().getVarbit(3308) === 1) {
      const child = moves.shift();
      await h.dispatch(f, { type: "widget_action", widgetId: (223 << 16) | child, groupId: 223, childId: child, buttonNum: 1, opId: 1, slot: -1 });
    } else h.tick(f);
  }
  return said;
}
const say = async (f, to, picks) => { await to(f); return play(f, picks); };
const escape = async (f) => { await h.dispatch(f, { type: "interface_close" }); h.ticks(f, 3); };

/** How a talk is broken off; each returns the player who goes on. */
const BREAKS = {
  "a step away": async (t, f) => {
    const at = f.player.getLocation();
    await h.dispatch(f, { type: "move", worldX: at.getX() - 1, worldY: at.getY(), modifierFlags: 0, run: false });
    h.ticks(f, 3);
    return f;
  },
  "a death": async (t, f) => {
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 20);
    return f;
  },
  "a bank opened over it": async (t, f) => {
    f.player.getBank(0).open();
    h.ticks(f, 2);
    await escape(f);
    return f;
  },
  "a logout, then a login from the save": async (t, f) => relog(t, f),
};

for (const [how, breakOff] of Object.entries(BREAKS)) {
  test(`the zoo penguin, greeted but broken off by ${how}, gives the report on the next talk`, async (t) => {
    let boxes = 0;
    for (let box = 0; box < 40; box++) {
      let f = actor(t, 35);
      await dress(f);
      await toPenguin(f);
      await play(f, [], () => h.stage(f) === 40 && open(f));
      for (let i = 0; i < box && h.stage(f) === 40; i++) await h.continueLine(f);
      if (h.stage(f) !== 40) break;
      boxes++;
      f = await breakOff(t, f);
      assert.equal(h.stage(f), 40);
      assert.equal(open(f), false);
      assert.deepEqual(reports(f), [0, 0, 0]);
      await dress(f);
      const said = await say(f, toPenguin);
      assert.equal(said[0], "Welcome comrade. Now we may speak properly.", `box ${box}: no second greeting`);
      assert.deepEqual([h.stage(f), reports(f), flights(f)], [45, [1, 0, 0], 3], `box ${box}`);
    }
    assert.ok(boxes >= 15, `${boxes} boxes`);
  });

  test(`the debriefing, broken off by ${how} with the reports handed in, goes on with the next talk`, async (t) => {
    let boxes = 0;
    for (let box = 0; box < 40; box++) {
      let f = actor(t, 90, { at: ICEBERG, carry: Object.values(REPORT) });
      await dress(f, ICEBERG);
      await toAgent(f);
      await play(f, [], () => h.stage(f) === 95 && open(f));
      for (let i = 0; i < box && h.stage(f) === 95; i++) await h.continueLine(f);
      if (h.stage(f) !== 95) break;
      boxes++;
      f = await breakOff(t, f);
      assert.equal(h.stage(f), 95);
      assert.deepEqual(reports(f), [0, 0, 0]);
      await dress(f, ICEBERG);
      const said = await say(f, toAgent);
      assert.equal(said[0], "Hmm, these reports are...intriguing.", `box ${box}`);
      assert.equal(h.stage(f), 100, `box ${box}`);
    }
    assert.ok(boxes >= 10, `${boxes} boxes`);
  });
}

test("saves already at 40 and at 95 go on after a login", async (t) => {
  const zoo = relog(t, actor(t, 40));
  await dress(zoo);
  await say(zoo, toPenguin);
  assert.deepEqual([h.stage(zoo), reports(zoo)], [45, [1, 0, 0]]);
  const base = relog(t, actor(t, 95, { at: ICEBERG }));
  await dress(base, ICEBERG);
  await say(base, toAgent);
  assert.equal(h.stage(base), 100);
});

/** The penguin's menu without the report, stage by stage. Recorded: 50 and 90; with the report: 50. */
const MENUS = {
  45: ["Why do I need to go to Lumbridge?", "Where is the outpost?"],
  50: ["The penguins in Lumbridge refuse to talk to me.", "Where is the outpost?"],
};
for (let stage = 45; stage <= 90; stage += 5) {
  test(`a save at ${stage} without the zoo report gets one from the zoo penguin, and only one`, async (t) => {
    const f = relog(t, actor(t, stage));
    await dress(f);
    const menu = [LOST, ...(MENUS[stage] ?? ["Never mind."])].join("|");
    assert.deepEqual(await say(f, toPenguin, [LOST]), ["Yes, comrade?", menu, LOST, CARELESS]);
    assert.deepEqual([h.stage(f), reports(f)], [stage, [1, 0, 0]]);
    assert.deepEqual(await say(f, toPenguin), ["Yes, comrade?", MENUS[stage]?.join("|") ?? "Never mind."], "carried: no such option");
    await escape(f);
    assert.deepEqual(reports(f), [1, 0, 0]);
  });
}

test("no report is offered before the penguin gave one or once they are handed in", async (t) => {
  for (const stage of [95, 100, 110, 135]) {
    const f = actor(t, stage);
    await dress(f);
    assert.deepEqual(await say(f, toPenguin), ["Yes, comrade?", "Never mind."], `stage ${stage}`);
  }
});

test("a report in the bank is not given twice: the recorded answer, with its recorded heads", async (t) => {
  for (const stage of [50, 90]) {
    const f = actor(t, stage), sender = f.player.getPacketSender(), heads = [], send = sender.sendInterfaceAnimation.bind(sender);
    sender.sendInterfaceAnimation = (component, animation) => (heads.push(animation?.getId?.() ?? animation), send(component, animation));
    f.player.getBank(3).adds(REPORT.ZOO, 1);
    await dress(f);
    await toPenguin(f);
    await play(f, [LOST], () => h.shown(f)?.text === LOST);
    assert.equal(heads.at(-1), 5665, "peng_chat_sad");
    await h.continueLine(f);
    assert.equal(h.shown(f).text, BANKED);
    assert.equal(heads.at(-1), 5662, "peng_chat_quizzical");
    await play(f);
    assert.deepEqual([h.stage(f), reports(f), h.core.Bank.owns(f.player, REPORT.ZOO)], [stage, [0, 0, 0], true]);
  }
});

test("the other options still do their work next to the new one", async (t) => {
  const f = actor(t, 50, { carry: [COD] });
  await dress(f);
  await say(f, toPenguin, ["The penguins in Lumbridge refuse to talk to me.", "I must have left the outpost before they gave out the phrase.", "Sure!"]);
  assert.deepEqual([h.stage(f), pack(f).getAmount(COD), reports(f)], [55, 0, [0, 0, 0]]);
  assert.deepEqual(await say(f, toPenguin, ["Never mind."]), ["Yes, comrade?", `${LOST}|Never mind.`, "Never mind."]);
  assert.deepEqual(reports(f), [0, 0, 0]);
});

test("a full pack at the report, as on main, moves the quest on; the report comes once there is room", async (t) => {
  const f = actor(t, 40);
  await dress(f);
  const bars = pack(f).getFreeSlots();
  for (let i = 0; i < bars; i++) pack(f).adds(HAMMER, 1);
  await say(f, toPenguin);
  assert.deepEqual([h.stage(f), reports(f)], [45, [0, 0, 0]]);
  const told = () => f.messages.filter(({ text }) => text === "You couldn't hold all those items.").length;
  assert.equal(told(), 1);
  await say(f, toPenguin, [LOST]);
  assert.deepEqual([reports(f), told()], [[0, 0, 0], 2], "still full");
  pack(f).deleteNumber(HAMMER, 1);
  await say(f, toPenguin, [LOST]);
  assert.deepEqual([h.stage(f), reports(f), pack(f).getFreeSlots()], [45, [1, 0, 0], 0]);
});

test("the debriefing names the missing zoo report, and the quest goes on once it is fetched", async (t) => {
  const f = relog(t, actor(t, 90, { at: ICEBERG, carry: [REPORT.LUMBRIDGE, REPORT.FAKE] }));
  await dress(f, ICEBERG);
  assert.equal((await say(f, toAgent)).at(-1), NO_REPORT);
  assert.deepEqual([h.stage(f), reports(f)], [90, [0, 1, 1]]);
  await dress(f);
  await say(f, toPenguin, [LOST]);
  await dress(f, ICEBERG);
  await say(f, toAgent);
  assert.deepEqual([h.stage(f), reports(f)], [100, [0, 0, 0]]);
});

test("the last line answered twice in one tick gives one report", async (t) => {
  const f = actor(t, 60);
  await dress(f);
  await toPenguin(f);
  await play(f, [LOST], () => h.shown(f)?.text === CARELESS);
  const answer = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([answer, { ...answer }]);
  h.ticks(f, 3);
  assert.deepEqual(reports(f), [1, 0, 0]);
});
