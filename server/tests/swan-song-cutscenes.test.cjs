// Run after `yarn build`: node --test tests/swan-song-cutscenes.test.cjs
//
// Swan Song's two cutscenes and the queen's fight, as RSProx 20261226T164607-dc3eca5 (revision 243) has them: Herman's tales
// of the Wise Old Man (ticks 2715-2828), the final battle (4603-4798) and the Sea Troll Queen (4798-4949).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const songPackets = require("./helpers/song-packets.cjs");
const RECORDED = require("../plugins/quests/quests/data/swan-song-scenes.json");

const HERMAN = 4291, QUEEN = 4315, FLOORED_MAN = 4307;
const FRANKLIN = 4292, ARNOLD = 4293;
const SWANSONG = 2098, COLONY = 2112;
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
  for (const npc of own(f)) npc.process();
  h.PM.emitPlayerProcess({ player: f.player });
  f.player.getCombat().getHitQueue().process(World.getProcessCycle());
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
 * which tile and in which form, what is said, and where the camera, the projectiles and the sounds are. `each(tick, there)`
 * has the actors of every tick, as [NPC id, x, y].
 */
function follow(f, seen, script, first, opens, last, each = () => {}) {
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
    const actors = own(f).map((npc) => [npc.getId(), ...source(at(npc))]);
    each(tick, actors);
    assert.deepEqual(actors.map((actor) => actor.join()).sort(), [...cast.values()].map(({ id, x, y }) => [id, x, y].join()).sort(), `the cast at ${tick}`);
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

const loose = (f) => {
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free to walk");
  assert.equal(f.player.getNpcTransformationId(), -1, "their own form");
  for (const name of ["cutscene_status", "fov_clamp", "draw_distance_max_override", "minimap_state"]) {
    assert.equal(varbit(f, h.core.CacheDefinitions.getVarbitId(name)), 0, name);
  }
};
const free = (f) => {
  loose(f);
  assert.equal(f.player.getPrivateArea(), null, "on the real map");
};
const leavesTheWorld = (f) => {
  f.player.getArea()?.leave(f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
};

test("Herman's tales play as recorded, and the talk goes on after them", async (t) => {
  const f = starter(t), seen = watch(f);
  const first = await talkTo(f, seen, TO_THE_TALES());
  assert.deepEqual([h.stage(f), varbit(f)], [5, 5], "taken on before them (t2695)");
  const says = follow(f, seen, RECORDED.flashbacks, first, 2, 109);
  assert.equal(says.length, 12);
  assert.ok(f.calls.some((c) => c.name === "sendString" && /^Herman talks about the Wise Old Man's adventures/.test(c.args[0])));
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "with that box up all the while");
  turn(f);
  assert.deepEqual(at(f.player), OUTSIDE);
  assert.equal(own(f).length, 0);
  turn(f);
  assert.equal(h.shown(f), null, "the talk waits for the screen");
  assert.equal(varbit(f), 5);
  turn(f);
  turn(f);
  assert.equal(f.tick - first, 113);
  assert.equal(h.shown(f)?.text, "Right... so you want me to fetch this old man who used to be a great adventurer.");
  assert.equal(varbit(f), 10, "with that line (t2828)");
  free(f);
  assert.equal(f.said.some((line) => /Take THAT|matey/.test(line.text)), false, "no overhead line of the tales in the chatbox");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Yes, that's right. And do watch out for the sea trolls!");
  assert.equal(h.stage(f), 5);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f), 10);
  assert.equal(varbit(f, COLONY), 0);
});

/** Where something is in the copy the fight is in, in the map's own coordinates, while the queen is on 2345,3702. */
const queenOf = (f) => own(f).find((npc) => npc.getId() === QUEEN);
const inCopy = (f, mobile = f.player) => {
  const [x, y] = at(mobile), [queenX, queenY] = at(f.queen);
  return [x - queenX + 2345, y - queenY + 3702];
};
const tileInCopy = (f, x, y) => f.queen.getLocation().transform(x - 2345, y - 3702);
/**
 * Arnold as the client was told of him in the battle, by recorded tick: where he came into view, his steps, and null when he
 * was out of it, which ends 15 tiles from the player.
 */
const ARNOLD_SEEN = {
  4655: [2330, 3688], 4656: [2331, 3687], 4657: [2331, 3686], 4686: [2331, 3687], 4687: [2331, 3688], 4688: [2332, 3689],
  4695: [2332, 3688], 4698: [2331, 3689], 4699: [2330, 3690], 4700: null,
  4747: [2330, 3690], 4748: [2331, 3689], 4749: [2332, 3688], 4760: [2332, 3689], 4763: [2332, 3688], 4770: [2331, 3689],
  4771: [2330, 3688], 4772: null,
  4788: [2330, 3689], 4789: [2331, 3690], 4790: [2332, 3690], 4792: [2331, 3690], 4793: [2330, 3691],
};
/** Where each stays, which takes in the tiles they were recorded on in the colony's copies: lowest and highest x, then y. */
const BEATS = { [HERMAN]: [2354, 2354, 3683, 3683], [FRANKLIN]: [2340, 2344, 3665, 3669], [ARNOLD]: [2326, 2332, 3686, 3692] };
const person = (f, id) => own(f).find((npc) => npc.getId() === id);
const onTheirBeat = (f) => {
  for (const [id, [minX, maxX, minY, maxY]] of Object.entries(BEATS)) {
    const [x, y] = inCopy(f, person(f, Number(id)));
    assert.ok(x >= minX && x <= maxX && y >= minY && y <= maxY, `${id} at ${x},${y}`);
  }
};
/** The player is free in the copy, in front of the queen, with the Wise Old Man on the ground and the colony's people about. */
function facesTheQueen(f, tile) {
  loose(f);
  f.queen = queenOf(f);
  assert.ok(f.player.getPrivateArea(), "still in the copy");
  assert.deepEqual(inCopy(f), tile);
  assert.deepEqual(own(f).map((npc) => npc.getId()).sort(), [HERMAN, FRANKLIN, ARNOLD, FLOORED_MAN, QUEEN]);
  assert.deepEqual([FLOORED_MAN, QUEEN].map((id) => inCopy(f, person(f, id))), [[2347, 3692], [2345, 3702]]);
  onTheirBeat(f);
}

/** Straight to the queen, by Herman's other choice; `hitpoints` keeps the player alive for as long as the test needs. */
async function meetTheQueen(t, { hitpoints = 5000 } = {}) {
  const f = general(t, 140), { Skill } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.HITPOINTS, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.HITPOINTS, hitpoints, false);
  f.player.getSkillManager().setMaxLevels(Skill.PRAYER, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.PRAYER, 99, false);
  f.player.getCombat().setAutoRetaliate?.(false);
  f.player.setAutoRetaliate?.(false);
  f.attacks = [];
  await h.talk(f, h.spawn(f, HERMAN, f.herman));
  for (let i = 0; i < 40 && !queenOf(f); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "No, I'm ready to move on with the quest.");
    else if (line) await h.continueLine(f);
    else turn(f);
  }
  f.queen = queenOf(f);
  assert.ok(f.queen, JSON.stringify(f.said.slice(-3)));
  const animate = f.queen.performAnimation.bind(f.queen);
  f.queen.performAnimation = (animation) => { f.attacks.push({ tick: f.tick, id: animation.getId() }); return animate(animation); };
  return f;
}

