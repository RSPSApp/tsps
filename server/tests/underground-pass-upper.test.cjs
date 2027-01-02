// From server/: node --test tests/underground-pass-upper.test.cjs (after yarn build).
//
// Underground Pass from the cave entrance to the well (stages 1-4) against the user's capture
// "Underground Pass" (rev 243.1) and the Wiki: messages, boxes, animations, sounds, loc changes,
// tiles, varp 162 bits and the stage. Clicks, uses and answers go through the real packet path.
// Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, BIT, ITEM, BITS_ATTRIBUTE } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const Upper = require("../plugins/quests/undergroundpass/Upper.UndergroundPass");

const { TEXT, LOC, GRID_ATTRIBUTE } = Upper;
const BUSY = 12393;
let core;
const upass = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "underground_pass");

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2433, 3313], [2470, 9700], [2440, 9700], [2470, 9650], [2440, 9650], [2400, 9680], [2400, 9560]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => H.shutdown());

function player(t, { stage = STAGE.KOFTIK, items = [], at, bits = 0, worn = [], hitpoints = 70, attributes = {} } = {}) {
  const f = H.actor(t, { items, at, worn });
  f.sounds = [];
  f.says = [];
  const sender = f.player.getPacketSender();
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push({ tick: f.tick, id, rest }); return effect(id, ...rest); };
  const objectAnim = sender.sendObjectAnimation.bind(sender);
  f.locAnims = [];
  sender.sendObjectAnimation = (object, animation) => {
    f.locAnims.push({ tick: f.tick, id: object.getId(), at: H.xy(object.getLocation()), anim: animation.getId() });
    return objectAnim(object, animation);
  };
  const force = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text, ...rest) => { f.says.push({ tick: f.tick, text }); return force(text, ...rest); };
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, hitpoints);
    skills.setCurrentLevel(skill, hitpoints, false);
  }
  upass().setStage(f.player, stage);
  f.player.setAttribute(BITS_ATTRIBUTE, bits);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  step(f, 0);
  return f;
}

/** One game tick, with the player-process hook World.process runs after movement. */
function step(f, count = 1) {
  for (let i = 0; i < count; i++) H.tick(f);
  AreaManager.process(f.player); // after movement, as Player.process runs the pass's Area
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) step(f); };
const bitOn = (f, bit) => ((Number(f.player.getAttribute(BITS_ATTRIBUTE)) >>> bit) & 1) === 1;
const texts = (f) => f.messages.map((entry) => entry.text);
const boxes = (f) => H.callsNamed(f, "sendString").filter((call) => call.args[1] === ((229 << 16) | 3)).map((call) => call.args[0]);
const count = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => H.xy(f.player.getLocation());
const hp = (f) => f.player.getHitpoints();
const anims = (f) => f.animations.map((a) => a.id);
const soundIds = (f) => f.sounds.map((s) => s.id);
/** Every chatbox text written (held boxes, with no continue, included). */
const strings = (f) => H.callsNamed(f, "sendString").map((call) => String(call.args[0]).replace(/<br>/g, " "));
const busyValues = (f) => H.callsNamed(f, "sendVarbit").filter((c) => c.args[0] === BUSY).map((c) => c.args[1]);

async function click(f, id, tile, clickType = 1) {
  await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType }]);
  step(f);
}
async function useOn(f, itemId, objectId, [x, y]) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId, slot, widgetId: core.Inventory.INTERFACE_ID }]);
  step(f);
}
async function choose(f, text) { await H.choose(f, text); AreaManager.process(f.player); }
async function moveTo(f, tile) {
  f.player.setLocation(new core.Location(...tile));
  step(f);
}
function withRandom(t, value) {
  const original = Math.random;
  Math.random = () => value;
  t.after(() => { Math.random = original; });
}

// ---- entrance, swamp, rockslides -------------------------------------------------------------------------

test("before Koftik's talk the entrance gives way to Koftik and lets nobody in (Wiki transcript)", async (t) => {
  const f = player(t, { stage: STAGE.STARTED, at: [2435, 3315, 0] });
  await click(f, LOC.CAVE_ENTRANCE, [2433, 3313]);
  ticks(f, 6);
  assert.deepEqual(at(f), [2435, 3315, 0]);
  assert.ok(!strings(f).includes(TEXT.ENTER));
  assert.ok(H.shown(f), "Koftik's conversation is open");
});

test("the cave entrance: held box, crawl, fade, inside two ticks on, the box again (t197-205)", async (t) => {
  // The capture entered at t197, after Koftik's talk set stage 2 at t182.
  const f = player(t, { stage: STAGE.KOFTIK, at: [2435, 3315, 0] });
  await click(f, LOC.CAVE_ENTRANCE, [2433, 3313]);
  ticks(f, 1);
  assert.ok(strings(f).includes(TEXT.ENTER));
  assert.ok(anims(f).includes(2796));
  assert.ok(f.sounds.some((s) => s.id === 2454));
  ticks(f, 6);
  assert.deepEqual(at(f), [2495, 9716, 0]);
  assert.equal(H.shown(f)?.text, TEXT.ENTER);
  assert.deepEqual(busyValues(f), [1], "busy until that box closes (underground-pass-boxes.test.cjs)");
});

test("the swamp always pulls the player below: Gulp!, 11 damage, Aargh! at (2485,9649) (t224-234)", async (t) => {
  const f = player(t, { at: [2474, 9716, 0] });
  await click(f, LOC.SWAMP, [2473, 9716]);
  ticks(f, 12);
  assert.deepEqual(texts(f).filter((x) => TEXT.SWAMP.includes(x)), TEXT.SWAMP);
  assert.deepEqual(f.says.map((s) => s.text), ["Gulp!", "Aargh!"]);
  assert.deepEqual(at(f), [2485, 9649, 0]);
  assert.equal(hp(f), 59);
  assert.ok(soundIds(f).includes(1658) && soundIds(f).includes(2455));
  assert.ok(anims(f).includes(534));
});

test("a rockslide puts the player on its far side, mirrored through the rocks (t260-262)", async (t) => {
  withRandom(t, 0);
  const f = player(t, { at: [2458, 9713, 0] });
  await click(f, LOC.ROCKSLIDE, [2458, 9712]);
  ticks(f, 3);
  assert.deepEqual(at(f), [2458, 9711, 0]);
  assert.ok(texts(f).includes(TEXT.ROCKSLIDE));
  assert.ok(anims(f).includes(839));
});

