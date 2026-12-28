// Run after `yarn build`: node --test tests/tower-of-life-recordings.test.cjs
//
// Tower of Life against the public recordings in docs/quests/tower-of-life/README.md ("Public recordings"). Ticks are
// rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2's (revision 243, a normal world) where no other recording is named. Real packets, every plugin and the
// real transcripts: what is compared is what the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { ChatTextLayout } = require("../dist/game/model/dialogues/ChatTextLayout");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const RECORDED = require("./fixtures/tower-of-life-recorded-talks.json");

const NPC = { EFFIGY: 6154, BONAFIDO: 3587, BLACK_EYE: 3596, NO_FINGERS: 3597, GUNS: 3599 };
const ITEM = { HARD_HAT: 10862, SHIRT: 10863, TROUSERS: 10864, BOOTS: 10865, BEER: 1917 };
const TOWER_DOOR = 21814, TOWER_DOOR_TILE = [2649, 3225];
const PLANT = 21924; // tol_plant4
const YARD = [2649, 3230, 0];
const PLAYER_BOX = 217, NPC_BOX = 231, HEAD_CHILD = 2, WORDS_CHILD = 6;
const DEFAULT_HEAD = 589;
const NAME = "[player name]", BREAK = "<br>";
const CAGED = 6155, FREED = 3588; // the Homunculus at the top of the tower and in the dungeon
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
    assert.equal(asked(), 0, h.shown(f)?.text);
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

const TOP_LADDER = 17974, TOP_LADDER_TILE = [2647, 3221];
const MAGIC_MAGIC_MAGIC = 235, CREATURE_CRUELTY = 234;
const CRY_SOUND = 3424, HOMUNCULUS = 3589, HOMUNCULUS_FREE = 3590;
const FADE_GROUP = 174, FADE_SCRIPT = 948;
const MACHINE_WORKS = 2;
const MACHINES_WORKING = { "quest.tower_of_life.pressure": MACHINE_WORKS, "quest.tower_of_life.pipe": MACHINE_WORKS, "quest.tower_of_life.cage": MACHINE_WORKS };

/** What a scene sends besides its boxes: { tick, what, value } for songs, sounds and the screen's fades out and in. */
function watchScene(f) {
  const sender = f.player.getPacketSender(), sent = [];
  const wrap = (name, note) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      const seen = note(...args);
      if (seen) sent.push({ tick: f.tick, what: seen[0], value: seen[1] });
      return original(...args);
    };
  };
  wrap("sendSong", (track) => ["song", track]);
  wrap("sendSound", (id) => ["sound", id]);
  wrap("mountSubInterface", (uid, group, type, { postScripts = [] } = {}) => {
    const script = group === FADE_GROUP && postScripts.find(({ scriptId }) => scriptId === FADE_SCRIPT);
    return script ? ["fade", script.args[1] === 255 ? "out" : "in"] : null;
  });
  return sent;
}
const valuesOf = (sent, what) => sent.filter((entry) => entry.what === what).map(({ value }) => value);

/** The harness sends no NPC updates, so the player's local list is filled with the scene's own actors here. */
function seeActors(f) {
  const local = f.player.getLocalNpcs();
  for (const npc of h.core.World.getNpcs()) {
    if (npc?.__questSceneOwner === f.player && !local.includes(npc)) local.push(npc);
  }
  return local;
}

