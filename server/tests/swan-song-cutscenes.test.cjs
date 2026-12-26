// Run after `yarn build`: node --test tests/swan-song-cutscenes.test.cjs
//
// Swan Song's two cutscenes, as RSProx 20261226T164607-dc3eca5 (revision 243) has them: Herman's tales of the Wise Old Man
// (ticks 2715-2828) and the final battle (4603-4798).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const RECORDED = require("../plugins/quests/quests/data/swan-song-scenes.json");

const HERMAN = 4291, QUEEN = 4315;
const SWANSONG = 2098;
const OUTSIDE = [2345, 3650, 0], OFFICE = [2354, 3681, 0], SHORE = [2345, 3692, 0];

before(async () => {
  h.key = "swan_song";
  await h.setup([[2354, 3683], [2345, 3650], [2345, 3702], [2584, 9446], [3289, 2802], [2524, 4562], [3485, 9492], [2917, 3607]], { definitions: true });
});
after(h.teardown);

const at = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const varbit = (f, id = SWANSONG) => f.player.getPacketSender().getVarbit(id);
const own = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player);

/** One turn of the world: the scene's actors are put in it and walk, as World.process has them. */
function turn(f) {
  const { World } = h.core;
  const coming = World.getAddNPCQueue(), going = World.getRemoveNPCQueue();
  h.tick(f);
  while (going.length) World.getNpcs().remove(going.shift());
  while (coming.length) World.getNpcs().add(coming.shift());
  for (const npc of own(f)) npc.getMovementQueue().process();
}

/** Notes what the client is sent, by tick. */
function watch(f) {
  const sender = f.player.getPacketSender(), seen = [];
  for (const name of ["mountSubInterface", "closeSubInterfaceMount", "sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendProjectile", "sendAreaSound", "sendJingle"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { seen.push({ tick: f.tick, name, args }); return original(...args); };
  }
  const chat = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { seen.push({ tick: f.tick, name: "forceChat", args: [text] }); return chat(text); };
  return seen;
}
const fades = (seen) => seen.filter((c) => c.name === "mountSubInterface" && c.args[1] === 174);

/** Takes a talk to the first fade, and returns the tick it was on. */
async function talkTo(f, seen, picks) {
  await h.talk(f, h.spawn(f, HERMAN, f.herman));
  for (let i = 0; i < 80 && !fades(seen).length; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, picks.shift());
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(fades(seen).length, JSON.stringify(f.said.slice(-3)));
  return fades(seen)[0].tick;
}

/** A player who may start the quest, outside with Herman. */
function starter(t) {
  const { Skill } = h.core;
  const f = h.actor(t, { at: OUTSIDE, done: ["one_small_favour", "garden_of_tranquillity"] });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 100);
  for (const skill of [Skill.MAGIC, Skill.COOKING, Skill.FISHING, Skill.SMITHING, Skill.FIREMAKING, Skill.CRAFTING]) {
    f.player.getSkillManager().setMaxLevels(skill, 70);
    f.player.getSkillManager().setCurrentLevel(skill, 70, false);
  }
  f.herman = [2345, 3651, 0];
  return f;
}
const TO_THE_TALES = () => ["What's the rush?", "Do you need any help?", "I'm a brave adventurer! Can I try?"];

/** A player with the army in its pot, in Herman's office. */
function general(t, stage = 130) {
  const f = h.actor(t, { at: OFFICE, stage, done: [] });
  f.herman = [2353, 3683, 0];
  return f;
}

/**
 * Plays the scene's ticks from `first` (the tick of the fade) and holds every one against the recording: who is there, on
 * which tile and in which form, what is said, and where the camera, the projectiles and the sounds are.
 */