test("a rockslide failed: the stumble, then 3 damage where they stand (rsprox.com 8034ff95 t683-685, bc569379 t6910-6915)", async (t) => {
  withRandom(t, 0.999);
  const f = player(t, { at: [2458, 9713, 0] });
  await click(f, LOC.ROCKSLIDE, [2458, 9712]);
  for (let i = 0; i < 3 && !anims(f).includes(846); i++) step(f);
  assert.ok(anims(f).includes(846));
  assert.deepEqual(f.sounds.find((s) => s.id === 2493)?.rest.slice(0, 1), [5], "stumble_loop, five loops");
  assert.ok(!texts(f).includes(TEXT.ROCKSLIDE_SLIP));
  step(f);
  assert.equal(texts(f).at(-1), "You slip and hurt yourself.");
  assert.equal(f.says.at(-1)?.text, "Ouch!");
  step(f);
  assert.equal(hp(f), 67);
  assert.ok(soundIds(f).some((id) => id >= 518 && id <= 521));
  ticks(f, 2);
  assert.deepEqual(at(f), [2458, 9713, 0]);
  assert.ok(!texts(f).includes(TEXT.ROCKSLIDE));
  // Sent away mid-stumble, they are not hurt after all.
  const g = player(t, { at: [2458, 9713, 0] });
  await click(g, LOC.ROCKSLIDE, [2458, 9712]);
  for (let i = 0; i < 3 && !anims(g).includes(846); i++) step(g);
  g.player.moveTo(new core.Location(2451, 9716, 0));
  ticks(g, 4);
  assert.equal(hp(g), 70);
  assert.ok(!texts(g).includes(TEXT.ROCKSLIDE_SLIP));
});

test("the pile of rocks climbs back to the swamp's edge; the narrow cave refuses (t328-338)", async (t) => {
  const f = player(t, { at: [2443, 9652, 0] });
  await click(f, LOC.ROCK_PILE, [2443, 9651]);
  ticks(f, 1);
  assert.ok(strings(f).includes(TEXT.ROCK_PILE[0]));
  assert.ok(anims(f).includes(828));
  ticks(f, 7);
  assert.deepEqual(at(f), [2482, 9715, 0]);
  assert.equal(H.shown(f)?.text, TEXT.ROCK_PILE[1]);

  const g = player(t, { at: [2482, 9715, 0] });
  await click(g, LOC.NARROW_CAVE, [2482, 9714]);
  ticks(g, 2);
  assert.equal(H.shown(g)?.text, TEXT.NARROW_CAVE);
});

// ---- cloth and fire arrows ---------------------------------------------------------------------------------

test("the abandoned equipment: none before Koftik, then the count prompt and the objectbox (t558-563; Wiki)", async (t) => {
  const early = player(t, { stage: STAGE.STARTED, at: [2452, 9716, 0] });
  await click(early, LOC.EQUIPMENT, [2452, 9715]);
  ticks(early, 2);
  assert.ok(boxes(early).includes(TEXT.CLOTH_NO_REASON));

  const f = player(t, { at: [2452, 9716, 0] });
  await click(f, LOC.EQUIPMENT, [2452, 9715]);
  ticks(f, 2);
  assert.ok(H.callsNamed(f, "sendVarbit").some((c) => c.args[0] === BUSY && c.args[1] === 1));
  await f.connection.dispatch([{ type: "dialogue_amount", amount: 3 }]);
  step(f);
  assert.equal(count(f, ITEM.DAMP_CLOTH), 3);
  assert.equal(H.shown(f)?.text, TEXT.CLOTH_MANY);

  const one = player(t, { at: [2452, 9716, 0] });
  await click(one, LOC.EQUIPMENT, [2452, 9715]);
  ticks(one, 2);
  await one.connection.dispatch([{ type: "dialogue_amount", amount: 1 }]);
  step(one);
  assert.equal(H.shown(one)?.text, TEXT.CLOTH_ONE);
});

test("the cloth prompt and the wrapping menu answer under a panel that lets its player play; one opened later ends them", async (t) => {
  const { openPanel } = require("./underground-pass-exits-harness.cjs")(() => core);
  for (const late of [false, true]) {
    const open = async (f, now) => { if (now) { openPanel(f); step(f); } };
    const cloth = player(t, { at: [2452, 9716, 0] });
    await open(cloth, !late);
    await click(cloth, LOC.EQUIPMENT, [2452, 9715]);
    ticks(cloth, 2);
    await open(cloth, late);
    await cloth.connection.dispatch([{ type: "dialogue_amount", amount: 3 }]);
    step(cloth);
    assert.equal(count(cloth, ITEM.DAMP_CLOTH), late ? 0 : 3);

    const arrows = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_ARROW, 10], ITEM.DAMP_CLOTH, ITEM.DAMP_CLOTH] });
    const pack = arrows.player.getInventory();
    await open(arrows, !late);
    await arrows.connection.dispatch([{ type: "inventory_use_on", slot: pack.getSlotForItemId(ITEM.DAMP_CLOTH), itemId: ITEM.DAMP_CLOTH, target: { kind: "inventory", slot: pack.getSlotForItemId(ITEM.STEEL_ARROW) } }]);
    ticks(arrows, 2);
    await open(arrows, late);
    await arrows.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 }]);
    step(arrows);
    assert.equal(count(arrows, ITEM.STEEL_UNLIT), late ? 0 : 2);
  }
});

test("cloth on arrows makes unlit fire arrows in the arrows' slot; a fire lights them (t567-583)", async (t) => {
  const f = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_ARROW, 10], ITEM.DAMP_CLOTH, ITEM.DAMP_CLOTH] });
  const inventory = f.player.getInventory();
  const arrowSlot = inventory.getSlotForItemId(ITEM.STEEL_ARROW);
  await f.connection.dispatch([{ type: "inventory_use_on", slot: inventory.getSlotForItemId(ITEM.DAMP_CLOTH), itemId: ITEM.DAMP_CLOTH, target: { kind: "inventory", slot: arrowSlot } }]);
  step(f);
  assert.ok(f.player.getCreationMenu?.(), "skillmulti open");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 }]);
  step(f);
  assert.equal(count(f, ITEM.STEEL_UNLIT), 2);
  assert.equal(count(f, ITEM.STEEL_ARROW), 8);
  assert.equal(count(f, ITEM.DAMP_CLOTH), 0);
  assert.ok(texts(f).includes(TEXT.WRAP));

  await useOn(f, ITEM.STEEL_UNLIT, LOC.FIRE, [2451, 9715]);
  ticks(f, 2);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 }]);
  step(f);
  assert.equal(count(f, ITEM.STEEL_LIT), 2);
  assert.equal(count(f, ITEM.STEEL_UNLIT), 0);
  assert.ok(texts(f).includes(TEXT.LIGHT));
  assert.ok(soundIds(f).includes(2596));

  const whole = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_ARROW, 2], ITEM.DAMP_CLOTH, ITEM.DAMP_CLOTH] });
  const inv = whole.player.getInventory();
  const slot = inv.getSlotForItemId(ITEM.STEEL_ARROW);
  await whole.connection.dispatch([{ type: "inventory_use_on", slot: inv.getSlotForItemId(ITEM.DAMP_CLOTH), itemId: ITEM.DAMP_CLOTH, target: { kind: "inventory", slot } }]);
  step(whole);
  await whole.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 }]);
  step(whole);
  assert.equal(inv.getItems()[slot]?.getId(), ITEM.STEEL_UNLIT, "the whole stack is wrapped in its own slot");
});

