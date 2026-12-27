// Run after `yarn build`: node --test tests/eyes-of-glouphrie-battle.test.cjs
//
// The battle map and the battle of Atarisundri in Hazelmere's story, as four public rsprox.com recordings on normal worlds
// time them (docs/quests/eyes-of-glouphrie-battle.md). Real packets, every plugin, the real map and transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { refusesTeleports } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const HAZELMERE = 13610, HE_STANDS = [2678, 3086, 1], AT = [2677, 3086, 1];
const QUEST = 2497, CUTSCENE = 542, MINIMAP = 6719, MAP = 439, UNSEEN = 716, TORTOISE = 17208;
const HEALTHORG = 4912, OAKNOCK = 4644, GLOUPHRIE = 4645, YOUNG = 4647, GOBLINS = [4902, 4903, 4904, 4905];
const NPC_HEAD = (231 << 16) | 2;
const TOLD = "and a collection of Goblin tribes to the south.", BOTH = "Both armies moved to claim the lands, and were of course destined to meet in battle...";
const AFTER = "Hey! Was that you next to the tortoise? You look so handsome!", THEN = "Handsome! Hmph! That was a long time ago...";
/** [speaker, words, head]. */
const LINES = [
  ["Hazelmere", "And so it came to pass the Goblin and Gnome armies met at the Battle of Atarisundri.", 13983],
  ["Hazelmere", "Both sides faced each other on the Battlefield. A bloody battle was in prospect, our gnomes were brave, but we were no match for the mass of brute goblin stupidity...", 13985],
  ["Hazelmere", "... but Glouphrie and King Healthorg had devised a plan...", 13983],
  ["Hazelmere", "... If you don't lead an invincible army - pretend you do...", 13983],
  ["Hazelmere", "And so, Glouphrie created an army of illusory Giant tortoises, knowing that goblins would be scared of anything bigger than they were.", 13985],
  ["Goblin", "Big Boss didn' say nuffin 'bout de nomiez havin' monsta tortisses!", 597],
  ["Goblin", "Dey be huges! Tortisses too scary and pointy. We runz away!", 597],
];

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2677, 3086], [2149, 4963]], { definitions: true });
});
after(h.teardown);

const plain = (text) => text?.replace(/<\/?col[^>]*>/g, "").trim();
const shown = (f) => plain(h.shown(f)?.text);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const actors = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.isRegistered());
const cast = (f, id) => actors(f).find((npc) => npc.getId() === id);
function where(mobile) {
  const at = mobile.getLocation(), area = mobile.getPrivateArea?.();
  const tile = area?.toSource ? area.toSource(at) : at;
  return [tile.getX(), tile.getY()];
}
function walk(f) {
  for (const npc of actors(f)) {
    npc.getMovementQueue().process();
    npc.resetUpdating();
  }
}
function tick(f) {
  h.tick(f);
  walk(f);
}
async function proceed(f) {
  await h.continueLine(f);
  walk(f);
}

async function actor(t) {
  const f = h.actor(t, { stage: 2, at: AT, done: ["grand_tree"] });
  const { MAGIC } = h.core.Skill;
  f.player.getSkillManager().setMaxLevels(MAGIC, 60);
  f.player.getSkillManager().setCurrentLevel(MAGIC, 60, false);
  const sender = f.player.getPacketSender();
  f.log = [];
  f.over = [];
  f.heads = {};
  for (const [name, note] of [
    ["sendCameraMoveTo", (x, y, height, rates) => ["move", height, rates.rate]],
    ["sendCameraLookAt", (x, y, height, rates) => ["look", height, rates.rate]],
    ["sendJingle", (id, length = 0) => ["jingle", id, length]],
    ["sendSound", (id, volume, delay) => (delay ? ["sound", id, delay] : ["sound", id])],
    ["sendObjectAnimation", (object, animation) => ["loc", object.getId(), animation.getId(), ...where({ getLocation: () => object.getLocation(), getPrivateArea: () => f.player.getPrivateArea() })]],
  ]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { f.log.push([f.tick, ...note(...args)]); return real(...args); };
  }
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  const spawnNpc = h.core.NPC.prototype.forceChat;
  t.mock.method(h.core.NPC.prototype, "forceChat", function say(text) {
    if (this.getOwner?.() === f.player) f.over.push([f.tick, this.getId(), text]);
    return spawnNpc.call(this, text);
  });
  await h.talk(f, h.spawn(f, HAZELMERE, HE_STANDS));
  return f;
}
/** Through the talk, scenes and all, until a line that ends with `text` is up. */
async function reach(f, text, limit = 400) {
  for (let i = 0; i < limit && !shown(f)?.endsWith(text); i++) {
    if (h.shown(f)) await proceed(f);
    else tick(f);
  }
  assert.ok(shown(f)?.endsWith(text), `reached "${text}", not "${shown(f)}"`);
}
function until(f, text, limit = 40) {
  for (let i = 0; i < limit && shown(f) !== text; i++) tick(f);
  assert.equal(shown(f), text);
}