test("the final battle plays as recorded, and runs into the queen's fight in the same copy", async (t) => {
  const f = general(t), seen = watch(f);
  const first = await talkTo(f, seen, ["I'm ready. Let's fight!"]);
  assert.equal(h.stage(f), 140);
  assert.equal(varbit(f), 160);
  let arnold = null;
  const says = follow(f, seen, RECORDED.battle, first, 3, 194, (tick, actors) => {
    const people = [HERMAN, FRANKLIN, ARNOLD].map((id) => actors.filter((actor) => actor[0] === id).map(([, x, y]) => [x, y]));
    assert.deepEqual(people.map((each) => each.length), [1, 1, 1], `one of each at ${tick}`);
    const [[herman], [franklin], [there]] = people;
    assert.deepEqual([herman, franklin], [[2354, 3683], [2344, 3667]]);
    if (4603 + tick in ARNOLD_SEEN) arnold = ARNOLD_SEEN[4603 + tick];
    if (arnold) assert.deepEqual(there, arnold, `Arnold at ${tick}`);
    else assert.equal(there[0], 2329, `Arnold is just out of view at ${tick}`);
  });
  assert.deepEqual(seen.filter((c) => c.name === "forceChat").map((c) => [c.tick - first, c.args[0]]),
    [[88, "The trolls are dead!"], [103, "Oh... dear..."], [171, "How did you do that?"]]);
  assert.equal(says.length, 29);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 231, "his line is up");
  assert.equal(varbit(f), 170, "from that line on");
  const sent = (id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id);
  assert.deepEqual(sent(COLONY).map((c) => c.args[1]), [1, 2], "1 through the battle, as in the colony, and 2 with the queen (t4789)");
  assert.equal(sent(COLONY)[1].tick, sent(SWANSONG).at(-1).tick);
  turn(f);
  facesTheQueen(f, [2345, 3692]);
  assert.equal(h.shown(f), null);
  const from = seen.length;
  f.player.getMovementQueue().addCheckpoint(tileInCopy(f, 2346, 3694));
  turn(f);
  assert.equal(f.tick - first, 196);
  assert.equal(seen.slice(from).filter((c) => c.name === "sendProjectile").length, 1, "her first wave, a tick after the player is free");
  for (let i = 0; i < 2; i++) turn(f);
  assert.deepEqual(inCopy(f), [2346, 3694], "the player's first steps in the recording");
});