// ---- the bridge -----------------------------------------------------------------------------------------------

test("a lit fire arrow at the guide rope drops the bridge: stage 3, Koftik at the grid (t605-642)", async (t) => {
  withRandom(t, 0); // the hit (Wiki: Guide rope, Ranged chart)
  const f = player(t, { at: [2446, 9721, 0], worn: [841] });
  f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ITEM.STEEL_LIT, 5));
  f.player.setAttribute(BITS_ATTRIBUTE, (1 << BIT.KOFTIK_GRID));
  await click(f, LOC.GUIDE_ROPE, [2443, 9718]);
  ticks(f, 2);
  assert.ok(texts(f).includes(TEXT.FIRE[0]));
  assert.ok(anims(f).includes(426));
  assert.ok(soundIds(f).includes(2693));
  assert.equal(f.player.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT].getAmount(), 4);
  ticks(f, 3);
  assert.ok(texts(f).includes(TEXT.FIRE[1]));
  assert.ok(core.MapObjects.get(3342, new core.Location(2443, 9718, 0), null), "the rope is cut");
  ticks(f, 40);
  assert.ok(texts(f).includes(TEXT.FIRE[2]));
  assert.deepEqual(at(f), [2442, 9716, 0]);
  assert.equal(upass().getStage(f.player), STAGE.BRIDGE);
  assert.equal(bitOn(f, BIT.KOFTIK_GRID), false);
  ticks(f, 10);
  assert.ok(core.MapObjects.get(3340, new core.Location(2443, 9718, 0), null), "the rope is back");
  assert.ok(core.MapObjects.get(3239, new core.Location(2443, 9716, 0), null), "the bridge is back up");
});

test("the guide rope's refusals: the other side, no bow, no fire arrows (Wiki)", async (t) => {
  const west = player(t, { at: [2441, 9716, 0], stage: STAGE.BRIDGE });
  await click(west, LOC.GUIDE_ROPE, [2443, 9718]);
  ticks(west, 3);
  assert.ok(boxes(west).includes(TEXT.WRONG_SIDE));

  const bowless = player(t, { at: [2446, 9721, 0] });
  await click(bowless, LOC.GUIDE_ROPE, [2443, 9718]);
  ticks(bowless, 3);
  assert.ok(boxes(bowless).includes(TEXT.NO_BOW));

  const arrowless = player(t, { at: [2446, 9721, 0], worn: [841] });
  await click(arrowless, LOC.GUIDE_ROPE, [2443, 9718]);
  ticks(arrowless, 3);
  assert.ok(boxes(arrowless).includes(TEXT.NO_ARROWS));
});

// ---- tablets and the journal ------------------------------------------------------------------------------------

test("a stone tablet opens messagescroll2 with its lines (t690)", async (t) => {
  const f = player(t, { at: [2458, 9700, 0] });
  await click(f, 3296, [2458, 9701]);
  ticks(f, 2);
  const lines = H.callsNamed(f, "sendString").filter((c) => (c.args[1] >>> 16) === 221);
  assert.equal(lines.length, 12);
  assert.equal(lines[0].args[0], "");
  assert.equal(lines[1].args[0], "Most men do live in fear of death");
  assert.equal(lines[10].args[0], "as your aid.");
  assert.ok(H.callsNamed(f, "sendInterface").some((c) => c.args[0] === 221));
});

test("reading Randas' journal sets read_journal and opens the book (t1841)", async (t) => {
  const f = player(t, { at: [2417, 9672, 0], items: [ITEM.JOURNAL] });
  await H.itemOption(f, ITEM.JOURNAL, "Read");
  step(f);
  assert.ok(bitOn(f, BIT.READ_JOURNAL));
  assert.ok(strings(f).includes("The Journal of Randas"));
  assert.ok(strings(f).includes("Spheres of Light for us. I"));
});

// ---- the rope swing -----------------------------------------------------------------------------------------------

test("a rope on the rock: tie, swing across, rope used (t722-733); a failed swing falls to (2485,9649) (Wiki)", async (t) => {
  withRandom(t, 0);
  const f = player(t, { at: [2459, 9699, 0], items: [ITEM.ROPE] });
  await useOn(f, ITEM.ROPE, LOC.ROCK_NO_ROPE, [2460, 9699]);
  ticks(f, 12);
  assert.deepEqual(texts(f).filter((x) => TEXT.SWING.includes(x)), TEXT.SWING);
  assert.deepEqual(at(f), [2466, 9699, 0]);
  assert.equal(count(f, ITEM.ROPE), 0);
  assert.ok(anims(f).includes(775) && anims(f).includes(751));
  assert.ok(f.locAnims.some((a) => a.anim === 497));
  assert.ok(soundIds(f).includes(2494));

  Math.random = () => 0.999;
  const g = player(t, { at: [2459, 9699, 0], items: [ITEM.ROPE] });
  await useOn(g, ITEM.ROPE, LOC.ROCK_NO_ROPE, [2460, 9699]);
  ticks(g, 14);
  assert.deepEqual(at(g), [2485, 9649, 0]);
  assert.equal(count(g, ITEM.ROPE), 0);
  assert.ok(hp(g) < 70 && hp(g) >= 56);
  assert.ok(!texts(g).includes(TEXT.SWING[1]));
});

// ---- the grid ---------------------------------------------------------------------------------------------------------

/** Safe: c0r2, c1r2, c1r3, c2r3, c3r3, c3r2, c4r2 (the capture's path). */
const CAPTURE_GRID = [[0, 2], [1, 2], [1, 3], [2, 3], [3, 3], [3, 2], [4, 2]].reduce((m, [c, r]) => m | (1 << (c * 5 + r)), 0);

