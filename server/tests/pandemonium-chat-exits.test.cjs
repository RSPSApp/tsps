// Run after `yarn build`: node --test tests/pandemonium-chat-exits.test.cjs
//
// Another chat in the way of Pandemonium's scenes, camera boxes and arrivals, a tick at a time: a dialogue, a lone message box, a
// lone item box or a menu that something else opens stays up, and what the quest had going or was about to start ends there.
// Ours: no public recording has one. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/pandemonium-exits.cjs");
const { h, LUMBRIDGE, PUB, DOCK, FOV, OLD_GROG, STEVE, WILL_ABOARD, SHIPYARD_JIM, at, near, varbit, own, ship, tick, send, each, actor, state, AWAY, KINDS, replaceTalk, movedFrom, stillUp, answer, free,
  inYard, dark, onward, upTo, operate, deploy, SCENES, CAMERAS } = X;

before(X.setup);
after(h.teardown);

for (const [scene, [who, start, ticks]] of Object.entries(SCENES)) {
  // These begin with a click, which closes any chat already up.
  const first = ["the helm", "the salvage and the way into the pub"].includes(scene) ? 1 : 0;
  for (const kind of KINDS) test(`${scene}: ${kind} opened at any tick ends what waits on its own, and stays up`, async () => {
    for (const moved of [false, true]) for (let wait = first; wait < ticks; wait++) {
      await each(async (t) => {
        const f = actor(t, who), what = `${moved ? "and moved, " : ""}at ${wait}`;
        await start(f);
        for (let i = 0; i < wait; i++) await onward(f);
        const was = state(f), said = f.said.length, opened = f.opened.length, spot = at(f), afloat = Boolean(ship(f));
        const other = replaceTalk(f, kind);
        if (moved) await AWAY["a move by the server"](f);
        tick(f);
        if (scene === "the salvage and the way into the pub") {
          // Out of the set they are put back aboard behind a short dark of the ship's own.
          assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), dark(f), afloat && f.dark()], [false, false, false], `${what}: let go on that tick`);
        }
        tick(f, 24);
        // The trip out closes the menu, so Jim's own words on the dock have nothing in their way.
        if (!moved && movedFrom(f, other) && ["out of the shipyard by Jim", "out of the shipyard by the portal"].includes(scene)) {
          assert.deepEqual([f.boxes.at(-1), h.shown(f)?.who], [231, "Junior Jim"], what);
          assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), f.player.isUntargetable()], [false, false], `${what}: held`);
          assert.deepEqual([varbit(f, FOV), dark(f), f.dark(), f.view], [0, false, false, { hidden: false, moved: false }], what);
          assert.deepEqual(f.opened.slice(opened), [], `${what}: an interface`);
          return assert.deepEqual(state(f), was, what);
        }
        stillUp(f, other, what);
        if (moved) {
          free(f, what, other);
          assert.ok(near(f, LUMBRIDGE), what);
        } else if (!["the salvage and the way into the pub", "out of the shipyard by Jim", "out of the shipyard by the portal", "out of the shipyard without the quest"].includes(scene)) {
          // Whatever was to follow the dark doesn't: they are where the box found them.
          assert.deepEqual([near(f, spot, 3), Boolean(ship(f))], [true, afloat], `${what}: carried on behind it`);
        }
        // The ship itself arrives where it stops, whatever is open.
        const arrives = scene === "the stop at the wreck" && !moved && was.stage === 10;
        assert.deepEqual(state(f), arrives ? { ...was, stage: 12 } : was, what);
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
        assert.equal(f.player.isUntargetable(), false, `${what}: untargetable`);
        assert.deepEqual([varbit(f, FOV), dark(f), f.dark(), f.view], [0, false, false, { hidden: false, moved: false }], what);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== h.shown(f)?.text), [], what);
        assert.deepEqual(f.opened.slice(opened), [], `${what}: an interface`);
        const now = state(f);
        await answer(f, other);
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, `${what}: its answer closes it`);
        tick(f, 10);
        if (arrives) return assert.equal(f.boxes.at(-1), 231, `${what}: Will explains once it is gone`);
        assert.deepEqual(state(f), now, `${what}: after its answer`);
        assert.deepEqual(f.boxes.slice(other.boxes), [], `${what}: a box after its answer`);
      });
    }
  });
}