test("the tales' silence, the battle's song and the colony's own after it reach the client as recorded", async (t) => {
  const teller = starter(t), told = watch(teller);
  h.tick(teller);
  const tale = songPackets(teller.player.getSession(), () => teller.tick);
  const start = await talkTo(teller, told, TO_THE_TALES());
  for (let i = 0; i < 20; i++) turn(teller);
  assert.deepEqual(tale.slice(-2), [`${start + 7} song 147 0/0/0/0`, `${start + 7} jingle 187`], "2722: silence with the jingle, once");

  const f = general(t), seen = watch(f);
  h.tick(f);
  const songs = songPackets(f.player.getSession(), () => f.tick);
  const first = await talkTo(f, seen, ["I'm ready. Let's fight!"]);
  for (let i = 0; i < 196; i++) turn(f);
  assert.deepEqual(songs, [`${first + 3} song 546 0/60/60/0`], "rsprox 243/976020 tick 4767");
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  turn(f);
  turn(f);
  assert.equal(songs.length, 2, songs.join());
  assert.match(songs[1], / song (?!546|147)\d+ 0\/60\/60\/0$/, "the area's own song after it");
});
test("the battle can be seen again from Herman while the queen lives", async (t) => {
  const f = general(t, 140), seen = watch(f);
  await talkTo(f, seen, ["Yes, I missed it. Show me the battle again."]);
  for (let i = 0; i < 195; i++) turn(f);
  facesTheQueen(f, [2345, 3692]);
  assert.equal(h.stage(f), 140);
});

test("the colony's people are there without the battle too, and walk about where they were recorded", async (t) => {
  const f = await meetTheQueen(t);
  assert.deepEqual([HERMAN, FRANKLIN, ARNOLD].map((id) => person(f, id)?.getFace().getDirection().getId()), [6, 4, 0], "facing as last recorded");
  facesTheQueen(f, [2347, 3699]);
  h.core.World.markActiveRegionsDirty();
  const tiles = { [HERMAN]: new Set(), [FRANKLIN]: new Set(), [ARNOLD]: new Set() };
  for (let i = 0; i < 300; i++) {
    turn(f);
    onTheirBeat(f);
    for (const id of [HERMAN, FRANKLIN, ARNOLD]) tiles[id].add(inCopy(f, person(f, id)).join());
  }
  assert.equal(tiles[HERMAN].size, 1);
  assert.ok(tiles[FRANKLIN].size > 4 && tiles[ARNOLD].size > 4, `${tiles[FRANKLIN].size} and ${tiles[ARNOLD].size} tiles`);
  for (const id of [HERMAN, FRANKLIN, ARNOLD]) assert.equal(person(f, id).getCurrentDefinition(f.player).isAttackable(), false);
  assert.ok(f.attacks.length > 60, "and the queen fights on");
});