test("the grid: a trapped cell drops the player on the spikes for 15; the hand holds lead back (t810-819)", async (t) => {
  const f = player(t, { at: [2477, 9679, 0], attributes: { [GRID_ATTRIBUTE]: CAPTURE_GRID } });
  await moveTo(f, [2476, 9679, 0]); // c0r3: trapped
  ticks(f, 2);
  assert.ok(texts(f).includes(TEXT.GRID[0]));
  assert.ok(anims(f).includes(764));
  assert.ok(soundIds(f).includes(2493));
  ticks(f, 1);
  assert.ok(texts(f).includes(TEXT.GRID[1]));
  assert.deepEqual(at(f), [2396, 9559, 0]);
  step(f);
  assert.equal(hp(f), 55);
  assert.deepEqual(f.says.map((s) => s.text), ["Ouch!"]);

  await click(f, LOC.HAND_HOLDS, [2396, 9559]);
  ticks(f, 3);
  assert.ok(texts(f).includes(TEXT.HAND_HOLDS));
  assert.deepEqual(at(f), [2477, 9677, 0]);
});

test("the grid's safe path holds the player; a run step over a trapped cell still falls", async (t) => {
  const f = player(t, { at: [2477, 9677, 0], attributes: { [GRID_ATTRIBUTE]: CAPTURE_GRID } });
  await moveTo(f, [2476, 9677, 0]); // c0r2
  await moveTo(f, [2474, 9677, 0]); // c1r2
  await moveTo(f, [2474, 9679, 0]); // c1r3
  ticks(f, 4);
  assert.ok(!texts(f).includes(TEXT.GRID[0]));
  await moveTo(f, [2474, 9681, 0]); // c1r4 via c1r3/c1r4: trapped
  ticks(f, 4);
  assert.ok(texts(f).includes(TEXT.GRID[1]));
});

test("the grid generator keeps the Wiki's rules: one run per column, none in the middle (Ours)", () => {
  for (let i = 0; i < 200; i++) {
    const mask = Upper.generateGrid();
    for (let column = 0; column < 5; column++) {
      const rows = [0, 1, 2, 3, 4].filter((row) => (mask >>> (column * 5 + row)) & 1);
      assert.ok(rows.length >= 1, "a safe cell in every column");
      assert.deepEqual(rows, Array.from({ length: rows.length }, (_, k) => rows[0] + k), "one unbroken run per column");
      if (column === 2) assert.equal(rows.length, 1, "no north/south step in the middle column");
    }
  }
});

// ---- portcullis and pipe ------------------------------------------------------------------------------------------------

test("the portcullis lever opens it, the player passes, it closes (t1614-1633)", async (t) => {
  const f = player(t, { at: [2466, 9673, 0], stage: STAGE.BRIDGE });
  await click(f, LOC.PORTCULLIS_LEVER, [2466, 9672]);
  ticks(f, 14);
  assert.deepEqual(texts(f).filter((x) => TEXT.PORTCULLIS.includes(x)), TEXT.PORTCULLIS);
  assert.deepEqual(at(f), [2464, 9676, 0]);
  assert.equal(f.locAnims.filter((a) => a.anim === 455).length, 4);
  assert.equal(f.locAnims.filter((a) => a.anim === 454).length, 4);
  assert.equal(soundIds(f).filter((id) => id === 83).length, 4);
  ticks(f, 6);
  assert.ok(core.MapObjects.get(3337, new core.Location(2466, 9672, 0), null), "the lever is back up");
});

test("the pipe warns, asks, and on Yes takes the player through for 3 Agility XP (t1668-1676; Wiki)", async (t) => {
  const f = player(t, { at: [2451, 9688, 0], stage: STAGE.BRIDGE });
  await click(f, LOC.PIPE, [2451, 9689]);
  ticks(f, 1);
  assert.equal(H.shown(f)?.text, TEXT.PIPE_WARN);
  await H.continueLine(f);
  assert.equal(H.shown(f)?.title, TEXT.PIPE_TITLE);
  await choose(f, "Yes.");
  ticks(f, 4);
  assert.deepEqual(texts(f).filter((x) => TEXT.PIPE.includes(x)), TEXT.PIPE);
  assert.deepEqual(at(f), [2451, 9694, 0]);
  assert.deepEqual(f.xp.filter((x) => /agility/i.test(String(x.skill))).map((x) => x.amount), [3]);

  const g = player(t, { at: [2451, 9693, 0], stage: STAGE.BRIDGE });
  await click(g, LOC.PIPE_GRILL_END, [2451, 9692]);
  ticks(g, 2);
  assert.ok(boxes(g).includes(TEXT.PIPE_GRILL));
});

// ---- spear traps and flat rocks ----------------------------------------------------------------------------------------

test("running over a spear trap: Ouch!, the spears, then 15% of current Hitpoints (t1695-1697)", async (t) => {
  const f = player(t, { at: [2444, 9677, 0], stage: STAGE.BRIDGE, hitpoints: 69 });
  await moveTo(f, [2442, 9677, 0]);
  step(f);
  assert.deepEqual(f.says.map((s) => s.text), ["Ouch!"]);
  assert.ok(f.locAnims.some((a) => a.anim === 459 && a.at[0] === 2443));
  ticks(f, 2);
  assert.equal(hp(f), 58); // 11 of 69, as captured
});

test("a trap takes 15% of the Hitpoints left, rounded down, + 1 (rsprox.com 8034ff95 t1491-1498, c8df92f4 t3129, b5ead0da t11779)", async (t) => {
  for (const [before, after] of [[60, 50], [76, 64], [30, 25]]) {
    const over = player(t, { at: [2444, 9677, 0], stage: STAGE.BRIDGE, hitpoints: before });
    await moveTo(over, [2442, 9677, 0]);
    ticks(over, 3);
    assert.equal(hp(over), after, `a spear trap walked over at ${before}`);
    const log = player(t, { at: [2383, 9668, 0], stage: STAGE.BRIDGE, hitpoints: before });
    await click(log, LOC.ORBS[0], [2382, 9668]);
    ticks(log, 8);
    assert.equal(hp(log), after, `the log trap at ${before}`);
  }
});

