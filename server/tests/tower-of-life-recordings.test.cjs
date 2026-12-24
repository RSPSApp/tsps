// Run after `yarn build`: node --test tests/tower-of-life-recordings.test.cjs
//
// Tower of Life against the public recordings in docs/quests/tower-of-life/README.md ("Public recordings"). Ticks are
// rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2's (revision 243, a normal world) where no other recording is named. Real packets, every plugin and the
// real transcripts: what is compared is what the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC = { EFFIGY: 6154, BONAFIDO: 3587, BLACK_EYE: 3596, NO_FINGERS: 3597, GUNS: 3599 };
const ITEM = { HARD_HAT: 10862, SHIRT: 10863, TROUSERS: 10864, BOOTS: 10865, BEER: 1917 };
const TOWER_DOOR = 21814, TOWER_DOOR_TILE = [2649, 3225];
const PLANT = 21924; // tol_plant4
const YARD = [2649, 3230, 0];
const PLAYER_BOX = 217, NPC_BOX = 231, HEAD_CHILD = 2;
const PIPE_MACHINE = 21943, PIPE_MACHINE_TILE = [2649, 3214], PIPE_PUZZLE = 511;
const PIPE_PARTS = [[10866, 6], [10871, 4], [10872, 5]].flatMap(([id, count]) => Array(count).fill(id));
const HAMMER = 2347, SAW = 8794;
const PIPES_RUN_SOUND = 3425;
const PIPE_STATE = "tower-of-life:pipe-puzzle";
const NO_FINGERS_ASKED_VARBIT = 3376;
const SAVED = { "quest.tower_of_life.stage-scale": 1 };
const QUIZ_ANSWERS = ["Tea", "Whistle for attention", "Your legs are getting a bit cold", "Carry on, it'll fix itself"];

before(async () => {
  h.key = "tower_of_life";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // no star goes to the world's save
  await h.setup([[2649, 3225], [3038, 4376]], { definitions: true });
});
after(h.teardown);

function builder(t, stage, { items = [], done = [], attributes = {}, dressed = false, construction = 50, at = YARD } = {}) {
  const f = h.actor(t, { at, stage, items, done, attributes: { ...SAVED, ...attributes } });
  const { Skill, Equipment, Item } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.CONSTRUCTION, construction);
  if (dressed) {
    const worn = [[Equipment.HEAD_SLOT, ITEM.HARD_HAT], [Equipment.BODY_SLOT, ITEM.SHIRT], [Equipment.LEG_SLOT, ITEM.TROUSERS], [Equipment.FEET_SLOT, ITEM.BOOTS]];
    for (const [slot, id] of worn) f.player.getEquipment().setItem(slot, new Item(id, 1));
  }
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

const beside = ([x, y, z]) => [x + 1, y, z];

/** Plays the chat on to its end or `picks`': each box as { who, head, words, stage }, the stage as the box shows. */
async function play(f, picks = []) {
  const seen = [], queue = [...picks];
  for (let i = 0, idle = 0; i < 200 && idle < 10; i++) {
    const box = h.shown(f);
    if (!box) { idle++; h.tick(f); continue; }
    idle = 0;
    if (box.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    const group = box.who === "PLAYER" ? PLAYER_BOX : NPC_BOX;
    seen.push({ who: box.who, head: f.heads[(group << 16) | HEAD_CHILD], words: box.text, stage: h.stage(f) });
    await h.continueLine(f);
  }
  return seen;
}

async function talk(f, id, picks) {
  await h.talk(f, h.spawn(f, id, beside([f.player.getLocation().getX(), f.player.getLocation().getY(), 0])));
  return play(f, picks);
}

/** The words of the last box before the stage moves and of the box it moves with. */
function moved(seen, to) {
  const at = seen.findIndex((box) => box.stage === to);
  return [seen[at - 1]?.words, seen[at]?.words];
}
const words = (seen) => seen.map((box) => box.words);

test("the quest starts as \"Sure, why not.\" is continued (243-246)", async (t) => {
  const f = builder(t, 0);
  assert.deepEqual(moved(await talk(f, NPC.EFFIGY, ["Yes."]), 2), ["Sure, why not.", "That's fantastic! Oh, I'm so pleased."]);
  assert.equal(f.messages.filter(({ text }) => /started a new quest/.test(text)).length, 1);
});

test("below 10 Construction, boosted or not, the start ends at the answer (Wiki)", async (t) => {
  const f = builder(t, 0, { construction: 9 });
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.CONSTRUCTION, 12, false);
  const seen = await talk(f, NPC.EFFIGY, ["Yes."]);
  assert.equal(h.stage(f), 0);
  assert.equal(words(seen).includes("Sure, why not."), false);
  assert.ok(f.messages.some(({ text }) => text === "You need a Construction level of 10 to start this quest."));
});

test("leaving on \"Sure, why not.\" starts nothing", async (t) => {
  const f = builder(t, 0);
  await h.talk(f, h.spawn(f, NPC.EFFIGY, beside(YARD)));
  for (let i = 0; i < 30 && h.shown(f)?.text !== "Sure, why not."; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Yes.");
    else await h.continueLine(f);
  }
  assert.equal(h.shown(f).text, "Sure, why not.");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 5);
  assert.equal(h.stage(f), 0);
});

