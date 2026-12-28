// Run after `yarn build`: node --test tests/enlightened-journey-rsprox-parity.test.cjs
//
// Enlightened Journey against public recordings on normal worlds (docs/quests/enlightened-journey/README.md lists
// them). Real packets, every plugin, the real transcripts; songs and jingles are read from the packets themselves.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { MODES, ownSong } = require("./helpers/own-song.cjs");
const { encodePlaySong, encodePlayJingle } = require("../dist/net/protocol/ClientProtocol");

const AUGUSTE = 4715;
const AUGUSTE_AT = [2810, 3356, 0], BESIDE = [2809, 3355, 0];
const TEST_JINGLE = 116, SILENCE = 147;
const FLAGS = "quest.enlightened_journey.flags";
/** The recorded flight (docs: rev 242 capture ticks 2001-2099): sandbags, logs, relax, tug, emergency tug. */
const FLIGHT = "S1 L1 R9 E1 R2 N1 R5 L1 R1 L1 R10 L1 R12 E1 N1 R3 L1 R4 N1";
const CONTROLS = { S: "zep_btn_sandbags", L: "zep_btn_logs", R: "zep_btn_relax", N: "zep_btn_tug", E: "zep_btn_tug_emerg" };
let I;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([[2808, 3355], [2938, 3421]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

/** An actor by Auguste, with the songs and jingles its client is sent in `f.music`: [tick, kind, id, the song's fades]. */
function actor(t, options) {
  const f = h.actor(t, { at: BESIDE, done: [], ...options });
  f.music = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  const SONG = encodePlaySong(0)[0], JINGLE = encodePlayJingle(0)[0];
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === SONG) f.music.push([f.tick, "song", ...[10, 8, 6, 4, 2].map((back) => packet.readUInt16BE(packet.length - back))]);
    if (packet[0] === JINGLE) f.music.push([f.tick, "jingle", packet.readUInt16BE(packet.length - 5)]);
    return send(packet, ...rest);
  };
  return f;
}

/** Continues lines and answers menus with `picks` until `until` shows. */
async function playTo(f, until, picks = []) {
  const left = [...picks];
  for (let i = 0; i < 120; i++) {
    const line = h.shown(f);
    if (line?.text === until) return;
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, left.shift());
    else await h.continueLine(f);
  }
  assert.fail(`never shown: ${until}; said ${JSON.stringify(f.said.slice(-4))}`);
}

// Recording bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1337 and 1398: song 147 with no fades, then jingle 116.
for (const [name, stage, items, picks, last] of [
  ["first", 20, () => [I.ORIGAMI_BALLOON], [], "We're doomed."],
  ["second", 40, () => [I.PAPYRUS, I.PAPYRUS, I.POTATOES_10_], ["Yes, I have them here."], "Well, that went down like a lead balloon."],
]) {
  test(`the ${name} experiment: silence under the test jingle, and Entrana's music back once the screen has cleared`, async (t) => {
    const f = actor(t, { stage, items: items() });
    h.ticks(f, 3);
    const entrana = f.music.findLast(([, kind]) => kind === "song")?.[2];
    assert.ok(entrana > 0 && entrana !== SILENCE, JSON.stringify(f.music));
    f.music.length = 0;
    await h.talk(f, h.spawn(f, AUGUSTE, AUGUSTE_AT));
    await playTo(f, last, picks);
    assert.deepEqual(f.music.map(([, ...sent]) => sent), [["song", SILENCE, 0, 0, 0, 0], ["jingle", TEST_JINGLE]]);
    assert.equal(f.music[0][0], f.music[1][0], "on one tick");
    f.music.length = 0;
    await h.continueLine(f);
    const cleared = [];
    const sender = f.player.getPacketSender(), close = sender.closeSubInterfaceMount.bind(sender);
    sender.closeSubInterfaceMount = (mount) => { cleared.push(f.tick); return close(mount); };
    h.ticks(f, 20);
    assert.deepEqual(f.music.map(([, kind, id]) => [kind, id]), [["song", entrana]], "once");
    assert.equal(f.music[0][0], cleared[0], "with the fade's overlay closing (ticks 1374, 1427)");
  });
}

