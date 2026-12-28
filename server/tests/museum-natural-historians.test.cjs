// The natural historians of the Varrock Museum basement: the introduction once, each section's own menu, and the
// lectures at the display cases. Real player, packets, map and transcript.
// From server/: node --test tests/museum-natural-historians.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const LECTURES = require("../plugins/world/data/natural-historian-lectures.json").lectures;

const NORTH = 6002, SOUTH = 6003, EAST = 6004, WEST = 6005, LECTURER = 6006;
const GOT_SPIEL = 3687;
const MET = "museum:natural-historian-met";
const ENOUGH = "That's enough education for one day.";
const MENUS = {
  [NORTH]: ["Tell me about lizards.", "Tell me about tortoises.", "Tell me about dragons.", "Tell me about wyverns.", ENOUGH],
  [EAST]: ["Tell me about snails.", "Tell me about monkeys.", "Tell me about sea slugs.", "Tell me about snakes.", ENOUGH],
  [SOUTH]: ["Tell me about natural history.", "Tell me about terrorbirds.", "Tell me about the Kalphite Queen.", ENOUGH],
  [WEST]: ["Tell me about camels.", "Tell me about leeches.", "Tell me about moles.", "Tell me about penguins.", ENOUGH],
};
const SPOT = { [NORTH]: [1758, 4973, 0], [EAST]: [1771, 4961, 0], [SOUTH]: [1759, 4943, 0], [WEST]: [1749, 4961, 0] };

before(() => h.setup([[1759, 4955], [1735, 4955], [1780, 4955]], { definitions: true }));
after(() => h.teardown());

function visit(t, id, attributes = {}) {
  const [x, y, z] = SPOT[id];
  const f = h.actor(t, { at: [x - 1, y, z], attributes });
  f.historian = h.spawn(f, id, [x, y, z]);
  return f;
}
const sceneNpcs = (f) => h.core.World.getNpcs().filter?.((npc) => npc?.__questSceneOwner === f.player)
  ?? [...h.core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === f.player);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const inCopy = (f) => f.player.getPrivateArea?.() != null;

test("each historian introduces himself once, then asks with his own section's menu", async (t) => {
  for (const id of [NORTH, EAST, SOUTH, WEST]) {
    const f = visit(t, id);
    const first = await h.converse(f, () => h.talk(f, f.historian), [ENOUGH]);
    assert.equal(first[0], "Natural historian: Hello there and welcome to the Natural History exhibit of the Varrock Museum!");
    assert.ok(first.includes(`MENU[Select an option]: ${MENUS[id].join("|")}`), first.join("\n"));
    assert.deepEqual(first.slice(-3), [`PLAYER: ${ENOUGH}`, "Natural historian: Nonsense! There's always room for more.", "Natural historian: And remember, science isn't dull!"]);
    assert.ok(f.calls.some((call) => call.name === "sendVarbit" && call.args[0] === GOT_SPIEL && call.args[1] === 1));
    const again = await h.converse(f, () => h.talk(f, f.historian), [ENOUGH]);
    assert.match(again[0], /^Natural historian: Hello again, (sir|madam), how can I help you on this fine day\?$/);
    assert.equal(again[1], "PLAYER: I was hoping you could tell me about something.");
    assert.equal(again[2], `MENU[Select an option]: ${MENUS[id].join("|")}`);
  }
});

test("every lecture plays at its own case and brings the player back to where they asked", async (t) => {
  let played = 0;
  for (const id of [NORTH, EAST, SOUTH, WEST]) {
    const f = visit(t, id, { [MET]: true });
    const home = at(f);
    for (const option of MENUS[id].filter((text) => text !== ENOUGH && text !== "Tell me about natural history.")) {
      const poses = new Set();
      let seen = null;
      const tick = h.tick;
      h.tick = (actor) => {
        tick(actor);
        if (actor !== f || !inCopy(f)) return;
        const lecturer = sceneNpcs(f).find((npc) => npc.getId() === LECTURER);
        if (!lecturer) return;
        if (!seen) {
          const animate = lecturer.performAnimation.bind(lecturer);
          lecturer.performAnimation = (animation) => { poses.add(animation.getId()); return animate(animation); };
          seen = { lecturer: lecturer.getLocation(), player: f.player.getLocation().clone(), blocked: f.player.getMovementQueue().isMovementBlocked?.(), cast: sceneNpcs(f).length };
        }
      };
      let lines;
      try { lines = await h.converse(f, () => h.talk(f, f.historian), [option]); } finally { h.tick = tick; }
      assert.ok(seen, `${option} has a scene`);
      assert.match(lines.at(-1), /^Natural historian: And this concludes my short lecture on .*I hope you've enjoyed yourselves\.$/, option);
      assert.equal(seen.player.getDistance(seen.lecturer), 2, option);
      assert.equal(seen.blocked, true, option);
      assert.equal(poses.size, 1, `${option}: one pose, repeated`);
      const lecture = LECTURES.find((entry) => h.core.CacheDefinitions.getSeqId(entry.sequence) === [...poses][0]);
      assert.ok(option.replace(/s\.$|\.$/, "").toLowerCase().includes(lecture.case.toLowerCase()), `${option}: ${lecture.case}`);
      assert.equal(seen.cast, 13 + lecture.audience.length, option);
      h.ticks(f, 4);
      assert.equal(inCopy(f), false, option);
      assert.deepEqual(at(f), home, option);
      assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false, option);
      assert.equal(sceneNpcs(f).length, 0, option);
      played++;
    }
  }
  assert.equal(played, LECTURES.length);
});

