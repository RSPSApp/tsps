// Run after `yarn build`: node --test tests/tears-of-guthix-recorded.test.cjs
//
// What the client is sent in Tears of Guthix where the public recordings pin it (docs/quests/tears-of-guthix/README.md).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, LUMBRIDGE, CHASM, BESIDE_JUNA, JUNA, AWAY, at, home, send, each } = require("./helpers/tears-of-guthix-interrupts.cjs");

const INTRO = "tears-of-guthix:heard-intro", STORIES = "tears-of-guthix:stories", STORIES_VARBIT = 452;
const HER_STORY = "You tell me a story.", NEW_STORY = "Tell me a new story.";
let I;

before(async () => {
  h.key = "tears_of_guthix";
  await h.setup([[3225, 9517], [3252, 9516], LUMBRIDGE], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

function actor(t, { stage = 1, tile = BESIDE_JUNA, items = [], told = 0 } = {}) {
  const f = h.actor(t, { stage, at: tile, done: [], items, attributes: { [INTRO]: true, [STORIES]: told, "account:onboarded": true } });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 50);
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const talk = (f, picks) => h.converse(f, () => h.clickObject(f, JUNA, [3252, 9516]), picks);
const stories = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === STORIES_VARBIT).map(({ args }) => args[1]);

// effb000732a746e581cd5cf6c8002369 tick 20358
test("her story of the light creatures sends varbit 452 as 3 as its first line is continued, and counts after the quest", async (t) => {
  const f = actor(t);
  await h.clickObject(f, JUNA, [3252, 9516]);
  await h.continueLine(f);
  await h.choose(f, "But I don't know how to reach the cave!");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "I will tell you the story of the light-creatures.");
  assert.deepEqual(stories(f), [], "not before the player continues");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Myriad and beautiful/);
  assert.deepEqual(stories(f), [3]);
  while (h.shown(f)) await h.continueLine(f);
  h.quest().setStage(f.player, 2);
  const lines = await talk(f, [HER_STORY]);
  assert.match(lines.at(-1), /Tell me about the Tears of Guthix\|Tell me about the light-creatures\|Tell me a new story\./);
});

test("ours: her stories after the quest send 2, 3 and 4, and a story asked for again sends nothing", async (t) => {
  const f = actor(t, { stage: 2 });
  await talk(f, [HER_STORY]);
  await talk(f, [HER_STORY, NEW_STORY]);
  await talk(f, [HER_STORY, NEW_STORY]);
  await talk(f, [HER_STORY, "Tell me about the light-creatures"]);
  assert.deepEqual(stories(f), [2, 3, 4]);
});

test("before the quest \"Tell me a new story.\" is refused and counts as none", async (t) => {
  const f = actor(t, { stage: 0 });
  const lines = await talk(f, [HER_STORY, NEW_STORY]);
  assert.ok(lines.some((line) => /I have already told you my story/.test(line)), lines.join("\n"));
  assert.deepEqual(stories(f), []);
  assert.equal(f.player.getAttribute(STORIES), 0);
});

const LEDGE = [3231, 9529, CHASM], LIGHT_CREATURE = 401, FLOAT_UP = 2046, FLOAT_DOWN = 2047, FLOATING = 2048;

/** A crossing as in 55eb951085de40f1bdfe8a34ded7649e ticks 5774-5811: each tick's look, faces and tiles, until the player is free. */
async function cross(t, creatureAt = [3234, 9524]) {
  const f = actor(t, { tile: LEDGE, items: [I.SAPPHIRE_LANTERN_3] }), ticks = [];
  const npc = h.spawn(f, LIGHT_CREATURE, [...creatureAt, CHASM]);
  const flagged = [];
  const appearance = f.player.getUpdateFlag(), flag = appearance.flag.bind(appearance);
  appearance.flag = (kind) => { if (kind === h.core.Flag.APPEARANCE) flagged.push(f.tick); return flag(kind); };
  npc.setScriptedMovement(false);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  const face = (mobile) => { const to = mobile.getPositionToFace(); return to ? [to.getX(), to.getY()] : null; };
  for (let i = 0; i < 50; i++) {
    h.tick(f);
    ticks.push({ tick: f.tick, at: at(f), stances: f.player.getRenderAnimations(), face: face(f.player), creatureFace: face(npc), creature: [npc.getLocation().getX(), npc.getLocation().getY()] });
    if (f.animations.some(({ id }) => id === FLOAT_DOWN) && !f.player.getMovementQueue().isMovementBlocked()) break;
  }
  const when = (id) => ticks.findIndex(({ tick }) => tick === f.animations.find((animation) => animation.id === id)?.tick);
  return { f, npc, ticks, flagged, up: when(FLOAT_UP), down: when(FLOAT_DOWN) };
}

