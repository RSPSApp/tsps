// Run after `yarn build`: node --test tests/tower-of-life-interruptions.test.cjs
//
// Every scene of Tower of Life, cut short on each of its ticks: a real death, a spell's and a tablet's teleport, a plain move, a logout; and a
// step, Escape, the run orb, an emote and a side tab while it plays. Ours: no public recording shows any of them. Real packets, every plugin and
// the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, actor, tileOf, WAYS_OUT, CLICKS, done, assertFree, YARD, SETTLE, SCENES, effigy, climb, readTo, past } = require("./helpers/tower-of-life-interruptions.cjs");

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const SCENE_EXIT = "tower-of-life:scene-exit";
const COPIES = 6400; // the first x of the private copies, past the real map

before(setup);
after(h.teardown);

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

// The recordings' own steps for the player: f82409b7 ticks 2159-2360, 0aa6caa3 ticks 7261-7443 (the way up and out) and,
// standing still, f82409b7 ticks 2080-2107 and 2670-2712, 0aa6caa3 ticks 7185-7219 and 7717-7770.
test("the player is moved up into the creation and out of it, and nowhere else in any scene", async (t) => {
  const PATHS = {
    "the hand-off": [YARD],
    "the flight": [[2646, 3221, 2], [2648, 3221, 3], [2648, 3221, 2]],
    "the scare's end": [YARD],
  };
  for (const [name, path] of Object.entries(PATHS)) {
    const scene = SCENES[name], f = actor(t, scene.stage, scene.options), seen = [];
    const { AreaManager } = require("../dist/game/model/areas/AreaManager");
    const process = AreaManager.process;
    t.mock.method(AreaManager, "process", (mobile) => {
      if (mobile === f.player) {
        const area = f.player.getPrivateArea(), at = f.player.getLocation();
        const tile = area?.toSource && at.getX() >= COPIES ? area.toSource(at) : at;
        const here = [tile.getX(), tile.getY(), tile.getZ()];
        if (String(seen.at(-1)) !== String(here)) seen.push(here);
      }
      return process.call(AreaManager, mobile);
    });
    await scene.start(f);
    h.ticks(f, SETTLE);
    AreaManager.process.mock.restore();
    assert.equal(h.stage(f), scene.next, name);
    assert.deepEqual(seen, path, name);
    done(f);
  }
});

test("a login takes only a player saved inside the creation's copy to its way out", async (t) => {
  const f = actor(t, 10, SCENES["the climb to the creation"].options);
  await climb(f);
  h.ticks(f, 10);
  const inCopy = tileOf(f);
  assert.ok(inCopy[0] >= COPIES);
  const saved = PlayerSave.fromPlayer(f.player);
  WAYS_OUT.logout(f);
  const WAY_OUT = [2648, 3221, 2];
  // Where the save has them: in the copy, or put elsewhere since, right by the scene's own tiles too.
  for (const [at, ends] of [[inCopy, WAY_OUT], ...[[2648, 3221, 3], [2646, 3221, 2], [2649, 3222, 2], YARD, [3222, 3218, 0]].map((tile) => [tile, tile])]) {
    const back = actor(t, 10, { at });
    saved.position = new h.core.Location(...at);
    saved.applyToPlayer(back.player);
    back.player.setLocation(new h.core.Location(...at));
    h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
    h.ticks(back, 3);
    assert.deepEqual(tileOf(back), ends, String(at));
    assert.equal(back.player.getAttribute(SCENE_EXIT) ?? null, null, String(at));
    done(back);
  }
});
