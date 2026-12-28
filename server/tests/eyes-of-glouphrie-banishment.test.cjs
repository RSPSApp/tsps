// Run after `yarn build`: node --test tests/eyes-of-glouphrie-banishment.test.cjs
//
// Argento's death and Glouphrie's banishment in Hazelmere's story, as four public rsprox.com recordings on normal worlds
// time them (docs/quests/eyes-of-glouphrie-banishment.md). Real packets, every plugin, the real map and transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { refusesTeleports } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const HAZELMERE = 13610, HE_STANDS = [2678, 3086, 1], AT = [2677, 3086, 1];
const QUEST = 2497, CUTSCENE = 542, MINIMAP = 6719, UNSEEN = 716, ATMOSPHERE = (161 << 16) | 1;
const KING = 4646, GLOUPHRIE = 4645, OAKNOCK = 4644, YOUNG = 4647, ARGENTO = [2423, 3399];
const NPC_HEAD = (231 << 16) | 2;
const LAST_WORDS = "during one such trip, I was filled with a great sense of foreboding...", RUSHED = "He refused to talk to me and his aura was";
const SUMMONED = "He prepared it, and summoned the advisors to Argento..", WHERE = "So where's this Arposandra place anyway?";
/** [speaker, words, head]. */
const DEATH = [
  ["Hazelmere", "I felt a shadow pass over me, and a tingling in the air, even though the weather was fine and dry.", 13983],
  ["Hazelmere", "Then I felt a sudden pain, as if the Anima Mundi was crying out with the loss of a favoured child....", 13983],
  ["Hazelmere", "And I knew that one of the Old Ones had died, and I had lost a friend.", 13983],
];
const COUNCIL = [
  ["King Healthorg", "Why have you summoned us here?", 588],
  ["Oaknock the Engineer", "You'll see sire. Switch the machine on!", 588],
  ["King Healthorg", "What is the meaning of this?", 571],
  ["Oaknock the Engineer", "The Silver Spirit Tree is dead!", 614],
  ["Oaknock the Engineer", "Glouphrie has been using his foul arts to mask the truth! What other secrets has he been keeping?", 615],
  ["King Healthorg", "Explain yourself!", 614],
  ["Glouphrie the Untrusted", "I live to serve you sire. I work for the good of us all.", 592],
  ["King Healthorg", "How can lying to your fellow gnomes be 'Good'?", 614],
  ["Glouphrie the Untrusted", "Some things are best kept secret...", 592],
  ["King Healthorg", "Even from your King!?", 614],
  ["Glouphrie the Untrusted", "Occasionally.", 592],
  ["King Healthorg", "Enough! How can I trust a gnome who hides things from me?", 572],
  ["Glouphrie the Untrusted", "No gnome can blame you for what you do not know.", 592],
  ["King Healthorg", "That is NOT how I rule.", 614],
  ["King Healthorg", "Glouphrie. You are no longer my advisor. Leave this place.", 615],
  ["Glouphrie the Untrusted", "Only the naive believe they can rule without someone like me.", 615],
  ["Glouphrie the Untrusted", "Your empire will crack and gnomes will become but a joke.", 615],
  ["King Healthorg", "Sarko!", 614],
  ["Glouphrie the Untrusted", "So be it. I'll be watching.", 592],
  ["Hazelmere", "And so Glouphrie left and travelled with some companions to a place they called Arposandra. We have heard nothing but rumours about them since...", 13985],
];

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2677, 3086], [2422, 3399]], { definitions: true });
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
  f.heads = {};
  for (const [name, note] of [
    ["sendCameraMoveTo", (x, y, height, rates) => ["move", height, rates.rate]],
    ["sendCameraLookAt", (x, y, height, rates) => ["look", height, rates.rate]],
    ["sendJingle", (id, length = 0) => ["jingle", id, length]],
    ["sendSound", (id, volume, delay) => (delay ? ["sound", id, delay] : ["sound", id])],
    ["sendGraphic", (graphic, at) => ["graphic", graphic.id]],
    ["mountSubInterface", (target, id, mode, { postScripts } = {}) => [postScripts?.[0]?.args[1] === 255 ? "dark" : "mount"]],
    ["sendSubInterface", (target, id) => ["overlay", target === ATMOSPHERE ? id : null]],
    ["sendObjectAnimation", (object, animation) => ["loc", object.getId(), animation.getId(), ...where({ getLocation: () => object.getLocation(), getPrivateArea: () => f.player.getPrivateArea() })]],
  ]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { f.log.push([f.tick, ...note(...args)]); return real(...args); };
  }
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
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

