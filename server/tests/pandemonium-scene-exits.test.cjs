// Run after `yarn build`: node --test tests/pandemonium-scene-exits.test.cjs
//
// Every held scene, timed step and delayed callback of Pandemonium, a tick at a time: a player taken away by a real death, a
// spell, a teleport tab, a move by the server or a logout is let go and gets nothing more of it, and one who only clicks gets to
// its end. Ours: no public recording leaves any of them. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/pandemonium-exits.cjs");
const { h, LUMBRIDGE, MINIMAP, at, near, varbit, ship, tick, send, each, actor, state, kept, AWAY, CLICKS, logout, login, free, dark, until, onward, operate, packetFor, SCENES, CAMERAS } = X;

before(async () => { await X.setup(); });
after(h.teardown);

const end = (f) => ({ ...state(f), at: at(f).map((v) => Math.round(v / 8)) });
const quiet = async (f) => {
  for (let still = 0, i = 0; still < 30 && i < 400; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") break;
    still = line?.text ? 0 : still + 1;
    await onward(f);
  }
};

for (const [scene, [who, start, ticks]] of Object.entries(SCENES)) {
  test(`${scene}: taken away at any tick, let go and left there`, async () => {
    for (const [name, leave] of Object.entries({ ...AWAY, "a logout": logout })) {
      for (let wait = 0; wait < ticks; wait++) {
        await each(async (t) => {
          const f = actor(t, who), what = `${name} at ${wait}`;
          let exited = 0;
          await start(f);
          for (let i = 0; i < wait; i++) await onward(f);
          if (h.shown(f)?.who === "menu") return;
          h.PM.createApi("PandemoniumExit").onCustomEvent("sailing:shipyard-exited", ({ player }) => { if (player === f.player) exited++; });
          const was = state(f), said = f.said.length, opened = f.opened.length, line = h.shown(f)?.text, stale = packetFor(f);
          await leave(f);
          if (line) await send(f, stale);
          tick(f, 15);
          assert.deepEqual(kept(name, state(f)), kept(name, was), what);
          assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== line), [], what);
          assert.deepEqual(f.opened.slice(opened), [], `${what}: an interface`);
          assert.equal(exited, 0, `${what}: the shipyard's exit`);
          if (name === "a logout") {
            login(f);
            tick(f, 5);
            assert.equal(h.stage(f), was.stage, `${what}: back`);
            assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held after the login`);
            assert.equal(varbit(f, MINIMAP), 0, `${what}: the minimap after the login`);
            return;
          }
          assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
          free(f, what);
        });
      }
    }
  });
  test(`${scene}: a click at any tick breaks nothing`, async () => {
    const whole = await each(async (t) => { const f = actor(t, who); await start(f); await quiet(f);
      if (scene === "Steve's shop") assert.deepEqual(f.opened, ["shop"]);
      return end(f);
    });
    for (const [index, [name, press]] of Object.entries(CLICKS).entries()) {
      // In the long salvage each tick has two of the six clicks.
      for (let wait = ticks > 20 ? index % 3 : 0; wait < ticks; wait += ticks > 20 ? 3 : 1) {
        await each(async (t) => {
          const f = actor(t, who), what = `${name} at ${wait}`;
          await start(f);
          for (let i = 0; i < wait; i++) await onward(f);
          const was = state(f);
          await press(f);
          await quiet(f);
          const now = end(f);
          assert.ok(now.stage === whole.stage || now.stage >= was.stage && now.stage < whole.stage, `${what}: stage ${now.stage}`);
          assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
          assert.equal(f.player.isUntargetable(), false, what);
          assert.deepEqual([dark(f) || f.dark(), f.view], [false, { hidden: false, moved: false }], what);
        });
      }
    }
  });
}

for (const [scene, ticks] of [["the helm", 5], ["the stop at the wreck", 5], ["the salvage and the way into the pub", 45]]) {
  test(`${scene}: whoever was moved away stays there after a login, and whoever was not is aboard again`, async () => {
    const [who, start] = SCENES[scene];
    for (const later of [undefined, 0, 1, 10]) for (let wait = 0; wait < ticks; wait += 4) {
      await each(async (t) => {
        const f = actor(t, who), what = `logged out ${later === undefined ? "there" : `${later} after the move`}, at ${wait}`;
        await start(f);
        for (let i = 0; i < wait; i++) await onward(f);
        const { stage } = state(f);
        if (later !== undefined) {
          await AWAY["a move by the server"](f);
          tick(f, later);
        }
        logout(f);
        login(f);
        tick(f, 5);
        assert.equal(h.stage(f), stage, what);
        assert.equal(Boolean(ship(f)), later === undefined && stage <= 14, `${what}: the ship`);
        if (later !== undefined) assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
      });
    }
  });
}

test("the side panel's Stop beside the wreck does nothing for whoever was just moved off the ship", async () => {
  for (const moved of [false, true]) {
    await each(async (t) => {
      const f = actor(t, { stage: 10 });
      await operate(f, "helm", "Navigate");
      tick(f, 5);
      await operate(f, "sails", "Set");
      tick(f, 5);
      const { boat } = ship(f);
      boat.fineX = 3032 * 128; boat.fineY = 3039 * 128 + 96;
      f.player.getPacketSender().sendInterfaceRemoval();
      const said = f.said.length;
      if (moved) await AWAY["a move by the server"](f);
      await send(f, { type: "widget_action", widgetId: (937 << 16) | 25, groupId: 937, childId: 25, buttonNum: 1, slot: 0, itemId: -1 });
      tick(f, moved ? 10 : 1);
      assert.equal(h.stage(f), moved ? 10 : 12);
      if (!moved) return;
      assert.deepEqual(f.said.slice(said), []);
      free(f, "stopped from Lumbridge");
    });
  }
});

for (const [name, who, start, text] of CAMERAS) {
  test(`${name}'s camera (${text}) is let go by every way out of its box`, async () => {
    for (const [exit, leave] of Object.entries({ ...AWAY, ...CLICKS, "a logout": logout })) for (const wait of [0, 1, 3]) {
      await each(async (t) => {
        const f = actor(t, who), what = `${exit} after ${wait}`;
        const shots = [];
        h.PM.createApi("PandemoniumBox").onCustomEvent("npc-dialogue:action", ({ player, stepId }) => { if (player === f.player) shots.push(stepId); });
        await start(f);
        await until(f, () => shots.at(-1) === text && f.view.moved);
        assert.deepEqual(f.view, { hidden: true, moved: true });
        tick(f, wait);
        await leave(f);
        tick(f, AWAY[exit] ? 15 : 3);
        if (AWAY[exit]) { free(f, what); return; }
        if (exit === "a logout") return;
        // Some clicks leave the box as it is, with its camera; the others close both.
        const open = Boolean(h.shown(f)?.text);
        assert.deepEqual(f.view, { hidden: open, moved: open }, what);
        assert.equal(varbit(f, 4606) !== 0, open, what);
      });
    }
  });
}