// These hold the player on every tick, and end before the next tick's packets: an answer sent at once is the other chat's own.
for (const scene of ["the salvage and the way into the pub", "Old Grog's dark", "Old Grog's dark, by Steve"]) for (const kind of KINDS) {
  test(`${scene}: ${kind} answered at once closes, at every tick`, async () => {
    const [who, start, ticks] = SCENES[scene], stuck = [], went = [];
    for (let wait = scene.startsWith("the salvage") ? 1 : 0; wait < ticks; wait++) await each(async (t) => {
      const f = actor(t, who);
      await start(f);
      for (let i = 0; i < wait; i++) await onward(f);
      const was = state(f), other = replaceTalk(f, kind);
      await answer(f, other);
      if (f.player.getPacketSender().getChatboxGroupId() !== -1) return stuck.push(wait);
      tick(f, 25);
      if (f.boxes.length > other.boxes || f.player.getMovementQueue().isMovementBlocked() || dark(f) || f.dark()) went.push(wait);
      return assert.deepEqual(state(f), was, `at ${wait}`);
    });
    assert.deepEqual({ stuck, went }, { stuck: [], went: [] });
  });
}

for (const [name, who, start, text] of CAMERAS) {
  for (const kind of KINDS) test(`${name}'s camera (${text}) goes with its own box when ${kind} comes`, async () => {
    for (const wait of [0, 1, 2, 3]) for (const then of ["", "moved", "answered at once"]) {
      await each(async (t) => {
        const f = actor(t, who), what = `${then} after ${wait}`;
        let shown;
        h.PM.createApi("PandemoniumBox").onCustomEvent("npc-dialogue:action", ({ player, stepId }) => { if (player === f.player) shown = stepId; });
        await start(f);
        await upTo(f, () => shown === text && f.view.moved);
        tick(f, wait);
        const was = state(f), other = replaceTalk(f, kind);
        if (then === "moved") await AWAY["a move by the server"](f);
        if (then === "answered at once") await answer(f, other);
        tick(f, 1);
        assert.deepEqual([varbit(f, FOV), f.view], [0, { hidden: false, moved: false }], what);
        tick(f, 25);
        assert.deepEqual(state(f), was, what);
        assert.deepEqual(f.boxes.slice(other.boxes), [], `${what}: a box over it`);
        if (then === "answered at once") return free(f, what);
        free(f, what, other);
        await answer(f, other);
        tick(f, 5);
        assert.deepEqual(f.boxes.slice(other.boxes), [], `${what}: a box after its answer`);
        free(f, `${what}, answered`);
      });
    }
  });
}