test("the battle map is up for seven ticks, and eyeglo_quest is 10 from the story's first line", async (t) => {
  const f = await actor(t);
  await reach(f, "Just shut up and listen! I have a story to tell you that will answer most of your questions.");
  assert.notEqual(varbit(f, QUEST), 10);
  await proceed(f);
  assert.equal(varbit(f, QUEST), 10);
  await reach(f, TOLD);
  await proceed(f);
  assert.equal(f.player.getInterfaceId(), MAP);
  assert.equal(h.shown(f), null);
  const opened = f.tick;
  until(f, BOTH);
  assert.equal(f.tick - opened, 7);
  assert.equal(f.player.getInterfaceId(), -1);
});

test("moved away while the map is up, the player is free and the map is gone", async (t) => {
  const f = await actor(t);
  await reach(f, TOLD);
  await proceed(f);
  assert.equal(f.player.getInterfaceId(), MAP);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  tick(f);
  assert.deepEqual([f.player.getInterfaceId(), f.player.getMovementQueue().isMovementBlocked()], [-1, false]);
});

test("the battle: its lines, heads and the ticks between them, and the story goes on after it", async (t) => {
  const f = await actor(t);
  await reach(f, BOTH);
  await proceed(f);
  const waits = [];
  let since = f.tick;
  for (const [who, text, head] of LINES) {
    until(f, text);
    waits.push(f.tick - since);
    assert.equal(h.shown(f).who, who);
    assert.equal(f.heads[NPC_HEAD], head, text);
    await proceed(f);
    since = f.tick;
  }
  // 458c9b60's gaps from each continue, and 7b489d53's after the first: 11 or 12, 15 or 16, 16 or 17, 0, 15 or 16, 0, 0.
  assert.deepEqual(waits, [11, 15, 16, 0, 15, 0, 0]);
  until(f, AFTER, 60);
  assert.equal(f.tick - since, 34, "12453 to 12488, a tick less for the continue's own");
  assert.deepEqual([where(f.player), f.player.getPrivateArea(), varbit(f, CUTSCENE), varbit(f, MINIMAP)], [AT.slice(0, 2), null, 0, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  await proceed(f);
  assert.equal(shown(f), THEN, "none of the transcript's own telling of the battle is said again");
});

test("the camera, the sounds and the jingles", async (t) => {
  const f = await actor(t);
  await reach(f, BOTH);
  f.log.length = 0;
  await reach(f, AFTER);
  const what = f.log.map(([, ...note]) => note);
  assert.deepEqual(what.filter(([kind]) => kind === "jingle"),
    [["jingle", 207, 108000], ["jingle", 208, 102000], ["jingle", 209, 30000]]);
  assert.deepEqual(what.filter(([kind]) => kind === "sound").map(([, ...sound]) => sound),
    [[0], [3], [0], [7], [3, 250], [7], ...Array(8).fill([2942]), [2], [5]]);
  assert.deepEqual(what.filter(([kind]) => kind === "move" || kind === "look"), [
    ["move", 400, 232], ["look", 300, 232], ["move", 375, 2], ["look", 100, 30], ["move", 425, 5], ["look", 300, 10], ["move", 425, 2],
    ["move", 200, 3], ["look", 100, 5], ["move", 500, 232], ["move", 850, 232], ["move", 1500, 232], ["move", 625, 232], ["look", 125, 232],
  ]);
});

test("Glouphrie's spell: his words, and eight tortoises one a tick", async (t) => {
  const f = await actor(t);
  await reach(f, LINES[0][1]);
  assert.equal(f.player.getNpcTransformationId(), UNSEEN);
  assert.deepEqual([HEALTHORG, OAKNOCK, GLOUPHRIE, YOUNG].map((id) => where(cast(f, id))), [[2148, 4960], [2147, 4960], [2149, 4959], [2151, 4960]]);
  await reach(f, LINES[3][1]);
  f.log.length = 0;
  await proceed(f);
  const from = f.tick;
  until(f, LINES[4][1]);
  assert.deepEqual(f.over.map(([at, who, text]) => [at - from, who, text]),
    [[1, GLOUPHRIE, "Em Gal lauf rei!"], [4, GLOUPHRIE, "Emeto Laufolly egramentos umesco lamiten gan!"]]);
  assert.deepEqual(f.log.filter(([, kind]) => kind === "loc").map(([at, , ...loc]) => [at - from, ...loc]), [
    [2145, 4961], [2151, 4961], [2142, 4962], [2154, 4962], [2139, 4963], [2157, 4963], [2136, 4964], [2160, 4964],
  ].map((tile, index) => [8 + index, TORTOISE, 4577, ...tile]));
});

test("the goblins run, two and then two more", async (t) => {
  const f = await actor(t);
  await reach(f, LINES[5][1]);
  assert.deepEqual([where(cast(f, GOBLINS[0])), where(cast(f, GOBLINS[1])), cast(f, GLOUPHRIE)], [[2147, 4953], [2148, 4953], undefined]);
  await reach(f, LINES[6][1]);
  await proceed(f);
  const from = f.tick;
  const seen = new Map();
  while (varbit(f, CUTSCENE) && f.tick < from + 60) {
    for (const id of GOBLINS) {
      const goblin = cast(f, id);
      if (goblin) (seen.get(id) ?? seen.set(id, []).get(id)).push([f.tick - from, ...where(goblin)]);
    }
    tick(f);
  }
  const last = (id) => seen.get(id).at(-1), first = (id) => seen.get(id)[0];
  assert.deepEqual([last(GOBLINS[0]), last(GOBLINS[1])], [[4, 2151, 4950], [9, 2151, 4949]]);
  assert.deepEqual([first(GOBLINS[2]), first(GOBLINS[3])], [[10, 2148, 4956], [10, 2148, 4956]]);
  assert.deepEqual([last(GOBLINS[3]), last(GOBLINS[2])], [[26, 2151, 4948], [26, 2151, 4950]]);
  assert.deepEqual(f.over.slice(-2).map(([at, who, text]) => [at - from, who, text]), [[16, GOBLINS[3], "Scarey tortisses! Runz!"], [16, GOBLINS[2], "Runz away!"]]);
});

test("a teleport or a death mid-battle ends it; the player is seen, free and hears the story anew", async (t) => {
  for (const cut of [
    (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
    (f) => { f.player.setHitpoints(0); f.player.moveTo(new h.core.Location(3222, 3218, 0)); },
  ]) {
    const f = await actor(t);
    await reach(f, LINES[2][1]);
    cut(f);
    for (let i = 0; i < 20; i++) tick(f);
    f.player.setHitpoints(10);
    assert.deepEqual([f.player.getNpcTransformationId(), varbit(f, CUTSCENE), varbit(f, MINIMAP), h.stage(f)], [-1, 0, 0, 2]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(actors(f).length, 0);
    f.player.moveTo(new h.core.Location(...AT));
    tick(f);
    await h.talk(f, f.npcs[0]);
    await reach(f, BOTH);
    t.mock.restoreAll();
  }
});

test("a tablet and a teleport spell are refused during the scene, and it plays on", async (t) => {
  const f = await actor(t);
  await reach(f, LINES[1][1]);
  await refusesTeleports(f, tick);
  await reach(f, LINES[2][1]);
});

test("a logout mid-battle is saved in Hazelmere's hut", async (t) => {
  const f = await actor(t);
  await reach(f, LINES[1][1]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.getArea()?.leave(f.player, true);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], AT);
});
