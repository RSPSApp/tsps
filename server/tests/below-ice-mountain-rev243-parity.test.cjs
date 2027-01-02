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
  assert.ok(!f.player.getPrivateArea());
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
  assert.ok(!f.player.getPrivateArea());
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

// The scenes' own state. `view`: FOV clamp, draw distance override, area-sound volume and override, tabs hidden (6719 = 2).
const view = (f) => { const s = f.player.getPacketSender(); const config = (id) => f.calls.findLast((c) => c.name === "sendConfig" && c.args[0] === id)?.args[1] ?? 0;
  return [s.getVarbit(4606), s.getVarbit(18141), config(5589), config(5588), s.getVarbit(MINIMAP_VARBIT)]; };
const IN_SCENE = [1, 1, 25, 1, 2], OUT = [0, 0, 0, 0, 0];
/** Every song the client is sent from here on. */
function songs(f) {
  const { encodePlaySong } = require("../dist/net/protocol/ClientProtocol"), fades = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
  const sample = encodePlaySong(0x1234, fades), at = sample.indexOf(Buffer.from([0x12, 0x34])), session = f.player.getSession(), sent = [];
  assert.ok(at > 0);
  const send = session.sendClientPacket;
  session.sendClientPacket = function (packet, ...rest) { if (packet?.[0] === sample[0] && packet.length === sample.length) sent.push(packet.readUInt16BE(at)); return send.call(this, packet, ...rest); };
  return sent;
}
const closes = (f) => { const sender = f.player.getPacketSender(), close = sender.closeSubInterface.bind(sender); f.closed = [];
  sender.closeSubInterface = (uid) => { if (uid === FADE_UID) f.closed.push(f.tick); return close(uid); }; };
/** Reads on, taking `picks` from the menus, until `text` is up. */
async function readTo(f, text, picks = []) {
  for (let i = 0; i < 900; i++) {
    const shown = h.shown(f);
    if (shown?.text.startsWith(text)) return;
    if (shown?.who === "menu") { const { options } = h.MultiChatboxPrompt.getPending(f.player); await h.choose(f, options.find((o) => picks.some((p) => o.startsWith(p))) ?? options[0]); }
    else if (shown && shown.text !== "") await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`no "${text}"`);
}

test("the workout has its own view and one song, whatever part of Varrock it is built from", async (t) => {
  const f = h.actor(t, { stage: 1, at: [3075, 3438, 0], attributes: { [RECRUIT + "checkal"]: 10 }, done: [] });
  h.ticks(f, 2);
  const heard = songs(f);
  h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, ATLAS, "Below Ice Mountain", "checkal-the-strongman-talking-to-atlas",
    (steps) => steps.at(-1).options[0].steps);
  await readTo(f, "If you want to become a strongman");
  assert.deepEqual(view(f), IN_SCENE); // 47c392ab 673
  h.ticks(f, 190);
  assert.deepEqual(heard, [689]); // nothing else between 673 and 915, nor between 345 and 568 in rsprox.net 1636
  assert.deepEqual(f.messages.filter(({ text }) => /new music track/.test(text)).slice(-1).map(({ text }) => /Barbarian Workout/.test(text)), [true]);
});

test("Burntof's room is left at 5 under the black, and the inn fades in at 8", async (t) => {
  const f = h.actor(t, { stage: 1, at: [2956, 3368, 0], attributes: { [RECRUIT + "burntof"]: 15 }, done: [] });
  closes(f);
  h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, 10659, "Below Ice Mountain", "burntof-master-of-explosives-rock-paper-scissors");
  await readTo(f, "Thanksh Tina");
  assert.deepEqual(view(f), IN_SCENE); // 47c392ab 1574
  await h.continueLine(f);
  const from = f.tick; // 1680
  f.closed.length = 0;
  h.ticks(f, 4);
  assert.deepEqual(fades(f).at(-1), [from + 3, "out"]); // 1683
  assert.ok(f.player.getPrivateArea());
  h.tick(f); // 1685
  assert.ok(!f.player.getPrivateArea());
  assert.deepEqual(at(f), [2956, 3368]);
  assert.deepEqual(view(f), OUT);
  assert.equal(held(f), true);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  h.ticks(f, 3); // 1688
  assert.deepEqual(fades(f).at(-1), [from + 8, "in"]);
  assert.equal(held(f), false);
  assert.match(h.shown(f).text, /that's Burntof recruited|that's everyone/);
  assert.deepEqual(f.closed, [], "the fade in is not cut off");
  h.ticks(f, 2);
  assert.deepEqual(f.closed, [from + 10]);
});

