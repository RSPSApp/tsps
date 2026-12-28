// The Final Dawn: the cutscenes at the end of the crypt's waves and in the archive, as rsprox 232/3128 (ticks 2508-2617,
// 4360-4439) and 237/1162 (9679-9791, 10501-10573) have them, and the ways out of both.
// From server/: node --test tests/final-dawn-crypt-cutscenes.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CRYPT_ENTRANCE = 56636, RUINS_ENTRANCE = 56613, ENNIUS = 14331, WAVE = "the-final-dawn:wave";
const DONE = ["the_heart_of_darkness", "perilous_moons"];
const HALL = [1331, 9353, 2], OUTSIDE = [1306, 3036, 0], RUINS = [1311, 9532, 1];
const MINIMAP = 6719, CUTSCENE = 542, CULTISTS = [14401, 14402, 14403, 14404, 14405, 14406, 14407, 14408];

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1306, 3036], [1335, 9353], [1310, 9353], [1310, 9340], [1311, 9532], [1311, 9480], [1311, 9566], [1280, 9600], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

const at = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const varbit = (f, id) => f.calls.findLast((call) => call.name === "sendVarbit" && call.args[0] === id)?.args[1] ?? 0;
const cast = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === f.player);
const own = (f, id) => cast(f).find((npc) => npc.getId() === id);
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const npc of cast(f)) npc.getMovementQueue().process();
  }
}
/** Camera shots in the map's own tiles, each with its tick; the screen; the stages with their ticks. */
function watch(f, [baseX, baseY] = [0, 0]) {
  Object.assign(f, { shots: [], screen: "clear", source: [baseX, baseY] });
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      const area = f.player.getArea(), copy = area?.getBaseX && area.toSource;
      const tile = name === "sendCameraReset" ? "reset" : copy
        ? [args[0] - area.getBaseX() + area.sourceX, args[1] - area.getBaseY() + area.sourceY, args[2]] : args.slice(0, 3);
      f.shots.push({ tick: f.tick, tile, cycles: args[3]?.cycles });
      return original(...args);
    };
  }
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (group === 174) f.screen = options.postScripts[0].args[1] === 255 ? "black" : "clear";
    return mount(uid, group, type, options);
  };
  return f;
}
function login(t, stage, tile, attributes = {}) {
  const f = watch(h.actor(t, { stage, at: tile, attributes, done: DONE }));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  return f;
}
async function readTo(f, text) {
  for (let i = 0; i < 300; i++) {
    const line = h.shown(f);
    if (line?.text && text.test(line.text)) return;
    if (line?.text) await h.continueLine(f);
    else tick(f);
  }
  assert.fail(`never heard ${text}; at ${JSON.stringify(h.shown(f))}`);
}
/** The ticks until `done`, after the open line is continued. */
async function ticksTo(f, done) {
  if (h.shown(f)?.text) await h.continueLine(f);
  const from = f.tick;
  while (!done() && f.tick < from + 40) tick(f);
  return f.tick - from;
}
const says = (f, text) => () => text.test(h.shown(f)?.text ?? "");
function free(f, why) {
  assert.equal(f.player.getMovementQueue().getMobility().canMove(), true, `${why}: can walk`);
  assert.equal(varbit(f, MINIMAP), 0, `${why}: the minimap is back`);
  assert.equal(varbit(f, CUTSCENE), 0, `${why}: no cutscene`);
  assert.equal(f.shots.at(-1)?.tile ?? "reset", "reset", `${why}: the camera is back`);
}

/** The last wave falls. */
async function winWaves(t) {
  const f = login(t, 47, HALL, { [WAVE]: 6 });
  for (const npc of [...h.core.World.getNpcs()].filter((npc) => CULTISTS.includes(npc?.getId?.()) && npc.getOwner?.() === f.player)) {
    npc.getCombat().addDamage(f.player, npc.getHitpoints());
    npc.setHitpoints(0);
  }
  for (let i = 0; i < 20 && h.stage(f) === 47; i++) tick(f);
  assert.equal(h.stage(f), 48);
  f.start = f.tick;
  f.shots.length = 0;
  return f;
}

