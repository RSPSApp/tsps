// Run after `yarn build`: node --test tests/hazeel-cult-return.test.cjs
//
// Lord Hazeel's return as rsprox.com d4cf049a51874054b417a1a712bddfcc (revision 243, a normal world) shows it, ticks
// 2450-2510: the scroll's box, the copy of the hideout with its six followers, Hazeel's coming and going, and the reward.
// Real packets, every plugin, the real transcripts and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodePlayJingle, encodeSound, encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
const { h, HAZEEL, HIDEOUT, setup, enter, own, sentAt, until, play, walk } = require("./hazeel-cult-harness.cjs");

const ITEM_BOX = 193, SCROLL = 153, QUEST_VARP = 223;
const GIVEN = 14780, CUTSCENE = 14781;
const GIVEN_ATTRIBUTE = "hazeel-cult:scroll-given";
const COPY_FROM = [2560, 9624]; // the copy's south-west corner
const SEEN_BY = [2606, 9672];
const EXIT = [2606, 9672, 0];
const FIRST = "Sentente sillaberi", SECOND = "Dintenta!", RISEN = "My loyal followers", LAST = "Rest assured", WATCH = "Watch adventurer";

before(setup);
after(h.teardown);

const scrolls = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.HAZEEL_SCROLL);
const starts = (words) => (line) => line.text.startsWith(words);
const talkToAlomone = (f) => h.talk(f, own(f, h.core.NpcIdentifiers.ALOMONE));
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
/** The tile of the real hideout a mobile's tile in the copy stands for. */
const source = (f, mobile) => {
  const area = f.player.getPrivateArea(), at = mobile.getLocation();
  return [at.getX() - area.getBaseX() + COPY_FROM[0], at.getY() - area.getBaseY() + COPY_FROM[1]];
};
const cast = (f) => [...h.core.World.getNpcs().stream()].filter((npc) => npc?.getOwner?.() === f.player && npc.getPrivateArea?.() && npc.getPrivateArea() === f.player.getPrivateArea())
  .map((npc) => `${npc.getId()}@${source(f, npc)}`).sort();
const FOLLOWERS = ["12094@2607,9671", "12097@2605,9675", "12097@2607,9675", "12097@2608,9674", "12098@2606,9674", "12098@2609,9675"];

async function begin(t, options = {}) {
  const f = enter(t, { side: HAZEEL, stage: 7, items: ["HAZEEL_SCROLL"], at: HIDEOUT, ...options });
  await talkToAlomone(f);
  return f;
}
const shown = (f, words) => h.shown(f)?.text?.startsWith(words) === true;
/** Continues to the line that begins with `words`, waiting through the scene; returns the tick it came. */
async function reachLine(f, words) {
  await play(f, [], starts(words));
  assert.ok(shown(f, words), `${words}: ${JSON.stringify(h.shown(f))}`);
  return f.tick;
}

test("the scroll goes in its own box", async (t) => {
  const f = await begin(t);
  await reachLine(f, "Yes, I have it right here.");
  assert.equal(scrolls(f), 1);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "You give the scroll to Alomone.");
  assert.deepEqual([f.player.getPacketSender().getChatboxGroupId(), scrolls(f)], [ITEM_BOX, 0]);
  assert.equal(sentAt(f, encodeVarbit(GIVEN, 1))[0], f.tick);
  await h.continueLine(f);
  assert.ok(shown(f, "At long last!"));
});

test("the chest key goes with the scroll, and a player without it is asked for nothing", async (t) => {
  const keys = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.CHEST_KEY_3);
  for (const items of [["CHEST_KEY_3", "HAZEEL_SCROLL"], ["HAZEEL_SCROLL"]]) {
    const f = await begin(t, { items });
    await reachLine(f, "Yes, I have it right here.");
    assert.equal(keys(f), items.length - 1);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "You give the scroll to Alomone.");
    assert.deepEqual([keys(f), scrolls(f)], [0, 0]);
    await play(f);
    assert.deepEqual([h.stage(f), keys(f)], [9, 0]);
  }
});

