// Run after `yarn build`: node --test tests/sleeping-giants-interrupted.test.cjs
// Every fade and wait of Sleeping Giants, cut short on each of its ticks by a teleport, a death, cancelled tasks or a logout.
// Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, FOUNDRY, setup, enter, spot, click, own, play, assertFree } = require("./sleeping-giants-harness.cjs");

const INTRO = "sleeping-giants:introduction", BITS = "quest.sleeping_giants.bits";
const CAVE = { type: "object_option", id: 44635, x: 3359, y: 3150, clickType: 1 };
const EXIT = { type: "object_option", id: 44636, x: 3364, y: 11482, clickType: 1 };
const HAMMER = { type: "object_option", id: 44773, x: 3363, y: 11496, clickType: 1 };
const KOVAC = 11468, BUSY = 12393, REPAIRED = 13904;
const LUMBRIDGE = "3222,3218,0", IN_FOUNDRY = 11000;
before(setup);
after(h.teardown);

const LEAVE = {
  "a teleport": (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
  "a death": (f) => f.player.appendDeath(),
  "cancelled tasks": (f) => h.core.TaskManager.cancelTasks(f.player),
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    h.core.TaskManager.cancelTasks(f.player);
  },
};
const underground = (f) => f.player.getLocation().getY() > IN_FOUNDRY;

async function walkIn(t, options, packet) {
  const f = enter(t, options);
  await click(f, packet);
  for (let i = 0; i < 12 && !f.fades.length; i++) h.tick(f);
  return f;
}
/** In the player's own workshop, as a login puts them there. */
function inWorkshop(t, options) {
  const f = enter(t, { at: FOUNDRY, ...options });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  f.fades.length = 0;
  return f;
}

/** Each scene's length in ticks, its start, and what has become of a player whose own tasks were cancelled in it. */
const SCENES = {
  "following Kovac in": { ticks: 12,
    start: (t) => walkIn(t, { stage: 1, attributes: { [INTRO]: 5 }, at: [3361, 3148, 0] }, CAVE),
    finished: (f) => assert.equal(h.shown(f)?.who, "PLAYER", "the conversation in the workshop") },
  "the cave": { ticks: 6, start: (t) => walkIn(t, { stage: 13, at: [3361, 3148, 0] }, CAVE), finished: (f) => assert.equal(spot(f), "3366,11483,0") },
  "the exit": { ticks: 6, start: (t) => walkIn(t, { stage: 13, at: FOUNDRY }, EXIT), finished: (f) => assert.equal(spot(f), "3361,3148,0") },
  "leaving for the commission": { ticks: 6, async start(t) {
    const f = inWorkshop(t, { stage: 2, attributes: { [INTRO]: 15, [BITS]: 7 } });
    await h.talk(f, own(f, [KOVAC]));
    await play(f, [], () => f.fades.length > 0);
    return f;
  }, finished: (f) => assert.ok(!own(f, [KOVAC]), "still in the player's own workshop") },
};

for (const [scene, { ticks, start, finished }] of Object.entries(SCENES)) {
  for (const [way, leave] of Object.entries(LEAVE)) {
    test(`${scene}, cut short by ${way} on each tick`, async (t) => {
      const wrong = [];
      for (let n = 0; n < ticks; n++) {
        const f = await start(t);
        assert.ok(f.fades.length, "the scene began");
        h.ticks(f, n);
        const at = spot(f);
        leave(f);
        try {
          h.ticks(f, 3);
          if (way === "a teleport") assert.equal(spot(f), LUMBRIDGE, "pulled back");
          else if (way !== "cancelled tasks") assert.equal(spot(f), at, "moved afterwards");
          h.ticks(f, 40);
          if (way === "a logout") {
            assert.equal(spot(f), at, "moved afterwards");
            continue;
          }
          if (way === "cancelled tasks") finished(f);
          if (way === "cancelled tasks" && scene === "following Kovac in") {
            assert.equal(f.fades.at(-1).out, false, "the screen is still black");
            continue;
          }
          if (way !== "cancelled tasks") assert.equal(underground(f), false, `pulled to ${spot(f)}`);
          await assertFree(f, scene);
        } catch (e) { wrong.push(`tick ${n}: ${e.message.split("\n")[0]}`); }
      }
      assert.deepEqual(wrong, []);
    });
  }
}