function follow(f, seen, script, first, opens, last) {
  const cast = new Map(), says = [];
  let tile = null, form = -1, base = null;
  while (f.tick - first < last) {
    const from = seen.length;
    turn(f);
    const tick = f.tick - first, events = tick >= opens ? script[tick] ?? [] : [];
    for (const [kind, ...args] of events) {
      if (kind === "copy") { cast.clear(); tile = args; base = null; }
      else if (kind === "move") tile = args;
      else if (kind === "add") cast.set(args[0], { id: args[1], x: args[2], y: args[3] });
      else if (kind === "del") cast.delete(args[0]);
      else if (kind === "walk") Object.assign(cast.get(args[0]), { x: args[1], y: args[2] });
      else if (kind === "form" && args[0] === "player") form = args[1];
      else if (kind === "form") cast.get(args[0]).id = args[1];
      else if (kind === "say") says.push([tick, ...args]);
    }
    if (tick < opens) continue;
    const here = at(f.player);
    base ??= [here[0] - tile[0], here[1] - tile[1]];
    const source = ([x, y]) => [x - base[0], y - base[1]];
    assert.deepEqual(source(here), tile, `the player at ${tick}`);
    assert.equal(f.player.getNpcTransformationId(), form, `the player's form at ${tick}`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `held at ${tick}`);
    const there = own(f).map((npc) => [npc.getId(), ...source(at(npc))].join());
    assert.deepEqual(there.sort(), [...cast.values()].map(({ id, x, y }) => [id, x, y].join()).sort(), `the cast at ${tick}`);
    const sent = seen.slice(from);
    const tiles = (name) => sent.filter((c) => c.name === name).map(({ args }) => source(args));
    const rows = (kind) => events.filter(([k]) => k === kind);
    assert.deepEqual(tiles("sendCameraMoveTo"), rows("camera").map(([, x, y]) => [x, y]), `the camera at ${tick}`);
    assert.deepEqual(tiles("sendCameraLookAt"), rows("look").map(([, x, y]) => [x, y]), `the camera's look at ${tick}`);
    assert.deepEqual(sent.filter((c) => c.name === "sendAreaSound").map(({ args }) => [args[0], ...source(args.slice(1))]),
      rows("near").map(([, id, x, y]) => [id, x, y]), `the sounds at ${tick}`);
    assert.equal(sent.filter((c) => c.name === "sendProjectile").length, rows("shot").length, `the projectiles at ${tick}`);
  }
  return says;
}

