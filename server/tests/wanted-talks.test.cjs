// Run after `yarn build`: node --test tests/wanted-talks.test.cjs
// Wanted!'s talks left behind: a line, a box or a menu still open when something takes the player out of it, or when another chatbox or
// a window opens over it. Continued or chosen, it moves no stage, takes and gives nothing and says nothing more, and what was opened is
// left as it is. Ours: no public recording shows it.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, S, TALKS, TAKEN, OTHERS, AT, CANIFIS, LUMBRIDGE, COMMORB, TIFFY, partners, begin, stand, orb, packet, words, answer, walkThrough, nothingMore, progress } = require("./helpers/wanted-talks.cjs");

before(setup);
after(() => h.teardown());

for (const [name, talk] of Object.entries(TALKS)) test(`moved away, no line or option goes on: ${name}`, async () => {
  const count = await walkThrough(talk, async (f, option) => {
    const was = progress(f), said = f.said.length;
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    await answer(f, option);
    await nothingMore(f, was, said);
  });
  assert.ok(count > 0, "the talk opens");
});

for (const name of TAKEN) {
  test(`dead, no line or option goes on: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const { stage, wire, saved, xp } = progress(f), said = f.said.length;
      f.player.setHitpoints(0);
      f.player.appendDeath();
      await answer(f, option);
      h.ticks(f, 8);
      const now = progress(f);
      assert.deepEqual([now.stage, now.wire, now.saved, now.xp], [stage, wire, saved, xp]);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
    });
  });
  test(`carried off by a forced movement that has not landed, no line or option goes on: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const was = progress(f), said = f.said.length, { ForceMovement, Location } = h.core;
      f.player.setForceMovement(new ForceMovement(f.player.getLocation().clone(), new Location(0, 2), 0, 60, 0, 819));
      await answer(f, option);
      f.player.setForceMovement(null);
      await nothingMore(f, was, said);
    });
  });
}

// Ticks as the world has them, the player's step before what they walk to do.
const inWorld = async (play) => {
  const tick = h.tick;
  h.tick = h.worldTick;
  try { await play(); } finally { h.tick = tick; }
};
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const walk = (f, dx, dy = 0) => packet(f, { type: "move", worldX: tile(f)[0] + dx, worldY: tile(f)[1] + dy, modifierFlags: 0 });

test("a CommOrb option used on the walk: the player walks on to where they were going, and its box is still up", () => inWorld(async () => {
  for (const [option, talk] of [["Contact", TALKS["Savant, first"]], ["Scan", TALKS["Savant, a scan of the wrong place"]]]) {
    const f = stand(talk), from = tile(f);
    await walk(f, -4);
    h.tick(f);
    await orb(option)(f);
    for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
    const line = h.shown(f)?.text;
    assert.ok(line, option);
    h.ticks(f, 8);
    assert.ok(tile(f)[0] < from[0] - 1, `${option}: walked on, ${tile(f)}`);
    assert.equal(h.shown(f)?.text, line, option);
    await answer(f, h.shown(f).who === "menu" ? "Current Assignment" : undefined);
    assert.notEqual(h.shown(f)?.text, line, `${option}: it goes on`);
    f.leave();
  }
}));

test("Talk-to from two, three and five tiles away, and with another box open: the quest's own line is up", () => inWorld(async () => {
  for (const name of ["Tiffy, started", "Amik, the squireship", "Daquarius, first", "the mage, first"]) {
    const near = await begin(TALKS[name]), first = words(h.shown(near).text);
    near.leave();
    for (const away of [2, 3, 5]) for (const [kind, open] of [["nothing", null], ...Object.entries(OTHERS).map(([other, [, show]]) => [other, show])]) {
      const f = stand({ ...TALKS[name], at: [AT[0] - away, AT[1], 0] });
      open?.(f.player);
      await packet(f, { type: "npc_option", index: partners.get(TALKS[name].npc).getIndex(), clickType: 1 });
      h.ticks(f, 9);
      assert.equal(words(h.shown(f)?.text), first, `${name}, ${away} tiles, ${kind} open`);
      f.leave();
    }
  }
  // From one talk of the quest to another's NPC.
  const f = await begin(TALKS["Amik, the squireship"]);
  await packet(f, { type: "npc_option", index: partners.get(TIFFY).getIndex(), clickType: 1 });
  h.ticks(f, 9);
  assert.match(h.shown(f).text, /Ask about the Wanted/);
  f.leave();
}));
