// Run after a build: node --test --test-concurrency=1 tests/sins-graveyard-lab.test.cjs
//
// Sins of the Father, stages 38 to 72: Ivan's departure, the boats, the Icyene Graveyard greeting,
// Vanescula's meeting cutscene, the mausoleum talk, convincing the Myreque, the weapons plan, the
// laboratory cutscene and bloodveld fight, and Haemalchemy volume 2. Real Player, plugins, cache
// and map (quest-capture-harness); tiles and tick offsets are those of RSProx captures local
// 101499 and 1140 (source tiles; the cutscenes run in copies of them).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PREREQUISITES = ["priest_in_peril", "in_search_of_the_myreque", "in_aid_of_the_myreque",
  "darkness_of_hallowvale", "vampyre_slayer", "taste_of_hope"];
const BITS = "quest.sins_of_the_father.bits";
const FLAGS = "sins-of-the-father:flags";
const KAEL = 1, VERTIDA = 2, IVAN = 4, POLMAFI = 8, RADIGAD = 16, VELIAF_ASKED = 32;
const BOOK = 24672;
const SEA_BOAT_VARBIT = 2587; // Darkness of Hallowvale's boat, in the water

let core;

before(async () => {
  h.key = "sins_of_the_father";
  await h.setup([[3486, 3241], [3529, 3168], [3525, 3170], [3684, 3180], [3690, 3195], [3704, 3188], [3706, 3187],
    [3689, 3182], [3633, 9690], [3610, 9737], [3590, 9745], [3630, 9737], [3600, 9731], [3601, 9612]]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, { stage = 0, at = [3689, 3182, 0], ...options } = {}) {
  const f = h.actor(t, { done: PREREQUISITES, stage, at, ...options });
  const sender = f.player.getPacketSender();
  for (const name of ["sendSong", "sendCameraMoveTo", "sendClientScript"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      f.calls.push({ tick: f.tick, name, args });
      return original(...args);
    };
  }
  return f;
}

/** The player's scene actors (A Taste of Hope keeps its own Vertida and Kael). */
const owned = (f, id) => [...core.World.getNpcs()].filter((npc) => npc && npc.getOwner?.() === f.player
  && (id === undefined ? ![8220, 8230].includes(npc.getId()) : npc.getId() === id));
const one = (f, id) => owned(f, id)[0];
const area = (f) => (typeof f.player.getArea()?.toSource === "function" ? f.player.getArea() : null);
const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
/** Where a mobile stands, as the capture's source tile. */
const where = (f, mobile = f.player) => xyz(area(f)?.contains(mobile.getLocation())
  ? area(f).toSource(mobile.getLocation()) : mobile.getLocation());
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const cinematic = (f) => varbit(f, 542) === 1;
const songs = (f) => f.calls.filter((call) => call.name === "sendSong").map((call) => call.args[0]);
const line = (f) => h.shown(f)?.text ?? "";
const has = (f, id) => f.player.getInventory().getAmount(id);

/** The player's actors move, and their update flags clear, as World.process has them. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const npc of owned(f)) {
      npc.process();
      npc.setNeedsPlacement(false);
      npc.getUpdateFlag().reset();
    }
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
function beside(f, id, [x, y, z]) {
  const npc = h.spawn(f, id, [x, y, z]);
  f.player.moveTo(new core.Location(x, y - 1, z));
  h.ticks(f, 2);
  return npc;
}

function shut(f) {
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f);
}

const transcript = (lines) => lines.join("\n");

/** Clicks a boat's Board as the packet listener emits it, with the variant the player sees. */
function board(f, id, tile) {
  const object = new core.GameObject(id, new core.Location(...tile), 10, 0);
  const definition = core.ObjectDefinition.forPlayer(id, f.player);
  const event = { player: f.player, object, objectId: id, definition, location: { x: tile[0], y: tile[1], z: tile[2] },
    clickType: 1, handled: false };
  h.PM.emitObjectInteraction(event);
  return event;
}

const menu = () => (f) => h.MultiChatboxPrompt.getPending(f.player)?.options;
const options = menu();
const BURGH_BOAT = [12945, [3522, 3169, 0]];
const ICYENE_BOAT = [39520, [3681, 3174, 0]];

test("Ivan departs: a held box over the fade, 40 three ticks in, then its continue", async (t) => {
  const f = actor(t, { stage: 38, at: [3486, 3240, 0] });
  const ivan = h.spawn(f, 3488, [3486, 3241, 0]);
  await h.talk(f, ivan);
  await readTo(f, /meet you down at the boathouse/);
  const start = await next(f);
  // Held: drawn with no continue, so there is no line to read yet.
  assert.ok(f.calls.some((call) => call.name === "sendString" && call.args.includes("Ivan departs towards the boathouse.")));
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 38);
  until(f, () => h.stage(f) === 40, 6, "stage 40");
  assert.ok(Math.abs(f.tick - start - 3) <= 1, `40 at +${f.tick - start}`);
  until(f, () => h.shown(f)?.text, 4, "the continue");
  assert.equal(line(f), "Ivan departs towards the boathouse.");
  assert.equal(varbit(f, 6719), 0, "minimap back");
  await next(f);
  assert.equal(h.shown(f), null);
});

test("the boats: Darkness of Hallowvale's before 42, the menu from 42, Slepe from 80", (t) => {
  const f = actor(t, { stage: 40, at: [3525, 3170, 0] });
  f.player.getPacketSender().sendVarbit(SEA_BOAT_VARBIT, 1);
  board(f, ...BURGH_BOAT);
  assert.equal(options(f), undefined, "no menu before the boathouse talk");

  const g = actor(t, { stage: 42, at: [3525, 3170, 0] });
  g.player.getPacketSender().sendVarbit(SEA_BOAT_VARBIT, 1);
  assert.equal(board(g, ...BURGH_BOAT).handled, true);
  assert.deepEqual(options(g), ["Meiyerditch.", "Icyene Graveyard."]);

  const i = actor(t, { stage: 80, at: [3684, 3176, 0] });
  i.player.getPacketSender().sendVarbit(SEA_BOAT_VARBIT, 1);
  assert.equal(board(i, ...ICYENE_BOAT).handled, true);
  assert.deepEqual(options(i), ["Burgh de Rott.", "Meiyerditch.", "Slepe."]);
});

test("the first sail: 44 three ticks in, landing at 3684,3177, the walk and the greeting; later sails just land", async (t) => {
  const f = actor(t, { stage: 42, at: [3525, 3170, 0] });
  f.player.getPacketSender().sendVarbit(SEA_BOAT_VARBIT, 1);
  tick(f); // placed
  board(f, ...BURGH_BOAT);
  await h.choose(f, "Icyene Graveyard.");
  const pick = f.tick - 1;
  until(f, () => h.stage(f) === 44, 6, "stage 44");
  assert.ok(Math.abs(f.tick - pick - 3) <= 1, `44 at +${f.tick - pick}`);
  until(f, () => f.player.getLocation().getX() === 3684, 12, "the landing");
  const landed = f.tick;
  assert.deepEqual(where(f), [3684, 3177, 0]);
  until(f, () => h.shown(f)?.text?.startsWith("Veliaf! It has been"), 8, "the greeting");
  assert.ok(Math.abs(f.tick - landed - 5) <= 1, `greeting at +${f.tick - landed}`);
  assert.deepEqual(where(f), [3684, 3181, 0]);

  const g = actor(t, { stage: 70, at: [3525, 3170, 0] });
  g.player.getPacketSender().sendVarbit(SEA_BOAT_VARBIT, 1);
  tick(g); // placed
  board(g, ...BURGH_BOAT);
  await h.choose(g, "Icyene Graveyard.");
  tick(g, 20);
  assert.deepEqual(where(g), [3684, 3176, 0]);
  assert.equal(h.shown(g), null);
});

/** From the greeting at 44 to the meeting cutscene's first line. */
async function intoMeeting(t) {
  const f = actor(t, { stage: 44, at: [3684, 3181, 0] });
  const veliaf = h.spawn(f, 9518, [3685, 3181, 0]);
  tick(f, 2);
  await h.talk(f, veliaf);
  await readTo(f, /As ready as we'll ever be/);
  assert.equal(h.stage(f), 46, "set on \"Are we ready?\"");
  return { f, start: await next(f) };
}

test("the meeting plays in a copy: Vanescula, then the Myreque, lines at +17 and the camera on \"Your move.\"", async (t) => {
  const { f, start } = await intoMeeting(t);
  tick(f, 2);
  assert.equal(cinematic(f), true, "cutscene state at +2");
  assert.ok(songs(f).includes(677));
  until(f, () => area(f), 3, "the copy");
  assert.deepEqual(where(f), [3690, 3182, 0]);
  until(f, () => one(f, 9575), 3, "Vanescula");
  assert.deepEqual(where(f, one(f, 9575)), [3690, 3196, 0]);
  until(f, () => h.shown(f)?.text, 20, "the first line");
  assert.match(line(f), /^Well Vanescula, here we are/);
  assert.ok(Math.abs(f.tick - start - 17) <= 1, `line at +${f.tick - start}`);
  assert.equal(h.shown(f).npcId, 9524, "the cutscene head");
  assert.deepEqual(where(f), [3690, 3185, 0]);
  assert.deepEqual(where(f, one(f, 9575)), [3690, 3189, 0]);
  tick(f, 4);
  assert.deepEqual([9524, 9544, 9539, 9533, 9552, 9548, 9555].map((id) => where(f, one(f, id)).slice(0, 2)), [
    [3688, 3185], [3687, 3186], [3689, 3185], [3691, 3185], [3692, 3186], [3693, 3186], [3694, 3187]]);

  await readTo(f, /^Your move/);
  const cameras = () => f.calls.filter((call) => call.name === "sendCameraMoveTo").length;
  const shots = cameras();
  await next(f);
  assert.equal(cameras(), shots + 1, "the second shot");

  await readTo(f, /^Very well\. Safalaan/);
  assert.equal(h.stage(f), 46);
  const end = await next(f);
  assert.equal(h.stage(f), 48);
  until(f, () => !area(f), 4, "back on the real map");
  assert.deepEqual(where(f), [3705, 3185, 0]);
  assert.equal(cinematic(f), false);
  assert.equal(owned(f).length, 0);
  until(f, () => h.shown(f)?.text, 12, "the mausoleum talk");
  assert.match(line(f), /^Safalaan Hallow\. Interesting name/);
  assert.ok(Math.abs(f.tick - end - 7) <= 1, `talk at +${f.tick - end}`);
  assert.deepEqual(where(f), [3705, 3188, 0]);
  assert.ok(songs(f).includes(665));
  await readTo(f, /^Wonderful/);
  assert.equal(h.stage(f), 50);
});

test("a talk shut during the meeting gives the player back at 46, and Veliaf starts it again", async (t) => {
  const { f } = await intoMeeting(t);
  until(f, () => area(f), 6, "the copy");
  until(f, () => h.shown(f)?.text, 20, "the first line");
  shut(f);
  tick(f, 12);
  assert.equal(area(f), null);
  assert.equal(cinematic(f), false);
  assert.equal(owned(f).length, 0);
  assert.deepEqual(where(f), [3684, 3181, 0]);
  assert.equal(h.stage(f), 46);
  const veliaf = beside(f, 9518, [3685, 3181, 0]);
  await h.talk(f, veliaf);
  assert.match(line(f), /^Veliaf! It has been/);
});

test("at 48 to 52 the Myreque speak their \"before unlocking the door\" lines", async (t) => {
  const f = actor(t, { stage: 48 });
  const definitions = require("../data/definitions/npc-dialogues.json")["Sins of the Father"].variants;
  const members = [["vertida", 8282], ["kael", 8281], ["radigad", 8284], ["ivan", 5047], ["polmafi", 8289]];
  for (const [name, id] of members) {
    shut(f);
    const npc = beside(f, id, [3697, 3186, 0]);
    await h.talk(f, npc);
    const first = definitions[`a-nice-and-simple-plan-the-secret-of-safalaan-hallow-part-1-speaking-to-the-myreque-before-unlocking-the-door-talking-to-${name}`][0];
    const expected = String(first.text ?? first.player).split("[")[0].trim().slice(0, 20);
    assert.ok(line(f).startsWith(expected), `${name}: ${line(f)} / ${expected}`);
    core.World.getNpcs().remove(npc);
  }
});

test("Polmafi first met after Radigad: one talk, 10350 reads 1 then 2", async (t) => {
  const f = actor(t, { stage: 54, attributes: { [BITS]: RADIGAD } });
  const polmafi = beside(f, 8289, [3705, 3182, 0]);
  await h.talk(f, polmafi);
  assert.match(line(f), /I hope Vanescula isn't causing trouble/);
  await readTo(f, /So you don't support the plan/);
  assert.equal(varbit(f, 10350), 0);
  await next(f);
  assert.equal(varbit(f, 10350), 1);
  const lines = transcript(await h.converse(f, async () => {}));
  assert.ok(lines.includes("Well maybe it doesn't have to"), lines);
  assert.ok(!lines.includes("Fair enough"), lines);
  assert.equal(varbit(f, 10350), 2);

  // Never met, another member seen: still the introduction. Met once: the "again" talk.
  const g = actor(t, { stage: 54, attributes: { [BITS]: VERTIDA } });
  await h.talk(g, beside(g, 8289, [3705, 3182, 0]));
  assert.match(line(g), /I hope Vanescula/);
  const i = actor(t, { stage: 54, attributes: { [FLAGS]: 1 } });
  await h.talk(i, beside(i, 8289, [3705, 3182, 0]));
  assert.equal(line(i), "Hello there.");
});

test("Veliaf last: one talk, then 56 and the move three ticks later, and the weapons plan by itself", async (t) => {
  const f = actor(t, { stage: 54, attributes: { [BITS]: KAEL | VERTIDA | IVAN | POLMAFI | RADIGAD } });
  const veliaf = beside(f, 9519, [3689, 3182, 0]);
  await h.talk(f, veliaf);
  assert.match(line(f), /^Well met/);
  await readTo(f, /^Come\. I guess/);
  const said = f.said.map((entry) => entry.text);
  assert.ok(said.some((text) => text.startsWith("You know, all the others")));
  assert.ok(!said.includes("I see.") && !said.some((text) => text.startsWith("There is no more thinking")));
  const end = await next(f);
  assert.equal(h.stage(f), 54, "not on the line");
  until(f, () => h.stage(f) === 56, 6, "stage 56");
  assert.ok(Math.abs(f.tick - end - 3) <= 1, `56 at +${f.tick - end}`);
  assert.deepEqual(where(f), [3706, 3187, 0]);
  until(f, () => h.shown(f)?.text, 8, "the weapons plan");
  assert.match(line(f), /^Well Vanescula, it seems you have managed/);
  assert.ok(Math.abs(f.tick - end - 6) <= 1, `plan at +${f.tick - end}`);
  assert.equal(varbit(f, 6719), 0, "minimap on");
  await readTo(f, /^Very well\. I will meet you there/);
  assert.equal(h.stage(f), 58);

  const asked = actor(t, { stage: 54, attributes: { [BITS]: KAEL | VERTIDA | IVAN | POLMAFI | RADIGAD | VELIAF_ASKED } });
  await h.talk(asked, beside(asked, 9519, [3689, 3182, 0]));
  assert.match(line(asked), /^Hello Veliaf\. Have you thought/);
});

/** Safalaan by the stairs, into the laboratory, up to the attack's Continue. */
async function intoLab(t) {
  const f = actor(t, { stage: 58, at: [3633, 9689, 0] });
  const safalaan = beside(f, 8279, [3633, 9690, 0]);
  await h.talk(f, safalaan);
  await readTo(f, /Indeed\. Let's head in/, ["Shall we get going then?"]);
  assert.equal(h.stage(f), 60);
  core.World.getNpcs().remove(safalaan);
  return { f, start: await next(f) };
}

/** Plays the attack out to the fight and returns the bloodveld. */
async function intoFight(t) {
  const { f, start } = await intoLab(t);
  until(f, () => h.shown(f)?.text, 16, "\"Look out!\"");
  assert.equal(line(f), "Look out!");
  assert.ok(Math.abs(f.tick - start - 11) <= 1, `line at +${f.tick - start}`);
  assert.deepEqual(where(f), [3610, 9736, 0]);
  assert.deepEqual(where(f, one(f, 9539)), [3611, 9737, 0]);
  assert.deepEqual(where(f, one(f, 9610)), [3611, 9738, 0]);
  const attack = await next(f);
  assert.equal(h.stage(f), 60);
  until(f, () => h.stage(f) === 62, 22, "stage 62");
  assert.ok(Math.abs(f.tick - attack - 18) <= 1, `62 at +${f.tick - attack}`);
  return f;
}

test("the laboratory cutscene ends in the fight, in the copy, with the second bloodveld attacking", async (t) => {
  const f = await intoFight(t);
  assert.ok(area(f), "still in the copy");
  assert.equal(cinematic(f), false, "play is back");
  assert.equal(h.shown(f), null, "the box is closed");
  assert.equal(varbit(f, 4605), 1, "multiway");
  assert.ok(one(f, 9540), "Safalaan lies hurt");
  assert.equal(owned(f, 9610).length, 0);
  assert.equal(owned(f, 9537).length, 0, "no stairs Safalaan beside the copy");
  assert.ok(one(f, 9611));
  assert.equal(one(f, 9611).getCombat().getTarget(), f.player);
});

test("the dead bloodveld: 64, back beside Safalaan, and his talk opens by itself", async (t) => {
  const f = await intoFight(t);
  const bloodveld = one(f, 9611);
  bloodveld.getCombat().addDamage(f.player, 170);
  bloodveld.setHitpoints(0);
  bloodveld.appendDeath();
  assert.equal(h.stage(f), 62);
  until(f, () => h.stage(f) === 64, 6, "his death");
  const dead = f.tick;
  until(f, () => !area(f), 6, "the real map");
  assert.deepEqual(where(f), [3610, 9737, 0]);
  assert.equal(varbit(f, 4605), 0);
  until(f, () => h.shown(f)?.text, 8, "the talk");
  assert.equal(line(f), "Are you alright Safalaan?");
  assert.ok(Math.abs(f.tick - dead - 6) <= 1, `talk at +${f.tick - dead}`);
  assert.ok(songs(f).includes(675));
  assert.equal(owned(f).length, 0);
  assert.ok(!f.messages.some((message) => message.text.includes("Well done")), "no invented line");
});

test("leaving the fight: Safalaan waits by the stairs and takes the player back in; logout is safe", async (t) => {
  const f = await intoFight(t);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  tick(f, 3);
  assert.equal(area(f), null);
  assert.equal(h.stage(f), 62);
  assert.equal(owned(f, 9611).length, 0);
  const stairs = one(f, 9537);
  assert.ok(stairs, "the stairs Safalaan");
  assert.deepEqual(xyz(stairs.getLocation()), [3633, 9690, 0]);
  f.player.moveTo(new core.Location(3633, 9689, 0));
  tick(f, 2);
  await h.talk(f, stairs);
  assert.equal(line(f), "Shall we head in?");
  await readTo(f, /^Look out!$/, ["Let's go."]);
  assert.ok(area(f), "in the copy again");
  assert.equal(owned(f, 9537).length, 0);

  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(xyz(f.player.getLocation()), [3635, 9689, 0]);
  assert.equal(owned(f).length, 0, "no ghost left behind");
});

test("a talk shut in the laboratory cutscene gives the player back at 60", async (t) => {
  const { f } = await intoLab(t);
  until(f, () => h.shown(f)?.text, 16, "\"Look out!\"");
  shut(f);
  tick(f, 12);
  assert.equal(area(f), null);
  assert.equal(cinematic(f), false);
  assert.equal(h.stage(f), 60);
  assert.deepEqual(where(f), [3635, 9689, 0]);
  assert.equal(owned(f).length, 0);
});

test("Haemalchemy volume 2: found and handed over in item boxes, kept on refusal, re-found if lost", async (t) => {
  const f = actor(t, { stage: 66, at: [3590, 9745, 0] });
  const search = async () => {
    await h.dispatch(f, { type: "object_option", id: 38017, x: 3589, y: 9745, clickType: 1 });
    until(f, () => h.shown(f)?.text, 8, "the box");
  };
  await search();
  assert.equal(line(f), "You find a book of haemalchemy research on the bookshelf.");
  assert.equal(h.stage(f), 68);
  assert.equal(has(f, BOOK), 1);
  await next(f);

  const safalaan = beside(f, 8280, [3611, 9737, 0]);
  await h.converse(f, () => h.talk(f, safalaan), ["I'm going to keep hold of it."]);
  assert.equal(h.stage(f), 68, "keeping it changes nothing");
  assert.equal(has(f, BOOK), 1);

  f.player.getInventory().deleteNumber(BOOK, 1);
  f.player.moveTo(new core.Location(3590, 9745, 0));
  tick(f, 2);
  await search();
  assert.equal(has(f, BOOK), 1, "searched again");
  await next(f);

  f.player.moveTo(new core.Location(3611, 9736, 0));
  tick(f, 2);
  await h.talk(f, safalaan);
  await readTo(f, /\|I'm going to keep hold of it/);
  await h.choose(f, "Sure. Here you go.");
  assert.equal(line(f), "Sure. Here you go.");
  assert.equal(h.stage(f), 68);
  await next(f);
  assert.equal(h.stage(f), 70);
  assert.equal(has(f, BOOK), 0);
  assert.equal(line(f), "You give the book of haemalchemy research to Safalaan.");
  await h.converse(f, async () => {}, ["Okay. I'll see you soon."]);
  await h.talk(f, safalaan);
  assert.equal(line(f), "We should get back to the graveyard. I'll meet you there.", "he stays in the laboratory");
});

test("the laboratory's bookshelves hold nothing but the one book", async (t) => {
  const EMPTY = "You search the bookshelf but find nothing of interest.";
  const SHELF = [38017, [3589, 9745], [3590, 9745, 0]];
  const DECOYS = [[38018, [3631, 9737], [3630, 9737, 0]], [38019, [3600, 9730], [3600, 9731, 0]]];
  /** One search from beside the shelf: what it said, the book count and stage after it. */
  const search = async (f, [id, [x, y], beside]) => {
    f.player.moveTo(new core.Location(...beside));
    tick(f, 2);
    const from = f.messages.length;
    await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
    tick(f, 4);
    return [f.messages.slice(from).map((message) => message.text), has(f, BOOK), h.stage(f)];
  };

  // Recorded after the quest (rsprox 395): the decoys and the real shelf answer alike.
  const done = actor(t, { stage: 138, at: SHELF[2] });
  for (const shelf of [...DECOYS, SHELF]) assert.deepEqual(await search(done, shelf), [[EMPTY], 0, 138], `shelf ${shelf[0]}`);

  // While the book is wanted the decoys still have nothing, and the real shelf has one copy.
  const hunting = actor(t, { stage: 66, at: SHELF[2] });
  for (const shelf of DECOYS) assert.deepEqual(await search(hunting, shelf), [[EMPTY], 0, 66], `shelf ${shelf[0]} at 66`);
  const FOUND = "You find a book of haemalchemy research on the bookshelf.";
  assert.deepEqual(await search(hunting, SHELF), [[FOUND], 1, 68]);
  assert.equal(line(hunting), FOUND);
  await next(hunting);
  assert.deepEqual(await search(hunting, SHELF), [[EMPTY], 1, 68], "with the book carried");

  // Before Safalaan asks for research and once he has it, the real shelf is empty.
  for (const stage of [64, 70]) assert.deepEqual(await search(actor(t, { stage, at: SHELF[2] }), SHELF), [[EMPTY], 0, stage]);
});

test("at 70 Veliaf, Safalaan and Vanescula all open the briefing, and 72 waits for its line", async (t) => {
  const f = actor(t, { stage: 70 });
  for (const [id, tile] of [[9520, [3707, 3188, 0]], [5060, [3707, 3186, 0]], [8292, [3708, 3187, 0]]]) {
    shut(f);
    const npc = beside(f, id, tile);
    await h.talk(f, npc);
    assert.match(line(f), /of your arrogance/);
    assert.equal(h.stage(f), 70);
    core.World.getNpcs().remove(npc);
  }
});