test("the view is back 2 ticks after the crew has run, the Guardian at 5", async (t) => {
  const everyone = Object.fromEntries(["checkal", "marley", "burntof"].map((name) => [RECRUIT + name, 40]));
  const f = h.actor(t, { stage: 2, at: [2995, 3495, 0], attributes: everyone, done: [] });
  closes(f);
  h.ticks(f, 2);
  const heard = songs(f);
  h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, 10655, "Below Ice Mountain", "the-ruins-of-camdozaal-talking-to-willow");
  await readTo(f, "Hmm...", ["Yes"]);
  assert.deepEqual(view(f), IN_SCENE); // 1832
  assert.deepEqual(heard, [], "the mountain's song plays on while Marley disarms the trap"); // 1832, 1975
  await readTo(f, "Wow, this place is amazing");
  assert.deepEqual(heard, [691]); // 2017
  await readTo(f, "I can't believe they ran so quickly");
  await h.continueLine(f);
  const from = f.tick, teleport = () => h.PM.callArea(f.player.getPrivateArea(), "canTeleport", f.player, 0); // 2165
  f.closed.length = 0;
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "an empty box");
  h.tick(f);
  assert.deepEqual(view(f), IN_SCENE);
  h.tick(f); // 2167; 2173 in rsprox.net 1636
  assert.deepEqual(view(f), OUT);
  assert.equal(held(f), true);
  assert.equal(teleport(), false, "nobody leaves before the fight, held and in the dark");
  h.ticks(f, 3); // 2170
  assert.deepEqual(fades(f).at(-1), [from + 5, "in"]);
  assert.equal(held(f), false);
  assert.notEqual(teleport(), false);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  h.ticks(f, 2); // 2172
  assert.deepEqual(f.closed, [from + 7]);
});

test("a death in the middle of a scene takes its view away, and the next scene has it again", async (t) => {
  const workout = (f) => h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, ATLAS, "Below Ice Mountain",
    "checkal-the-strongman-talking-to-atlas", (steps) => steps.at(-1).options[0].steps);
  const die = (f) => {
    assert.deepEqual(view(f), IN_SCENE);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 12);
    assert.ok(!f.player.getPrivateArea());
    assert.deepEqual(view(f), OUT);
    assert.equal(held(f), false);
  };
  const f = h.actor(t, { stage: 1, at: [3075, 3438, 0], attributes: { [RECRUIT + "checkal"]: 10 }, done: [] });
  workout(f);
  await readTo(f, "If you want to become a strongman");
  h.ticks(f, 20);
  die(f);
  f.player.moveTo(new h.core.Location(3075, 3438, 0));
  h.ticks(f, 2);
  workout(f);
  await readTo(f, "If you want to become a strongman");
  assert.deepEqual(view(f), IN_SCENE);

  const everyone = Object.fromEntries(["checkal", "marley", "burntof"].map((name) => [RECRUIT + name, 40]));
  const g = h.actor(t, { stage: 2, at: [2995, 3495, 0], attributes: everyone, done: [] });
  h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), g.player, 10655, "Below Ice Mountain", "the-ruins-of-camdozaal-talking-to-willow");
  await readTo(g, "I can't believe they ran", ["Yes"]);
  die(g);
});

/** The entrance's story up to `text`, from Willow's question. */
async function entrance(t, text) {
  const everyone = Object.fromEntries(["checkal", "marley", "burntof"].map((name) => [RECRUIT + name, 40]));
  const f = h.actor(t, { stage: 2, at: [2995, 3495, 0], attributes: everyone, done: [] });
  h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, 10655, "Below Ice Mountain", "the-ruins-of-camdozaal-talking-to-willow");
  await readTo(f, text, ["Yes"]);
  return f;
}
const free = (f, label) => { const sender = f.player.getPacketSender();
  assert.deepEqual(view(f), OUT, label);
  assert.equal(held(f), false);
  assert.equal(f.player.isUntargetable(), false);
  assert.equal(sender.getSubInterfaceAt(FADE_UID), undefined, "no black left over the screen");
  assert.equal(sender.cameraState.mode, "follow"); };
const LUMBRIDGE = [3222, 3218];

