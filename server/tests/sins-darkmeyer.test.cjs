// Run after a build: node --test --test-concurrency=1 tests/sins-darkmeyer.test.cjs
//
// Sins of the Father, stages 72 to 104: Polmafi's disguise, Damien's confrontation, fight and death
// in the manor copy, the Darkmeyer briefing, the cracked wall, the Arboretum door and Desmodus,
// Mordan, the prison cutscene and the wrong-order and repeat talks. Real Player, plugins, cache and
// map (quest-capture-harness); tiles and tick offsets are those of RSProx captures local 101499 and
// 1140 (source tiles; the scenes run in copies of them).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");

const PREREQUISITES = ["priest_in_peril", "in_search_of_the_myreque", "in_aid_of_the_myreque",
  "darkness_of_hallowvale", "vampyre_slayer", "taste_of_hope"];
const VYREWATCH = [9634, 9636, 9638];
const UNSCENTED = [24673, 24674, 24675];
const SCENTED = [24676, 24678, 24680];

let core;

before(async () => {
  h.key = "sins_of_the_father";
  await h.setup([[3601, 9612], [3729, 3318], [3720, 3357], [3707, 3188], [3627, 3330], [3612, 3363], [3662, 3347],
    [3618, 3378], [3696, 3181]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function actor(t, { stage = 0, at = [3601, 9611, 0], items = [], worn = [], ...options } = {}) {
  const f = h.actor(t, { done: PREREQUISITES, stage, at, items, ...options });
  if (worn.length) wear(f, ...worn);
  const sender = f.player.getPacketSender();
  for (const name of ["sendSong", "sendCameraMoveTo", "sendSound"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      f.calls.push({ tick: f.tick, name, args });
      return original(...args);
    };
  }
  return f;
}

const wear = (f, ...ids) => ids.forEach((id, slot) => f.player.getEquipment().setItem(slot, new core.Item(id, 1)));
const give = (f, ...ids) => { for (const id of ids) f.player.getInventory().add(new core.Item(id, 1), false); };
const has = (f, id) => f.player.getInventory().getAmount(id);
const owned = (f, id) => [...core.World.getNpcs()].filter((npc) => npc && npc.getOwner?.() === f.player
  && (id === undefined ? ![8220, 8230].includes(npc.getId()) : npc.getId() === id));
const one = (f, id) => owned(f, id)[0];
const area = (f) => (typeof f.player.getArea()?.toSource === "function" ? f.player.getArea() : null);
const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
const where = (f, mobile = f.player) => xyz(area(f)?.contains(mobile.getLocation())
  ? area(f).toSource(mobile.getLocation()) : mobile.getLocation());
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const cinematic = (f) => varbit(f, 542) === 1;
const songs = (f) => f.calls.filter((call) => call.name === "sendSong").map((call) => call.args[0]);
const line = (f) => h.shown(f)?.text ?? "";
const camera = (f, x, y) => f.calls.some((call) => {
  if (call.name !== "sendCameraMoveTo") return false;
  const source = area(f) ? area(f).toSource(new core.Location(call.args[0], call.args[1], 0)) : null;
  return source ? source.getX() === x && source.getY() === y : call.args[0] === x && call.args[1] === y;
});
const objectAt = (f, id, [x, y, z]) => core.MapObjects.get(id, area(f).sourceTile(x, y, z), area(f));
const boxed = (f, text) => f.calls.some((call) => call.name === "sendString"
  && call.args.some((arg) => String(arg).replace(/<br>/g, " ").includes(text)));
const itemsDrawn = (f) => f.calls.filter((call) => call.name.startsWith("sendItemOnInterface")).flatMap((call) => call.args.flat());

/** The player's actors move and fight, and their update flags clear, as World.process has them. */
function moveActors(f) {
  for (const npc of owned(f)) {
    npc.process();
    npc.setNeedsPlacement(false);
    npc.getUpdateFlag().reset();
  }
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    moveActors(f);
  }
}

function until(f, done, limit = 60, what = "condition") {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    tick(f);
  }
  assert.fail(`${what} never happened; at ${where(f)}, stage ${h.stage(f)}, chat ${JSON.stringify(h.shown(f))}, said ${JSON.stringify(f.said.slice(-4))}`);
}

/** Continues the line on screen; returns the tick of the continue. */
async function next(f) {
  const at = f.tick;
  await h.continueLine(f);
  moveActors(f);
  return at;
}

/** Continues (and waits through scenes) until a line matches; it is left on screen. */
async function readTo(f, pattern, picks = [], limit = 300) {
  for (let i = 0; i < limit; i++) {
    const shown = h.shown(f);
    if (shown?.text && pattern.test(shown.text)) return;
    if (!shown?.text) tick(f);
    else if (shown.who === "menu") await h.choose(f, picks.shift());
    else await next(f);
  }
  assert.fail(`never said ${pattern}; ${JSON.stringify(f.said.slice(-6))}`);
}

/** A world spawn as npc-spawns.json places it, with the player next to it. */
function beside(f, id, [x, y, z], from = [x, y - 1, z]) {
  const npc = h.spawn(f, id, [x, y, z]);
  f.player.moveTo(new core.Location(...from));
  h.ticks(f, 2);
  return npc;
}

function shut(f) {
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f);
}

/** One whole talk, as "who: text" lines. */
async function talk(f, npc, picks = []) {
  shut(f);
  return h.converse(f, () => h.talk(f, npc), picks);
}

const clickObject = (f, name, option, tile, id) => {
  const object = new core.GameObject(id, new core.Location(...tile), 10, 0);
  const event = { player: f.player, object, objectId: id, definition: core.ObjectDefinition.forPlayer(id, f.player),
    location: { x: tile[0], y: tile[1], z: tile[2] }, clickType: 1, handled: false };
  h.PM.emitObjectInteraction(event);
  return event;
};

// ---------------------------------------------------------------------------
// Polmafi
// ---------------------------------------------------------------------------

test("Polmafi without the outfit: 74 on what is needed, then only the short question", async (t) => {
  const f = actor(t, { stage: 72 });
  const polmafi = beside(f, 8290, [3601, 9612, 0]);
  const first = await talk(f, polmafi);
  assert.match(first[0], /Good to see you/);
  assert.ok(first.some((entry) => entry.includes("Not yet.")), JSON.stringify(first));
  assert.equal(h.stage(f), 74);
  const again = await talk(f, polmafi);
  assert.match(again[0], /^Polmafi Ferdygris: Hello there\. Do you have a vyrewatch disguise yet\?/);
  assert.equal(again.length, 3);
});

test("Polmafi first met carrying the outfit: the greeting, then the hand-over in item boxes", async (t) => {
  const f = actor(t, { stage: 72, items: VYREWATCH });
  const polmafi = beside(f, 8290, [3601, 9612, 0]);
  await h.talk(f, polmafi);
  assert.match(line(f), /^Good to see you/);
  await readTo(f, /^I need to look like/);
  await next(f);
  assert.equal(h.stage(f), 74);
  assert.match(line(f), /^That's a good idea/);
  await readTo(f, /Here you go\.\|I'll keep it for now\./);
  await h.choose(f, "Here you go.");
  await next(f);
  assert.equal(h.stage(f), 76);
  assert.ok(boxed(f, "You give Polmafi the vyrewatch disguise."), "an item box, not a chat message");
  assert.ok(!f.messages.some((message) => !message.type && /You give Polmafi/.test(message.text)));
  assert.ok(itemsDrawn(f).includes(9634) && itemsDrawn(f).includes(9636));
  assert.deepEqual(VYREWATCH.map((id) => has(f, id)), [0, 0, 0]);
  await next(f);
  assert.match(line(f), /^Here's your finished disguise/);
  assert.deepEqual(UNSCENTED.map((id) => has(f, id)), [0, 0, 0], "not yet given");
  await next(f);
  assert.equal(h.stage(f), 78);
  assert.ok(boxed(f, "Polmafi gives you a finished vyre noble disguise."));
  assert.deepEqual(UNSCENTED.map((id) => has(f, id)), [1, 1, 1]);
  await readTo(f, /^There was enough material/);
});

test("Polmafi shut after the hand-over finishes it; a full pack waits; afterwards he points at the chest", async (t) => {
  const f = actor(t, { stage: 76 });
  const polmafi = beside(f, 8290, [3601, 9612, 0]);
  for (let i = 0; i < 28; i++) give(f, 1931); // a pack full of pots
  const refused = await talk(f, polmafi);
  assert.match(refused[0], /Here's your finished disguise/);
  assert.equal(h.stage(f), 76);
  assert.ok(f.messages.some((message) => /enough inventory space/.test(message.text)));
  f.player.getInventory().resetItems().refreshItems();
  await talk(f, polmafi);
  assert.equal(h.stage(f), 78);
  assert.deepEqual(UNSCENTED.map((id) => has(f, id)), [1, 1, 1]);
  shut(f);
  await h.talk(f, polmafi);
  assert.match(line(f), /^There was enough material/);
});

test("Inspect describes each unscented piece in an item box", (t) => {
  const f = actor(t, { stage: 78, items: UNSCENTED });
  for (const [slot, id] of UNSCENTED.entries()) {
    ItemActionPacketListener.handleAction(f.player, 149 << 16, id, slot, 1, "Inspect");
    h.tick(f);
    assert.match(line(f), /needs? to be scented with vampyre blood before (it|they) can be used\./, `${id}`);
    shut(f);
  }
});

// ---------------------------------------------------------------------------
// Damien
// ---------------------------------------------------------------------------

/** Slepe's Veliaf at 82: through "Let's do this." to the tick of the player line's continue. */
async function setOut(t) {
  const f = actor(t, { stage: 82, at: [3729, 3317, 0], items: UNSCENTED });
  const veliaf = beside(f, 8278, [3729, 3318, 0], [3729, 3317, 0]);
  await h.talk(f, veliaf);
  await readTo(f, /Let's do this\.\|/);
  await h.choose(f, "Let's do this.");
  assert.equal(line(f), "Let's do this.");
  const start = await next(f);
  return { f, start };
}

test("the confrontation plays in a copy with its cast, the first line 14 ticks in", async (t) => {
  const { f, start } = await setOut(t);
  until(f, () => area(f), 6, "the copy");
  assert.ok(Math.abs(f.tick - start - 3) <= 1, `rebuild at +${f.tick - start}`);
  assert.ok(cinematic(f));
  assert.ok(songs(f).includes(561));
  assert.deepEqual(where(f), [3726, 3357, 1]);
  assert.deepEqual(where(f, one(f, 9562)), [3718, 3357, 1]);
  assert.deepEqual(where(f, one(f, 9565)), [3718, 3360, 1]);
  assert.ok(objectAt(f, 29733, [3719, 3357, 1]), "the stool is gone");
  until(f, () => h.shown(f)?.text, 16, "the first line");
  assert.ok(Math.abs(f.tick - start - 14) <= 1, `first line at +${f.tick - start}`);
  assert.match(line(f), /^So here you are/);
  assert.equal(h.shown(f).npcId, 9562);
  assert.ok(camera(f, 3725, 3357));
  assert.deepEqual(where(f), [3720, 3357, 1], "the player walked up");
  assert.deepEqual(where(f, one(f, 9527)), [3720, 3358, 1], "Veliaf beside them");
});

/** From the confrontation to the first tick of the fight. */
async function intoFight(t) {
  const { f } = await setOut(t);
  await readTo(f, /^That is true for all of us!/);
  await next(f);
  const fire = f.tick - 1;
  until(f, () => h.shown(f)?.text, 12, "the fire");
  assert.ok(Math.abs(f.tick - fire - 8) <= 1, `next line at +${f.tick - fire}`);
  assert.match(line(f), /^Time to see/);
  assert.ok(objectAt(f, 37994, [3722, 3357, 1]), "fire at the doorway");
  assert.ok(camera(f, 3719, 3358) && camera(f, 3722, 3354));
  await readTo(f, /^You can and you will!/);
  await next(f);
  until(f, () => !one(f, 9565), 12, "Crombwick dies");
  until(f, () => h.shown(f)?.text, 8, "Come on then");
  assert.match(line(f), /^Come on then!/);
  assert.equal(h.shown(f).npcId, 9563, "the stronger Damien's head");
  assert.ok(camera(f, 3714, 3357));
  assert.equal(h.stage(f), 82);
  const start = await next(f);
  until(f, () => h.stage(f) === 84, 8, "stage 84");
  assert.ok(Math.abs(f.tick - start - 4) <= 1, `84 at +${f.tick - start}`);
  return f;
}

test("the fight: fire wall, Veliaf, Damien's attacks every five ticks and a fire on the sixth turn", async (t) => {
  const f = await intoFight(t);
  assert.ok(songs(f).includes(678), "Vampyre Assault");
  assert.equal(cinematic(f), false);
  assert.equal(varbit(f, 6719), 0);
  assert.ok(objectAt(f, 37995, [3722, 3357, 1]));
  assert.ok(!objectAt(f, 37994, [3722, 3357, 1]));
  assert.ok(one(f, 9528), "Veliaf fights");
  const damien = one(f, 9564);
  assert.deepEqual(where(f, damien), [3718, 3357, 1]);
  assert.equal(damien.getCombat().getTarget(), f.player);
  const attacks = [];
  const animate = damien.performAnimation.bind(damien);
  damien.performAnimation = (animation) => {
    attacks.push({ tick: f.tick, id: animation.getId() });
    return animate(animation);
  };
  for (let i = 0; i < 40; i++) {
    f.player.setHitpoints(99);
    tick(f);
  }
  assert.ok(attacks.length >= 7, JSON.stringify(attacks));
  for (let i = 1; i < 7; i++) assert.equal(attacks[i].tick - attacks[i - 1].tick, 5, JSON.stringify(attacks));
  assert.ok(attacks.slice(0, 5).every((entry) => [1978, 7554].includes(entry.id)), JSON.stringify(attacks));
  assert.equal(attacks[5].id, 728, "the sixth turn is the fire");
  assert.ok(Math.abs(where(f, one(f, 9528))[1] - 3358) <= 1);
  const poison = { attacker: damien, target: f.player, severity: 30, venomous: false, handled: false };
  h.PM.emitCustomEvent("combat:npc-poison", poison);
  assert.equal(poison.severity, 20);
});

test("in the fight Damien takes damage from the Ivandis flail and none from a whip", async (t) => {
  const f = await intoFight(t);
  const damien = one(f, 9564);
  const whip = h.swing(f, damien, core.ItemIdentifiers.ABYSSAL_WHIP);
  assert.ok(whip.length, "the whip swung");
  assert.deepEqual(whip.filter((damage) => damage > 0), []);
  assert.ok(h.swing(f, damien, core.ItemIdentifiers.IVANDIS_FLAIL).some((damage) => damage > 0));
});

test("Damien's death: 86 two ticks later, the scented set in an item box, then Veliaf speaks up (88)", async (t) => {
  const f = await intoFight(t);
  f.player.setHitpoints(99);
  const damien = one(f, 9564);
  damien.getCombat().addDamage(f.player, 10);
  damien.setHitpoints(0);
  const killed = f.tick;
  damien.appendDeath();
  assert.equal(h.stage(f), 84);
  until(f, () => h.stage(f) === 86, 5, "stage 86");
  assert.ok(Math.abs(f.tick - killed - 2) <= 1, `86 at +${f.tick - killed}`);
  assert.equal(varbit(f, 10352), 3);
  assert.deepEqual(SCENTED.map((id) => has(f, id)), [1, 1, 1]);
  assert.deepEqual(UNSCENTED.map((id) => has(f, id)), [0, 0, 0]);
  assert.ok(songs(f).includes(557));
  assert.equal(one(f, 9564), undefined);
  assert.ok(one(f, 9529), "Veliaf, done fighting");
  assert.ok(!objectAt(f, 37995, [3722, 3357, 1]));
  until(f, () => boxed(f, "As Damien dies, you use his blood to scent your disguise."), 4, "the box");
  assert.ok(itemsDrawn(f).includes(24676) && itemsDrawn(f).includes(24678));
  await next(f);
  until(f, () => h.shown(f)?.text, 4, "Veliaf");
  assert.equal(line(f), "Got what you need?");
  await readTo(f, /^Looks like it\./);
  assert.equal(h.stage(f), 86);
  await next(f);
  assert.equal(h.stage(f), 88);
  await readTo(f, /What do you think this means/);
  await h.choose(f, "I'll see you there.");
  await readTo(f, /^I'll see you there\./);
  await next(f);
  // Still in the manor copy, which he leaves as he likes.
  assert.ok(area(f));
  const again = await talk(f, one(f, 9529), ["I'll see you there."]);
  assert.match(again[0], /No need for us to stick around/);
  shut(f);
  f.player.moveTo(area(f).sourceTile(3725, 3356, 1));
  tick(f, 3);
  const stairs = area(f).sourceTile(3725, 3354, 1);
  await h.dispatch(f, { type: "object_option", id: 32646, x: stairs.getX(), y: stairs.getY(), clickType: 1 });
  tick(f, 8);
  assert.equal(area(f), null);
  assert.deepEqual(where(f), [3725, 3352, 0], "down the stairs, on the real map");
  assert.equal(owned(f).length, 0);
});

test("the confrontation shut early, or a logout in the fight, comes back outside Slepe church", async (t) => {
  const { f } = await setOut(t);
  until(f, () => h.shown(f)?.text, 18, "the first line");
  shut(f);
  until(f, () => !area(f), 12, "back");
  assert.deepEqual(where(f), [3729, 3317, 0]);
  assert.equal(h.stage(f), 82);
  assert.equal(varbit(f, 542), 0);
  assert.equal(owned(f).length, 0);

  const g = await intoFight(t);
  h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() });
  assert.deepEqual(where(g), [3729, 3317, 0]);
  assert.equal(owned(g).length, 0);
  assert.equal(h.stage(g), 84);
  const veliaf = beside(g, 8278, [3729, 3318, 0], [3729, 3317, 0]);
  await h.talk(g, veliaf);
  assert.equal(line(g), "Are you ready to deal with Damien?");
});

test("in the manor after leaving early, the world Veliaf asks what was got", async (t) => {
  const f = actor(t, { stage: 86, at: [3720, 3358, 1] });
  const veliaf = beside(f, 1033, [3720, 3359, 1], [3720, 3358, 1]);
  const lines = await talk(f, veliaf, ["I'll see you there."]);
  assert.match(lines[0], /Got what you need\?/);
  assert.equal(h.stage(f), 88);
});

// ---------------------------------------------------------------------------
// Briefing and the cracked wall
// ---------------------------------------------------------------------------

test("Vanescula briefs only a scented disguise, carried or worn", async (t) => {
  const f = actor(t, { stage: 88, at: [3708, 3186, 0] });
  const vanescula = beside(f, 8292, [3708, 3187, 0]);
  const without = await talk(f, vanescula);
  assert.deepEqual(without.slice(0, 2), ["Vanescula Drakan: Do you have the disguise?", "PLAYER: Not yet."]);
  assert.equal(h.stage(f), 88);
  wear(f, ...SCENTED);
  shut(f);
  await h.talk(f, vanescula);
  assert.match(line(f), /^Well well, the vampyre slayer returns/);
});

test("the cracked wall: a refusal, then the squeeze, 92 a tick in, and no chat message", (t) => {
  const f = actor(t, { stage: 90, at: [3627, 3328, 0], items: SCENTED });
  clickObject(f, "Cracked wall", "Enter", [3627, 3329, 0], 39170);
  tick(f, 3);
  assert.equal(h.stage(f), 90, "the disguise must be worn");
  assert.match(line(f), /wear your vyre noble disguise/);
  assert.deepEqual(where(f), [3627, 3328, 0]);
  shut(f);

  wear(f, ...SCENTED);
  const click = f.tick;
  clickObject(f, "Cracked wall", "Enter", [3627, 3329, 0], 39170);
  assert.equal(f.animations.at(-1).id, 2594);
  assert.deepEqual(where(f), [3627, 3328, 0]);
  tick(f, 1);
  assert.equal(h.stage(f), 92);
  assert.deepEqual(where(f), [3627, 3332, 0]);
  assert.equal(f.tick - click, 1);
  tick(f, 2);
  assert.equal(h.shown(f), null);
  assert.ok(!f.messages.some((message) => /squeeze/i.test(message.text)));
  assert.ok(f.calls.some((call) => call.name === "sendSound" && call.args[0] === 2489));

  clickObject(f, "Cracked wall", "Enter", [3627, 3331, 0], 39170);
  tick(f, 3);
  assert.deepEqual(where(f), [3627, 3328, 0], "and back out");
  assert.equal(h.stage(f), 92);
});

// ---------------------------------------------------------------------------
// Darkmeyer
// ---------------------------------------------------------------------------

test("Mordan before Desmodus makes no small talk, and nothing moves on", async (t) => {
  const f = actor(t, { stage: 92, at: [3662, 3346, 0] });
  const mordan = beside(f, 9589, [3662, 3347, 0]);
  const lines = await talk(f, mordan);
  assert.deepEqual(lines.map((entry) => entry.split(": ")[1]),
    ["Hey there.", "I'm not interested in making small talk.", "Suit yourself."]);
  assert.equal(h.stage(f), 92);
});

test("the Arboretum door: the task at 92, Desmodus's question at 94, and 104 once he is satisfied", async (t) => {
  const f = actor(t, { stage: 92, at: [3613, 3362, 0] });
  const door = () => h.clickObject(f, 39251, [3614, 3362]);
  const standing = () => core.MapObjects.get(39251, new core.Location(3614, 3362, 0), null);
  const first = await h.converse(f, door);
  assert.match(first[0], /What are you doing\?/);
  assert.ok(first.some((entry) => entry.includes("Mordan Nikazsi is the juvinate")), JSON.stringify(first));
  assert.equal(h.stage(f), 94);
  shut(f);
  const second = await h.converse(f, door);
  assert.match(second[0], /Did you find Mordan Nikazsi\?/);
  h.quest().setStage(f.player, 102);
  shut(f);
  assert.ok(standing(), "closed until now");
  await door();
  tick(f, 2);
  assert.equal(h.stage(f), 104);
  assert.ok(!standing(), "the door opens");
});

test("the guard and Ron answer while the family is held", async (t) => {
  const f = actor(t, { stage: 96, at: [3618, 3378, 0] });
  const guard = beside(f, 9590, [3617, 3380, 0], [3618, 3380, 0]);
  assert.equal(guard.getContentId(f.player), 15836);
  assert.match((await talk(f, guard))[0], /Leave me alone/);
  h.quest().setStage(f.player, 100);
  assert.match((await talk(f, guard))[0], /Go tell Lasiurus/);
  const ron = beside(f, 8294, [3620, 3376, 0], [3619, 3376, 0]);
  assert.equal(ron.getContentId(f.player), 9596);
  const lines = await talk(f, ron);
  assert.match(lines[0], /Hello\./);
  assert.ok(f.messages.some((message) => /boy doesn't seem to want to talk/.test(message.text)));
});

const VARBIT_BLOOD_MOON = 15464; // hides the prisoner and the guard once it is at its last value
const PRISONER_TALK = [
  [15837, "Hello there!", 567],
  [undefined, "How are you doing in there?", 554],
  [15837, "Oh I'm great. Lord Jovkai takes good care of us.", 567],
  [undefined, "So you don't want to escape?", 554],
  [15837, "Why would I want to do that? I'm very happy as I am.", 576],
  [undefined, "If you say so.", 588],
];
const doorAt = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null);

for (const [when, stage] of [["with the quest done", 138], ["while the family is held", 96], ["before the quest", 0]]) {
  test(`the prisoner's cell door ${when}: Open is his talk through the bars, and the door stays shut`, async (t) => {
    const f = actor(t, { stage, at: [3618, 3380, 0] });
    const prisoner = h.spawn(f, 9592, [3620, 3379, 0]);
    await h.clickObject(f, 38012, [3620, 3379]);
    assert.deepEqual(where(f), [3619, 3379, 0], "at the bars, outside the cell");
    assert.equal(prisoner.getInteractingMobile(), f.player, "he turns to the player");
    for (const [npcId, text, head] of PRISONER_TALK) {
      const shown = h.shown(f);
      assert.equal(shown?.text, text);
      assert.equal(shown.npcId, npcId);
      const current = f.player.getDialogueManager().getCurrent();
      assert.equal(current.expression, head, text);
      await next(f);
    }
    assert.equal(h.shown(f), null);
    assert.ok(doorAt(38012, 3620, 3379), "still shut");
    assert.equal(h.stage(f), stage);
  });
}

test("the other cell door is Maria's talk while she is held, and moves the quest as hers does", async (t) => {
  const f = actor(t, { stage: 96, at: [3619, 3380, 0] });
  const maria = h.spawn(f, 8293, [3618, 3377, 0]);
  await h.clickObject(f, 38013, [3618, 3378]);
  assert.equal(line(f), "Hello. Is your name Gadderanks?");
  assert.equal(maria.getInteractingMobile(), f.player);
  await readTo(f, /^Well clear off!/);
  await next(f);
  assert.equal(h.stage(f), 98);
  shut(f);
  h.quest().setStage(f.player, 100);
  await h.clickObject(f, 38013, [3618, 3378]);
  assert.match(line(f), /I thought we might do okay here/);
  assert.ok(doorAt(38013, 3618, 3378), "still shut");
});

test("a cell door with nobody the player can see behind it stays shut and starts no talk", async (t) => {
  const f = actor(t, { stage: 138, at: [3619, 3380, 0] });
  h.spawn(f, 8293, [3618, 3377, 0]);
  h.spawn(f, 9592, [3620, 3379, 0]);
  const prisoner = core.CacheDefinitions.getNpc(9592);
  f.player.getPacketSender().sendVarbit(VARBIT_BLOOD_MOON, prisoner.transforms.length - 1);
  tick(f, 2); // the area's own messages (its music unlocks) are over
  for (const [id, x, y] of [[38013, 3618, 3378], [38012, 3620, 3379]]) {
    f.messages.length = 0;
    await h.clickObject(f, id, [x, y]);
    assert.equal(h.shown(f), null);
    assert.deepEqual(f.messages.map((message) => message.text), ["Nothing interesting happens."]);
    assert.ok(doorAt(id, x, y), "still shut");
  }
});

/** Maria through the bars, to the continue past "But..." */
async function atTheBars(t) {
  const f = actor(t, { stage: 96, at: [3618, 3378, 0] });
  const maria = beside(f, 8293, [3618, 3377, 0], [3618, 3378, 0]);
  await h.talk(f, maria);
  await readTo(f, /^You must be new around here/);
  assert.equal(h.shown(f).npcId, 9592, "the prisoner's own head");
  await readTo(f, /^Well clear off!/);
  assert.equal(h.shown(f).npcId, 9590);
  await next(f);
  assert.equal(h.stage(f), 98);
  assert.equal(line(f), "But...");
  assert.equal(area(f), null);
  const start = await next(f);
  return { f, maria, start };
}

test("the prison scene: a copy with its cast, Jovkai at +10, 100 on Sarius's line, and back to the bars", async (t) => {
  const { f, maria, start } = await atTheBars(t);
  until(f, () => area(f), 6, "the copy");
  assert.ok(Math.abs(f.tick - start - 3) <= 1);
  assert.ok(cinematic(f));
  assert.deepEqual(where(f), [3618, 3378, 0]);
  assert.deepEqual([9595, 9597, 9591, 9578, 9593].map((id) => where(f, one(f, id))),
    [[3618, 3377, 0], [3620, 3376, 0], [3617, 3380, 0], [3619, 3384, 0], [3620, 3379, 0]]);
  until(f, () => h.shown(f)?.text, 12, "Jovkai");
  assert.ok(Math.abs(f.tick - start - 10) <= 1, `at +${f.tick - start}`);
  assert.match(line(f), /^What's all this noise/);
  assert.equal(h.shown(f).npcId, 9578);
  assert.deepEqual(where(f, one(f, 9578)), [3619, 3380, 0]);
  assert.ok(camera(f, 3622, 3379));
  await readTo(f, /^You! Who are you\?/);
  assert.deepEqual(where(f, one(f, 9578)), [3618, 3379, 0]);
  await readTo(f, /^Yes\.\.\. It seems nice here/);
  tick(f, 3);
  assert.deepEqual(where(f, one(f, 9597)), [3619, 3377, 0], "Ron went to his mother");
  await readTo(f, /^Jovkai! What's going on here\?/);
  assert.equal(h.shown(f).npcId, 9566);
  assert.deepEqual(where(f, one(f, 9566)), [3619, 3380, 0]);
  assert.ok(camera(f, 3617, 3375));
  await readTo(f, /^Vanstrom!$/);
  assert.equal(h.shown(f).npcId, 9598);
  assert.deepEqual(where(f, one(f, 9598)), [3619, 3381, 0]);
  await readTo(f, /^Forgive me for the interruption/);
  assert.equal(h.stage(f), 98);
  await next(f);
  assert.equal(h.stage(f), 100);
  assert.match(line(f), /^Fine\. My business here is done/);
  const leaving = await next(f);
  until(f, () => !area(f), 14, "the real map");
  assert.ok(Math.abs(f.tick - leaving - 9) <= 1, `back at +${f.tick - leaving}`);
  assert.deepEqual(where(f), [3618, 3378, 0]);
  tick(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(varbit(f, 542), 0);
  assert.equal(owned(f).length, 0);
  assert.match((await talk(f, maria))[0], /I thought we might do okay here/);
});

test("the prison scene shut early gives the player back at the bars and Maria starts it again", async (t) => {
  const { f, maria } = await atTheBars(t);
  until(f, () => h.shown(f)?.text, 14, "Jovkai");
  shut(f);
  until(f, () => !area(f), 12, "back");
  assert.deepEqual(where(f), [3618, 3378, 0]);
  assert.equal(h.stage(f), 98);
  assert.equal(varbit(f, 542), 0);
  shut(f);
  await h.talk(f, maria);
  assert.match(line(f), /^Hello\. Is your name Gadderanks\?/);
});

// ---------------------------------------------------------------------------
// Repeat talks
// ---------------------------------------------------------------------------

test("repeat talks follow the stage: Safalaan and Ivan in the graveyard", async (t) => {
  const f = actor(t, { stage: 80, at: [3707, 3185, 0] });
  const safalaan = beside(f, 5060, [3707, 3186, 0]);
  assert.match((await talk(f, safalaan))[0], /You should meet up with Veliaf in Slepe/);
  h.quest().setStage(f.player, 90);
  assert.match((await talk(f, safalaan))[0], /Be careful in Darkmeyer/);
  const ivan = beside(f, 5047, [3696, 3181, 0]);
  h.quest().setStage(f.player, 72);
  assert.match((await talk(f, ivan))[0], /Still here Ivan\?/);
});