test("taken out of the introduction by a teleport, the player follows Kovac in again", async (t) => {
  const f = await SCENES["following Kovac in"].start(t);
  h.ticks(f, 8);
  LEAVE["a teleport"](f);
  h.ticks(f, 6);
  f.player.moveTo(new h.core.Location(3361, 3148, 0));
  h.ticks(f, 3);
  f.fades.length = 0;
  await click(f, CAVE);
  h.ticks(f, 45);
  assert.match(h.shown(f)?.text ?? "", /^Woah/);
});

/** The trip hammer's repair, begun by "That looks like it'll do the trick." after "Yes.". */
async function repair(t) {
  const f = inWorkshop(t, { stage: 1, attributes: { [INTRO]: 15, [BITS]: 128 }, items: ["OAK_LOGS", "HAMMER"] });
  f.player.getInventory().adds(h.core.ItemIdentifiers.STEEL_NAILS, 5);
  f.varbits.length = 0;
  await click(f, HAMMER);
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  await h.choose(f, "Yes.");
  for (let i = 0; i < 5 && !f.varbits.some(({ id, value }) => id === BUSY && value === 1); i++) h.tick(f);
  return f;
}
const logs = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.OAK_LOGS);
const repaired = (f) => f.player.getPacketSender().getVarbit(REPAIRED) === 2;

test("a repair left to itself is done after five ticks", async (t) => {
  const f = await repair(t);
  h.ticks(f, 4);
  assert.deepEqual([repaired(f), logs(f)], [false, 1]);
  h.ticks(f, 2);
  assert.deepEqual([repaired(f), logs(f)], [true, 0]);
});

test("a repair whose player's tasks are cancelled is finished, with its materials used once", async (t) => {
  for (let n = 0; n < 5; n++) {
    const f = await repair(t);
    h.ticks(f, n);
    LEAVE["cancelled tasks"](f);
    h.ticks(f, 8);
    assert.deepEqual([repaired(f), logs(f)], [true, 0], `tick ${n}`);
  }
});

for (const [way, leave] of Object.entries(LEAVE)) {
  if (way === "cancelled tasks") continue;
  test(`a repair cut short by ${way} on each tick uses nothing and repairs nothing`, async (t) => {
    const wrong = [];
    for (let n = 0; n < 5; n++) {
      const f = await repair(t);
      h.ticks(f, n);
      leave(f);
      h.ticks(f, way === "a death" ? 5 : 20);
      try {
        assert.deepEqual([repaired(f), logs(f)], [false, 1]);
        if (way === "a logout") continue;
        h.ticks(f, 20);
        await assertFree(f, "the repair");
      } catch (e) { wrong.push(`tick ${n}: ${e.message.split("\n")[0]}`); }
    }
    assert.deepEqual(wrong, []);
  });
}

test("materials dropped before the repair is done: nothing is repaired and the player is let go", async (t) => {
  for (let n = 0; n < 5; n++) {
    const f = await repair(t);
    h.ticks(f, n);
    f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.OAK_LOGS, 1);
    h.ticks(f, 8);
    assert.equal(repaired(f), false);
    assert.equal(h.stage(f), 1);
    await assertFree(f, `tick ${n}`);
  }
});

test("Escape at any line of the introduction's talk keeps the line, and the talk goes on to its end", async (t) => {
  const f = await SCENES["following Kovac in"].start(t);
  h.ticks(f, 45);
  for (let n = 0; n < 60 && f.player.getPacketSender().getVarbit(BUSY) === 1; n++) {
    const line = h.shown(f)?.text;
    await click(f, { type: "interface_close" });
    h.tick(f);
    assert.equal(h.shown(f)?.text, line, "the line was closed");
    if (line) await h.continueLine(f);
    else h.tick(f);
  }
  h.ticks(f, 5);
  assert.equal(f.player.getAttribute(INTRO), 15);
  await assertFree(f, "after the introduction");
});

test("moved out of the follow or the introduction's talk, no chat stays open", async (t) => {
  for (const ticks of [0, 1, 45]) {
    const f = await SCENES["following Kovac in"].start(t);
    h.ticks(f, ticks);
    LEAVE["a teleport"](f);
    h.ticks(f, 4);
    assert.equal(f.player.getDialogueManager().getCurrent?.() ?? null, null, `tick ${ticks}`);
  }
});