/** Plays the lines, checking each one's speaker and head; the ticks before each, from the continue before it. */
async function play(f, lines) {
  const waits = [];
  let since = f.tick;
  for (const [who, text, head] of lines) {
    until(f, text);
    waits.push(f.tick - since);
    assert.equal(h.shown(f).who, who);
    assert.equal(f.heads[NPC_HEAD], head, text);
    await proceed(f);
    since = f.tick;
  }
  return waits;
}
const kinds = (f, ...wanted) => f.log.map(([, ...note]) => note).filter(([kind]) => wanted.includes(kind));

test("Argento's death: its lines and the ticks between them, and the story goes on after it", async (t) => {
  const f = await actor(t);
  await reach(f, LAST_WORDS);
  await proceed(f);
  // dcbee996: 1134 to 1142, 1145 to 1156, 1159 to 1163.
  assert.deepEqual(await play(f, DEATH), [8, 11, 4]);
  const since = f.tick;
  for (let i = 0; i < 40 && !shown(f)?.endsWith(RUSHED); i++) tick(f);
  assert.ok(shown(f)?.endsWith(RUSHED), "none of the transcript's own telling is said again");
  assert.equal(f.tick - since, 9, "1166 to 1175");
  assert.deepEqual([where(f.player), f.player.getPrivateArea(), varbit(f, CUTSCENE), f.player.getNpcTransformationId()], [AT.slice(0, 2), null, 0, -1]);
});

test("Argento's death: the tree's forms, the overlays, the camera and the sounds", async (t) => {
  const f = await actor(t);
  await reach(f, LAST_WORDS);
  f.log.length = 0;
  await proceed(f);
  until(f, DEATH[0][1]);
  assert.equal(f.player.getNpcTransformationId(), UNSEEN);
  assert.deepEqual(kinds(f, "jingle"), [["jingle", 224, 155000]]);
  assert.deepEqual(kinds(f, "move", "look", "loc"), [["loc", 17273, 4570, ...ARGENTO], ["move", 450, 232], ["look", 400, 232], ["move", 525, 1]]);
  f.log.length = 0;
  await proceed(f);
  const forms = [];
  const tree = () => (h.core.ObjectManager.objectsAt(f.player.getPrivateArea().sourceTile(...ARGENTO, 0)) ?? []).map((object) => object.getId());
  while (varbit(f, CUTSCENE) && forms.length < 200) {
    if (shown(f)) await proceed(f);
    else tick(f);
    if (f.player.getPrivateArea()) forms.push(tree().join());
  }
  assert.deepEqual(forms.filter((form, index) => form !== forms[index - 1]), ["17279", "17274", "17277"], "one tree at a time");
  assert.deepEqual(kinds(f, "sound", "graphic", "jingle", "loc"),
    [["loc", 17279, 4571, ...ARGENTO], ["sound", 2941], ["sound", 3424], ["graphic", 775], ["sound", 2945], ["jingle", 225, 12000]]);
  assert.deepEqual(kinds(f, "overlay").map(([, id]) => id).filter((id) => [450, 96, 97, 98].includes(id)), [450, 97, 98, 96, 96, 98]);
});