for (const mode of MODES) {
  test(`a test flight leaves the player's own song on in ${mode} mode`, async (t) => {
    const f = actor(t, { stage: 20, items: [I.ORIGAMI_BALLOON] });
    h.ticks(f, 3);
    const check = ownSong(f.player, mode);
    await h.talk(f, h.spawn(f, AUGUSTE, AUGUSTE_AT));
    await playTo(f, "We're doomed.");
    await h.continueLine(f);
    h.ticks(f, 20);
    check(TEST_JINGLE);
  });
}

// The same recording, tick 2192; nothing brings the island's music back before the player leaves (tick 2207).
test("the basket: silence under the test jingle, and no music back with the scene's end", async (t) => {
  const f = actor(t, { stage: 80, items: Array(12).fill(I.WILLOW_BRANCH), attributes: { [FLAGS]: 63 } });
  h.ticks(f, 3);
  f.music.length = 0;
  h.QuestRuntime.startTranscript(h.PM.createApi("EnlightenedJourneyTest"), f.player, AUGUSTE, "Enlightened Journey", "making-the-basket-frame");
  await h.continueLine(f);
  h.ticks(f, 30);
  assert.equal(h.stage(f), 90);
  assert.deepEqual(f.music.map(([, ...sent]) => sent), [["song", SILENCE, 0, 0, 0, 0], ["jingle", TEST_JINGLE]]);
});

/** Continues Auguste's landing talk to the completion scroll. */
async function finishQuest(f) {
  await h.talk(f, h.spawn(f, AUGUSTE, [2940, 3420, 0]));
  for (let i = 0; i < 40 && h.stage(f) !== 200; i++) await (h.shown(f) ? h.continueLine(f) : h.tick(f));
  h.ticks(f, 3);
}

// Recording bcc1c3e9 tick 2712: if_setobject zep_bomber_cap 400, if_setposition 76,128, jingle 152, the cap before the jacket.
test("the end: the scroll's bomber cap at its recorded size and place, the lines, the jingle, the cap then the jacket", async (t) => {
  const f = actor(t, { stage: 100, at: [2939, 3420, 0] });
  const sender = f.player.getPacketSender(), place = sender.sendInterfacePosition.bind(sender), places = [];
  sender.sendInterfacePosition = (...args) => { places.push(args); return place(...args); };
  const jingle = sender.sendJingle.bind(sender), jingles = [];
  sender.sendJingle = (...args) => { jingles.push(args); return jingle(...args); };
  await finishQuest(f);
  assert.equal(h.stage(f), 200);
  const model = (153 << 16) | 5;
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === model).map(({ args }) => args), [[model, I.BOMBER_CAP, 400]]);
  assert.deepEqual(jingles, [[152, 6325]]);
  assert.deepEqual(places.filter(([uid]) => uid === model), [[model, 76, 128]]);
  assert.ok(f.music.some(([, kind, id]) => kind === "jingle" && id === 152), JSON.stringify(f.music));
  const lines = f.calls.filter(({ name, args }) => name === "sendString" && args[1] >> 16 === 153 && (args[1] & 0xffff) >= 9 && args[0]).map(({ args }) => args[0]);
  assert.deepEqual(lines, ["1 Quest Point", "4,000 Firemaking XP", "3,000 Farming XP", "2,000 Crafting XP", "1,500 Woodcutting XP", "Balloon Transport Access"]);
  assert.deepEqual(f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => item.getId()), [I.BOMBER_CAP, I.BOMBER_JACKET]);
});

