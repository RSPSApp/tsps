// Run after `yarn build`: node --test tests/elemental-workshop-ii-exits.test.cjs
// Elemental Workshop II's machines and extractor when their player dies, teleports, is moved or logs out at any tick of them. Ours:
// no public recording has one cut short.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const e = require("./elemental-workshop-ii-harness.cjs");

const { MACHINES, READY, EXITS, HAT, BESIDE_HAT, magic } = e;
const VARPS = [896, 897].map((varp) => `quest.elemental_workshop_ii.varp${varp}`);
const saved = (f) => VARPS.map((key) => f.p.getAttribute(key));
let core;
before(async () => { await e.start(); core = e.core; });
after(e.stop);

/** Every machine once for each tick it holds its player: the one whose `n` has come leaves. */
for (const [exit, leave] of Object.entries(EXITS)) {
  test(`${exit} at any tick of any machine lets the player go, keeps what it had reached and runs no later step`, async (t) => {
    const cases = MACHINES.flatMap((machine) => Array.from({ length: e.heldFor(machine) }, (_, n) => ({ machine, n, id: `${machine[0]} +${n}` })));
    const all = await e.crowd(t, cases.map(({ machine: [, , at, bits] }) => ({ at, bits })));
    for (const [i, f] of all.entries()) await e.click(f, ...cases[i].machine[1]);
    e.tickAll(all);
    all.forEach((f, i) => assert.ok(e.on(f, f.clock).includes(e.started(cases[i].machine[4])), cases[i].id));
    const left = new Map();
    for (let n = 0; n <= 5; n++) {
      for (const [i, f] of all.entries()) {
        if (cases[i].n !== n) continue;
        assert.equal(e.held(f), true, cases[i].id);
        left.set(f, { varps: saved(f), clock: f.clock });
        await leave(f);
      }
      e.tickAll(all.filter((f) => f.p.isRegistered()));
    }
    const here = all.filter((f) => f.p.isRegistered());
    assert.equal(here.length, exit === "logout" ? 0 : all.length);
    e.tickAll(here, 8);
    for (const [i, f] of all.entries()) {
      const { id } = cases[i], { varps, clock } = left.get(f);
      assert.deepEqual(saved(f), varps, id);
      if (exit === "logout") continue;
      assert.deepEqual(f.log.filter(([tick, line]) => tick > clock && line.startsWith("box ")), [], id);
      assert.equal(e.bit(f, "busy"), 0, id);
      assert.equal(e.held(f), false, id);
    }
  });

  test(`${exit} at any tick of the extractor's scene ends it: no later step, the hat back, the player free`, async (t) => {
    const all = await e.crowd(t, Array.from({ length: 11 }, () => ({ stage: 9, bits: { ...READY, mind_jig: 1 }, at: BESIDE_HAT })));
    for (const f of all) await e.click(f, ...HAT);
    e.tickAll(all);
    const state = (f) => [e.stage(f), e.bit(f, "mind_jig")];
    const left = new Map();
    for (const [n, f] of all.entries()) {
      assert.equal(e.held(f), true, `+${n}`);
      const lines = f.log.length;
      left.set(f, { state: state(f), magic: magic(f), after: () => f.log.slice(lines).map(([, line]) => line) });
      await leave(f);
      left.get(f).move = exit === "a forced move" ? f.p.getForceMovement() : null;
      e.tickAll(all.filter((other) => other.p.isRegistered()));
    }
    e.tickAll(all.filter((f) => f.p.isRegistered()), 14);
    for (const [n, f] of all.entries()) {
      const id = `+${n}`;
      assert.deepEqual(state(f), left.get(f).state, id);
      if (exit === "logout") continue;
      assert.ok(magic(f) >= left.get(f).magic, id);
      assert.equal(e.bit(f, "busy"), 0, id);
      // The scene's own slide is over; the move that ended it is not, and goes on.
      assert.equal(f.p.getForceMovement() ?? null, left.get(f).move, id);
      // The chair's pose goes with the player; a death and a teleport have an animation of their own.
      if (n > 0 && ["a forced move", "being moved"].includes(exit)) assert.ok(left.get(f).after().includes("anim -1"), `${id}: out of the chair's pose`);
      assert.equal(e.held(f), false, id);
      assert.ok(!f.log.some(([, line]) => line === "chat You feel magically weakened."), id);
      const area = f.p.getPrivateArea();
      if (area) assert.equal(core.MapObjects.getObjectsAt(e.tile(f, 1962, 5150, 0), area).filter((loc) => loc.getId() === HAT[0]).length, 1, id);
    }
  });
}