test("Herman doesn't answer in the queen's fight, and Franklin and Arnold say what they do outside it (ours)", async (t) => {
  const f = await meetTheQueen(t);
  const scene = f.player.getPrivateArea();
  stand(f, 2354, 3681);
  await h.talk(f, person(f, HERMAN));
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getPrivateArea(), scene, "still in the same fight");
  for (const [id, x, y, line] of [[FRANKLIN, 2342, 3666, /^Thanks a lot for your help earlier/], [ARNOLD, 2331, 3689, /^It good to see you/]]) {
    stand(f, x, y);
    const said = await h.converse(f, () => h.talk(f, person(f, id)));
    assert.equal(said.length, 1);
    assert.match(said[0].split(": ")[1], line);
  }
  const bank = await h.converse(f, () => h.talk(f, person(f, ARNOLD), 4));
  assert.match(bank.join(), /No way can I send items to bank/);
  assert.equal(f.player.getPrivateArea(), scene);
  assert.equal(h.stage(f), 140);
});

const PRAYER = () => h.core.Skill.PRAYER;
const pray = (f, prayer) => { h.core.PrayerHandler.activatePrayerPrayerId(f.player, h.core.PrayerHandler[prayer]); };
const stand = (f, x, y) => f.player.moveTo(tileInCopy(f, x, y));
const BLOW = 3991, CAST = 3992, FALL = 3993;

/** Plays `ticks` and returns her attacks in them, each with what was sent with it. */
function fightOn(f, seen, ticks) {
  const from = f.attacks.length;
  for (let i = 0; i < ticks; i++) turn(f);
  return f.attacks.slice(from).filter(({ id }) => id === BLOW || id === CAST)
    .map((attack) => ({ ...attack, sent: seen.filter((c) => c.tick === attack.tick) }));
}
/** The ticks on which the player lost hitpoints, and how many. */
function losses(f) {
  const lost = [], hit = f.player.setHitpoints.bind(f.player);
  let before = f.player.getHitpoints();
  f.player.setHitpoints = (to) => { if (to < before) lost.push({ tick: f.tick, by: before - to }); before = to; return hit(to); };
  return lost;
}

test("out of her reach the queen casts every four ticks, and her wave takes as long as recorded", async (t) => {
  const f = await meetTheQueen(t), seen = watch(f), lost = losses(f);
  facesTheQueen(f, [2347, 3699]);
  let most = 0;
  for (const [y, end] of [[3699, 76], [3693, 136]]) {
    stand(f, 2346, y);
    fightOn(f, seen, 8); // what was in the air from the last tile
    lost.length = 0;
    const attacks = fightOn(f, seen, 80);
    assert.equal(attacks.length, 20);
    for (const [i, { tick, id, sent }] of attacks.entries()) {
      assert.equal(id, CAST);
      if (i) assert.equal(tick - attacks[i - 1].tick, 4);
      const [shot] = sent.filter((c) => c.name === "sendProjectile"), [from, , , ends, wave, , , target, start, angle, progress] = shot.args;
      assert.deepEqual([wave, start, ends, angle, progress, target], [162, 25, end, 16, 64, f.player]);
      assert.deepEqual([from.getX() - f.queen.getLocation().getX(), from.getY() - f.queen.getLocation().getY()], [2, 0]);
      const sounds = sent.filter((c) => c.name === "sendAreaSound").map(({ args }) => [args[0], args[5], args[6]]);
      assert.deepEqual(sounds[0], [213, 0, 10]);
      assert.ok([214, 227].includes(sounds[1][0]), "it hits or splashes");
      assert.deepEqual(sounds[1].slice(1), [end, 10]);
    }
    const lands = Math.floor(end / 30), hits = new Set(attacks.filter(({ sent }) => sent.some((c) => c.args[0] === 214)).map(({ tick }) => tick + lands));
    assert.ok(lost.length, "some of them hurt");
    for (const { tick, by } of lost) {
      if (tick >= attacks[0].tick + lands) assert.ok(hits.has(tick), `a hit at ${tick}`);
      most = Math.max(most, by);
    }
    assert.deepEqual(inCopy(f, f.queen), [2345, 3702]);
  }
  assert.ok(most > 16 && most <= 37, `her wave hits harder than her blow: ${most}`);
});