test("the last wave leads through the recorded shots and stages to Ennius", async (t) => {
  const f = await winWaves(t);
  assert.equal(f.screen, "black");
  tick(f, 2);
  assert.deepEqual(at(f.player), [1313, 9356, 2]);
  assert.equal(varbit(f, CUTSCENE), 1);
  assert.ok(own(f, 14389) && own(f, 14390) && own(f, 14393), "the defence stands");
  assert.equal(await ticksTo(f, says(f, /^Watch out! More are coming!$/)), 4);
  assert.deepEqual(f.shots.map(({ tile, tick }) => [tile, tick - f.start]), [[[1307, 9358, 470], 3]]);
  await readTo(f, /^Do not let them through!$/);
  assert.equal(await ticksTo(f, says(f, /^It's time!$/)), 9);
  assert.deepEqual([f.shots.at(-1).tile, f.shots.at(-1).cycles], [[1310, 9354, 520], 120]);
  assert.ok(own(f, 14319) && own(f, 14276), "Metzli has come, with Itzla");
  assert.equal(await ticksTo(f, says(f, /^Mother\.\.\.$/)), 25);
  assert.deepEqual([f.shots.at(-1).tile, f.shots.at(-1).cycles], [[1309, 9356, 600], 90]);
  await readTo(f, /^Now, let's get after them!$/);
  assert.equal(h.stage(f), 48);
  assert.equal(await ticksTo(f, () => h.stage(f) !== 48), 0);
  assert.equal(h.stage(f), 49);
  assert.equal(await ticksTo(f, () => h.stage(f) === 50), 2);
  await readTo(f, /^She's gone, Ennius!/);
  assert.deepEqual(f.shots.slice(-2).map(({ tile, cycles }) => [tile, cycles]), [[[1327, 9349, 420], undefined], [[1336, 9348, 420], 210]]);
  await readTo(f, /^So be it\. Kill them both\.$/);
  assert.equal(await ticksTo(f, () => h.stage(f) === 51), 4);
  tick(f, 3);
  free(f, "the fight");
  assert.equal(f.screen, "clear");
  assert.equal([...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === ENNIUS && npc.getOwner?.() === f.player).length, 1);
});

for (const [name, reach] of [
  ["in the dark", async () => {}],
  ["at the charge", (f) => readTo(f, /^Do not let/)],
  ["with Metzli there", (f) => readTo(f, /^It's time!/)],
  ["at the twins' talk", (f) => readTo(f, /^She's gone, Ennius!/)],
]) {
  test(`the crypt's cutscene, ${name}: a logout, a death and a lost talk all lead on`, async (t) => {
    const gone = await winWaves(t);
    await reach(gone);
    const stage = h.stage(gone);
    h.PM.emitPlayerLogout({ player: gone.player, username: gone.player.getUsername() });
    assert.equal(cast(gone).length, 0);
    const back = login(t, stage, at(gone.player));
    for (let i = 0; i < 12 && !h.shown(back)?.text; i++) tick(back);
    assert.match(h.shown(back).text, stage === 50 ? /^She's gone, Ennius!/ : /^Watch out!/);

    const dead = await winWaves(t);
    await reach(dead);
    dead.player.setHitpoints(0);
    dead.player.appendDeath();
    h.ticks(dead, 14);
    assert.ok(dead.player.getHitpoints() > 0);
    free(dead, "death");
    assert.equal(h.shown(dead), null);
    dead.player.moveTo(new h.core.Location(...OUTSIDE));
    h.tick(dead);
    await h.dispatch(dead, { type: "object_option", id: CRYPT_ENTRANCE, x: 1305, y: 3033, clickType: 1 });
    for (let i = 0; i < 25 && !h.shown(dead)?.text; i++) tick(dead);
    assert.ok(h.shown(dead)?.text, "the entrance takes it up again");

    if (name === "in the dark") return;
    const lost = await winWaves(t);
    await reach(lost);
    lost.player.getDialogueManager().reset();
    lost.player.getPacketSender().sendInterfaceRemoval();
    tick(lost, 4);
    free(lost, "lost talk");
    assert.equal(h.stage(lost), 51);
  });
}

async function enterArchive(t) {
  const f = login(t, 64, RUINS);
  f.shots.length = 0;
  await h.dispatch(f, { type: "object_option", id: RUINS_ENTRANCE, x: 1310, y: 9533, clickType: 1 });
  for (let i = 0; i < 10 && !own(f, 14319); i++) tick(f);
  assert.ok(own(f, 14319), "Metzli is in the archive");
  f.start = f.tick;
  return f;
}
const source = (f, mobile = f.player) => at(f.player.getArea().toSource ? { getLocation: () => f.player.getArea().toSource(mobile.getLocation()) } : mobile);

test("the entrance to the ruins leads into the archive, with its three shots, and the ruins are then the player's", async (t) => {
  const f = await enterArchive(t);
  assert.deepEqual(source(f), [1310, 9566, 0]);
  assert.equal(f.screen, "black");
  assert.equal(await ticksTo(f, says(f, /^There's\.\.\. nothing here\.$/)), 8);
  assert.deepEqual(source(f), [1310, 9571, 0]);
  assert.deepEqual(source(f, own(f, 14278)), [1312, 9571, 0]);
  assert.deepEqual(f.shots.map(({ tile, tick }) => [tile, tick - f.start]), [[[1311, 9563, 540], 1]]);
  await readTo(f, /^And yet it's empty/);
  assert.equal(await ticksTo(f, says(f, /^Metzli, you traitor!$/)), 3);
  assert.deepEqual(f.shots.at(-1).tile, [1318, 9570, 450]);
  await readTo(f, /^Over\? No\.\.\.$/);
  assert.equal(await ticksTo(f, says(f, /^Now it's over\.$/)), 8);
  assert.ok(own(f, 14321), "she lies dead");
  await readTo(f, /^Furia, come with us/);
  const shots = f.shots.length;
  assert.equal(await ticksTo(f, () => f.shots.length > shots), 8);
  assert.deepEqual(f.shots.at(-1).tile, [1318, 9524, 455], "the third shot");
  assert.equal(await ticksTo(f, says(f, /^Are you coming, /)), 10);
  assert.deepEqual(source(f), [1311, 9526, 1]);
  assert.deepEqual(source(f, own(f, 14278)), [1311, 9523, 1]);
  await readTo(f, /^Fair enough\. Don't take too long\.$/);
  assert.equal(h.stage(f), 64);
  assert.equal(await ticksTo(f, () => h.stage(f) === 65), 2);
  tick(f, 2);
  assert.deepEqual(at(f.player), [1311, 9526, 1]);
  assert.equal(f.player.getPrivateArea(), null);
  tick(f, 4);
  free(f, "the ruins");
  assert.equal(f.screen, "clear");
  assert.match(h.shown(f).text, /^I wonder what these statues mean\.\.\.$/);
});

for (const [name, reach] of [
  ["walking in", async (f) => tick(f, 4)],
  ["in the talk", (f) => readTo(f, /^Metzli, you traitor!/)],
  ["in the ruins", (f) => readTo(f, /^Are you coming, /)],
]) {
  test(`the archive, ${name}: a teleport, a death, a logout and a lost talk leave the player free to start it again`, async (t) => {
    const moved = await enterArchive(t);
    await reach(moved);
    moved.player.moveTo(new h.core.Location(3222, 3218, 0));
    h.ticks(moved, 4);
    free(moved, "teleport");
    assert.deepEqual(at(moved.player), [3222, 3218, 0]);

    const dead = await enterArchive(t);
    await reach(dead);
    dead.player.setHitpoints(0);
    dead.player.appendDeath();
    h.ticks(dead, 14);
    free(dead, "death");

    const gone = await enterArchive(t);
    await reach(gone);
    h.PM.emitPlayerLogout({ player: gone.player, username: gone.player.getUsername() });
    assert.deepEqual(at(gone.player), RUINS);

    if (name !== "walking in") {
      const lost = await enterArchive(t);
      await reach(lost);
      lost.player.getDialogueManager().reset();
      lost.player.getPacketSender().sendInterfaceRemoval();
      tick(lost, 3);
      free(lost, "lost talk");
      assert.deepEqual(at(lost.player), RUINS);
    }
    for (const f of [moved, dead, gone]) {
      assert.equal(h.stage(f), 64);
      assert.equal(cast(f).length, 0);
    }
  });
}