test("the hall's song starts with the fade in, not under the black", async (t) => {
  const f = await workout(t), heard = songs(f);
  await h.continueLine(f); // 47c392ab 910, 6e92e721 887
  h.ticks(f, 4);
  assert.deepEqual(heard, []);
  h.tick(f); // 915 / 892
  assert.deepEqual(heard, [141]);
});

test("a teleport under way as the Guardian falls lands without the scene's black", async (t) => {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler"), { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
  const f = await entrance(t, "I can't believe they ran so quickly");
  await h.continueLine(f);
  h.ticks(f, 8);
  let guardian;
  f.player.getPrivateArea().entities.forEach((entity) => { if (entity.isNpc?.() && entity.getId() === 10654) guardian = entity; });
  const home = new h.core.Location(...LUMBRIDGE, 0);
  assert.equal(TeleportHandler.checkReqs(f.player, home, 20), true);
  TeleportHandler.teleport(f.player, home, TeleportType.NORMAL, false);
  h.PM.emitNpcDeath({ npc: guardian, npcId: 10654, killer: f.player });
  h.ticks(f, 1);
  assert.equal(h.stage(f), STAGE_GUARDIAN_DEAD);
  h.ticks(f, 12);
  assert.deepEqual(at(f), LUMBRIDGE);
  free(f);
});

test("a scene cut short lets go of the player, who logs out where they are", async (t) => {
  for (const [text, continues] of [["Now to disarm it", 0], ["Wow, this place is amazing", 0], ["I can't believe they ran so quickly", 1]]) for (const out of ["death", "move"]) {
    const f = await entrance(t, text);
    if (continues) await h.continueLine(f);
    if (out === "death") { f.player.setHitpoints(0); f.player.appendDeath(); }
    else f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
    h.ticks(f, 12);
    free(f);
    assert.equal(f.player.getNpcTransformationId(), -1, `${text}, ${out}: no longer Marley`);
    assert.deepEqual(at(f), LUMBRIDGE);
    logout(f);
    assert.deepEqual(at(f), LUMBRIDGE, `${text}, ${out}`);
  }
});

test("logging out in the middle of the scene inside still saves the entrance", async (t) => {
  const f = await entrance(t, "Wow, this place is amazing");
  logout(f);
  assert.deepEqual(at(f), [2996, 3494]);
});

test("a teleport out of the ending, resumed after a login, lands without its black or its camera", async (t) => {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler"), { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
  const home = new h.core.Location(...LUMBRIDGE, 0);
  for (const wait of [0, 1]) {
    const f = h.actor(t, { stage: STAGE_GUARDIAN_DEAD, at: [2950, 5769, 0], done: [] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.ok(f.player.getPrivateArea());
    play(f, RAMARNO, "finishing-up", "Bless my beard...");
    await h.continueLine(f);
    h.ticks(f, wait);
    assert.equal(TeleportHandler.checkReqs(f.player, home, 20), true);
    TeleportHandler.teleport(f.player, home, TeleportType.NORMAL, false);
    h.ticks(f, 14);
    assert.deepEqual(at(f), LUMBRIDGE);
    free(f);
    assert.equal(h.stage(f), STAGE_GUARDIAN_DEAD, "the ending is there to do again");
  }
});

// The ways into the scenes: the fade out where the player stands, the room under the black, the fade in, the first line.
const START = { workout: { spot: [3075, 3438, 0], state: { [RECRUIT + "checkal"]: 10 }, stage: 1,
  open: (f) => h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, ATLAS, "Below Ice Mountain", "checkal-the-strongman-talking-to-atlas",
    (steps) => steps.at(-1).options[0].steps) },
rps: { spot: [2956, 3368, 0], state: { [RECRUIT + "burntof"]: 15 }, stage: 1,
  open: (f) => h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, 10659, "Below Ice Mountain", "burntof-master-of-explosives-rock-paper-scissors") },
entrance: { spot: [2995, 3495, 0], state: Object.fromEntries(["checkal", "marley", "burntof"].map((name) => [RECRUIT + name, 40])), stage: 2,
  open: (f) => h.QuestRuntime.startTranscript(h.PM.createApi("BelowIceMountainRev243"), f.player, 10655, "Below Ice Mountain", "the-ruins-of-camdozaal-talking-to-willow") } };