// ticks 5780 and 5810
test("every stance is the float's from the float-up tick to the float-down's, and the client is told", async (t) => {
  const { ticks, flagged, up, down } = await cross(t);
  assert.ok(up > 0 && down > up);
  assert.deepEqual(ticks.map(({ stances }) => stances?.[0] === FLOATING), ticks.map((_, i) => i >= up && i < down));
  assert.deepEqual([...ticks[up].stances], [FLOATING, FLOATING, FLOATING, FLOATING, FLOATING, FLOATING, -1], "none to run");
  assert.deepEqual(flagged.filter((tick) => tick >= ticks[up].tick - 1), [ticks[up].tick, ticks[down].tick]);
});

test("ours: a death on the way ends the float's stance at once, and the respawn has none of it", async (t) => {
  const { up, down } = await cross(t);
  for (let ticks = up + 1; ticks < down; ticks++) await each(async (scope) => {
    const f = actor(scope, { tile: LEDGE, items: [I.SAPPHIRE_LANTERN_3] }), npc = h.spawn(f, LIGHT_CREATURE, [3234, 9524, CHASM]);
    npc.setScriptedMovement(false);
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
    h.ticks(f, ticks);
    assert.equal(f.player.getRenderAnimations()?.[0], FLOATING, `${ticks} ticks on`);
    AWAY["a death"](f);
    for (let i = 0; i < 14; i++) {
      h.tick(f);
      assert.notEqual(f.player.getRenderAnimations()?.[0], FLOATING, `${ticks} ticks on, ${i} after the death`);
    }
    assert.ok(home(f));
  });
});

// tick 5779
test("the player and the creature turn to the way across the tick before the float", async (t) => {
  const { ticks, up } = await cross(t);
  assert.deepEqual([ticks[up - 1].face, ticks[up - 1].creatureFace], [[3231, 9519], [3231, 9519]]);
  assert.notDeepEqual(ticks[up - 2].face, [3231, 9519], "not before");
});

// effb000732a746e581cd5cf6c8002369 ticks 20330-20331 and 20563-20564
test("a climb down starts with the player's back to the slope, a tick before they go", async (t) => {
  for (const [rock, tile] of [[6672, [3238, 9499]], [6673, [3239, 9525]]]) {
    const f = actor(t, { tile: [...tile, CHASM] });
    await send(f, { type: "object_option", id: rock, x: tile[0] + 1, y: tile[1], clickType: 1 });
    const seen = [];
    for (let i = 0; i < 6; i++) {
      h.tick(f);
      const to = f.player.getPositionToFace();
      seen.push([at(f)[0] - tile[0], to ? `${to.getX()},${to.getY()}` : null]);
    }
    const gone = seen.findIndex(([x]) => x === 2);
    assert.ok(gone > 0, JSON.stringify(seen));
    assert.deepEqual(seen[gone - 1], [0, `${tile[0] - 1},${tile[1]}`], `${rock}: ${JSON.stringify(seen)}`);
  }
});

// effb000732a746e581cd5cf6c8002369 tick 20598
test("the completion scroll has the bowl's recorded size and place, the reward lines and the jingle", async (t) => {
  const f = actor(t, { items: [I.STONE_BOWL] }), sender = f.player.getPacketSender(), sent = [];
  for (const name of ["sendJingle", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return original(...args); };
  }
  const crafting = f.player.getSkillManager().getExperience(h.core.Skill.CRAFTING);
  await talk(f, []);
  assert.equal(h.stage(f), 2);
  assert.equal(f.player.getInventory().getAmount(I.STONE_BOWL), 0, "Juna keeps it");
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.CRAFTING) - crafting, 1000);
  const model = (153 << 16) | 5;
  assert.deepEqual(f.calls.findLast(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === model)?.args, [model, I.STONE_BOWL, 400]);
  assert.deepEqual(sent, [["sendJingle", 152, 6325], ["sendInterfacePosition", model, 78, 128]]);
  const line = (child) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === ((153 << 16) | child))?.args[0];
  assert.deepEqual([4, 8, 9, 10, 11, 12].map(line), ["You have completed Tears of Guthix!", "You are awarded:", "1 Quest Point", "1,000 Crafting XP", "Access to the Tears of Guthix", ""]);
});