test("every place at the cases is free floor", () => {
  const BLOCKED = 0x1240100;
  for (const { case: name, historian, player, audience } of LECTURES) {
    for (const [x, y] of [historian, player, ...audience.map(([, ax, ay]) => [ax, ay])]) {
      assert.equal(h.core.RegionManager.getClipping(x, y, 0) & BLOCKED, 0, `${name} ${x},${y}`);
    }
  }
});

test("a player with a follower hears the lecture is not for pets and stays where they are", async (t) => {
  const f = visit(t, NORTH, { [MET]: true, "pets:current": { isRegistered: () => true, getId: () => -1 } });
  const home = at(f);
  const lines = await h.converse(f, () => h.talk(f, f.historian), ["Tell me about lizards."]);
  assert.deepEqual(lines.slice(-2), [
    "Natural historian: If you just follow me to the display case I shall explain all about them.",
    "Natural historian: Hmm, I'm afraid I don't allow pets in my lectures, the demonstrations can scare them.",
  ]);
  assert.deepEqual(at(f), home);
  assert.equal(inCopy(f), false);
});

test("closing the chat during a lecture ends it", async (t) => {
  const f = visit(t, EAST, { [MET]: true });
  const home = at(f);
  await h.talk(f, f.historian);
  for (let i = 0; i < 40 && !inCopy(f); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "Tell me about snakes.");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(inCopy(f), true);
  h.ticks(f, 2);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(inCopy(f), false);
  assert.deepEqual(at(f), home);
  assert.equal(sceneNpcs(f).length, 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
});

test("a logout during a lecture saves the player where they asked", async (t) => {
  const f = visit(t, WEST, { [MET]: true });
  const home = at(f);
  await h.talk(f, f.historian);
  for (let i = 0; i < 40 && !inCopy(f); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "Tell me about moles.");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(inCopy(f), true);
  f.player.getArea().leave(f.player, true);
  assert.deepEqual(at(f), home);
  assert.equal(sceneNpcs(f).length, 0);
});

test("the tabs are closed during a lecture, and a drop clicked just before stays in the pack", async (t) => {
  const COINS = 995, INVENTORY = 149, INVENTORY_TAB = (161 << 16) | 79;
  const f = visit(t, NORTH, { [MET]: true });
  const home = at(f);
  f.player.getInventory().add(new h.core.Item(COINS, 50), false);
  const sender = f.player.getPacketSender();
  const closed = [], opened = [];
  const close = sender.closeSubInterface.bind(sender), tab = sender.sendTabInterface.bind(sender);
  sender.closeSubInterface = (id, ...rest) => { closed.push(id); return close(id, ...rest); };
  sender.sendTabInterface = (slot, id, ...rest) => { opened.push(id); return tab(slot, id, ...rest); };
  await h.talk(f, f.historian);
  for (let i = 0; i < 40 && !inCopy(f); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "Tell me about lizards.");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(inCopy(f), true);
  assert.ok(closed.includes(INVENTORY_TAB));
  assert.ok(!opened.includes(INVENTORY));
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === COINS);
  await f.connection.dispatch([{ type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: 7, opId: 7, option: "Drop", slot, itemId: COINS }]);
  h.ticks(f, 5);
  assert.equal(f.player.getInventory().getAmount(COINS), 50);
  assert.equal(inCopy(f), false);
  assert.deepEqual(at(f), home);
  assert.ok(opened.includes(INVENTORY));
});