// Wiki, Transcript:Auguste: "If the player is wearing them: I can't combine them if you are wearing them."
test("the cap and goggles: worn, Auguste refuses; carried, he makes them one", async (t) => {
  const COMBINE = "Could you combine my cap and goggles?";
  const asked = async (f) => {
    const said = await h.converse(f, () => h.talk(f, h.spawn(f, AUGUSTE, AUGUSTE_AT)), [COMBINE]);
    return said.at(-1);
  };
  const attributes = { "quest.enlightened_journey.return_check": 1 };
  for (const [slot, worn, carried] of [["HEAD_SLOT", I.BOMBER_CAP, I.GNOME_GOGGLES], ["HEAD_SLOT", I.GNOME_GOGGLES, I.BOMBER_CAP]]) {
    const f = actor(t, { stage: 200, items: [carried, I.BOMBER_JACKET], attributes });
    f.player.getEquipment().setItem(h.core.Equipment[slot], new h.core.Item(worn, 1));
    assert.equal(await asked(f), "Auguste: I can't combine them if you are wearing them.");
    assert.equal(f.player.getInventory().getAmount(carried), 1);
    assert.equal(f.player.getInventory().getAmount(I.CAP_AND_GOGGLES), 0);
  }
  const g = actor(t, { stage: 200, items: [I.BOMBER_CAP, I.GNOME_GOGGLES, I.BOMBER_JACKET], attributes });
  assert.equal(await asked(g), "Auguste: There you go! You look like a true airship pilot now.");
  assert.equal(g.player.getInventory().getAmount(I.CAP_AND_GOGGLES), 1);
});

/** Uses one item on another, as a click does: the first of each, or the ones in the given slots. */
async function useOn(f, used, on, [slot, target] = [used, on].map((id) => f.player.getInventory().getSlotForItemId(id))) {
  await h.dispatch(f, { type: "inventory_use_on", itemId: used, slot, widgetId: 149 << 16, target: { kind: "inventory", slot: target, itemId: on } });
}
const carried = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => item.getId());

// Wiki, Sandbag: a bucket of sand on an empty sack "even before starting the quest", a bucket on a sandbag, and after it.
test("sand goes between a bucket and a sack, before the quest, during it and after", async (t) => {
  for (const stage of [0, 70, 200]) {
    const f = actor(t, { stage, items: [I.BUCKET_OF_SAND, I.EMPTY_SACK] });
    await useOn(f, I.BUCKET_OF_SAND, I.EMPTY_SACK);
    assert.deepEqual(carried(f), [I.BUCKET, I.SANDBAG], `stage ${stage}`);
    await useOn(f, I.BUCKET, I.SANDBAG);
    assert.deepEqual(carried(f), [I.BUCKET_OF_SAND, I.EMPTY_SACK], `stage ${stage}`);
    await useOn(f, I.EMPTY_SACK, I.BUCKET_OF_SAND);
    assert.deepEqual(carried(f), [I.BUCKET, I.SANDBAG], `stage ${stage}, the sack used on the bucket`);
  }
});

test("of several sacks and buckets, the two clicked are the ones that change", async (t) => {
  const f = actor(t, { items: [I.EMPTY_SACK, I.BUCKET_OF_SAND, I.EMPTY_SACK, I.BUCKET_OF_SAND] });
  await useOn(f, I.BUCKET_OF_SAND, I.EMPTY_SACK, [3, 2]);
  assert.deepEqual(carried(f), [I.EMPTY_SACK, I.BUCKET_OF_SAND, I.SANDBAG, I.BUCKET]);
});

// Every loc of the cache named "Sand pit" or "Sandpit", but Sailing's charting landmark.
test("every sand pit fills the clicked sack without the quest", (t) => {
  const { ObjectDefinition, Location } = h.core;
  for (const [id, fills] of [[14890, true], [10814, true], [22726, true], [36563, true], [37391, true], [37392, true], [50733, true], [59343, false]]) {
    const f = actor(t, { items: [I.EMPTY_SACK, I.EMPTY_SACK] });
    const location = new Location(2816, 3341, 0);
    const object = { getId: () => id, getType: () => 10, getLocation: () => location, getDefinition: () => ObjectDefinition.forId(id) };
    assert.match(ObjectDefinition.forId(id).getName(), /^Sand ?pit$/);
    h.PM.emitItemOnObject({ player: f.player, object, objectId: id, itemId: I.EMPTY_SACK, item: f.player.getInventory().getItems()[1], itemSlot: 1,
      location: { x: 2816, y: 3341, z: 0 }, handled: false });
    assert.deepEqual(carried(f), [I.EMPTY_SACK, fills ? I.SANDBAG : I.EMPTY_SACK], `${id} ${ObjectDefinition.forId(id).getName()}`);
  }
});