// Wiki (Sea Troll Queen): "it is possible to get her to move by running far away from her", out of the water.
test("she comes out of the water after a player who is past her reach, and stops when she can cast", async (t) => {
  const f = await meetTheQueen(t), seen = watch(f), home = f.queen.getLocation().clone();
  const place = () => [f.queen.getLocation().getX() - home.getX(), f.queen.getLocation().getY() - home.getY()];
  const far = (y) => f.player.moveTo(home.transform(0, y));
  far(-10);
  fightOn(f, seen, 12);
  assert.deepEqual(place(), [0, 0], "ten tiles is within her reach");
  far(-12);
  assert.ok(fightOn(f, seen, 12).length >= 2, "she casts again once she is near enough");
  assert.deepEqual(place(), [0, -2], "a tile for each the player was past it");
  assert.ok(f.queen.hasFlag("movement:ignore-clipping"), "the water's edge is still under her");
  far(-17);
  fightOn(f, seen, 12);
  assert.deepEqual(place(), [0, -7]);
  assert.equal(f.queen.hasFlag("movement:ignore-clipping"), false, "on the beach, what blocks an NPC blocks her");
  far(-8);
  fightOn(f, seen, 12);
  assert.deepEqual(place(), [0, -7], "she stays where she has come to");
});

test("beside her she strikes or casts, and Protect from Magic stops the wave alone", async (t) => {
  const f = await meetTheQueen(t), seen = watch(f), lost = losses(f);
  stand(f, 2346, 3701);
  fightOn(f, seen, 8);
  pray(f, "PROTECT_FROM_MAGIC");
  lost.length = 0;
  const attacks = fightOn(f, seen, 400), blows = attacks.filter(({ id }) => id === BLOW);
  assert.equal(attacks.length, 100);
  assert.ok(blows.length > 20 && blows.length < 80, `${blows.length} blows`);
  for (const { id, sent } of attacks) {
    const shots = sent.filter((c) => c.name === "sendProjectile");
    assert.deepEqual(shots.map(({ args }) => args[3]), id === BLOW ? [] : [56]);
    if (id === BLOW) assert.equal(sent.filter((c) => c.name === "sendAreaSound").length, 0);
  }
  const struck = new Set(blows.map(({ tick }) => tick));
  assert.ok(lost.length > 5);
  assert.ok(lost.every(({ tick, by }) => struck.has(tick) && by <= 16), "only blows hurt, on their own tick");
  assert.equal(f.player.getSkillManager().getCurrentLevel(PRAYER()), 99, "and none drains");
});