/** Continues to the box with `text`; the box is up on return. */
async function readTo(f, text) {
  for (let i = 0; i < 400; i++) {
    seeActors(f);
    const box = h.shown(f);
    if (box?.text === text) return;
    if (box) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never came; said ${JSON.stringify(f.said.slice(-4))}`);
}

/** Continues `text` and waits for the next box: the sounds and fades sent and the box, in ticks from the continue. */
async function continued(f, sent, text) {
  await readTo(f, text);
  sent.length = 0;
  const from = f.tick + 1;
  await h.continueLine(f);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  return { sent: sent.filter(({ what }) => what !== "song").map(({ tick, what, value }) => [tick - from, what, value]), shown: [f.tick - from, h.shown(f)?.text], stage: h.stage(f) };
}

test("Effigy's alchemists go up: the fade on the continue, tol_prog 10 and the last line two ticks on (2102-2104)", async (t) => {
  const f = builder(t, 8, { attributes: MACHINES_WORKING });
  const sent = watchScene(f);
  await h.talk(f, h.spawn(f, NPC.EFFIGY, beside(YARD)));
  assert.deepEqual(await continued(f, sent, "Wait! What about-"), {
    sent: [[0, "fade", "out"], [2, "fade", "in"]],
    shown: [2, "Why does nobody listen? Best if I follow them, I suppose."],
    stage: 10,
  });
});

test("the creation: its cry, the form that breaks the cage and the way out (2251-2257, 2339, 2352-2360)", async (t) => {
  const f = builder(t, 10, { at: [2646, 3221, 2] });
  const sent = watchScene(f);
  await h.clickObject(f, TOP_LADDER, TOP_LADDER_TILE);
  assert.deepEqual(await continued(f, sent, "Beautiful."), {
    sent: [[2, "sound", CRY_SOUND]], shown: [6, "It can talk! A real success."], stage: 10,
  });
  const homunculus = seeActors(f).find((npc) => npc.getId() === HOMUNCULUS);
  const form = () => homunculus.getNpcTransformationId();
  await readTo(f, "Arghhh!");
  assert.notEqual(form(), HOMUNCULUS_FREE);
  await readTo(f, "Oh no...");
  assert.equal(form(), HOMUNCULUS_FREE);
  assert.deepEqual(await continued(f, sent, "Flee for your lives!"), {
    sent: [[0, "fade", "out"], [5, "fade", "in"]],
    shown: [5, "They've run away. I must go confront those alchemists downstairs."],
    stage: 11,
  });
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [2648, 3221, 2]);
});

test("the Homunculus is heard in its cage (2502, 2507, 2545)", async (t) => {
  const f = builder(t, 12, { at: [2649, 3220, 3] });
  const sent = watchScene(f);
  await h.talk(f, h.spawn(f, CAGED, [2649, 3219, 3]));
  const heard = [];
  for (let i = 0; i < 40 && h.stage(f) === 12; i++) {
    const text = h.shown(f)?.text;
    if (valuesOf(sent, "sound").includes(CRY_SOUND)) heard.push(text);
    sent.length = 0;
    if (text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.deepEqual(heard, ["Leeet mwwe free. Argyyghh.", "Lieees. Grahhh", "No so sure it is easy to do. No one canna 'elp. Arghhh."]);
});

test("upstairs plays Magic Magic Magic, Creature Cruelty from the climb and the yard's own once the mind is fixed (979-2620)", async (t) => {
  const f = builder(t, 8, { at: [2651, 3220, 2] });
  const sent = watchScene(f);
  const heardAt = (stage, tile) => {
    if (stage !== h.stage(f)) h.quest().setStage(f.player, stage);
    f.player.setLocation(new h.core.Location(...tile));
    h.ticks(f, 2);
    return f.player.getSession().lastMusicTrack;
  };
  const FIRST = [2653, 3218, 1], SECOND = [2651, 3220, 2], TOP = [2648, 3221, 3];
  assert.deepEqual([heardAt(8, SECOND), heardAt(8, FIRST), heardAt(10, SECOND)], [235, 235, 235]);
  assert.equal(valuesOf(sent, "song").includes(CREATURE_CRUELTY), false);
  assert.ok(valuesOf(sent, "song").includes(MAGIC_MAGIC_MAGIC));
  sent.length = 0;
  h.quest().setStage(f.player, 10);
  f.player.setLocation(new h.core.Location(2646, 3221, 2));
  h.tick(f);
  await h.clickObject(f, TOP_LADDER, TOP_LADDER_TILE);
  await readTo(f, "They've run away. I must go confront those alchemists downstairs.");
  await h.continueLine(f);
  assert.deepEqual(valuesOf(sent, "song"), [CREATURE_CRUELTY]);
  assert.deepEqual([heardAt(11, SECOND), heardAt(12, FIRST), heardAt(14, TOP)], [234, 234, 234]);
});

test("after the quest the yard's song plays on upstairs to its end, then the land around's do (Wiki: Work Work Work)", (t) => {
  const f = builder(t, 18, { at: [2646, 3220, 0] });
  settleAreaBeforeMusic(f);
  h.ticks(f, 2);
  const session = f.player.getSession(), sent = watchScene(f);
  assert.equal(songOf(f), WORK_WORK_WORK);
  const climb = (z) => { f.player.setLocation(new h.core.Location(2651, 3220, z)); h.ticks(f, 3); };
  climb(1);
  climb(2);
  assert.equal(songOf(f), WORK_WORK_WORK);
  assert.deepEqual(valuesOf(sent, "song"), [], "nothing starts on the way up");
  // Its end, brought forward: the same step the session takes when the track's length is over.
  assert.ok(session.musicTrackEndsAt > 0, "it still ends");
  session.musicTrackEndsAt = 0;
  h.ticks(f, 4);
  const next = songOf(f);
  assert.ok(AROUND_THE_YARD.includes(next), `Upcoming or Ballad of Enchantment, not ${next}`);
  climb(1);
  assert.equal(songOf(f), next, "it plays on from floor to floor");
  climb(0);
  assert.equal(songOf(f), WORK_WORK_WORK, "and the yard has its own");
});

test("a login upstairs after the quest starts either of the songs of the land around (Wiki: Work Work Work)", (t) => {
  for (const [draw, song] of [[0, AROUND_THE_YARD[1]], [0.99, AROUND_THE_YARD[0]]]) {
    const f = builder(t, 18, { at: [2651, 3220, 2] });
    settleAreaBeforeMusic(f);
    const random = t.mock.method(Math, "random", () => draw);
    h.ticks(f, 2);
    random.mock.restore();
    assert.equal(songOf(f), song);
  }
});

const WORK_WORK_WORK = 237, MUTANT_MEDLEY = 236, AROUND_THE_YARD = [70, 152]; // Upcoming, Ballad of Enchantment
const STAIRS_UP = 21871, STAIRS_DOWN = 21872, LADDER_DOWN = 17975;
/** The tower's stairs and ladders by the floors they join: the object and its tile. */
const FLIGHTS = {
  "0>1": [STAIRS_UP, [2644, 3219]], "1>2": [STAIRS_UP, [2652, 3219]], "2>3": [TOP_LADDER, TOP_LADDER_TILE],
  "3>2": [LADDER_DOWN, TOP_LADDER_TILE], "2>1": [STAIRS_DOWN, [2652, 3219]], "1>0": [STAIRS_DOWN, [2644, 3219]],
};
const placeOf = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const songOf = (f) => f.player.getSession().lastMusicTrack;

/** The server's order: a player's area is settled after the climb and before the music goes out (Player.process); the harness settles it first. */
function settleAreaBeforeMusic(f) {
  const session = f.player.getSession(), flush = session.flushClient.bind(session);
  session.flushClient = (tick) => {
    AreaManager.process(f.player);
    return flush(tick);
  };
}

/** Takes the flight from the player's floor to floor `to`, by its real click, and waits until they are there. */
async function takeFlight(f, to) {
  const [id, [x, y]] = FLIGHTS[`${placeOf(f)[2]}>${to}`];
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
  for (let i = 0; i < 25 && placeOf(f)[2] !== to; i++) h.tick(f);
  assert.equal(placeOf(f)[2], to, `on floor ${to}`);
}

// Each floor as the player arrives on it, in the order both recordings have them: tol_prog, the floor, the song, and the
// ticks in f82409b7009a44c5a18eb9b3e21e8fa2 and 0aa6caa37b274465b89edc1f63b2a2e1. Where a recording has more visits of the same kind, the first is named.
const VISITS = [
  [8, 1, MAGIC_MAGIC_MAGIC, 979, 6086], [8, 0, WORK_WORK_WORK, 1081, 6180], [8, 1, MAGIC_MAGIC_MAGIC, 1302, 6394],
  [8, 2, MAGIC_MAGIC_MAGIC, 1313, 6409], [8, 1, MAGIC_MAGIC_MAGIC, 1733, 6838], [8, 0, WORK_WORK_WORK, 1749, 6853],
  [8, 1, MAGIC_MAGIC_MAGIC, 1880, 6986], [8, 2, MAGIC_MAGIC_MAGIC, 1891, 7003], [8, 3, MAGIC_MAGIC_MAGIC, 1903, 7016],
  [8, 2, MAGIC_MAGIC_MAGIC, 2040, 7150], [8, 1, MAGIC_MAGIC_MAGIC, 2047, 7157], [8, 0, WORK_WORK_WORK, 2058, 7168],
  [10, 1, MAGIC_MAGIC_MAGIC, 2133, 7237], [10, 2, MAGIC_MAGIC_MAGIC, 2148, 7249],
  // here the climb, the creation and the flight: the next test
  [11, 1, CREATURE_CRUELTY, 2369, 7452], [11, 0, WORK_WORK_WORK, 2380, 7468],
  [12, 1, CREATURE_CRUELTY, 2478, 7559], [12, 2, CREATURE_CRUELTY, 2486, 7575], [12, 3, CREATURE_CRUELTY, 2497, 7586],
];

test("every floor's song on every way up and down before the descent, as both recordings have them (979-2497)", async (t) => {
  const f = builder(t, 8, { at: [2646, 3220, 0], attributes: MACHINES_WORKING });
  settleAreaBeforeMusic(f);
  h.ticks(f, 2);
  assert.equal(songOf(f), WORK_WORK_WORK);
  const sent = watchScene(f);
  for (const [stage, floor, song, first, second] of VISITS) {
    const where = `tol_prog ${stage}, floor ${floor} (${first}; ${second})`;
    if (h.stage(f) !== stage) {
      h.quest().setStage(f.player, stage);
      h.ticks(f, 2);
    }
    const before = songOf(f);
    sent.length = 0;
    await takeFlight(f, floor);
    h.ticks(f, 2);
    assert.equal(songOf(f), song, where);
    assert.deepEqual(valuesOf(sent, "song"), before === song ? [] : [song], `${where}: no other song on the way`);
  }
});

test("the climb starts Creature Cruelty on the click's tick, and it plays on through the creation and the flight (2159-2355)", async (t) => {
  const f = builder(t, 10, { at: [2646, 3221, 2] });
  h.ticks(f, 2);
  assert.equal(songOf(f), MAGIC_MAGIC_MAGIC);
  const sent = watchScene(f);
  await h.dispatch(f, { type: "object_option", id: TOP_LADDER, x: TOP_LADDER_TILE[0], y: TOP_LADDER_TILE[1], clickType: 1 });
  for (let i = 0; i < 5 && !sent.length; i++) h.tick(f);
  const start = sent.find(({ what }) => what === "fade")?.tick;
  assert.deepEqual(sent.filter(({ what }) => what === "song"), [{ tick: start, what: "song", value: CREATURE_CRUELTY }], "with the fade out");
  await readTo(f, "They've run away. I must go confront those alchemists downstairs.");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.deepEqual([placeOf(f), h.stage(f), songOf(f)], [[2648, 3221, 2], 11, CREATURE_CRUELTY]);
  assert.deepEqual(valuesOf(sent, "song"), [CREATURE_CRUELTY], "nothing else started");
});

test("the way down from the mended mind: Creature Cruelty on floors 3 and 2, the yard's own from floor 1 (2597, 2612, 2620; 0aa6caa3 7662, 7675, 7682)", async (t) => {
  const f = builder(t, 12, { at: [2649, 3220, 3] });
  settleAreaBeforeMusic(f);
  h.ticks(f, 2);
  const sent = watchScene(f);
  await h.talk(f, h.spawn(f, CAGED, [2649, 3219, 3]));
  const answers = [...MAGIC_ANSWERS];
  for (let i = 0; i < 200 && !h.shown(f)?.text?.startsWith("Easy. You run down"); i++) {
    const box = h.shown(f);
    if (!box) h.tick(f);
    else if (box.who === "menu") await h.choose(f, answers.shift());
    else await h.continueLine(f);
  }
  assert.equal(h.stage(f), 16, "the mind is in order (2597)");
  h.ticks(f, 3);
  assert.equal(songOf(f), CREATURE_CRUELTY, "floor 3, the line still up");
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(songOf(f), CREATURE_CRUELTY, "floor 3, the talk over");
  await takeFlight(f, 2);
  h.ticks(f, 3);
  assert.equal(songOf(f), CREATURE_CRUELTY, "floor 2 (2612)");
  assert.deepEqual(valuesOf(sent, "song"), [], "no song started above floor 1");
  await takeFlight(f, 1);
  assert.equal(songOf(f), WORK_WORK_WORK, "floor 1, on arrival (2620)");
  await takeFlight(f, 0);
  h.ticks(f, 2);
  assert.equal(songOf(f), WORK_WORK_WORK, "the ground floor (2634)");
  assert.deepEqual(valuesOf(sent, "song"), [WORK_WORK_WORK], "one change on the whole way");
});

test("under the tower plays Mutant Medley (2750; 0aa6caa3 7799)", (t) => {
  const f = builder(t, 17, { at: [3038, 4376, 0] });
  h.ticks(f, 2);
  assert.equal(songOf(f), MUTANT_MEDLEY);
});

test("the completion's jingle and scroll model (2791)", async (t) => {
  const f = builder(t, 17, { at: [3041, 4394, 0] });
  const sender = f.player.getPacketSender(), jingles = [];
  const jingle = sender.sendJingle.bind(sender);
  sender.sendJingle = (id, lengthMs) => { jingles.push([id, lengthMs]); return jingle(id, lengthMs); };
  const placed = [];
  const place = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (...args) => { placed.push(args); return place(...args); };
  await talk(f, FREED);
  assert.equal(h.stage(f), 18);
  assert.deepEqual(jingles[0], [152, 6325]);
  const model = f.calls.find(({ name, args }) => name === "sendItemOnInterfaces" && args[1] === ITEM.SHIRT);
  assert.deepEqual(model?.args, [(153 << 16) | 5, ITEM.SHIRT, 400]);
  assert.deepEqual(placed, [[(153 << 16) | 5, 78, 128]]);
});

/** Plays the chat on, answering menus with `picks`: every speaking box as the client is sent it, [speaker, words, head]. */
async function boxesOf(f, picks = []) {
  const seen = [], queue = [...picks];
  for (let i = 0, idle = 0; i < 400 && idle < 40; i++) {
    seeActors(f);
    const box = h.shown(f);
    if (!box) { idle++; h.tick(f); continue; }
    idle = 0;
    if (box.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (box.who === "PLAYER" || box.npcId !== undefined) {
      const group = box.who === "PLAYER" ? PLAYER_BOX : NPC_BOX;
      const sent = f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === ((group << 16) | WORDS_CHILD));
      seen.push([box.who === "PLAYER" ? "player" : box.who, sent?.args[0], f.heads[(group << 16) | HEAD_CHILD]]);
    }
    await h.continueLine(f);
  }
  return seen;
}

/** How each recorded talk is reached here: the actor, the talk's start and the menus' answers. */
const near = (f, id, [x, y, z] = YARD) => h.talk(f, h.spawn(f, id, [x + 1, y, z]));
const MAGIC_ANSWERS = [
  "With the aid of 5 fire runes.", "With the help of the magical dragonstones!", "Runecraft, enchant jewellery, perform alchemy.",
  "Turn them into bananas or peaches!", "Depends where you are headed, but teleport spells are a safe bet.",
  "Yes, you can make magic potions to boost your skills.", "By harnessing the power of the gods!",
];
const LOGIC_ANSWERS = [
  "Get some logs and a tinderbox.", "By ignition of gas in their belly as they exhale.", "Fletching, Crafting, Smithing.", "Bury them.",
  "Run, run as fast as you can.", "People mix together ingredients in vials. The nutrients will help you.",
  "Take some essence to an altar and use a talisman.",
];
const TALKS = {
  "Effigy's start": [(t) => builder(t, 0, { done: ["making_history"] }), (f) => near(f, NPC.EFFIGY), ["Yes."]],
  "Bonafido's offer": [(t) => builder(t, 2), (f) => near(f, NPC.BONAFIDO)],
  "'Black-eye' and the hard hat": [(t) => builder(t, 4), (f) => near(f, NPC.BLACK_EYE), ["Three", "Torn curtains", "10 clay pieces"]],
  "'No fingers' and the boots": [(t) => builder(t, 4), (f) => near(f, NPC.NO_FINGERS)],
  "'The Guns' and the shirt": [(t) => builder(t, 4, { items: [ITEM.BEER] }), (f) => near(f, NPC.GUNS)],
  "Bonafido's quiz": [(t) => builder(t, 4, { dressed: true }), (f) => near(f, NPC.BONAFIDO), QUIZ_ANSWERS],
  "the first way in": [(t) => builder(t, 6, { dressed: true, at: [2649, 3225, 0] }), (f) => h.clickObject(f, TOWER_DOOR, TOWER_DOOR_TILE)],
  "the hand-off": [(t) => builder(t, 8, { attributes: MACHINES_WORKING }), (f) => near(f, NPC.EFFIGY)],
  "the creation": [(t) => builder(t, 10, { at: [2646, 3221, 2] }), (f) => h.clickObject(f, TOP_LADDER, TOP_LADDER_TILE)],
  "confronting Effigy": [(t) => builder(t, 11), (f) => near(f, NPC.EFFIGY)],
  "the Homunculus's mind": [(t) => builder(t, 12, { at: [2649, 3220, 3] }), (f) => near(f, CAGED, [2649, 3219, 3]), MAGIC_ANSWERS],
  "the scare": [(t) => builder(t, 16), (f) => near(f, NPC.EFFIGY)],
  "the dungeon": [(t) => builder(t, 17, { at: [3041, 4394, 0] }), (f) => near(f, FREED, [3041, 4394, 0])],
};

for (const [name, { recording, ticks, lines }] of Object.entries(RECORDED)) {
  test(`${name}: every box and chat head as recorded (${recording} ${ticks.join("-")})`, async (t) => {
    const [actor, start, picks] = TALKS[name];
    const f = actor(t);
    await start(f);
    // A line with the player's name wraps by its length, so its breaks are not compared.
    const own = (words) => words.includes(f.player.getUsername())
      ? words.replaceAll(BREAK, " ").replaceAll(f.player.getUsername(), NAME)
      : words.split(BREAK).flatMap((part) => ChatTextLayout.wrap(part)).join(BREAK);
    const named = (words) => words.includes(NAME) ? words.replaceAll(BREAK, " ") : words;
    assert.deepEqual((await boxesOf(f, picks)).map(([who, words, head]) => [who, own(words), head]), lines.map(([who, words, head]) => [who, named(words), head]));
  });
}

test("a mind rooted for logic says so with the default head, as no recording shows it", async (t) => {
  const f = builder(t, 12, { at: [2649, 3220, 3] });
  await near(f, CAGED, [2649, 3219, 3]);
  const said = await boxesOf(f, LOGIC_ANSWERS);
  assert.deepEqual(said.find(([, words]) => words.startsWith("I decided to root")), ["player", "I decided to root for logic.", DEFAULT_HEAD]);
  assert.equal(h.stage(f), 16);
});

test("the mind puzzle's camera changes sides after the first, third, fourth and seventh questions (2550-2581)", async (t) => {
  const f = builder(t, 12, { at: [2649, 3220, 3] });
  const sender = f.player.getPacketSender(), moves = [];
  const move = sender.sendCameraMoveTo.bind(sender);
  sender.sendCameraMoveTo = (...args) => { moves.push(args.slice(0, 2)); return move(...args); };
  const RIGHT = [2651, 3212], LEFT = [2647, 3213];
  await near(f, CAGED, [2649, 3219, 3]);
  const after = [];
  for (let i = 0, idle = 0; i < 200 && idle < 6 && after.length < MAGIC_ANSWERS.length; i++) {
    const box = h.shown(f);
    if (!box) { idle++; h.tick(f); continue; }
    idle = 0;
    if (box.who !== "menu") { await h.continueLine(f); continue; }
    if (!after.length) assert.deepEqual(moves.splice(0), [RIGHT]);
    await h.choose(f, MAGIC_ANSWERS[after.length]);
    after.push(moves.splice(0));
  }
  assert.deepEqual(after, [[LEFT], [], [RIGHT], [LEFT], [], [], [RIGHT]]);
});