test("Equipment Stats opened as a trap goes off does not call its hit off", async (t) => {
  for (const [from, onto] of [[[2444, 9677, 0], [2442, 9677, 0]], [[2418, 9680, 0], [2418, 9682, 0]]]) for (const wait of [0, 1]) {
    const f = player(t, { at: from, stage: STAGE.BRIDGE, hitpoints: 60 });
    await moveTo(f, onto);
    ticks(f, wait);
    await H.button(f, 387, 1);
    ticks(f, 4);
    assert.equal(hp(f), 50, `${onto}, ${wait} ticks on`);
  }
});

test("disarming a spear trap: success walks past, failure hits as the trap does (t1711-1737; rsprox.com 8034ff95 t1067)", async (t) => {
  withRandom(t, 0);
  const f = player(t, { at: [2444, 9677, 0], stage: STAGE.BRIDGE });
  await click(f, LOC.SPEAR_TRAP, [2443, 9677]);
  ticks(f, 1);
  assert.equal(H.shown(f)?.title, TEXT.SPEAR_TITLE);
  await choose(f, TEXT.DISARM_YES);
  assert.ok(texts(f).includes(TEXT.DISARM_TRY));
  assert.ok(anims(f).includes(881));
  ticks(f, 8);
  assert.ok(texts(f).includes(TEXT.SPEAR_OK));
  assert.deepEqual(at(f), [2442, 9677, 0]);
  assert.equal(hp(f), 70, "the disarmed crossing does not set it off");
  assert.equal(busyValues(f).at(-1), 0);

  Math.random = () => 0.999;
  const g = player(t, { at: [2444, 9677, 0], stage: STAGE.BRIDGE });
  await click(g, LOC.SPEAR_TRAP, [2443, 9677]);
  ticks(g, 1);
  await choose(g, TEXT.DISARM_YES);
  ticks(g, 4);
  assert.ok(texts(g).includes(TEXT.SPEAR_FAIL));
  assert.equal(hp(g), 70 - 11);
  assert.deepEqual(at(g), [2444, 9677, 0]);
});

test("a flat rock: Search warns; a plank crosses it and stays; walking over it springs the stalagmites (t1890-1914)", async (t) => {
  const f = player(t, { at: [2418, 9680, 0], stage: STAGE.BRIDGE, items: [ITEM.PLANK], hitpoints: 67 });
  await click(f, LOC.FLAT_ROCK, [2418, 9681]);
  ticks(f, 1);
  assert.equal(H.shown(f)?.text, TEXT.FLAT_ROCK);
  await H.finishChat(f);

  await useOn(f, ITEM.PLANK, LOC.FLAT_ROCK, [2418, 9681]);
  ticks(f, 1);
  assert.ok(texts(f).includes(TEXT.PLANK[0]));
  assert.ok(anims(f).includes(827));
  ticks(f, 2);
  assert.ok(texts(f).includes(TEXT.PLANK[1]));
  const across = core.MapObjects.get(3231, new core.Location(2418, 9681, 0), null);
  assert.ok(across, "the plank lies across");
  assert.equal(across.getFace(), 0, "along a north-south corridor (t1902)");
  ticks(f, 3);
  assert.deepEqual(at(f), [2418, 9682, 0]);
  assert.equal(count(f, ITEM.PLANK), 1);
  assert.equal(hp(f), 67);
  ticks(f, 4);
  assert.ok(core.MapObjects.get(3230, new core.Location(2418, 9681, 0), null), "the rock is back");

  await moveTo(f, [2418, 9684, 0]);
  await moveTo(f, [2418, 9686, 0]); // a run step over (2418,9685)
  step(f);
  assert.ok(f.locAnims.some((a) => a.anim === 462 && a.at[0] === 2417 && a.at[1] === 9685));
  ticks(f, 2);
  assert.equal(hp(f), 56); // 11 of 67, as captured
  assert.ok(f.locAnims.some((a) => a.anim === 463));
});

test("the plank lies along an east-west corridor, crossed from either side (t2024, t2124; #8322)", async (t) => {
  for (const [from, to] of [[2409, 2407], [2407, 2409]]) {
    const f = player(t, { at: [from, 9674, 0], stage: STAGE.BRIDGE, items: [ITEM.PLANK], hitpoints: 67 });
    await useOn(f, ITEM.PLANK, LOC.FLAT_ROCK, [2408, 9674]);
    ticks(f, 3);
    assert.equal(core.MapObjects.get(3231, new core.Location(2408, 9674, 0), null)?.getFace(), 1);
    ticks(f, 3);
    assert.deepEqual(at(f), [to, 9674, 0]);
    ticks(f, 4);
    assert.ok(core.MapObjects.get(3230, new core.Location(2408, 9674, 0), null), "the rock is back");
  }
});

// ---- the orbs, the log trap, the furnace, the well ----------------------------------------------------------------------

test("taking an orb of light; a second is refused (t1926-1933; Wiki)", async (t) => {
  const f = player(t, { at: [2416, 9697, 0], stage: STAGE.BRIDGE });
  await click(f, LOC.ORBS[3], [2416, 9698]);
  ticks(f, 1);
  assert.equal(count(f, ITEM.ORBS[3]), 1);
  assert.ok(anims(f).includes(832));
  assert.ok(soundIds(f).includes(2582));
  ticks(f, 4);
  await click(f, LOC.ORBS[3], [2416, 9698]);
  ticks(f, 1);
  assert.ok(texts(f).includes(TEXT.ORB_HELD));
  assert.equal(count(f, ITEM.ORBS[3]), 1);
});

test("the log trap: taking the orb swings the log; a disarm takes it (t2160-2204)", async (t) => {
  const f = player(t, { at: [2383, 9668, 0], stage: STAGE.BRIDGE });
  await click(f, LOC.ORBS[0], [2382, 9668]);
  ticks(f, 8);
  assert.deepEqual(at(f), [2388, 9668, 0]);
  assert.ok(anims(f).includes(734) && anims(f).includes(848));
  assert.ok(f.locAnims.some((a) => a.anim === 458));
  assert.ok(soundIds(f).includes(2471) && soundIds(f).includes(2727));
  assert.equal(hp(f), 59);
  assert.equal(count(f, ITEM.ORBS[0]), 0);

  withRandom(t, 0);
  const g = player(t, { at: [2383, 9668, 0], stage: STAGE.BRIDGE });
  await click(g, LOC.LOG_TRAP, [2382, 9668]);
  ticks(g, 1);
  assert.equal(H.shown(g)?.text, TEXT.LOG_ROCK);
  await H.continueLine(g);
  await choose(g, TEXT.DISARM_YES);
  assert.ok(strings(g).includes(TEXT.DISARM_TRY));
  ticks(g, 2);
  assert.equal(H.shown(g)?.text, TEXT.LOG_OK);
  assert.equal(count(g, ITEM.ORBS[0]), 1);
  await H.finishChat(g);
  await click(g, LOC.LOG_TRAP, [2382, 9668]);
  ticks(g, 1);
  assert.ok(texts(g).includes(TEXT.LOG_DONE));
});