test("out of her reach she drains the points of one who prays overhead, at once and with no wave", async (t) => {
  const f = await meetTheQueen(t), seen = watch(f), lost = losses(f), skills = f.player.getSkillManager();
  const points = () => skills.getCurrentLevel(PRAYER()), said = [], graphics = [];
  const message = f.player.getPacketSender().sendMessage.bind(f.player.getPacketSender()), graphic = f.player.performGraphic.bind(f.player);
  f.player.getPacketSender().sendMessage = (text, ...rest) => { said.push({ tick: f.tick, text }); return message(text, ...rest); };
  f.player.performGraphic = (shown) => { graphics.push({ tick: f.tick, id: shown.getId(), delay: shown.getDelay() }); return graphic(shown); };
  /** Plays until her next drain and returns what was sent with it. */
  const drain = () => {
    const before = said.length;
    for (let i = 0; i < 5 && said.length === before; i++) turn(f);
    assert.equal(said.at(-1)?.text, "Your prayer got drained!");
    assert.equal(said.length, before + 1);
    return { tick: f.tick, sent: seen.filter((c) => c.tick === said.at(-1).tick) };
  };
  stand(f, 2346, 3693);
  pray(f, "EAGLE_EYE");
  assert.equal(h.core.PrayerHandler.isActivated(f.player, h.core.PrayerHandler.EAGLE_EYE), true);
  assert.ok(fightOn(f, seen, 40).length >= 10, "waves for a prayer that isn't overhead");
  assert.equal(said.length, 0);
  // Recorded (rsprox 243/976020): 65 to 42 at nine tiles, and 41 to 23 at three. The prayer's own drain is kept out of it.
  for (const [prayer, y, from, to, end, loops] of [["PROTECT_FROM_MAGIC", 3693, 65, 42, 136, 6], ["PROTECT_FROM_MELEE", 3699, 41, 23, 76, 3]]) {
    pray(f, prayer);
    stand(f, 2346, y);
    skills.setCurrentLevel(PRAYER(), from, false);
    drain();
    fightOn(f, seen, 3); // the last wave is down
    skills.setCurrentLevel(PRAYER(), from, false);
    lost.length = 0;
    const casts = f.attacks.length, { tick, sent } = drain();
    assert.equal(points(), to, "on the tick itself");
    const [[at, , , ends, id, startHeight, endHeight, target, start, angle, progress], ...more] = sent.filter((c) => c.name === "sendProjectile").map((c) => c.args);
    assert.deepEqual([id, start, ends, angle, progress, startHeight * 4, endHeight * 4], [171, 48, end, 16, 64, 144, 124]);
    assert.deepEqual([at.getX(), at.getY(), target], [f.player.getLocation().getX(), f.player.getLocation().getY(), f.queen]);
    assert.equal(more.length, 0, "no wave");
    assert.deepEqual(sent.filter((c) => c.name === "sendAreaSound").map(({ args }) => [args[0], args[4], args[5], args[6]]), [[149, loops, 0, 10]]);
    assert.deepEqual(graphics.filter((g) => g.tick === tick), [{ tick, id: 172, delay: 0 }]);
    skills.setCurrentLevel(PRAYER(), 99, false);
    assert.equal(drain().tick, tick + 4, "one every four ticks");
    assert.equal(f.attacks.length, casts, "and she casts nothing");
    assert.equal(lost.length, 0, "nor hurts the player");
  }
  skills.setCurrentLevel(PRAYER(), 5, false);
  drain();
  assert.equal(points(), 0, "never below zero");
  h.core.PrayerHandler.processDrain(f.player); // the player's own tick, which `turn` leaves out
  const before = said.length;
  assert.ok(fightOn(f, seen, 12).some(({ id }) => id === CAST), "with no points left the prayer is off, and she casts again");
  assert.equal(said.length, before);
});

test("she falls on the tick she is killed, and four ticks later the player is on the real map on the same tile", async (t) => {
  const f = await meetTheQueen(t);
  stand(f, 2346, 3701);
  for (let i = 0; i < 6; i++) turn(f);
  onTheirBeat(f);
  f.queen.getCombat().addDamage(f.player, f.queen.getHitpoints());
  f.queen.setHitpoints(0);
  assert.equal(f.attacks.at(-1).id, FALL);
  assert.ok(f.calls.some((c) => c.tick === f.tick && c.name === "sendSoundEffect" && c.args[0] === 858), "and is heard");
  assert.equal(varbit(f), 180);
  assert.equal(h.stage(f), 150);
  for (let i = 0; i < 3; i++) {
    turn(f);
    assert.deepEqual(inCopy(f), [2346, 3701]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "recorded: busy from her death on");
    assert.equal(varbit(f, COLONY), 2);
  }
  turn(f);
  assert.deepEqual(at(f.player), [2346, 3701, 0]);
  assert.equal(varbit(f, COLONY), 0, "in the colony itself (t4948)");
  assert.equal(f.player.getPrivateArea(), null);
  assert.equal(own(f).length, 0, "she, the Wise Old Man and the colony's people are gone");
  assert.equal(h.shown(f), null);
  turn(f);
  assert.equal(h.shown(f)?.text, "Now I've killed that THING, Herman's sure to reward me!");
  free(f);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(varbit(f), 180);
});