test("the banishment: its lines, heads and the ticks between them, and the story goes on after it", async (t) => {
  const f = await actor(t);
  await reach(f, SUMMONED);
  assert.equal(varbit(f, QUEST), 11);
  await proceed(f);
  // dcbee996: 1194 to 1201, 1206 to 1211, 1219 to 1222; the rest follow their continue.
  assert.deepEqual(await play(f, COUNCIL), [7, 0, 5, 0, 0, 3, ...Array(14).fill(0)]);
  const since = f.tick;
  until(f, WHERE);
  assert.equal(f.tick - since, 14, "1272 to 1286");
  assert.equal(varbit(f, QUEST), 12);
  assert.deepEqual([where(f.player), f.player.getPrivateArea(), varbit(f, CUTSCENE), varbit(f, MINIMAP)], [AT.slice(0, 2), null, 0, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(actors(f).length, 0);
});

test("the banishment: who stands where, and who leaves", async (t) => {
  const f = await actor(t);
  await reach(f, COUNCIL[0][1]);
  assert.equal(f.player.getNpcTransformationId(), UNSEEN);
  assert.deepEqual([KING, GLOUPHRIE, OAKNOCK, YOUNG].map((id) => where(cast(f, id))), [[2423, 3398], [2422, 3398], [2421, 3399], [2422, 3400]]);
  await reach(f, "Explain yourself!");
  assert.deepEqual(where(cast(f, GLOUPHRIE)), [2423, 3397]);
  await reach(f, COUNCIL[7][1]);
  assert.deepEqual([cast(f, OAKNOCK), cast(f, YOUNG)], [undefined, undefined]);
  await reach(f, "rumours about them since...");
  await proceed(f);
  for (let i = 0; i < 4; i++) tick(f);
  assert.deepEqual(where(cast(f, GLOUPHRIE)), [2423, 3393]);
  tick(f);
  assert.equal(cast(f, GLOUPHRIE), undefined, "1277");
  const gone = f.tick;
  tick(f);
  assert.equal(f.log.findLast(([, kind]) => kind === "dark")[0], gone + 1, "1278: the screen goes dark a tick after he is gone");
});

test("the banishment: the camera, the jingles and the tree", async (t) => {
  const f = await actor(t);
  await reach(f, SUMMONED);
  f.log.length = 0;
  await reach(f, WHERE);
  assert.deepEqual(kinds(f, "jingle"), [
    ["jingle", 210, 110000], ["jingle", 211, 110000], ["jingle", 212, 110000], ["jingle", 213, 110000],
    ["jingle", 214, 110000], ["jingle", 215, 110000], ["jingle", 216, 14000],
  ]);
  assert.deepEqual(kinds(f, "move", "look"), [["move", 325, 232], ["look", 100, 232], ["move", 250, 1], ["look", 100, 5], ["move", 350, 1]]);
  assert.deepEqual(kinds(f, "sound", "loc"), [["sound", 2944], ["loc", 17277, 4576, ...ARGENTO]]);
});

test("a teleport or a death in either scene ends it; the player is seen, free and hears the story anew", async (t) => {
  for (const line of [DEATH[1][1], COUNCIL[6][1]]) for (const dies of [false, true]) {
    const f = await actor(t);
    await reach(f, line);
    if (dies) f.player.setHitpoints(0);
    f.player.moveTo(new h.core.Location(3222, 3218, 0));
    for (let i = 0; i < 20; i++) tick(f);
    f.player.setHitpoints(10);
    assert.deepEqual([f.player.getNpcTransformationId(), varbit(f, CUTSCENE), varbit(f, MINIMAP), h.stage(f)], [-1, 0, 0, 2]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(actors(f).length, 0);
    f.player.moveTo(new h.core.Location(...AT));
    tick(f);
    await h.talk(f, f.npcs[0]);
    await reach(f, DEATH[0][1]);
  }
});

test("a tablet and a teleport spell are refused during both scenes, and they play on", async (t) => {
  for (const [line, next] of [[DEATH[1][1], DEATH[2][1]], [COUNCIL[6][1], COUNCIL[7][1]]]) {
    const f = await actor(t);
    await reach(f, line);
    await refusesTeleports(f, tick);
    await reach(f, next);
  }
});

test("a logout in either scene is saved in Hazelmere's hut", async (t) => {
  for (const line of [DEATH[1][1], COUNCIL[6][1]]) {
    const f = await actor(t);
    await reach(f, line);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.getArea()?.leave(f.player, true);
    const at = f.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], AT);
  }
});