test("Smelt at the furnace throws the lowest orb in: held box, bit, then the shudder (t2298-2308)", async (t) => {
  const f = player(t, { at: [2454, 9682, 0], stage: STAGE.BRIDGE, items: [ITEM.ORBS[1], ITEM.ORBS[0]] });
  await click(f, LOC.FURNACE, [2454, 9683], 2);
  ticks(f, 1);
  assert.ok(strings(f).includes(TEXT.FURNACE[0]));
  assert.ok(anims(f).includes(899));
  assert.ok(soundIds(f).includes(2725));
  ticks(f, 3);
  assert.ok(bitOn(f, BIT.ORB[0]));
  assert.equal(count(f, ITEM.ORBS[0]), 0);
  assert.equal(count(f, ITEM.ORBS[1]), 1);
  assert.equal(H.shown(f)?.text, TEXT.FURNACE[1]);
});

test("the well: refused while an orb shines; after four, stage 4 and the caverns below (t2407-2410; Wiki)", async (t) => {
  const f = player(t, { at: [2417, 9673, 0], stage: STAGE.BRIDGE });
  await click(f, LOC.WELL, [2416, 9674]);
  ticks(f, 2);
  // Wiki transcript: two boxes, one after the other.
  assert.equal(H.shown(f)?.text, TEXT.WELL_BLOCKED[0]);
  await H.continueLine(f);
  assert.equal(H.shown(f)?.text, TEXT.WELL_BLOCKED[1]);
  assert.ok(!texts(f).some((x) => TEXT.WELL_BLOCKED.includes(x)), "boxes, not chat lines");
  assert.equal(upass().getStage(f.player), STAGE.BRIDGE);

  const orbs = BIT.ORB.reduce((m, bit) => m | (1 << bit), 0) | (1 << BIT.KOFTIK_MAZE);
  const g = player(t, { at: [2417, 9673, 0], stage: STAGE.BRIDGE, bits: orbs });
  await click(g, LOC.WELL, [2416, 9674]);
  ticks(g, 3);
  assert.deepEqual(texts(g).filter((x) => TEXT.WELL.includes(x)), TEXT.WELL);
  assert.ok(anims(g).includes(828));
  assert.equal(upass().getStage(g.player), STAGE.WELL);
  assert.equal(bitOn(g, BIT.KOFTIK_MAZE), false);
  assert.equal(bitOn(g, BIT.KOFTIK_GRID), true);
  assert.deepEqual(at(g), [2423, 9660, 0]);

  const h = player(t, { at: [2417, 9673, 0], stage: STAGE.BRIDGE, items: [ITEM.ORBS[2]] });
  await useOn(h, ITEM.ORBS[2], LOC.WELL, [2416, 9674]);
  ticks(h, 1);
  assert.deepEqual(texts(h).filter((x) => TEXT.ORB_ON_WELL.includes(x)), TEXT.ORB_ON_WELL);
});

test("the bridge lever west of the bridge lowers it and takes the player across (Wiki lines)", async (t) => {
  const f = player(t, { at: [2437, 9716, 0], stage: STAGE.BRIDGE });
  await click(f, LOC.BRIDGE_LEVER, [2436, 9716]);
  ticks(f, 1);
  assert.equal(H.shown(f)?.title, TEXT.BRIDGE_LEVER[0]);
  await choose(f, "Yes.");
  ticks(f, 10);
  assert.deepEqual(texts(f).filter((x) => TEXT.BRIDGE_LEVER.includes(x)), TEXT.BRIDGE_LEVER.slice(1));
  assert.deepEqual(at(f), [2447, 9716, 0]);
});

test("the cave exit leads back out to the entrance (Wiki line)", async (t) => {
  const f = player(t, { at: [2494, 9716, 0] });
  await click(f, LOC.CAVE_EXIT, [2496, 9713]);
  ticks(f, 6);
  assert.ok(strings(f).includes(TEXT.LEAVE));
  assert.deepEqual(at(f), [2435, 3315, 0]);
});

test("Wiki branches: equipment with a full pack, log trap disarmed with a full pack, the fourth tablet", async (t) => {
  const full = Array.from({ length: 28 }, () => 1925);
  const f = player(t, { at: [2452, 9716, 0], items: full });
  await click(f, LOC.EQUIPMENT, [2452, 9715]);
  ticks(f, 2);
  assert.ok(boxes(f).includes(TEXT.CLOTH_FULL));

  withRandom(t, 0);
  const g = player(t, { at: [2383, 9668, 0], stage: STAGE.BRIDGE, items: full });
  await click(g, LOC.LOG_TRAP, [2382, 9668]);
  ticks(g, 1);
  await H.continueLine(g);
  await choose(g, TEXT.DISARM_YES);
  ticks(g, 2);
  assert.equal(H.shown(g)?.text, TEXT.LOG_OK_FULL);
  assert.equal(count(g, ITEM.ORBS[0]), 0);

  const h = player(t, { at: [2422, 9672, 0] });
  await click(h, 3298, [2422, 9671]);
  ticks(h, 2);
  const lines = H.callsNamed(h, "sendString").filter((c) => (c.args[1] >>> 16) === 221).map((c) => c.args[0]);
  assert.deepEqual(lines.slice(0, 3), ["", "", "Here lies the sacred well,"]);
});

test("one arrow: no menu, and the line for one, wrapped and lit (rsprox.com 8034ff95 t734-743, c8df92f4 t2818-2827)", async (t) => {
  // One cloth for many arrows, or one arrow for many cloths.
  for (const items of [[[ITEM.STEEL_ARROW, 10], ITEM.DAMP_CLOTH], [ITEM.STEEL_ARROW, ITEM.DAMP_CLOTH, ITEM.DAMP_CLOTH]]) {
    const f = player(t, { at: [2451, 9716, 0], items });
    const inventory = f.player.getInventory();
    const cloth = count(f, ITEM.DAMP_CLOTH), arrows = count(f, ITEM.STEEL_ARROW);
    await f.connection.dispatch([{ type: "inventory_use_on", slot: inventory.getSlotForItemId(ITEM.DAMP_CLOTH), itemId: ITEM.DAMP_CLOTH, target: { kind: "inventory", slot: inventory.getSlotForItemId(ITEM.STEEL_ARROW) } }]);
    step(f);
    assert.ok(!f.player.getCreationMenu?.(), "no menu");
    assert.equal(count(f, ITEM.STEEL_UNLIT), 1);
    assert.equal(count(f, ITEM.STEEL_ARROW), arrows - 1);
    assert.equal(count(f, ITEM.DAMP_CLOTH), cloth - 1);
    assert.ok(texts(f).includes("You wrap the oily cloth around the arrow head."));
    await useOn(f, ITEM.STEEL_UNLIT, LOC.FIRE, [2451, 9715]);
    ticks(f, 2);
    assert.ok(!f.player.getCreationMenu?.(), "no menu");
    assert.equal(count(f, ITEM.STEEL_LIT), 1);
    assert.ok(texts(f).includes("You light the cloth wrapped arrow head."));
    assert.ok(soundIds(f).includes(2596));
    assert.ok(!busyValues(f).includes(1), "and busy never up");
  }
});