/** A player at the tick one of them begins: the last Continue or answer before the fade out. `first`: what they did before the talk. */
async function begin(t, name, first) {
  const { spot, state, stage, open } = START[name];
  const f = h.actor(t, { stage, at: spot, attributes: state, done: [] });
  h.ticks(f, 2);
  await first?.(f);
  open(f);
  for (let i = 0; i < 40 && !fades(f).length; i++) {
    const shown = h.shown(f);
    if (shown?.who === "menu") { const { options } = h.MultiChatboxPrompt.getPending(f.player); await h.choose(f, options.find((o) => o.startsWith("Yes")) ?? options[0]); }
    else if (shown && shown.text !== "") await h.continueLine(f);
    else h.tick(f);
  }
  assert.deepEqual(fades(f).map(([, way]) => way), ["out"]);
  f.from = fades(f)[0][0];
  f.spot = spot.slice(0, 2);
  assert.equal(f.tick, f.from);
  f.shots = cameraMoves(f);
  return f;
}
/** Ticks since the fade out at which the camera is put somewhere. */
function cameraMoves(f) {
  const sender = f.player.getPacketSender(), send = sender.sendCameraMoveTo.bind(sender), moves = [];
  sender.sendCameraMoveTo = (...args) => { moves.push(f.tick - f.from); return send(...args); };
  return moves;
}

// Ticks from the fade out (47c392ab; 6e92e721): workout 670, 673, -, 678; 649, 652, 654, 656. Rock-paper-scissors 1571, 1574, 1576, 1577;
// 1424, 1427, 1429, 1430. Entrance 1829, 1832, 1834, 1836; 1653, 1656, 1658, 1660. In 47c392ab the workout's map was a tick longer in loading.
for (const [name, line, text] of [["workout", 7, "If you want to become a strongman"], ["rps", 6, "The rulesh are ash followsh"], ["entrance", 7, "Right, that's everyone gathered"]]) {
  test(`${name}: the room opens 3 ticks after the fade out, and shows at 5`, async (t) => {
    const f = await begin(t, name);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "an empty box");
    for (let tick = 0; tick < 3; tick++) {
      assert.ok(!f.player.getPrivateArea(), `still outside at ${tick}`);
      assert.deepEqual(at(f), f.spot);
      assert.deepEqual(view(f), OUT);
      assert.equal(held(f), true);
      h.tick(f);
    }
    assert.ok(f.player.getPrivateArea());
    assert.deepEqual(view(f), IN_SCENE);
    assert.equal(fades(f).length, 1, "under the black");
    h.ticks(f, 2);
    assert.deepEqual(fades(f).slice(1), [[f.from + 5, "in"]]);
    assert.deepEqual(f.shots, [5]);
    const before = f.said.length;
    h.ticks(f, line - 6);
    assert.equal(f.said.length, before);
    h.tick(f);
    assert.equal(f.tick, f.from + line);
    assert.ok(h.shown(f).text.startsWith(text), h.shown(f).text);
  });

  test(`${name}: a player taken away before the room opens is let go, and can start again`, async (t) => {
    const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler"), { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
    const home = new h.core.Location(...LUMBRIDGE, 0);
    for (const wait of [0, 1, 2]) for (const out of ["death", "move", "teleport", "push"]) {
      const f = await begin(t, name), label = `${out} at ${wait}`;
      h.ticks(f, wait);
      assert.equal(TeleportHandler.checkReqs(f.player, home, 20), false, "held, a player casts nothing");
      if (out === "death") { f.player.setHitpoints(0); f.player.appendDeath(); }
      else if (out === "move") f.player.moveTo(home);
      else if (out === "teleport") TeleportHandler.teleport(f.player, home, TeleportType.NORMAL, false); // one that asks nobody
      else f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 1, 0));
      if (out === "push") { h.tick(f); f.player.setForceMovement(null); }
      h.ticks(f, 14);
      free(f, label);
      assert.ok(!f.player.getPrivateArea(), label);
      if (out !== "push") assert.deepEqual(at(f), LUMBRIDGE, label);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, label);
      assert.equal(f.player.getAttribute("below-ice-mountain:scene") || f.player.getAttribute("below-ice-mountain:training") || 0, 0, label);
      assert.deepEqual(fades(f).map(([, way]) => way), ["out"], label);
      if (wait !== 1) continue;
      f.player.moveTo(new h.core.Location(...f.spot, 0));
      h.ticks(f, 2);
      START[name].open(f);
      for (let i = 0; i < 40 && !f.player.getPrivateArea(); i++) {
        const shown = h.shown(f);
        if (shown?.who === "menu") await h.choose(f, h.MultiChatboxPrompt.getPending(f.player).options.find((o) => o.startsWith("Yes")));
        else if (shown && shown.text !== "") await h.continueLine(f);
        else h.tick(f);
      }
      assert.ok(f.player.getPrivateArea(), `${label}: it starts again`);
    }
  });
}

