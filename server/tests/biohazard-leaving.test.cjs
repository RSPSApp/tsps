// Run after `yarn build`: node --test tests/biohazard-leaving.test.cjs
//
// Leaving Biohazard's scenes part-way, on every tick of them: by a spell, a tablet, a death, a log out, or with the
// player's tasks cancelled; and two players in the same place. Real packets and the server's own turn, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EAST = [2559, 3267, 0], WEST = [2556, 3267, 0], AWAY = [3222, 3218, 0];
const MESSAGE_TEXT = (229 << 16) | 3;
let I, N;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2559, 3267], [3222, 3218], [2591, 3338], [2541, 3331], [2929, 3221]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
  // The server's own turn: tasks, packets, steps, combat and NPCs in their real order.
  h.tick = (f) => {
    f.tick++;
    h.core.World.process();
  };
});
after(h.teardown);

function actor(t, at, stage, items = []) {
  const f = h.actor(t, { stage, at, items, done: ["plague_city"] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  h.ticks(f, 2);
  return f;
}
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const wallsBack = () => [2558, 2557].every((x) => h.core.MapObjects.get(2066, new h.core.Location(x, 3267, 0)))
  && [2558, 2557].every((x) => !h.core.MapObjects.get(2065, new h.core.Location(x, 3267, 0)));

const teleport = (type) => (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...AWAY), h.core.TeleportType[type], false);
const WAYS = [
  ["a spell", teleport("NORMAL")],
  ["a tablet", teleport("TELE_TAB")],
  ["a death", (f) => f.player.appendDeath()],
  ["cancelled tasks", (f) => { h.core.TaskManager.cancelTasks(f.player.getIndex()); h.core.TaskManager.cancelTasks(f.player); }],
];

/** The box or line on the screen, also one held without a continue. */
const box = (f) => {
  const current = f.player.getDialogueManager().getCurrent?.();
  if (!current) return null;
  const text = current.getText?.() ?? f.calls.findLast((c) => c.name === "sendString" && c.args[1] === MESSAGE_TEXT)?.args[0];
  return String(text).replace(/<br>|\s+/g, " ").trim();
};

/** The talk up to the line before the throw. */
async function asked(t, [from, stage, npc, tile, answer]) {
  const f = actor(t, from, stage);
  f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(I.GAS_MASK, 1));
  const helper = h.spawn(f, npc, tile);
  await h.talk(f, helper);
  for (let i = 0; i < 8; i++) {
    const { who, text } = h.shown(f);
    if (/^(Okay, lets do it\.|Okay, quickly now!)$/.test(text)) return f;
    if (who === "menu") await h.choose(f, answer); else await h.continueLine(f);
  }
  return assert.fail("no line before the throw");
}

/** The rope ladder has been thrown (tick 0): the throw box is up. */
async function climbing(t, ladder) {
  const f = await asked(t, ladder);
  await h.continueLine(f);
  assert.match(box(f), /throws a rope ladder/);
  return f;
}
const LADDERS = [
  ["Omart's first", [EAST, 4, 8804, [2559, 3266, 0], "Okay, lets do it."], WEST],
  ["Kilron's", [WEST, 7, 9001, [2556, 3266, 0], "Yes I do."], EAST],
];

for (const [name, ladder, landing] of LADDERS) test(`${name} rope ladder lets go of a player who leaves on any tick`, async (t) => {
  for (const [way, leave] of WAYS) for (let on = 0; on <= 6; on++) {
    const f = await climbing(t, ladder);
    h.ticks(f, on);
    const [before, stage] = [at(f), h.stage(f)];
    leave(f);
    const seen = [];
    for (let i = 0; i < 14; i++) { h.tick(f); seen.push(at(f).join()); }
    const label = `${way} on tick ${on}: ${JSON.stringify(seen)}`;
    assert.ok(wallsBack(), `${label}: the walls are back`);
    // Only a player still at the wall crosses it.
    if (way !== "cancelled tasks" && before.join() !== landing.join()) {
      assert.ok(!seen.includes(landing.join()), label);
      assert.equal(h.stage(f), stage, label);
    }
    assert.equal(h.stage(f) === 5, ladder[1] === 4 && (before.join() === landing.join() || seen.includes(landing.join())), label);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, label);
    assert.ok(!box(f) || way === "cancelled tasks", `${label}: ${box(f)}`);
  }
});

test("a player who logs out on the ladder leaves the walls up again", async (t) => {
  for (let on = 0; on <= 6; on++) {
    const f = await climbing(t, LADDERS[0][1]);
    h.ticks(f, on);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.core.World.getPlayers().remove(f.player);
    h.core.TaskManager.cancelTasks(f.player.getIndex());
    h.core.TaskManager.cancelTasks(f.player);
    assert.ok(wallsBack(), `tick ${on}`);
  }
});

test("two players on the ladder: one leaves, the other still crosses, and the walls come back once", async (t) => {
  const [first, second] = [await asked(t, LADDERS[0][1]), await asked(t, LADDERS[0][1])];
  await h.continueLine(first);
  await h.continueLine(second);
  assert.match(box(first) + box(second), /throws a rope ladder.*throws a rope ladder/);
  teleport("NORMAL")(first);
  h.ticks(first, 12);
  assert.deepEqual([at(first), h.stage(first)], [AWAY, 4]);
  assert.deepEqual([at(second), h.stage(second)], [WEST, 5]);
  assert.ok(wallsBack());
});

test("the distillator gone before Elena takes it: she gives nothing, and the stage stays", async (t) => {
  const f = actor(t, [2591, 3338, 0], 7, [I.DISTILLATOR]);
  const elena = h.spawn(f, N.ELENA_2, [2592, 3338, 0]);
  await h.talk(f, elena);
  while (!/^I'm not sure\. My old mentor/.test(h.shown(f).text)) await h.continueLine(f);
  f.player.getInventory().deleteNumber(I.DISTILLATOR, 1);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.deepEqual([box(f), h.stage(f), f.player.getInventory().getFreeSlots()], [null, 7, 28]);
});

test("a vial put down while the courier's menu is up: he is given nothing", async (t) => {
  const f = actor(t, [2929, 3221, 0], 12, [I.LIQUID_HONEY]);
  const chancy = h.spawn(f, N.CHANCY, [2929, 3222, 0]);
  await h.talk(f, chancy);
  for (let i = 0; i < 12 && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  f.player.getInventory().deleteNumber(I.LIQUID_HONEY, 1);
  await h.choose(f, "You give him the vial of liquid honey...");
  assert.equal(box(f), "You can't give him what you don't have.");
  assert.equal(String(f.player.getAttribute("biohazard:given-vials") ?? ""), "");
});

for (const [how, leave] of WAYS.slice(0, 3)) {
  test(`${how} part-way through the yard fence, on every tick of it: the player goes, and is not put back`, async (t) => {
    for (let tick = 0; tick < 5; tick++) {
      const f = actor(t, [2542, 3331, 0], 6);
      await h.clickObject(f, 2068, [2541, 3331, 0]);
      h.ticks(f, tick);
      leave(f);
      h.ticks(f, 14);
      const [x, y] = at(f);
      assert.ok(Math.abs(x - 2541) > 20 || Math.abs(y - 3331) > 20, `tick ${tick}: at ${x},${y}`);
    }
  });
}
