// Run after `yarn build`: node --test tests/tower-of-life-interruptions.test.cjs
//
// Every scene of Tower of Life, cut short on each of its ticks: a real death, a spell's and a tablet's teleport, a plain move, a logout; and a
// step, Escape, the run orb, an emote and a side tab while it plays. Ours: no public recording shows any of them. Real packets, every plugin and
// the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, tileOf, WAYS_OUT, CLICKS, done, assertFree, YARD, SETTLE } = require("./helpers/tower-of-life-interruptions.cjs");

const EFFIGY = 6154;
const SECOND_FLOOR = [2646, 3221, 2];
const TOP_LADDER = 17974, TOP_LADDER_TILE = [2647, 3221];
const MACHINES_WORKING = { "quest.tower_of_life.pressure": 2, "quest.tower_of_life.pipe": 2, "quest.tower_of_life.cage": 2 };

before(setup);
after(h.teardown);

function seeActors(f) {
  const local = f.player.getLocalNpcs();
  for (const npc of h.core.World.getNpcs()) if (npc?.__questSceneOwner === f.player && !local.includes(npc)) local.push(npc);
}
/** Continues, answering menus with `picks`, until `text` is up. */
async function readTo(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 400; i++) {
    seeActors(f);
    const box = h.shown(f);
    if (box?.text.startsWith(text)) return;
    if (box?.who === "menu") await h.choose(f, queue.shift());
    else if (box) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never came; said ${JSON.stringify(f.said.slice(-4))}`);
}
/** Reads up to `text` and continues it; the tick it is continued on is the scene's tick 0. */
const past = async (f, text) => { await readTo(f, text); await h.continueLine(f); };
const effigy = (f) => h.talk(f, h.spawn(f, EFFIGY, [YARD[0] + 1, YARD[1], 0]));
const climb = (f) => h.dispatch(f, { type: "object_option", id: TOP_LADDER, x: TOP_LADDER_TILE[0], y: TOP_LADDER_TILE[1], clickType: 1 });

/**
 * `start` brings a player to tick 0 of the scene, `last` is the tick the stage moves on (never, without it), `ticks` the
 * last one tried. `talksOn`: a line follows the stage.
 */
const SCENES = {
  "the hand-off": { stage: 8, next: 10, last: 2, ticks: 3, talksOn: true, options: { attributes: MACHINES_WORKING },
    start: async (f) => { await effigy(f); await past(f, "Wait! What about-"); } },
  "the climb to the creation": { stage: 10, ticks: 28, options: { at: SECOND_FLOOR }, start: climb },
  "the summoning": { stage: 10, ticks: 12, options: { at: SECOND_FLOOR }, start: async (f) => { await climb(f); await past(f, "It begins!"); } },
  "the first cry": { stage: 10, ticks: 6, options: { at: SECOND_FLOOR }, start: async (f) => { await climb(f); await past(f, "Beautiful."); } },
  "the flight": { stage: 10, next: 11, last: 5, ticks: 6, talksOn: true, options: { at: SECOND_FLOOR }, start: async (f) => { await climb(f); await past(f, "Flee for your lives!"); } },
  "the scare's first line": { stage: 16, ticks: 1, start: async (f) => { await effigy(f); await readTo(f, "Effigy, I need a word"); } },
  "the scare's \"Boo.\"": { stage: 16, ticks: 1, start: async (f) => { await effigy(f); await readTo(f, "Boo."); } },
  "the scare's end": { stage: 16, next: 17, last: 3, ticks: 4, start: async (f) => { await effigy(f); await past(f, "Me look dungeon"); } },
};

for (const [name, scene] of Object.entries(SCENES)) {
  for (const [way, leave] of Object.entries(WAYS_OUT)) {
    test(`${name}: ${way} on each tick lets the player go, and the stage waits for the scene's end`, async (t) => {
      for (let tick = 0; tick <= scene.ticks; tick++) {
        const label = `${name}, ${way} at +${tick}`;
        const f = actor(t, scene.stage, scene.options);
        await scene.start(f);
        h.ticks(f, tick);
        leave(f);
        if (way === "logout") {
          assert.ok(tileOf(f)[0] < 6400, `${label}: saved out of the copy`);
          for (let i = 0; i < SETTLE; i++) h.core.TaskManager.process();
        } else h.ticks(f, SETTLE);
        const over = scene.last !== undefined && tick >= scene.last;
        assert.equal(h.stage(f), over ? scene.next : scene.stage, label);
        if (way !== "logout") await assertFree(f, label, { over });
        done(f);
      }
    });
  }
  test(`${name}: a step, Escape, the run orb, an emote and a side tab on each tick change nothing`, async (t) => {
    for (const [click, packet] of Object.entries(CLICKS)) {
      // A click on the tick before the end is acted on after it, when the scene has let go.
      for (let tick = 0; tick < (scene.last ?? scene.ticks) - 1 || tick === 0; tick++) {
        const label = `${name}, ${click} at +${tick}`;
        const f = actor(t, scene.stage, scene.options);
        await scene.start(f);
        h.ticks(f, tick);
        const at = tileOf(f), line = h.shown(f)?.text;
        await f.connection.dispatch([packet(f)]);
        assert.equal(h.shown(f)?.text, line, `${label}: the line stays`);
        assert.deepEqual(tileOf(f), at, label);
        if (scene.last === undefined) {
          done(f);
          continue;
        }
        h.ticks(f, scene.last - tick);
        assert.equal(h.stage(f), scene.next, label);
        if (scene.talksOn) assert.ok(h.shown(f), `${label}: the talk goes on`);
        done(f);
      }
    }
  });
}

test("a scene a player was taken out of plays again from its start", async (t) => {
  const f = actor(t, 16);
  await effigy(f);
  await readTo(f, "Boo.");
  WAYS_OUT.move(f);
  h.ticks(f, 2);
  f.player.moveTo(new h.core.Location(...YARD));
  h.ticks(f, 2);
  await effigy(f);
  await past(f, "Me look dungeon");
  h.ticks(f, 3);
  assert.equal(h.stage(f), 17);
});