test("a sack used on Entrana's sand pit with a click, before the quest", async (t) => {
  const f = actor(t, { items: [I.EMPTY_SACK], at: [2816, 3342, 0] });
  await h.dispatch(f, { type: "item_on_object", objectId: h.core.ObjectIdentifiers.SAND_PIT_2, x: 2816, y: 3341, itemId: I.EMPTY_SACK, slot: 0, widgetId: 149 << 16 });
  h.ticks(f, 3);
  assert.deepEqual(carried(f), [I.SANDBAG]);
});

// Wiki, Origami balloon: level 20 Firemaking. The words are ours.
test("an origami balloon is lit from level 20 Firemaking on, a boost counting", async (t) => {
  const f = actor(t, { stage: 200, items: [I.ORIGAMI_BALLOON, I.TINDERBOX] });
  const skills = f.player.getSkillManager(), { FIREMAKING } = h.core.Skill;
  const xp = skills.getExperience(FIREMAKING);
  skills.setCurrentLevel(FIREMAKING, 19, false);
  await useOn(f, I.TINDERBOX, I.ORIGAMI_BALLOON);
  assert.deepEqual(carried(f), [I.ORIGAMI_BALLOON, I.TINDERBOX]);
  assert.equal(skills.getExperience(FIREMAKING), xp);
  assert.ok(f.messages.some(({ text }) => text === "You need a Firemaking level of 20 to light the origami balloon."));
  skills.setCurrentLevel(FIREMAKING, 20, false);
  await useOn(f, I.TINDERBOX, I.ORIGAMI_BALLOON);
  assert.deepEqual(carried(f), [I.TINDERBOX]);
  assert.ok(skills.getExperience(FIREMAKING) > xp);
});

// Wiki, Origami balloon: made "by players who have reached the point in the quest in which they are made" (zep_quest 20).
test("an origami balloon's structure is made once Auguste has asked for it, not before", async (t) => {
  for (const [stage, made] of [[5, false], [10, false], [20, true], [200, true]]) {
    const f = actor(t, { stage, items: [I.PAPYRUS, I.BALL_OF_WOOL] });
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.CRAFTING, 36, false);
    await useOn(f, I.PAPYRUS, I.BALL_OF_WOOL);
    assert.deepEqual(carried(f), made ? [I.BALLOON_STRUCTURE] : [I.PAPYRUS, I.BALL_OF_WOOL], `zep_quest ${stage}`);
  }
});

// Recording bcc1c3e9 tick 1463: the box's text is "Yellow dye<br>Red dye<br>Ten pieces of silk<br>A clay bowl".
test("Auguste's list has one material on each line of its box", async (t) => {
  const f = actor(t, { stage: 60 });
  const sent = [], sender = f.player.getPacketSender(), string = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { sent.push(String(text)); return string(text, uid); };
  await h.talk(f, h.spawn(f, AUGUSTE, AUGUSTE_AT));
  await playTo(f, "Yellow dye Red dye Ten pieces of silk A clay bowl");
  assert.ok(sent.includes("Yellow dye<br>Red dye<br>Ten pieces of silk<br>A clay bowl"), JSON.stringify(sent.slice(-6)));
});

