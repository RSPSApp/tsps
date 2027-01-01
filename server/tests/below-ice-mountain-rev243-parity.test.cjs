// Run after `yarn build`: node --test tests/below-ice-mountain-rev243-parity.test.cjs
//
// Below Ice Mountain against the rev 243 recordings rsprox 47c392ab and 6e92e721: the recruits leaving, the way back from
// Atlas's workout, the Blue Moon Inn cook, and the ending. Real plugins, players, packets and ticks (quest-capture-harness).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const CHECKAL = 10657, MARLEY = 10656, COOK = 2895, ATLAS = 10658, RAMARNO = 10685;
const CHECKAL_VARBIT = 12065, MARLEY_VARBIT = 12064, MAIN_VARBIT = 12063, MINIMAP_VARBIT = 6719;
const FADE_UID = (161 << 16) | 1, SCROLL = 153, STEAK_SANDWICH = 25631, STAGE_GUARDIAN_DEAD = 4;
const RECRUIT = "quest.below_ice_mountain.";

before(async () => {
  h.key = "below_ice_mountain";
  await h.setup([[3087, 3415], [3075, 3440], [3229, 3401], [2950, 5769], [3087, 3496]]);
});
after(h.teardown);

const varbits = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => [c.tick, c.args[1]]);
/** The tick a varbit first took a value. */
const reached = (f, id, value) => varbits(f, id).find(([, sent]) => sent === value)?.[0];
const fades = (f) => f.calls.filter((c) => c.name === "sendSubInterface" && c.args[0] === FADE_UID)
  .map((c) => [c.tick, c.args[3].postScripts[0].args[1] === 255 ? "out" : "in"]);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const recruit = (f, name) => f.player.getAttribute(RECRUIT + name);
const play = (f, npcId, variant, from) => h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, npcId, "Below Ice Mountain", variant,
  (steps) => steps.slice(steps.findIndex((step) => step.text === from)));
const logout = (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });

for (const { name, npc, spot, state, variant, line, varbit, recruited, fadeIn, next } of [
  { name: "checkal", npc: CHECKAL, spot: [3087, 3416, 0], state: 20, variant: "checkal-the-strongman-talking-to-checkal-after-completing-atlas-training",
    line: "Thank you my friend, I will meet you there.", varbit: CHECKAL_VARBIT, recruited: 2, fadeIn: 4, next: 5 }, // 47c392ab 995-1000, 6e92e721 963-967
  { name: "marley", npc: MARLEY, spot: [3087, 3496, 0], state: 35, variant: "marley-the-thief-returning-to-marley",
    line: "Excellent! I'll be on my way then.", varbit: MARLEY_VARBIT, recruited: 3, fadeIn: 3, next: 5 }, // 47c392ab 1365-1368
]) {
  const start = (t) => {
    const f = h.actor(t, { stage: 1, at: spot, attributes: { [RECRUIT + name]: state }, done: [] });
    play(f, npc, variant, line);
    assert.equal(h.shown(f).text, line);
    return f;
  };

  test(`${name} is counted under the black, ${recruited} ticks after the fade out`, async (t) => {
    const f = start(t);
    await h.continueLine(f);
    const from = f.tick;
    assert.deepEqual(fades(f), [[from, "out"]]);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, "the chatbox is closed, not blanked");
    assert.equal(recruit(f, name), 40, "the save has the recruit at once");
    assert.equal(f.player.getPacketSender().getVarbit(varbit), state);
    h.ticks(f, next);
    assert.equal(reached(f, varbit, 40), from + recruited);
    assert.equal(recruit(f, name), 40);
    assert.deepEqual(fades(f)[1], [from + fadeIn, "in"]);
    assert.ok(h.shown(f), "the talk goes on");
    assert.equal(f.said.find((said) => said.tick > from).tick, from + next);
  });

  test(`logging out as ${name} fades keeps the recruit`, async (t) => {
    const f = start(t);
    await h.continueLine(f);
    logout(f);
    assert.equal(recruit(f, name), 40);
  });
}

test("the third recruit moves the quest on under the black", async (t) => {
  const f = h.actor(t, { stage: 1, at: [3087, 3416, 0], attributes: { [RECRUIT + "checkal"]: 20, [RECRUIT + "marley"]: 40, [RECRUIT + "burntof"]: 40 }, done: [] });
  play(f, CHECKAL, "checkal-the-strongman-talking-to-checkal-after-completing-atlas-training", "Thank you my friend, I will meet you there.");
  await h.continueLine(f);
  assert.equal(h.stage(f), 1);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 2);
});

test("leaving as the third recruit fades moves the quest on at the next login", async (t) => {
  const f = h.actor(t, { stage: 1, at: [3087, 3416, 0], attributes: { [RECRUIT + "checkal"]: 40, [RECRUIT + "marley"]: 40, [RECRUIT + "burntof"]: 40 }, done: [] });
  assert.equal(h.stage(f), 1);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.equal(h.stage(f), 2);
});

test("a window over the talk stays as the recruit leaves, and a level gained meanwhile waits for the talk", async (t) => {
  const f = h.actor(t, { stage: 1, at: [3087, 3416, 0], attributes: { [RECRUIT + "checkal"]: 20 }, done: [] });
  play(f, CHECKAL, "checkal-the-strongman-talking-to-checkal-after-completing-atlas-training", "Thank you my friend, I will meet you there.");
  await f.connection.dispatch(decodeClientPackets(Buffer.from("1700740020ffffffff", "hex"))); // All Settings
  h.tick(f);
  const window = f.player.getInterfaceId();
  assert.ok(window > 0);
  await h.continueLine(f);
  f.player.getSkillManager().addExperiences(h.core.Skill.HERBLORE, 200);
  h.ticks(f, 5);
  assert.equal(f.player.getInterfaceId(), window);
  assert.match(h.shown(f)?.text ?? "", /^What an exhausting workout/);
});

