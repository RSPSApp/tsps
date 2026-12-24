// Run after `yarn build`: node --test tests/death-plateau-stages.test.cjs
//
// The lines Death Plateau starts and moves on, and the one that brings Tenzing's boots, as five public rsprox.com
// recordings on normal worlds show them (docs/quests/death-plateau/README.md). Ticks are
// 617bcca175814499a883d0959ff2959c's. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VARP = 314;
const DENULTH = [2898, 3529, 0], EOHRIC = [2900, 3566, 1], HAROLD = [2906, 3540, 1], TENZING = [2819, 3556, 0];
const START = ["Do you have any quests for me?", "Yes."];
const GUARD = ["I'm looking for the guard that was on last night."];
const DUTY = ["You're the guard that was on duty last night?"];
let N, I;

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2898, 3528], [2900, 3566], [2906, 3540], [2819, 3556]], { definitions: true });
  N = h.core.NpcIdentifiers;
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

function meet(t, npcId, [x, y, z], stage, items = []) {
  const f = h.actor(t, { stage, items, at: [x, y - 1, z], done: [] });
  return { f, npc: h.spawn(f, npcId, [x, y, z]) };
}
const wire = (f) => f.calls.findLast(({ name, args }) => name === "sendConfig" && args[0] === VARP)?.args[1];
const boots = (f) => f.player.getInventory().getAmount(I.CLIMBING_BOOTS);
const started = (f) => f.messages.filter(({ text }) => /^You've started a new quest: .*Death Plateau/.test(text));

/** Plays the talk to its end, or until a line starts with `stop`; [words, varp 314 sent, saved stage, climbing boots, tick]. */
async function play(f, npc, picks = [], stop = null) {
  const seen = [];
  const queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line) break;
    seen.push([line.text, wire(f), h.stage(f), boots(f), f.tick]);
    if (stop !== null && line.text.startsWith(stop)) break;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  return seen;
}
/** The line before the one starting with `text`, and that line. */
function around(seen, text) {
  const index = seen.findIndex(([words]) => words.startsWith(text));
  assert.ok(index > 0, `${text} in ${JSON.stringify(seen)}`);
  return [seen[index - 1], seen[index]];
}

// [name, npc, tile, stage before, picks, the line, stage after]
const LINES = [
  ["Denulth, t2233", "DENULTH", DENULTH, 0, START, "Well citizen, the Prince is fond of puzzles.", 10],
  ["Eohric, t2291", "EOHRIC", EOHRIC, 10, GUARD, "Harold is staying at the Toad and Chicken.", 20],
  ["Harold, t2380", "HAROLD", HAROLD, 20, DUTY, "I don't want to talk about it!", 30],
  ["Eohric again, t2438", "EOHRIC", EOHRIC, 30, [], "Hmm. Harold has got in trouble a few times", 40],
];