// Ours: the recording stays until she is dead.
const WAYS_OUT = {
  async "the gate"(f) {
    stand(f, 2344, 3663);
    const gate = tileInCopy(f, 2344, 3662);
    await h.dispatch(f, { type: "object_option", id: 12725, x: gate.getX(), y: gate.getY(), clickType: 1 });
    for (let i = 0; i < 4; i++) turn(f);
    assert.deepEqual(at(f.player), [2343, 3661, 0]);
    assert.equal(varbit(f, COLONY), 1);
    free(f);
  },
  async "a teleport"(f) {
    assert.notEqual(f.player.getPrivateArea().canTeleport(f.player), false);
    f.player.moveTo(new h.core.Location(3222, 3218, 0));
    for (let i = 0; i < 2; i++) turn(f);
    assert.deepEqual(at(f.player), [3222, 3218, 0]);
    assert.equal(varbit(f, COLONY), 0);
    free(f);
  },
  async "a logout"(f) {
    leavesTheWorld(f);
    assert.deepEqual(at(f.player), OFFICE);
  },
  async "a death"(f) {
    f.player.setHitpoints(0);
    for (let i = 0; i < 12; i++) turn(f);
    assert.ok(f.player.getHitpoints() > 0);
    free(f);
  },
};
for (const [name, leave] of Object.entries(WAYS_OUT)) {
  test(`${name} ends the fight, with the queen there to meet again (ours)`, async (t) => {
    const f = await meetTheQueen(t);
    for (let i = 0; i < 6; i++) turn(f);
    onTheirBeat(f);
    await leave(f);
    assert.equal(own(f).length, 0);
    assert.equal(h.stage(f), 140);
  });
}

// Ours: no recording leaves either scene early.
for (const [name, ticks] of [["behind the first fade", 1], ["in the first shot", 8], ["as the Wise Old Man", 95]]) {
  test(`a logout ${name} of Herman's tales leaves the player where they stood, with the tales still to be heard (ours)`, async (t) => {
    const f = starter(t), seen = watch(f);
    await talkTo(f, seen, TO_THE_TALES());
    for (let i = 0; i < ticks; i++) turn(f);
    leavesTheWorld(f);
    assert.deepEqual(at(f.player), OUTSIDE);
    assert.equal(f.player.getNpcTransformationId(), -1);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual([h.stage(f), varbit(f)], [5, 5]);
    f.player.getDialogueManager().reset();
    await h.talk(f, h.spawn(f, HERMAN, f.herman));
    assert.equal(h.shown(f)?.text, "Hello. Lovely day, isn't it?", "Herman starts over");
  });
}

for (const [name, ticks, form, last] of [
  ["behind the battle's first fade", 1, -1, "closeSubInterfaceMount"], ["out of the battle", 120, 2112, "sendCameraReset"],
]) {
  test(`a player moved ${name} has their form, legs and screen back, and nobody is left (ours)`, async (t) => {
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
    assert.equal(varbit(f, COLONY), 0);
    assert.equal(own(f).length, 0);
    assert.equal(h.stage(f), 140, "the queen is met from Herman");
  });
}

test("a logout in the battle is saved in Herman's office, with the battle there to see again (ours)", async (t) => {
  const f = general(t), seen = watch(f);
  await talkTo(f, seen, ["I'm ready. Let's fight!"]);
  for (let i = 0; i < 60; i++) turn(f);
  assert.ok(person(f, HERMAN) && person(f, FRANKLIN) && person(f, ARNOLD));
  leavesTheWorld(f);
  assert.equal(own(f).length, 0);
  assert.deepEqual(at(f.player), OFFICE);
  assert.equal(h.stage(f), 140);
});