test("rock-paper-scissors starts without a sound", async (t) => {
  const f = await begin(t, "rps"), sender = f.player.getPacketSender(), send = sender.sendSound.bind(sender), heard = [];
  sender.sendSound = (...args) => { heard.push(args[0]); return send(...args); };
  h.ticks(f, 6); // none in 47c392ab 1571 to 1577, 6e92e721 1424 to 1430, 0a5a5e4d 16833 to 16838
  assert.deepEqual(heard, []);
});

test("the Guardian lies in the hall as rubble until it wakes", async (t) => {
  const f = await passOn(t, "Alright guys"); // 6e92e721 1832 to 1944, 47c392ab 2017 to 2138
  h.ticks(f, 2);
  const arena = f.player.getPrivateArea(), { World } = h.core; // one still queued for its first tick counts
  const lies = () => [10666, 10665].map((id) => [...World.getNpcs(), ...World.getAddNPCQueue()].filter((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player).length);
  assert.deepEqual(lies(), [0, 0]);
  h.tick(f);
  assert.deepEqual(lies(), [1, 0]);
  assert.ok(arena.guardianRubble.getLocation().equals(arena.sourceTile(2952, 5778)));
  for (let i = 0; i < 400 && lies()[1] === 0; i++) { const shown = h.shown(f); if (shown && shown.text !== "") await h.continueLine(f); else h.tick(f); }
  assert.deepEqual(lies(), [0, 1]);
});

test("a click on the NPC goes unanswered in the black before the room", async (t) => {
  const f = await begin(t, "workout"), atlas = h.spawn(f, ATLAS, [3076, 3438, 0]); // 47c392ab 671 and 673
  const before = f.said.length, click = async () => { await f.connection.dispatch([{ type: "npc_option", index: atlas.getIndex(), clickType: 1 }]); h.tick(f); };
  await click();
  await click();
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  assert.equal(f.said.length, before);
  h.tick(f);
  assert.ok(f.player.getPrivateArea());
});

test("a paid session costs 25,000 coins once its room opens, and nothing when it does not", async (t) => {
  const replay = async (coins) => {
    const f = h.actor(t, { stage: 1, at: [3075, 3438, 0], attributes: { [RECRUIT + "checkal"]: 20, [RECRUIT + "atlas-sessions"]: 1 }, done: [] });
    f.player.getInventory().adds(995, coins);
    const event = { player: f.player, npcId: ATLAS, stepId: "zwa0Ry" };
    h.PM.emitCustomEvent("npc-dialogue:action", event);
    return f;
  };
  const coins = (f) => f.player.getInventory().getAmount(995);
  const played = await replay(60000);
  h.ticks(played, 2);
  assert.equal(coins(played), 60000);
  h.tick(played);
  assert.ok(played.player.getPrivateArea());
  h.ticks(played, 3);
  assert.equal(coins(played), 35000);
  const moved = await replay(60000);
  h.tick(moved);
  moved.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
  h.ticks(moved, 8);
  assert.equal(coins(moved), 60000);
  free(moved);
  const spent = await replay(25000);
  h.tick(spent);
  spent.player.getInventory().deleteNumber(995, 1);
  h.ticks(spent, 8);
  assert.equal(coins(spent), 24999);
  assert.ok(!spent.player.getPrivateArea());
  free(spent);
});

// A trade answered in the black. Nobody in a recording does it; before the wait was there the player was in their own room by then.
const { TRADING, NONE } = require("../dist/game/model/PlayerStatus").PlayerStatus, TRADE_WITH = 2, TRADE_SCREEN = 335;
/** `f` clicks Trade with on a player beside them, who has not answered yet. */
async function askToTrade(t, f) {
  const [x, y] = at(f), other = h.actor(t, { at: [x, y - 1, 0], done: [] });
  h.ticks(other, 2);
  for (const [one, two] of [[f, other], [other, f]]) one.player.getLocalPlayers().push(two.player);
  await f.connection.dispatch([{ type: "player_option", index: other.player.getIndex(), option: TRADE_WITH }]);
  h.tick(f);
  assert.ok(f.messages.some(({ text }) => text === "Sending trade offer..."));
  return other;
}
async function answerTrade(f, other) {
  await other.connection.dispatch([{ type: "player_option", index: f.player.getIndex(), option: TRADE_WITH }]);
  other.connection.processTurnPackets();
  h.core.TaskManager.processWalkTo(other.player.getIndex());
  for (const { player } of [f, other]) assert.deepEqual([player.getStatus(), player.getInterfaceId()], [TRADING, TRADE_SCREEN]);
}
const unmarked = (f, label) => assert.equal(f.player.getAttribute("below-ice-mountain:scene") || f.player.getAttribute("below-ice-mountain:training") || 0, 0, label);
/** The trade is still up once the room would have opened, and the player is free of the scene, before it closes and after. */
async function keepsTheTrade(f, other, closer, label) {
  h.ticks(f, 4);
  for (const { player } of [f, other]) assert.deepEqual([player.getStatus(), player.getInterfaceId()], [TRADING, TRADE_SCREEN], label);
  const let_go = () => { free(f, label); unmarked(f, label); assert.ok(!f.player.getPrivateArea(), label); assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, label); };
  let_go();
  await closer.connection.dispatch([{ type: "interface_close" }]);
  closer.connection.processTurnPackets();
  h.ticks(f, 10);
  for (const { player } of [f, other]) assert.deepEqual([player.getStatus(), player.getInterfaceId()], [NONE, -1], label);
  let_go();
  assert.deepEqual(at(f), f.spot, label);
}