for (const [name, npcId, at, from, picks, words, to] of LINES) {
  test(`${name}: varp 314 goes to ${to} with the recorded line, not before`, async (t) => {
    const { f, npc } = meet(t, N[npcId], at, from);
    const [before, line] = around(await play(f, npc, picks), words);
    assert.deepEqual([before[1], before[2]], [from, from]);
    assert.deepEqual([line[1], line[2]], [to, to]);
    assert.deepEqual(started(f).map(({ tick }) => tick), to === 10 ? [line[4]] : [], "the start message, once, with the line");
    assert.equal(h.stage(f), to);
  });

  test(`${name}: leaving on the line before changes nothing, and the talk can be had again`, async (t) => {
    for (const [how, leave] of [
      ["walking off", (f) => h.dispatch(f, { type: "move", worldX: at[0] + 1, worldY: at[1] - 2, modifierFlags: 0 })],
      ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
      ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
      ["a logout", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
    ]) {
      const { f, npc } = meet(t, N[npcId], at, from);
      const seen = await play(f, npc, picks);
      const [before] = around(seen, words);
      h.quest().setStage(f.player, from);
      f.messages.length = 0;
      await play(f, npc, picks, before[0]);
      await leave(f);
      if (how !== "a logout") { await h.continueLine(f); h.ticks(f, 3); }
      assert.deepEqual([h.stage(f), wire(f), started(f).length], [from, from, 0], how);
      if (how !== "walking off") continue;
      assert.equal(h.shown(f), null, "the chat closed");
      await play(f, npc, picks);
      assert.equal(h.stage(f), to, "asked again");
    }
  });

  test(`${name}: two continues in one tick move it once`, async (t) => {
    const { f, npc } = meet(t, N[npcId], at, from);
    const [before] = around(await play(f, npc, picks), words);
    h.quest().setStage(f.player, from);
    f.messages.length = 0;
    f.calls.length = 0;
    await play(f, npc, picks, before[0]);
    const group = f.player.getPacketSender().getChatboxGroupId();
    const packet = { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 };
    await f.connection.dispatch([packet, packet]);
    h.ticks(f, 3);
    assert.equal(h.stage(f), to);
    assert.equal(f.calls.filter(({ name: call, args }) => call === "sendConfig" && args[0] === VARP && args[1] === to).length, 1);
    assert.equal(started(f).length, to === 10 ? 1 : 0);
  });
}

test("answers that don't ask about Harold or the equipment room leave the stage", async (t) => {
  const no = meet(t, N.DENULTH, DENULTH, 0);
  await play(no.f, no.npc, [START[0], "No."]);
  assert.deepEqual([h.stage(no.f), started(no.f).length], [0, 0]);
  for (const answer of ["Do you know of another way up Death Plateau?", "No, I'm just looking around."]) {
    const { f, npc } = meet(t, N.EOHRIC, EOHRIC, 10);
    await play(f, npc, [answer]);
    assert.equal(h.stage(f), 10, answer);
    assert.equal((await play(f, npc, GUARD)).at(-1)[2], 20, "his first talk is still there");
  }
  const drink = meet(t, N.HAROLD, HAROLD, 20);
  await play(drink.f, drink.npc, ["Can I buy you a drink?"]);
  assert.equal(h.stage(drink.f), 20);
  assert.equal((await play(drink.f, drink.npc, DUTY)).at(-1)[2], 30);
});

test("a recorded line never moves a later stage back", async (t) => {
  const { f, npc } = meet(t, N.EOHRIC, EOHRIC, 0);
  await play(f, npc, GUARD);
  assert.equal(h.stage(f), 0, "nor starts the quest");
});

test("Tenzing's boots come with \"OK, I'll get those for you.\", his box two lines later (t2945-2952)", async (t) => {
  const { f, npc } = meet(t, N.TENZING, TENZING, 70);
  const seen = await play(f, npc, ["OK, I'll get those for you."]);
  assert.deepEqual(seen.slice(-4).map(([words, , , held]) => [words.slice(0, 40), held]), [
    ["OK, I'll get those for you.|I'll find th", 0],
    ["OK, I'll get those for you.", 1],
    ["Thank you traveller!", 1],
    ["Tenzing has given you his climbing boots", 1],
  ]);
  assert.equal(boots(f), 1);
  assert.equal(h.stage(f), 72);
});

test("walking off after agreeing keeps the one pair; saying no gives none", async (t) => {
  const { f, npc } = meet(t, N.TENZING, TENZING, 70);
  await play(f, npc, ["OK, I'll get those for you."], "Thank you traveller!");
  await h.dispatch(f, { type: "move", worldX: 2820, worldY: 3554, modifierFlags: 0 });
  h.ticks(f, 3);
  assert.deepEqual([boots(f), h.stage(f)], [1, 72]);
  const seen = await play(f, npc);
  assert.ok(seen.some(([words]) => words === "Have you brought me the items I asked for?"));
  assert.equal(boots(f), 1);

  const no = meet(t, N.TENZING, TENZING, 70);
  await play(no.f, no.npc, ["I'll find the secret way for myself."]);
  assert.deepEqual([boots(no.f), h.stage(no.f)], [0, 70]);
});

// OSRS Wiki, Transcript:Death Plateau, on the replacement pair: "Drops to floor with no inventory space."
const onFloor = (f) => h.core.World.getItems().filter((item) => !item.isPendingRemoval()
  && item.getItem().getId() === I.CLIMBING_BOOTS && item.getOwner() === f.player.getUsername());
/** Makes room, takes the pair from the floor with the real packet, and checks it was the only one. */
async function takeFromFloor(f) {
  const [pair, ...others] = onFloor(f);
  assert.equal(others.length, 0, "one pair");
  assert.equal(pair.getItem().getAmount(), 1);
  const at = pair.getPosition();
  assert.deepEqual([at.getX(), at.getY()], [f.player.getLocation().getX(), f.player.getLocation().getY()], "under the player");
  f.player.getInventory().deleteAtSlot(1, 1);
  await h.dispatch(f, { type: "ground_item_action", itemId: I.CLIMBING_BOOTS, x: at.getX(), y: at.getY(), option: "Take" });
  h.ticks(f, 4);
  assert.deepEqual([boots(f), onFloor(f).length], [1, 0], "taken");
}

test("with a full pack Tenzing's boots drop to the floor with the player's line, and can be taken", async (t) => {
  const { f, npc } = meet(t, N.TENZING, TENZING, 70, Array(28).fill(I.SANDSTONE_1KG_));
  await play(f, npc, ["OK, I'll get those for you."], "OK, I'll get those for you.|");
  assert.equal(onFloor(f).length, 0);
  await h.choose(f, "OK, I'll get those for you.");
  assert.equal(h.shown(f).text, "OK, I'll get those for you.");
  assert.deepEqual([boots(f), onFloor(f).length, h.stage(f)], [0, 1, 72], "with the line");
  for (let i = 0; i < 10 && h.shown(f); i++) await h.continueLine(f);
  assert.deepEqual([boots(f), onFloor(f).length, f.player.getInventory().getAmount(I.SANDSTONE_1KG_)], [0, 1, 28]);
  await takeFromFloor(f);
});

test("with a full pack the replacement pair drops to the floor too, and can be taken", async (t) => {
  const { f, npc } = meet(t, N.TENZING, TENZING, 72, Array(28).fill(I.SANDSTONE_1KG_));
  const seen = await play(f, npc);
  assert.ok(seen.some(([words]) => words === "I've lost the climbing boots."));
  assert.equal(seen.at(-1)[0], "Tenzing has given you some climbing boots.");
  assert.deepEqual([boots(f), onFloor(f).length, h.stage(f)], [0, 1, 72]);
  await takeFromFloor(f);
});

test("Harold, given a Blurberry Special before he was asked about the guard duty: he can still be asked", async (t) => {
  for (const [from, to] of [[20, 30], [30, 30]]) {
    const { f, npc } = meet(t, N.HAROLD, HAROLD, from, [I.PREMADE_BLURB_SP]);
    const given = await play(f, npc, ["Can I buy you a drink?"]);
    assert.ok(given.some(([text]) => text === "You give Harold a Blurberry Special."), "the drink is his");
    h.ticks(f, 12);
    while (h.shown(f)) await h.continueLine(f);
    const seen = await play(f, npc, DUTY);
    assert.ok(seen.some(([text]) => text.includes(DUTY[0])), JSON.stringify(seen));
    assert.equal(h.stage(f), to);
  }
  // Told his weakness and given his ale, he is the drunk Harold of the recordings.
  const { f, npc } = meet(t, N.HAROLD, HAROLD, 50, [I.PREMADE_BLURB_SP]);
  await play(f, npc, ["Can I buy you a drink?"]);
  h.ticks(f, 12);
  while (h.shown(f)) await h.continueLine(f);
  const seen = await play(f, npc);
  assert.ok(seen.at(-1)[0].includes("Would you like to gamble?"), JSON.stringify(seen));
});