async function workout(t) {
  const f = h.actor(t, { stage: 1, at: [3075, 3438, 0], attributes: { [RECRUIT + "checkal"]: 10 }, done: [] });
  f.closed = [];
  const sender = f.player.getPacketSender(), close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid) => { if (uid === FADE_UID) f.closed.push(f.tick); return close(uid); };
  h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, ATLAS, "Below Ice Mountain", "checkal-the-strongman-talking-to-atlas",
    (steps) => steps.at(-1).options[0].steps);
  const last = "My work is done. Return to Checkal and show him your new-found muscles.";
  for (let i = 0; i < 400 && h.shown(f)?.text !== last; i++) {
    if (h.shown(f) && i > 215) await h.continueLine(f); else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, last);
  assert.ok(f.player.getPrivateArea());
  return f;
}

test("the workout ends under a fade: back in the hall at 2, shown at 5, the overlay gone at 7", async (t) => {
  const f = await workout(t);
  await h.continueLine(f); // 47c392ab 910, 6e92e721 887
  const from = f.tick;
  assert.deepEqual(fades(f).at(-1), [from, "out"]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "an empty box");
  h.tick(f);
  assert.ok(f.player.getPrivateArea(), "still in the workout");
  f.closed.length = 0;
  h.tick(f); // 912 / 889
  assert.equal(f.player.getPrivateArea(), null);
  assert.deepEqual(at(f), [3075, 3438], "where the talk with Atlas was");
  assert.equal(f.player.getPacketSender().getVarbit(MINIMAP_VARBIT), 0);
  assert.equal(held(f), true);
  h.ticks(f, 2);
  assert.deepEqual(f.closed, [], "black until the fade in");
  h.tick(f); // 915 / 892
  assert.deepEqual(fades(f).at(-1), [from + 5, "in"]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  assert.equal(held(f), false);
  h.ticks(f, 2); // 917
  assert.deepEqual(f.closed, [from + 7]);
});

test("the Blue Moon Inn cook opens on her menu", async (t) => {
  // In its December window the Christmas event asks its own question first; end it so the date does not matter.
  h.PM.emitCustomEvent("events:active", { key: "christmas-2025", active: false });
  const f = h.actor(t, { stage: 1, at: [3230, 3401, 0], attributes: { [RECRUIT + "marley"]: 5 }, done: [] });
  const cook = h.spawn(f, COOK, [3229, 3401, 0]);
  await h.talk(f, cook);
  assert.deepEqual(f.said.map(({ who, text }) => [who, text]), [["menu", // 47c392ab 1197
    "I was wondering if you'd be able to make me a Steak sandwich?|Can you sell me any food?|Can you give me any free food?|I don't want anything from this horrible kitchen."]]);
  assert.equal(h.shown(f).title, "Select an option");
});

async function ending(t) {
  const f = h.actor(t, { stage: STAGE_GUARDIAN_DEAD, at: [2950, 5769, 0], done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.ok(f.player.getPrivateArea());
  f.player.getMovementQueue().setBlockMovement(true);
  play(f, RAMARNO, "finishing-up", "Bless my beard...");
  assert.equal(h.shown(f).text, "Bless my beard...");
  await h.continueLine(f);
  return f;
}

test("the ending leaves the instance at 5 and completes with the fade in at 8", async (t) => {
  const f = await ending(t); // 47c392ab 2285, 6e92e721 2072
  const from = f.tick;
  h.ticks(f, 3);
  assert.deepEqual(fades(f).at(-1), [from + 3, "out"]); // 2288 / 2075
  h.tick(f);
  assert.ok(f.player.getPrivateArea());
  h.tick(f); // 2290 / 2077
  assert.equal(f.player.getPrivateArea(), null);
  assert.deepEqual(at(f), [2950, 5769]);
  assert.equal(f.player.getPacketSender().getVarbit(MINIMAP_VARBIT), 0);
  assert.equal(held(f), true, "held until the scroll");
  h.ticks(f, 2);
  assert.equal(h.stage(f), STAGE_GUARDIAN_DEAD);
  h.tick(f); // 2293 / 2080
  assert.equal(reached(f, MAIN_VARBIT, 120), from + 8);
  assert.deepEqual(fades(f).at(-1), [from + 8, "in"]);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.equal(held(f), false);
  assert.equal(f.player.getInventory().getAmount(995), 2000);
  assert.ok(f.calls.some((c) => c.name === "sendItemOnInterfaces" && c.args[1] === STEAK_SANDWICH && c.args[2] === 400));
});

test("logging out between the exit and the reward leaves the ending to do again, and pays nothing yet", async (t) => {
  const f = await ending(t);
  h.ticks(f, 6);
  logout(f);
  f.player.setRegistered(false);
  h.ticks(f, 4);
  assert.equal(h.stage(f), STAGE_GUARDIAN_DEAD);
  assert.equal(f.player.getInventory().getAmount(995), 0);
  f.player.setRegistered(true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.ok(f.player.getPrivateArea(), "back in the room with Willow's bag");
});