test("a tinderbox lights unlit fire arrows as the fire does (Wiki: Fire arrows)", async (t) => {
  const f = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_UNLIT, 3], ITEM.TINDERBOX] });
  const inventory = f.player.getInventory();
  await f.connection.dispatch([{ type: "inventory_use_on", slot: inventory.getSlotForItemId(ITEM.TINDERBOX), itemId: ITEM.TINDERBOX, target: { kind: "inventory", slot: inventory.getSlotForItemId(ITEM.STEEL_UNLIT) } }]);
  step(f);
  assert.ok(f.player.getCreationMenu?.(), "skillmulti open");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 }]);
  step(f);
  assert.equal(count(f, ITEM.STEEL_LIT), 3);
  assert.equal(count(f, ITEM.STEEL_UNLIT), 0);
  assert.equal(count(f, ITEM.TINDERBOX), 1);
  assert.ok(texts(f).includes(TEXT.LIGHT));
});

test("no Orb of light lies on the ground: the orbs are the caveorb locs (capture t1926-2139 takes them by oploc1; obj_add only for the journal, plank and rocks)", () => {
  const spawns = require("../data/definitions/ground-items.json");
  const orbs = spawns.filter((entry) => ITEM.ORBS.includes(entry.id));
  assert.deepEqual(orbs, []);
  // The capture's ground spawns of the pass stay: the journal, the plank and the swamp rocks.
  for (const [id, x, y] of [[1493, 2417, 9673], [960, 2435, 9726], [1480, 2443, 9653], [1480, 2448, 9639]]) {
    assert.ok(spawns.some((entry) => entry.id === id && entry.location.x === x && entry.location.y === y), `${id} at ${x},${y}`);
  }
});

// ---- review fixes (#7490) ------------------------------------------------------------------------------------------
const { chartChance } = require("../plugins/quests/undergroundpass/Upper.UndergroundPass");

test("the guide rope's chance is the Wiki chart (low 120, high 300): 0.64 at 25 Ranged, certain at 75", () => {
  assert.equal(chartChance(25, 120, 300), 0.64453125);
  assert.equal(chartChance(75, 120, 300), 1);
  assert.ok(chartChance(74, 120, 300) < 1);
});

test("a missed guide rope spends the arrow and leaves the bridge up (Wiki: Guide rope)", async (t) => {
  withRandom(t, 0.999);
  const f = player(t, { at: [2446, 9721, 0], worn: [841] });
  f.player.getSkillManager().setCurrentLevel(core.Skill.RANGED, 1, false);
  f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ITEM.STEEL_LIT, 5));
  const before = upass().getStage(f.player);
  await click(f, LOC.GUIDE_ROPE, [2443, 9718]);
  ticks(f, 6);
  assert.ok(texts(f).includes(TEXT.FIRE[0]));
  assert.ok(texts(f).includes(TEXT.MISS));
  assert.ok(!texts(f).includes(TEXT.FIRE[1]));
  assert.equal(f.player.getEquipment().getAmount?.(ITEM.STEEL_LIT) ?? f.player.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT].getAmount(), 4);
  assert.equal(upass().getStage(f.player), before);
  assert.ok(before < STAGE.BRIDGE);
  assert.deepEqual(at(f), [2446, 9721, 0]);
});

test("bows that fire no arrows are refused at the guide rope: crystal bow, Craw's bow (Wiki)", async (t) => {
  const names = (id) => String(core.ItemDefinition.forId(id)?.getName?.() ?? "");
  for (const id of [4212, 22550]) {
    assert.match(names(id).toLowerCase(), /crystal bow|craw's bow/);
    const f = player(t, { at: [2446, 9721, 0], worn: [id] });
    f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ITEM.STEEL_LIT, 5));
    await click(f, LOC.GUIDE_ROPE, [2443, 9718]);
    ticks(f, 3);
    assert.ok(boxes(f).includes(TEXT.NO_BOW), names(id));
  }
});

test("lighting part of a stack with a full pack keeps every arrow (refused, nothing lit)", async (t) => {
  const f = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_UNLIT, 10], ITEM.TINDERBOX, ...Array.from({ length: 26 }, () => 1511)] });
  const inventory = f.player.getInventory();
  await f.connection.dispatch([{ type: "inventory_use_on", slot: inventory.getSlotForItemId(ITEM.TINDERBOX), itemId: ITEM.TINDERBOX, target: { kind: "inventory", slot: inventory.getSlotForItemId(ITEM.STEEL_UNLIT) } }]);
  step(f);
  f.player.getCreationMenu().execute(ITEM.STEEL_LIT, 5);
  step(f);
  assert.equal(count(f, ITEM.STEEL_UNLIT), 10);
  assert.equal(count(f, ITEM.STEEL_LIT), 0);
  assert.ok(!texts(f).includes(TEXT.LIGHT));
});

test("the log trap's disarm holds the player through its two ticks (the runner's wait)", async (t) => {
  withRandom(t, 0.999); // a failed disarm
  const g = player(t, { at: [2383, 9668, 0], stage: STAGE.BRIDGE });
  await click(g, LOC.LOG_TRAP, [2382, 9668]);
  ticks(g, 1);
  await H.continueLine(g);
  await choose(g, TEXT.DISARM_YES);
  await g.connection.dispatch([{ type: "move", worldX: 2390, worldY: 9668, modifierFlags: 0, run: false }]);
  ticks(g, 1);
  assert.deepEqual(at(g), [2383, 9668, 0], "held while the disarm is tried");
});