const free = (f) => {
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free to walk");
  assert.equal(f.player.getNpcTransformationId(), -1, "their own form");
  assert.equal(f.player.getPrivateArea(), null, "on the real map");
  for (const name of ["cutscene_status", "fov_clamp", "draw_distance_max_override", "minimap_state"]) {
    assert.equal(varbit(f, h.core.CacheDefinitions.getVarbitId(name)), 0, name);
  }
};
const leavesTheWorld = (f) => {
  f.player.getArea()?.leave(f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
};

test("Herman's tales play as recorded, and the talk goes on after them", async (t) => {
  const f = starter(t), seen = watch(f);
  const first = await talkTo(f, seen, TO_THE_TALES());
  const says = follow(f, seen, RECORDED.flashbacks, first, 2, 109);
  assert.equal(says.length, 12);
  assert.ok(f.calls.some((c) => c.name === "sendString" && /^Herman talks about the Wise Old Man's adventures/.test(c.args[0])));
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "with that box up all the while");
  turn(f);
  assert.deepEqual(at(f.player), OUTSIDE);
  assert.equal(own(f).length, 0);
  turn(f);
  assert.equal(h.shown(f), null, "the talk waits for the screen");
  turn(f);
  turn(f);
  assert.equal(f.tick - first, 113);
  assert.equal(h.shown(f)?.text, "Right... so you want me to fetch this old man who used to be a great adventurer.");
  free(f);
  assert.equal(f.said.some((line) => /Take THAT|matey/.test(line.text)), false, "no overhead line of the tales in the chatbox");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Yes, that's right. And do watch out for the sea trolls!");
  assert.equal(h.stage(f), 5);
});

test("the final battle plays as recorded, up to the Wise Old Man's last line, and leaves the player before the queen", async (t) => {
  const f = general(t), seen = watch(f);
  const first = await talkTo(f, seen, ["I'm ready. Let's fight!"]);
  assert.equal(h.stage(f), 140);
  assert.equal(varbit(f), 160);
  const says = follow(f, seen, RECORDED.battle, first, 3, 194);
  assert.deepEqual(seen.filter((c) => c.name === "forceChat").map((c) => [c.tick - first, c.args[0]]),
    [[88, "The trolls are dead!"], [103, "Oh... dear..."], [171, "How did you do that?"]]);
  assert.equal(says.length, 29);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 231, "his line is up");
  turn(f);
  assert.deepEqual(at(f.player), SHORE);
  free(f);
  assert.equal(varbit(f), 170);
  turn(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(own(f).map((npc) => [npc.getId(), ...at(npc)]), [[QUEEN, 2345, 3702, 0]]);
  f.player.getMovementQueue().addCheckpoint(new h.core.Location(2346, 3694, 0));
  for (let i = 0; i < 3; i++) turn(f);
  assert.deepEqual(at(f.player), [2346, 3694, 0], "the player's first steps in the recording");
});

test("the battle can be seen again from Herman while the queen lives", async (t) => {
  const f = general(t, 140), seen = watch(f);
  await talkTo(f, seen, ["Yes, I missed it. Show me the battle again."]);
  for (let i = 0; i < 195; i++) turn(f);
  assert.deepEqual(at(f.player), SHORE);
  free(f);
  assert.equal(h.stage(f), 140);
});

// Ours: poison goes on hurting the queen while the battle is seen again.
test("a queen who dies while the battle is seen again does not come back after it (ours)", async (t) => {
  const f = general(t, 140), seen = watch(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  turn(f);
  const queens = () => own(f).filter((npc) => npc.getId() === QUEEN);
  const [queen, ...others] = queens();
  assert.ok(queen && !others.length, "she is there to fight");
  await talkTo(f, seen, ["Yes, I missed it. Show me the battle again."]);
  for (let i = 0; i < 60; i++) turn(f);
  queen.getCombat().addDamage(f.player, queen.getHitpoints());
  queen.setHitpoints(0);
  for (let i = 0; i < 145; i++) turn(f);
  free(f);
  assert.equal(h.stage(f), 150);
  assert.equal(varbit(f), 180);
  assert.equal(queens().length, 0, "no second queen");
});

// Ours: no recording leaves either scene early.
for (const [name, ticks] of [["behind the first fade", 1], ["in the first shot", 8], ["as the Wise Old Man", 95]]) {
  test(`a logout ${name} of Herman's tales leaves the player where they stood, the quest not started (ours)`, async (t) => {
    const f = starter(t), seen = watch(f);
    await talkTo(f, seen, TO_THE_TALES());
    for (let i = 0; i < ticks; i++) turn(f);
    leavesTheWorld(f);
    assert.deepEqual(at(f.player), OUTSIDE);
    assert.equal(f.player.getNpcTransformationId(), -1);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(h.stage(f), 0);
  });
}

for (const [name, ticks, form, last] of [
  ["behind the battle's first fade", 1, -1, "closeSubInterfaceMount"], ["out of the battle", 120, 2112, "sendCameraReset"],
]) {
  test(`a player moved ${name} has their form, legs and screen back, and the queen to fight (ours)`, async (t) => {
    const f = general(t), seen = watch(f);
    await talkTo(f, seen, ["I'm ready. Let's fight!"]);
    for (let i = 0; i < ticks; i++) turn(f);
    assert.equal(f.player.getNpcTransformationId(), form);
    f.player.moveTo(new h.core.Location(...OUTSIDE));
    for (let i = 0; i < 100; i++) turn(f);
    assert.deepEqual(at(f.player), OUTSIDE);
    free(f);
    assert.equal(seen.at(-1).name, last, "the fade or the camera is given back, and nothing follows");
    assert.equal(varbit(f), 170);
    assert.deepEqual(own(f).map((npc) => npc.getId()), [QUEEN]);
  });
}

test("a logout in the battle is saved in Herman's office, with the battle there to see again (ours)", async (t) => {
  const f = general(t), seen = watch(f);
  await talkTo(f, seen, ["I'm ready. Let's fight!"]);
  for (let i = 0; i < 60; i++) turn(f);
  leavesTheWorld(f);
  assert.deepEqual(at(f.player), OFFICE);
  assert.equal(h.stage(f), 140);
});