const RIBS = 14970;
/** Arrivals -> [the player, the way there, the click, whether it has begun]. */
const onDeck = (x, y) => (f) => { const { boat } = ship(f); f.player.moveTo(new h.core.Location(boat.deckBaseX + x, boat.deckBaseY + y, 0)); tick(f, 2); };
const inPub = (f) => { f.player.moveTo(new h.core.Location(3050, 2973, 0)); tick(f, 2); };
const crateFrom = (id, tile) => async (f) => { await send(f, { type: "object_option", id: h.core.ObjectIdentifiers[id], x: tile[0], y: tile[1], clickType: 1 }); };
const talkClick = (id) => async (f) => { await send(f, { type: "npc_option", index: own(f, id).getIndex(), clickType: 1 }); };
const YARD = { stage: 28, at: DOCK }, byCrates = inYard(28, (f) => { f.player.moveTo(new h.core.Location(2083, 2726, 0)); tick(f, 2); });
const box = (f, since) => f.boxes.length > since;
const ARRIVALS = {
  "the salvaging hook": [{ stage: 14 }, onDeck(4, 6), deploy, box],
  "the salvaging hook, not told yet": [{ stage: 12 }, onDeck(4, 6), deploy, box],
  "the salvaging hook, too early": [{ stage: 8 }, onDeck(4, 6), deploy, box],
  "the helm": [{ stage: 8 }, onDeck(3, 2), (f) => operate(f, "helm", "Navigate"), (f) => h.stage(f) === 10],
  "the helm before the briefing": [{ stage: 6 }, onDeck(3, 2), (f) => operate(f, "helm", "Navigate"), box],
  "the helm at the wreck": [{ stage: 12 }, onDeck(3, 2), (f) => operate(f, "helm", "Navigate"), box],
  "the helm at the wreck, told": [{ stage: 14 }, onDeck(3, 2), (f) => operate(f, "helm", "Navigate"), box],
  "Will aboard": [{ stage: 8 }, onDeck(4, 6), talkClick(WILL_ABOARD), box],
  "Jim at the shipyard": [YARD, byCrates, talkClick(SHIPYARD_JIM), box],
  "Old Grog": [{ stage: 46, at: PUB }, inPub, talkClick(OLD_GROG), box],
  "Steve": [{ stage: 46, at: PUB }, inPub, talkClick(STEVE), box],
  "Ribs, after the quest": [{ stage: 50, at: PUB }, (f) => { f.player.moveTo(new h.core.Location(3046, 2973, 0)); tick(f, 2); }, talkClick(RIBS), box],
  "Steve, after both his quests": [{ stage: 50, at: PUB, done: ["prying_times"] }, inPub, talkClick(STEVE), box],
  "the crate of saws": [YARD, byCrates, crateFrom("CRATE_OF_SAWS", [2082, 2720]), box],
  "the crate of hammers": [YARD, byCrates, crateFrom("CRATE_OF_HAMMERS", [2082, 2721]), box],
};
for (const [target, [who, place, click, begun]] of Object.entries(ARRIVALS)) {
  test(`${target}: a chat opened on the way there stays up, and nothing starts over or behind it`, async () => {
    const begin = async (f) => {
      await place(f);
      f.player.getPacketSender().sendInterfaceRemoval();
      tick(f, 2);
      f.player.getPacketSender().sendInterfaceRemoval();
      const since = f.boxes.length;
      await click(f);
      return since;
    };
    const way = await each(async (t) => {
      const f = actor(t, who), since = await begin(f);
      for (let i = 0; i < 20; i++) { if (begun(f, since)) return i; tick(f); }
      return assert.fail("never begun");
    });
    assert.ok(way > 1, `${way} ticks`);
    for (const kind of KINDS) for (let wait = 0; wait < way; wait++) {
      await each(async (t) => {
        const f = actor(t, who), what = `${kind} at ${wait} of ${way}`;
        await begin(f);
        tick(f, wait);
        const was = state(f), other = replaceTalk(f, kind), since = f.boxes.length;
        tick(f, 25);
        // The click itself, still to be handled, closes a chat that is already up; then it does what it always does.
        if (wait === 0) return assert.ok(begun(f, since), what);
        stillUp(f, other, what);
        assert.deepEqual(state(f), was, what);
        assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), dark(f), f.dark()], [false, false, false], what);
        await answer(f, other);
        // The same click again, with nothing in the way.
        const again = f.boxes.length;
        await click(f);
        for (let i = 0; i < 20 && !begun(f, again); i++) tick(f);
        assert.ok(begun(f, again), `${what}: the click again`);
      });
    }
  });
}

test("the shipyard's schematics and a facility just built say nothing over an open chat", async () => {
  for (const kind of [null, ...KINDS]) for (const what of ["schematics", "schematics, built", "built"]) {
    await each(async (t) => {
      const f = actor(t, YARD), { PM, core } = h;
      await inYard(what === "schematics, built" ? 30 : 28)(f);
      const other = kind && replaceTalk(f, kind), boxes = f.boxes.length, heard = f.messages.length;
      if (what === "built") {
        const boat = f.player.getSailing().boats[0];
        PM.emitCustomEvent("sailing:facility-built", { player: f.player, boat, hotspot: 0, facility: 8462 });
        assert.equal(h.stage(f), 30);
      } else {
        const id = core.ObjectIdentifiers.BOAT_SCHEMATICS;
        const object = { getId: () => id, getLocation: () => f.player.getLocation().clone(), getDefinition: () => core.ObjectDefinition.forId(id) };
        PM.emitObjectInteraction({ player: f.player, objectId: id, object, location: object.getLocation(), clickType: 1, handled: false });
      }
      tick(f, 5);
      // The schematics answer with a line in the chat, the hold with Jim.
      const answered = () => f.messages.slice(heard).some((message) => /schematics board|modify anything right now/.test(JSON.stringify(message)));
      if (!other) return assert.ok(what === "built" ? f.boxes.length > boxes : answered(), what);
      stillUp(f, other, `${what}, ${kind}`);
      assert.equal(answered(), false, `${what}, ${kind}`);
    });
  }
});