test("amethyst arrows wrap into fire arrows, and unlit fire arrows light on any fire, out of the pass too (Wiki: Fire arrows)", async (t) => {
  const f = player(t, { at: [2451, 9716, 0], items: [[21326, 3], ITEM.DAMP_CLOTH, ITEM.DAMP_CLOTH] });
  const inv = f.player.getInventory();
  await f.connection.dispatch([{ type: "inventory_use_on", slot: inv.getSlotForItemId(ITEM.DAMP_CLOTH), itemId: ITEM.DAMP_CLOTH,
    target: { kind: "inventory", slot: inv.getSlotForItemId(21326) } }]);
  step(f);
  assert.ok(f.player.getCreationMenu?.(), "skillmulti open");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 }]);
  step(f);
  assert.equal(count(f, 21328), 1);

  const out = player(t, { at: [2433, 3312, 0], items: [[ITEM.STEEL_UNLIT, 2], [21328, 1]] });
  for (const [unlit, lit] of [[ITEM.STEEL_UNLIT, ITEM.STEEL_LIT], [21328, 21330]]) {
    const fire = new core.GameObject(LOC.FIRE, new core.Location(2433, 3311, 0), 10, 0, null);
    const event = { player: out.player, object: fire, objectId: LOC.FIRE, itemId: unlit, item: new core.Item(unlit, 1),
      itemSlot: out.player.getInventory().getSlotForItemId(unlit), location: { x: 2433, y: 3311, z: 0 }, handled: false };
    assert.equal(H.PM.emitItemOnObject(event), true, `fire takes ${unlit} outside the pass`);
    step(out);
    await out.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 }]);
    step(out);
    assert.ok(count(out, lit) > 0, `lit ${lit}`);
  }
});

// ---- follow-ups to #7490's last review ------------------------------------------------------------------------------
/** Every busy (12393) value sent, recorded at sendVarbit itself (busyValues sees only outermost sender calls). */
function recordBusy(f) {
  const sender = f.player.getPacketSender();
  const values = [];
  const original = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => {
    if (id === BUSY) values.push({ tick: f.tick, value });
    return original(id, value, ...rest);
  };
  return values;
}
async function openLightMenu(f) {
  const inv = f.player.getInventory();
  await f.connection.dispatch([{ type: "inventory_use_on", slot: inv.getSlotForItemId(ITEM.TINDERBOX), itemId: ITEM.TINDERBOX,
    target: { kind: "inventory", slot: inv.getSlotForItemId(ITEM.STEEL_UNLIT) } }]);
  step(f);
  assert.ok(f.player.getCreationMenu?.(), "skillmulti open");
}

test("the light menu closed unanswered (a walk-away) clears busy on the click's tick, as live does for a chatbox", async (t) => {
  const f = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_UNLIT, 2], ITEM.TINDERBOX] });
  const busy = recordBusy(f);
  await openLightMenu(f);
  assert.equal(busy.at(-1).value, 1);
  await f.connection.dispatch([{ type: "move", worldX: 2452, worldY: 9716, modifierFlags: 0, run: false }]);
  const clickTick = f.tick + 1;
  step(f);
  assert.deepEqual(busy.at(-1), { tick: clickTick, value: 0 }, "busy cleared as the menu closes");
  ticks(f, 3);
  assert.equal(busy.filter((entry) => entry.value === 0).length, 1, "cleared once");

  // Answered: one clear, no later one.
  const g = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_UNLIT, 2], ITEM.TINDERBOX] });
  const answered = recordBusy(g);
  await openLightMenu(g);
  await g.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 10 }]);
  ticks(g, 3);
  assert.deepEqual(answered.map((entry) => entry.value), [1, 0]);
  assert.equal(count(g, ITEM.STEEL_LIT), 2);

  // Reopened before an answer: busy stays up for the new menu.
  const r = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_UNLIT, 2], ITEM.TINDERBOX] });
  const reopened = recordBusy(r);
  await openLightMenu(r);
  await openLightMenu(r);
  ticks(r, 3);
  assert.equal(reopened.at(-1).value, 1);
});

test("a menu replaced by the furnace throw, a book or Equipment Stats leaves their busy up (#7532 review)", async (t) => {
  // The furnace (the review's repro).
  const f = player(t, { at: [2455, 9682, 0], items: [[ITEM.STEEL_UNLIT, 2], ITEM.TINDERBOX, ITEM.ORBS[0]] });
  const furnace = recordBusy(f);
  await openLightMenu(f);
  await click(f, LOC.FURNACE, [2454, 9683], 2);
  step(f);
  assert.equal(furnace.at(-1).value, 1, `busy up with the furnace box (${furnace.map((e) => e.value)})`);

  // A book: the old journal read with the menu up.
  const b = player(t, { at: [2417, 9672, 0], items: [[ITEM.STEEL_UNLIT, 2], ITEM.TINDERBOX, ITEM.JOURNAL] });
  const book = recordBusy(b);
  await openLightMenu(b);
  await H.itemOption(b, ITEM.JOURNAL, "Read");
  ticks(b, 2);
  assert.equal(book.at(-1).value, 1, `busy up with the book (${book.map((e) => e.value)})`);

  // Equipment Stats (nharrison93's case).
  const e = player(t, { at: [2451, 9716, 0], items: [[ITEM.STEEL_UNLIT, 2], ITEM.TINDERBOX] });
  const stats = recordBusy(e);
  await openLightMenu(e);
  await H.button(e, 387, 1);
  ticks(e, 2);
  assert.equal(stats.at(-1).value, 1, `busy up with Equipment Stats (${stats.map((v) => v.value)})`);
  assert.equal(e.player.getPacketSender().isBusyModal?.(), true);
});

test("orbs of light can't be banked (Wiki: Orb of light)", (t) => {
  const f = player(t, { at: [2451, 9716, 0], items: [ITEM.ORBS[0]] });
  for (const id of ITEM.ORBS) assert.equal(H.PM.emitCanBankItem(f.player, new core.Item(id, 1), { quiet: true }), false, `orb ${id}`);
  assert.notEqual(H.PM.emitCanBankItem(f.player, new core.Item(ITEM.ROPE, 1), { quiet: true }), false);
});

test("decimal saves keep the existing grid on first use", async (t) => {
  for (const mask of ["00015", "33554431", String(CAPTURE_GRID)]) {
    const f = player(t, { at: [2477, 9677, 0], attributes: { [GRID_ATTRIBUTE]: mask } });
    await moveTo(f, [2476, 9677, 0]);
    assert.equal(f.player.getAttribute(GRID_ATTRIBUTE), mask);
  }
});