/** Back down the hatch, onto a machine's tile, and one more go at it. */
async function again(f, [, loc, at]) {
  f.p.moveTo(new core.Location(2719, 9892, 0));
  f.p.setNeedsPlacement(false);
  e.tick(f, 3);
  await e.click(f, 3413, 2719, 9890);
  e.tick(f, 4);
  e.stand(f, ...at);
  return async () => { await f.connection.dispatch([{ type: "interface_close" }]); await e.click(f, ...loc); e.tick(f, 8); };
}

test("a machine cut short can be worked again to its end: the bar in the lava, on the rack and under the water", async (t) => {
  const find = (words) => MACHINES.find(([name]) => name.startsWith(words));
  // Each: the machine cut at +1, then how often it is worked again (there and back), and the bar as it should end up.
  for (const [words, times, done] of [
    ["the crane down into the lava", 2, { fire_pos: 3, fire_state: 3 }],
    ["the rack in with the hot bar", 2, { water_door: 4, jig_state: 6 }],
    ["the water in, over the hot bar", 2, { water_door: 6, valve_1: 1 }],
    ["the crane up with the cold bar", 0, { fire_pos: 0, fire_state: 2, jig_state: 0 }],
  ]) {
    const machine = find(words), [, loc, at, bits] = machine;
    const f = await e.below(t, { bits });
    e.stand(f, ...at);
    await e.click(f, ...loc);
    e.tick(f, 2);
    await EXITS.teleport(f);
    e.tick(f, 6);
    const work = await again(f, machine);
    for (let i = 0; i < times; i++) await work();
    // The rack goes out again between two turns in.
    if (words.startsWith("the rack") && e.bit(f, "water_door") !== 4) { await work(); }
    for (const [name, value] of Object.entries(done)) assert.equal(e.bit(f, name), value, `${words}: ${name}`);
  }
});

test("a window, box, menu or prompt opened while a machine runs stays: the machine finishes and says nothing", async (t) => {
  const { PRESS, INLET, DRAIN, FAN } = e.LOCS;
  const COVERS = { ...Object.fromEntries(Object.entries(e.FOREIGN).map(([group, send]) => [group, [send, (f) => e.mounted(f) === Number(group)]])), ...e.WINDOWS };
  COVERS["an owned box"] = [(f) => {
    f.owner = {};
    f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Theirs.")).add(new core.StatementDialogue(1, "Theirs too.")), f.owner);
  }, (f) => f.p.getPacketSender().getChatboxOwner() === f.owner && f.p.getDialogueManager().getOwner() === f.owner];
  for (const [loc, done] of [[PRESS, { jig_state: 3 }], [INLET, { water_door: 6 }], [DRAIN, { valve_2: 1 }], [FAN, { air_state: 1, jig_state: 5 }]]) {
    const [name, , at, bits, table] = MACHINES.find(([, from]) => from === loc);
    for (const [cover, [show, isUp]] of Object.entries(COVERS)) {
      const f = await e.below(t, { bits }), id = `${name}: ${cover}`;
      e.stand(f, ...at);
      f.log.length = 0;
      await e.click(f, ...loc);
      e.until(f, e.started(table), 4);
      show(f);
      e.tick(f, 6);
      assert.ok(isUp(f), `${id} stays`);
      assert.equal(e.held(f), false, id);
      for (const [bit, value] of Object.entries(done)) assert.equal(e.bit(f, bit), value, `${id}: ${bit}`);
      assert.ok(!f.log.some(([, line]) => /^box (You (pull|open)|The fan)/.test(line)), id);
    }
  }
});