for (const name of ["rps", "entrance"]) {
  test(`${name}: a trade answered in the black keeps its player out of the scene, which can start again`, async (t) => {
    for (const wait of [0, 1, 2]) for (const own of [true, false]) {
      let other;
      const f = await begin(t, name, async (asker) => { other = await askToTrade(t, asker); }), label = `answered at ${wait}, closed by ${own ? "the player" : "the other"}`;
      h.ticks(f, wait);
      await answerTrade(f, other);
      await keepsTheTrade(f, other, own ? f : other, label);
      assert.deepEqual(fades(f).map(([, way]) => way), ["out"], label);
      START[name].open(f);
      for (let i = 0; i < 40 && !f.player.getPrivateArea(); i++) {
        const shown = h.shown(f);
        if (shown?.who === "menu") await h.choose(f, h.MultiChatboxPrompt.getPending(f.player).options.find((o) => o.startsWith("Yes")));
        else if (shown && shown.text !== "") await h.continueLine(f);
        else h.tick(f);
      }
      assert.ok(f.player.getPrivateArea(), `${label}: it starts again`);
    }
  });
}

test("a trade answered in the black before a paid session costs no coins, and gives no session and no task", async (t) => {
  for (const wait of [0, 1, 2]) for (const own of [true, false]) {
    const f = h.actor(t, { stage: 1, at: [3075, 3438, 0], attributes: { [RECRUIT + "checkal"]: 20, [RECRUIT + "atlas-sessions"]: 1 }, done: [] });
    f.player.getInventory().adds(995, 60000);
    h.ticks(f, 2);
    f.spot = at(f);
    const other = await askToTrade(t, f), tasks = [], label = `answered at ${wait}, closed by ${own ? "the player" : "the other"}`;
    const emit = h.PM.emitCustomEvent;
    h.PM.emitCustomEvent = function (event, ...rest) { if (event === "league:complete-task") tasks.push(rest[0].id); return emit.call(this, event, ...rest); };
    try {
      h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: ATLAS, stepId: "zwa0Ry" });
      h.ticks(f, wait);
      await answerTrade(f, other);
      await keepsTheTrade(f, other, own ? f : other, label);
    } finally { h.PM.emitCustomEvent = emit; }
    assert.equal(f.player.getInventory().getAmount(995), 60000, label);
    assert.deepEqual(tasks, [], label);
    assert.equal(f.player.getAttribute(RECRUIT + "atlas-sessions"), 1, label);
  }
});

test("a trade answered and closed again in the black does not stop the scene", async (t) => {
  let other;
  const f = await begin(t, "rps", async (asker) => { other = await askToTrade(t, asker); });
  await answerTrade(f, other);
  await other.connection.dispatch([{ type: "interface_close" }]);
  other.connection.processTurnPackets();
  h.ticks(f, 6);
  assert.ok(f.player.getPrivateArea());
  assert.match(h.shown(f).text, /^The rulesh are ash followsh/);
});