// Recordings bcc1c3e98acf4e3ebfe2ab5190bfe919 tick 2750 and 55eb951085de40f1bdfe8a34ded7649e tick 2243.
test("teleported out of Taverley after the quest: Assistant Stan is there from the tick of the landing", async (t) => {
  const { Location, TeleportHandler, TeleportType } = h.core;
  const teleport = (f, x, y) => TeleportHandler.teleport(f.player, new Location(x, y, 0), TeleportType.NORMAL, false);
  const PICCARD = 2868;
  for (const [stage, from, to, stan] of [
    [200, [2938, 3422, 0], [3222, 3218], true],
    [100, [2938, 3422, 0], [3222, 3218], false], // Auguste still has the reward to give
    [200, [3210, 3424, 0], [3222, 3218], false], // not from Taverley
    [200, [2938, 3422, 0], [2930, 3425], false], // still there
  ]) {
    const f = actor(t, { stage, at: from });
    h.ticks(f, 2);
    const sent = [];
    const sender = f.player.getPacketSender(), send = sender.sendVarbit.bind(sender);
    sender.sendVarbit = (id, value) => {
      if (id === PICCARD) sent.push([value, f.player.getLocation().getX() === to[0]]);
      return send(id, value);
    };
    teleport(f, ...to);
    h.ticks(f, 10);
    assert.equal(f.player.getLocation().getX(), to[0], "arrived");
    assert.deepEqual(sent, stan ? [[2, true]] : [], `${stage} ${from} ${to}`);
  }
});

// Recordings bcc1c3e9 ticks 2690-2695, 55eb9510 2194-2198, 0dd7e0e5 1642-1647, 077a870d 12079-12086, ff1f4e0f 7361-7366.
test("the landing: Taverley's music starts as the fade's overlay closes, not on the arrival", async (t) => {
  const f = actor(t, { stage: 90, items: [I.TINDERBOX, ...Array(10).fill(I.LOGS)] });
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.FIREMAKING, 20, false);
  await h.talk(f, h.spawn(f, AUGUSTE, AUGUSTE_AT));
  for (let i = 0; i < 40 && f.player.getInventory().getAmount(I.LOGS) > 0; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.split("|").find((option) => /^Okay\.$|from my inventory first/.test(option)));
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  for (const step of FLIGHT.split(" ")) {
    for (let i = 0; i < Number(step.slice(1)); i++) {
      const widgetId = h.core.CacheDefinitions.getComponentId(`zep_interface_side:${CONTROLS[step[0]]}`);
      await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1 }]);
      h.tick(f);
    }
  }
  f.music.length = 0;
  const sender = f.player.getPacketSender(), close = sender.closeSubInterface.bind(sender);
  let cleared = null, arrived = null;
  sender.closeSubInterface = (mount) => { if (arrived) cleared ??= f.tick; return close(mount); };
  for (let i = 0; i < 15; i++) {
    h.tick(f);
    if (f.player.getLocation().getX() > 2900) arrived ??= f.tick;
  }
  assert.ok(arrived, "set down in Taverley");
  assert.equal(cleared, arrived + 4);
  assert.deepEqual(f.music.map(([tick, kind]) => [tick, kind]), [[cleared, "song"]], JSON.stringify(f.music));
  assert.notEqual(f.music[0][2], SILENCE);
});

// rsprox.net submission 3225 ticks 16538-17768 and 17775-17780.
test("Auguste after the quest: Yes opens the balloon map, No ends the talk, and neither is the quest's offer again", async (t) => {
  for (const [answer, map, said] of [["Yes.", true, []], ["No.", false, ["PLAYER: No."]]]) {
    const f = actor(t, { stage: 200, attributes: { "quest.enlightened_journey.return_check": 1 } });
    const opened = [], sender = f.player.getPacketSender(), open = sender.sendInterface.bind(sender);
    sender.sendInterface = (id, ...rest) => { opened.push(id); return open(id, ...rest); };
    const auguste = h.spawn(f, AUGUSTE, AUGUSTE_AT);
    const talk = await h.converse(f, () => h.talk(f, auguste), [answer]);
    assert.deepEqual(talk.slice(2), said, answer);
    assert.equal(opened.includes(h.core.CacheDefinitions.getInterfaceId("zep_balloon_map")), map, `${answer} ${opened}`);
  }
});