test("Bonafido's own lines move the quest on (342, 765)", async (t) => {
  const seen = await talk(builder(t, 2), NPC.BONAFIDO);
  assert.match(moved(seen, 4)[1], /^Okay\. Come to me kitted out like a builder/);
  const quiz = await talk(builder(t, 4, { dressed: true }), NPC.BONAFIDO, QUIZ_ANSWERS);
  assert.match(moved(quiz, 6)[1], /^Cosmic! I canna see no reason/);
});

test("'No fingers' is asked with his refusal, not as the talk starts (424)", async (t) => {
  const f = builder(t, 4);
  const asked = () => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === NO_FINGERS_ASKED_VARBIT && args[1] === 1).length;
  await h.talk(f, h.spawn(f, NPC.NO_FINGERS, beside(YARD)));
  while (!h.shown(f).text.startsWith("But there's no way")) {
    assert.equal(asked(), 0, h.shown(f).text);
    await h.continueLine(f);
  }
  assert.equal(asked(), 1);
});

test("with the trousers had, a plant says so and is not searched (662)", async (t) => {
  const f = builder(t, 4, { items: [ITEM.TROUSERS], at: [2656, 3225, 0] });
  await h.clickObject(f, PLANT, [2657, 3225]);
  h.ticks(f, 8);
  const said = f.messages.map(({ text }) => text).filter((text) => !text.startsWith("You have unlocked a new music track"));
  assert.deepEqual(said, ["You already have the trousers; you don't need to get any more."]);
  assert.deepEqual(f.animations, []);
});

/** The Pipe machine's Fix answered "Yes.", its boxes continued to the puzzle: the boxes' words. */
async function buildPipes(f) {
  const boxes = [];
  await h.clickObject(f, PIPE_MACHINE, PIPE_MACHINE_TILE);
  for (let i = 0; i < 40 && f.player.getInterfaceId() !== PIPE_PUZZLE; i++) {
    const box = h.shown(f);
    if (!box) h.tick(f);
    else if (box.who === "menu") await h.choose(f, "Yes");
    else {
      boxes.push(box.text);
      f.continuedAt = f.tick;
      await h.continueLine(f);
    }
  }
  return boxes;
}

test("the pipe machine's boxes are live's, and its puzzle opens as the last is continued (1320-1340)", async (t) => {
  const f = builder(t, 8, { items: [...PIPE_PARTS, HAMMER, SAW], at: [2651, 3220, 2] });
  assert.deepEqual(await buildPipes(f), [
    "The machine appears unfinished. You're going to need some materials:",
    "6 rivets, 4 metal pipes, and 5 metal rings.",
    "You built the machine! It still needs calibrating, though.",
    "Looks like the pipes need connecting, to allow the liquid to travel further up the tower!",
  ]);
  assert.equal(f.player.getInterfaceId(), PIPE_PUZZLE);
  assert.equal(f.tick, f.continuedAt + 1);
  assert.equal(h.shown(f), null);
});

test("a placed pipe says so, and the liquid is heard as the last one locks (1427, 1503, 1719)", async (t) => {
  const f = builder(t, 8, { items: [...PIPE_PARTS, HAMMER, SAW], at: [2651, 3220, 2] });
  await buildPipes(f);
  const sender = f.player.getPacketSender(), sounds = [];
  const sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, loops, delay) => { sounds.push([id, loops, delay]); return sound(id, loops, delay); };
  const press = async (child) => {
    await f.connection.dispatch([{ type: "widget_action", widgetId: (PIPE_PUZZLE << 16) | child, groupId: PIPE_PUZZLE, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
    h.tick(f);
  };
  const state = f.player.getAttribute(PIPE_STATE);
  const last = 12, left = 17;
  state.pieces.forEach((piece, i) => { piece.placed = i !== 4; });
  Object.assign(state.pieces[4], { x: 246, y: 155, rotation: 0 });
  f.messages.length = 0;
  await press(9);
  await press(10);
  assert.deepEqual(f.messages.map(({ text }) => text), ["You've already solved that piece!", "You've already solved that piece."]);
  await press(last);
  assert.deepEqual(sounds, []);
  await press(left);
  assert.deepEqual(sounds, [[PIPES_RUN_SOUND, 3, 0]]);
  h.ticks(f, 4);
  assert.equal(h.shown(f)?.text, "The machine is working!");
});

test("the first way in speaks on the tick the door opens, and the line stays up as the player walks through (796)", async (t) => {
  const f = builder(t, 6, { dressed: true, at: [2649, 3225, 0] });
  const shut = () => h.core.MapObjects.get(TOWER_DOOR, new h.core.Location(...TOWER_DOOR_TILE, 0), null) != null;
  assert.ok(shut());
  const line = "Wow, this place looks special. Best I look around for something to fix.";
  await h.dispatch(f, { type: "object_option", id: TOWER_DOOR, x: TOWER_DOOR_TILE[0], y: TOWER_DOOR_TILE[1], clickType: 1 });
  for (let i = 0; i < 15 && h.stage(f) !== 8; i++) h.tick(f);
  assert.equal(h.shown(f)?.text, line, "the line comes on the stage's own tick");
  assert.equal(shut(), false, "and so does the open door");
  h.ticks(f, 3);
  assert.ok(f.player.getLocation().getY() < TOWER_DOOR_TILE[1], "inside");
  assert.equal(h.shown(f)?.text, line);
});
