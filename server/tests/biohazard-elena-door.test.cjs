// Run after `yarn build`: node --test tests/biohazard-elena-door.test.cjs
//
// Elena's front door, as the public rsprox.com recording 3dbbd0ed20244e8bbb768da411822849 shows it (ticks 1744-1746
// going in, 1795-1797 coming out): it lets the player through and shuts two ticks later. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CLOSED = 2054, OPEN = 2055, SOUND = 62;
before(async () => {
  h.key = "biohazard";
  await h.setup([[2592, 3339]], { definitions: true });
});
after(() => h.teardown());

const door = (id, y) => h.core.MapObjects.get(id, new h.core.Location(2592, y, 0));
test("Elena's front door opens for the player and shuts behind them, both ways", async (t) => {
  for (const [name, from, to] of [["in", 3339, 3338], ["out", 3338, 3339]]) {
    const f = h.actor(t, { at: [2592, from, 0], stage: 14, done: ["plague_city"] });
    await h.dispatch(f, { type: "object_option", id: CLOSED, x: 2592, y: 3339, clickType: 1 });
    for (let i = 0; i < 4 && !door(OPEN, 3338); i++) h.tick(f);
    assert.equal(door(OPEN, 3338)?.getFace(), 0, `${name}: open`);
    assert.equal(door(CLOSED, 3339), null, `${name}: no shut door with it`);
    assert.equal(f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === SOUND).length, 1, name);
    h.tick(f);
    assert.equal(f.player.getLocation().getY(), to, name);
    h.ticks(f, 2);
    assert.ok(door(CLOSED, 3339) && !door(OPEN, 3338), `${name}: shut`);
  }
});