test("the whole rite on its recorded ticks", async (t) => {
  const f = await begin(t);
  await reachLine(f, WATCH);
  await h.continueLine(f);
  const out = f.tick;
  h.ticks(f, 2);
  assert.ok(f.player.getPrivateArea(), "in the copy two ticks after the fade");
  assert.deepEqual(source(f, f.player), SEEN_BY);
  assert.deepEqual(cast(f), FOLLOWERS);
  until(f, () => shown(f, FIRST), 10);
  assert.equal(f.tick - out, 6, "Alomone's first line");

  await reachLine(f, SECOND);
  await h.continueLine(f);
  const called = f.tick; // the tick the empty box is sent on, as below
  assert.deepEqual(cast(f), [...FOLLOWERS, "1205@2606,9668"].sort());
  assert.deepEqual(sentAt(f, encodeSound(6767, { delay: 0 })), [called]);
  until(f, () => shown(f, RISEN), 10);
  assert.equal(f.tick - called, 3, "Hazeel's first line");

  await reachLine(f, LAST);
  await h.continueLine(f);
  const last = f.tick;
  const present = () => cast(f).some((entry) => entry.startsWith("1205@"));
  h.ticks(f, 2);
  assert.ok(present(), "still fading at +2");
  h.tick(f);
  assert.ok(!present(), "gone at +3");
  h.ticks(f, 4);
  assert.ok(f.player.getPrivateArea(), "in the copy at +7");
  h.tick(f);
  assert.equal(f.player.getPrivateArea(), null, "the real hideout at +8");
  until(f, () => h.stage(f) === 9, 20);
  assert.equal(f.tick - last, 12, "the reward");
  assert.deepEqual(sentAt(f, encodeSound(6833, { delay: 0 })), [last + 1]);
  assert.equal(sentAt(f, encodeVarbit(CUTSCENE, 1))[0], last + 6);
  assert.deepEqual(sentAt(f, encodeVarp(QUEST_VARP, 9)), [f.tick]);
  assert.deepEqual(sentAt(f, encodePlayJingle(152, 6325)), [f.tick]);
  assert.equal(f.player.getPrivateArea(), null);
  assert.deepEqual(where(f), EXIT);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll stays up");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.COINS), 2000);
  assert.ok(own(f, h.core.NpcIdentifiers.ALOMONE), "Alomone is back in the hideout");
});

/** Ends the scene at each of its moments; Alomone then has the scroll and starts again. */
const MOMENTS = {
  "the first fade": async (f) => { await reachLine(f, WATCH); await h.continueLine(f); },
  "Alomone's rite": async (f) => { await reachLine(f, FIRST); },
  "Hazeel rising": async (f) => { await reachLine(f, SECOND); await h.continueLine(f); h.ticks(f, 2); },
  "Hazeel speaking": async (f) => { await reachLine(f, RISEN); },
  "Hazeel leaving": async (f) => { await reachLine(f, LAST); await h.continueLine(f); h.ticks(f, 5); },
  "the last fade in": async (f) => { await reachLine(f, LAST); await h.continueLine(f); h.ticks(f, 10); },
};
for (const [moment, reach] of Object.entries(MOMENTS)) {
  test(`a death in ${moment} lets the player go, and the rite can be seen again`, async (t) => {
    const f = await begin(t);
    await reach(f);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 30);
    assert.equal(f.player.getPrivateArea(), null);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(cast(f).length, 0);
    assert.deepEqual([h.stage(f), scrolls(f), f.player.getAttribute(GIVEN_ATTRIBUTE)], [7, 0, true]);
    f.player.setHitpoints(99);
    f.player.moveTo(new h.core.Location(...HIDEOUT));
    h.ticks(f, 3);
    await talkToAlomone(f);
    assert.ok(shown(f, "At long last!"), JSON.stringify(h.shown(f)));
    await play(f);
    assert.equal(h.stage(f), 9);
  });

  test(`a logout in ${moment} saves the player in the hideout with the scroll given`, async (t) => {
    const f = await begin(t);
    await reach(f);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.getArea?.()?.leave(f.player, true);
    const [x, y] = where(f);
    assert.ok(Math.abs(x - EXIT[0]) <= 2 && Math.abs(y - EXIT[1]) <= 2, `${x},${y}`);
    assert.deepEqual([h.stage(f), f.player.getAttribute(GIVEN_ATTRIBUTE)], [7, true]);
    assert.equal(cast(f).length, 0);
  });

  test(`clicks in ${moment} neither walk nor close the scene`, async (t) => {
    const f = await begin(t);
    await reach(f);
    const at = where(f);
    await walk(f, [2606, 9675]);
    await f.connection.dispatch([{ type: "if_close" }]);
    h.tick(f);
    assert.ok(f.player.getDialogueManager().isActive(), "the conversation is still up");
    if (moment !== "the first fade" && moment !== "Hazeel leaving") assert.deepEqual(where(f), at);
    await play(f);
    assert.equal(h.stage(f), 9);
  });
}

for (const [moment, reach] of Object.entries(MOMENTS)) {
  test(`cancelled tasks in ${moment} do not stop the scene halfway`, async (t) => {
    const f = await begin(t);
    await reach(f);
    h.core.TaskManager.cancelTasks(f.player);
    h.core.TaskManager.cancelTasks(f.player.getIndex());
    await play(f);
    assert.equal(h.stage(f), 9);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("the chest has no second scroll for a player whose scroll Alomone has", async (t) => {
  const f = enter(t, { side: HAZEEL, stage: 7, items: ["CHEST_KEY_3"], at: [2572, 3269, 2], attributes: { [GIVEN_ATTRIBUTE]: true } });
  h.ticks(f, 2);
  await h.clickObject(f, 46903, [2571, 3269]);
  assert.equal(scrolls(f), 0);
});

test("without the scroll there is no rite", async (t) => {
  const f = await begin(t, { items: [] });
  const lines = await play(f);
  assert.ok(lines.some(({ text }) => text === "Nope, sorry."), JSON.stringify(lines));
  assert.equal(h.stage(f), 7);
});