/** Reads the entrance up to `text`, continues it, and gives the tick of that fade out. */
async function passOn(t, text) {
  const f = await entrance(t, text);
  const count = fades(f).length;
  for (let i = 0; i < 6 && fades(f).length === count; i++) await h.continueLine(f);
  f.from = fades(f).at(-1)[0];
  assert.equal(f.tick, f.from);
  f.shots = cameraMoves(f);
  return f;
}

test("inside the entrance the passage opens at 2, shows at 4, and Marley speaks at 6", async (t) => {
  const f = await passOn(t, "Try not to die"); // 47c392ab 1973 to 1979, 6e92e721 1789 to 1795
  const scene = f.player.getPrivateArea(), before = f.player.getLocation().clone(), template = scene.template.tick;
  h.tick(f);
  assert.ok(f.player.getLocation().equals(before));
  assert.equal(scene.template.tick, template);
  h.tick(f);
  assert.notEqual(scene.template.tick, template);
  assert.ok(f.player.getLocation().equals(scene.sourceTile(2952, 5763)));
  assert.equal(f.player.getNpcTransformationId(), 10662);
  assert.equal(fades(f).at(-1)[1], "out");
  h.ticks(f, 2);
  assert.deepEqual(fades(f).at(-1), [f.from + 4, "in"]);
  assert.deepEqual(f.shots, [4]);
  h.tick(f);
  assert.equal(h.shown(f)?.text || "", "");
  h.tick(f);
  assert.match(h.shown(f).text, /^Right, let's see what hidden surprises/);
});

test("the hall opens at 2, its crew and song come at 3, it shows at 5, and the player speaks at 7", async (t) => {
  const f = await passOn(t, "Alright guys"); // 6e92e721 1829 to 1836
  const heard = songs(f), old = f.player.getPrivateArea();
  assert.equal(h.stage(f), 3);
  h.tick(f);
  assert.ok(f.player.getPrivateArea() === old);
  h.tick(f);
  const arena = f.player.getPrivateArea();
  assert.ok(arena && arena !== old);
  assert.equal(old.isDestroyed(), true);
  assert.ok(f.player.getLocation().equals(arena.sourceTile(2953, 5769)));
  assert.ok(f.player.getPacketSender().getSubInterfaceAt(FADE_UID), "still black");
  assert.deepEqual([held(f), view(f)], [true, IN_SCENE]);
  assert.deepEqual(heard, []);
  h.tick(f);
  assert.deepEqual(heard, [691]);
  assert.equal(arena.crew.length, 4);
  h.ticks(f, 2);
  assert.deepEqual(fades(f).at(-1), [f.from + 5, "in"]);
  assert.deepEqual(f.shots, [3, 5]);
  h.ticks(f, 2);
  assert.equal(f.tick, f.from + 7);
  assert.match(h.shown(f).text, /^Wow, this place is amazing/);
});

test("12063 is 30 as \"Alright guys!\" appears, and the hall fades out after it: 47c392ab 2009 and 2013, 6e92e721 1825 and 1829, 0a5a5e4d 17279 and 17283", async (t) => {
  const f = await passOn(t, "Alright guys"); // the ticks between the two are the player's reading time
  const line = f.said.find(({ text }) => text.startsWith("Alright guys!")).tick;
  const value = (tick) => varbits(f, MAIN_VARBIT).findLast(([sent]) => sent <= tick)?.[1];
  assert.deepEqual([value(line - 1), value(line)], [25, 30]);
  assert.ok(f.from > line);
  assert.deepEqual(fades(f).at(-1), [f.from, "out"]);
});

test("a player taken away between two rooms of the entrance is let go", async (t) => {
  for (const text of ["Try not to die", "Alright guys"]) for (const wait of [0, 1, 2, 3]) for (const out of ["death", "move"]) {
    const f = await passOn(t, text), label = `${text}, ${out} at ${wait}`;
    h.ticks(f, wait);
    if (out === "death") { f.player.setHitpoints(0); f.player.appendDeath(); }
    else f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
    h.ticks(f, 14);
    free(f, label);
    assert.deepEqual(at(f), LUMBRIDGE, label);
    assert.ok(!f.player.getPrivateArea(), label);
    assert.equal(f.player.getNpcTransformationId(), -1, label);
  }
});
