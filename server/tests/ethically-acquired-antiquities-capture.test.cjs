// From server/ after `yarn build`: node --test tests/ethically-acquired-antiquities-capture.test.cjs
//
// Ethically Acquired Antiquities against three whole runs of the quest on live, all on normal worlds: A = rsprox.com
// 8904ca5819b044e3a71bbc038469772a (revision 243, One Small Favour not done), B = rsprox.com caac6192b53a40d294328f77b8ba6343
// (revision 243), N = rsprox.net 1695 (revision 226.1). Real players and packets, the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const E = require("./helpers/ethically-acquired.cjs");
const { h, actor, clear, talkTo, click, until, says, varbit, sets, sounds, count, at, by, VB, ATTR, TALKS } = E;

before(E.setup);
after(() => h.teardown());

/** The one continue that shows the next line, with the packets it brought. */
async function next(f) {
  clear(f);
  await h.continueLine(f);
  return h.shown(f)?.text;
}

test("A t1436, B t26766, N t7870: the scroll shows the diadem at zoom 400 and [79, 127] with the three reward lines, over jingle 154", async (t) => {
  const f = actor(t, { stage: 36 });
  await talkTo(f, E.HERMINIUS);
  await until(f, says("Well, what matters is that you found it."), ["About that empty display..."]);
  await next(f);
  h.tick(f);
  assert.equal(h.stage(f), 38);
  const args = (name) => f.calls.filter((c) => c.name === name).map((c) => c.args);
  assert.deepEqual(args("sendJingle"), [[154, 5869]]);
  const picture = args("sendItemOnInterfaces").at(-1);
  assert.deepEqual(picture.slice(1), [E.DIADEM, 400]);
  assert.deepEqual(args("sendInterfacePosition"), [[picture[0], 79, 127]]);
  const texts = args("sendString").map(([text]) => text);
  const first = texts.indexOf("1 Quest Point");
  assert.deepEqual(texts.slice(first, first + 4), ["1 Quest Point", "6,000 Thieving XP", "5,000 Coins", ""]);
  assert.equal(count(f, E.COINS), 5000);
});

test("A t323, B t25710, N t7165: 'No, I don't think so...' counts as asked with the player's thanks; A t348, B t25730, N t7185: 'Oh... Sorry' on the visitor's line", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const [draw, line, before] of [[0, "That's a shame. Well, thanks for your help.", "No, I don't think so..."], [0.99, "Oh... Sorry, but I don't think I can be much help.", "I'm looking into the missing diadem display."]]) {
    const f = actor(t, { stage: 6, at: at(E.ACADEMIC), attributes: { [ATTR("informant")]: "tourist" } });
    Math.random = () => draw;
    await talkTo(f, E.ACADEMIC);
    await until(f, says(before));
    Math.random = random;
    assert.deepEqual(sets(f, VB.ACADEMIC), []);
    assert.equal(await next(f), line);
    assert.deepEqual(sets(f, VB.ACADEMIC), [1]);
    assert.equal(h.stage(f), 6);
  }
});

test("A t945, B t26387, N t7600: Haig's stage 24 comes with the player's 'Okay, if you say so...', not with his denial", async (t) => {
  const f = actor(t, { stage: 22, at: at(E.HAIG) });
  await talkTo(f, E.HAIG);
  await until(f, says("What awful news!"), ["I'm looking for Xerna's Diadem."]);
  assert.equal(h.stage(f), 22);
  assert.equal(await next(f), "Okay, if you say so...");
  assert.deepEqual([h.stage(f), sets(f, VB.STAGE)], [24, [24]]);
});

test("B t25571-25574, A t200-204, N t7115-7119: the display's notice stays up until it is closed, and the player's thought comes in that tick", async (t) => {
  const DISPLAY_NOTICE = 873, THOUGHT = "A high price? I guess I am somewhat of an expert on finding things for museums...";
  const closings = {
    "its close button or Escape": (f) => f.connection.dispatch([{ type: "interface_close" }]),
    "another click on the display": (f) => f.connection.dispatch([{ type: "object_option", id: E.DISPLAY[0], x: 1721, y: 3165, clickType: 1 }]),
  };
  for (const [how, close] of Object.entries(closings)) {
    const f = actor(t, { at: by.display });
    await click(f, E.DISPLAY);
    for (let i = 0; i < 3 && f.player.getInterfaceId() !== DISPLAY_NOTICE; i++) h.tick(f);
    h.ticks(f, 30);
    assert.deepEqual([f.player.getInterfaceId(), h.shown(f)], [DISPLAY_NOTICE, null], how);
    await close(f);
    h.tick(f);
    assert.deepEqual([f.player.getInterfaceId(), h.shown(f)?.text], [-1, THOUGHT], how);
    h.ticks(f, 3);
    assert.equal(h.shown(f)?.text, THOUGHT, `${how}: the thought stays`);
    await h.continueLine(f);
    await h.choose(f, "Yes.");
    assert.equal(h.stage(f), 2);
  }
});

test("A t424, t1101, B t25875: 'Well, let's see...' and 'Well, what do we have here?' have their commas", async (t) => {
  const f = actor(t, { stage: 8, at: at(E.REGULUS) });
  await talkTo(f, E.REGULUS);
  await until(f, says("Well, let's see... Come to think of it,"), ["Have you seen anybody suspicious around?"]);
  const g = actor(t, { stage: 24, at: by.crate });
  await click(g, E.CRATE);
  await until(g, says("Well, what do we have here? I wonder what our local curator"));
});

test("A t598 against B t26053 and N t7354: only a player who has done One Small Favour is relieved by Artima's favour", async (t) => {
  for (const [done, line] of [[E.DONE, "I will be sure to pass on the message when I get back there."],
    [[...E.DONE, "one_small_favour"], "Oh, what a relief! I will be sure to pass on the message when I get back there."]]) {
    const f = actor(t, { stage: 12, items: [E.TATTERED], at: at(E.ARTIMA), done });
    await talkTo(f, E.ARTIMA);
    await until(f, says("All I ask is that you tell the charter crew"), ["I was hoping for some help.", "Go on then."]);
    assert.equal(await next(f), line);
    assert.equal(f.calls.findLast((c) => c.name === "sendInterfaceAnimation").args[1], 568);
  }
});

test("the first menus of the crews (A t476, t666, B t26188), Haig (A t920, B t26364) and Regulus (B t25862, A t409) as recorded", async (t) => {
  const menu = async (npc, options, set) => {
    const f = actor(t, { at: at(npc), ...options });
    set?.(f);
    await talkTo(f, npc);
    return [f, (await until(f, (line) => line.who === "menu")).text];
  };
  const crew = ["Yes, who are you?", "Yes, I would like to charter a ship.", "Yes, let's see what you're trading."].join("|");
  const [f, first] = await menu(E.CREW, { stage: 10 });
  assert.equal(first, `${crew}|Have you seen a man with a case?|No thanks.`);
  assert.equal((await menu(E.CREW, { stage: 12, items: [E.SAILS] }))[1], `${crew}|So, about that man with the case.|No thanks.`);
  assert.equal((await menu(E.STAN, { stage: 16 }))[1], `${crew}|Have you seen a grey-haired man with a case?|No thanks.`);
  await h.choose(f, "Yes, let's see what you're trading.");
  await until(f, says("Yes, let's see what you're trading."));
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.ok(f.player.getInterfaceId() >= 0, "the trading post opens");

  const haig = "Have you any interesting news?|Do you know where I could find any treasure?|How do I get a medallion?";
  assert.equal((await menu(E.HAIG, { stage: 22 }))[1], `I'm looking for Xerna's Diadem.|${haig}`);
  assert.equal((await menu(E.HAIG, { stage: 28 }))[1], `I found Xerna's Diadem...|${haig}`);
  assert.equal((await menu(E.HAIG, { stage: 22, done: [...E.DONE, "bone_voyage"] }))[1], `Talk about Fossil Island.|I'm looking for Xerna's Diadem.|${haig}`);

  const renu = (f) => f.player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("quetzal_base_appearance"), 1);
  const regulus = "Yes please.|Have you seen anybody suspicious around?";
  assert.equal((await menu(E.REGULUS, { stage: 8 }))[1], `${regulus}|No thanks.`);
  assert.equal((await menu(E.REGULUS, { stage: 8 }, renu))[1], `${regulus}|I'd like to change Renu's appearance.|No thanks.`);
});

test("B t26413: the two crates' wooden shield sets their varbit to 2, which the player logs in with again", async (t) => {
  const f = actor(t, { stage: 28, at: by.crate });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const [draw, item] of [[0, 6279], [0.4, 13534], [0.8, 29910]]) {
    Math.random = () => draw;
    clear(f);
    await click(f, E.CRATES);
    await until(f, says("You search through the crates"));
    const model = f.calls.findLast((call) => call.name === "sendItemOnInterfaces");
    assert.deepEqual([E.chat(f), model?.args[0] >>> 16, model?.args[1]], [193, 193, item]);
    if (item === 6279) assert.equal(varbit(f, VB.CRATES), 2);
    await h.continueLine(f);
  }
  clear(f);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  assert.deepEqual(sets(f, VB.CRATES), [2]);
});

// World runs the player process hooks after movement and zone updates.
function museumTick(f) {
  h.worldTick(f);
  h.PM.emitPlayerProcess({ player: f.player });
}

test("an upstairs museum relog keeps the diadem off display", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const f = actor(t, { stage: 38, at: [1712, 3163, 1] });
  f.player.onLogout();
  const save = PlayerSave.fromPlayer(f.player);
  h.core.World.getPlayers().remove(f.player);
  const back = actor(t, { at: E.LUMBRIDGE });
  save.applyToPlayer(back.player);
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername(), isNewAccount: false });
  clear(back);
  back.connection.sendPlayerBootstrap();
  assert.ok(back.player.getLocation().equals(new h.core.Location(1712, 3163, 1)));
  assert.deepEqual([h.stage(back), varbit(back, VB.DIADEM)], [38, 0]);
  assert.ok(!sets(back, VB.DIADEM).includes(1));
});

test("a pre-completion teleport landing cannot turn a later walk into a teleport", (t) => {
  const edge = new h.core.Location(1727, 3136, 0), outside = new h.core.Location(1727, 3135, 0);
  const f = actor(t, { stage: 36, at: [1727, 3136, 0] });
  for (const tile of [outside, edge]) {
    f.player.moveTo(tile.clone());
    museumTick(f);
    assert.ok(f.player.getLocation().equals(tile));
  }
  h.quest().setStage(f.player, 38);
  f.player.getMovementQueue().addSteps(outside);
  museumTick(f);
  assert.ok(f.player.getLocation().equals(outside));
  assert.deepEqual(sets(f, VB.DIADEM), []);
  museumTick(f);
  assert.deepEqual(sets(f, VB.DIADEM), [1]);
});

test("N t7933-7934, B t26803, A t1436-1441: the diadem is back on display once the player has left the museum's map square", async (t) => {
  const finished = async (at) => {
    const f = actor(t, { stage: 36, at });
    await talkTo(f, E.HERMINIUS);
    await until(f, says("Well, what matters is that you found it."), ["About that empty display..."]);
    await next(f);
    assert.equal(h.stage(f), 38);
    h.ticks(f, 80);
    assert.deepEqual(sets(f, VB.DIADEM), [], "not while the player stays");
    return f;
  };
  const walker = await finished(at(E.HERMINIUS));
  E.place(walker, [1727, 3136, 0]);
  h.tick(walker);
  walker.player.getMovementQueue().addSteps(new h.core.Location(1727, 3134, 0));
  for (let i = 0; i < 5 && walker.player.getLocation().getY() >= 3136; i++) h.tick(walker);
  assert.equal(walker.player.getLocation().getY(), 3134);
  assert.deepEqual(sets(walker, VB.DIADEM), [], "the step over the edge");
  museumTick(walker);
  assert.deepEqual(sets(walker, VB.DIADEM), [1], "the tick after");

  const flier = await finished(at(E.HERMINIUS));
  flier.player.moveTo(new h.core.Location(...E.LUMBRIDGE));
  h.tick(flier);
  assert.deepEqual(sets(flier, VB.DIADEM), [1], "with the landing");

  const edge = [1727, 3136, 0];
  const returning = actor(t, { stage: 38, at: edge });
  returning.connection.sendPlayerBootstrap();
  assert.equal(varbit(returning, VB.DIADEM), 0, "still inside on login");
  for (const distance of [1, 2]) {
    const near = actor(t, { stage: 38, at: edge });
    near.player.moveTo(new h.core.Location(1727, 3136 - distance, 0));
    h.tick(near);
    assert.deepEqual(sets(near, VB.DIADEM), [1], "a nearby landing");
  }
  for (const logout of [false, true]) {
    const f = actor(t, { stage: 38, at: edge });
    f.player.getMovementQueue().addSteps(new h.core.Location(1727, 3134, 0));
    h.tick(f);
    assert.equal(f.player.getLocation().getY(), 3134);
    if (logout) h.core.World.getPlayers().remove(f.player);
    else f.player.getMovementQueue().addSteps(new h.core.Location(...edge));
    museumTick(f);
    if (!logout) assert.equal(f.player.getLocation().getY(), 3136);
    assert.deepEqual(sets(f, VB.DIADEM), [], logout ? "logged out" : "back inside");
  }

  const early = actor(t, { stage: 36 });
  E.place(early, E.LUMBRIDGE);
  h.ticks(early, 3);
  assert.deepEqual(sets(early, VB.DIADEM), [], "not before the quest is done");
});

test("A t608-616, B t26063-26071, N t7357-7365: Artima's three stitches each have sound 2591", async (t) => {
  const f = actor(t, { stage: 12, items: [E.TATTERED], at: at(E.ARTIMA) });
  await talkTo(f, E.ARTIMA);
  await until(f, says("Let's see... Thread that through there..."), ["I was hoping for some help.", "Go on then."]);
  h.ticks(f, 14);
  assert.ok(says("There we have it!")(h.shown(f)));
  const stitches = f.calls.filter((c) => c.name === "sendSound" && c.args[0] === 2591).map((c) => c.tick);
  assert.deepEqual(stitches.map((tick) => tick - stitches[0]), [0, 4, 8]);
});

test("A t1077, B t26395, N t7605: the curator's pocket is picked with sound 2581, delay 10; A t1090, B t26404, N t7618: the door's message is a filtered one", async (t) => {
  const f = actor(t, { stage: 24, at: at(E.HAIG) });
  await talkTo(f, E.HAIG, 3);
  await until(f, says("You pick the curator's pocket and steal a key."));
  assert.deepEqual(sounds(f), [[2581, 10]]);
  assert.equal(count(f, E.KEY), 1);
  await h.continueLine(f);
  E.place(f, [3266, 3455, 0]);
  clear(f);
  await click(f, E.DOOR);
  assert.deepEqual(f.messages.filter((m) => m.text.includes("unlock")).map((m) => [m.text, m.type]), [["You use the key to unlock the door.", 105]]);
});

const { headOf } = require("../plugins/quests/ethicallyacquired/ChatHeads.EthicallyAcquired");
const LINES = require("./helpers/ethically-acquired-lines.cjs");
/** Every spoken line from here to the end of the talk, as [chat animation, speaker, words]. */
async function spoken(f, picks, last) {
  const queue = [...picks], lines = [];
  for (let i = 0; i < 120; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") { await h.choose(f, queue.shift() ?? assert.fail(`no pick for ${line.text}`)); continue; }
    const row = [f.calls.findLast((c) => c.name === "sendInterfaceAnimation")?.args[1], line.who === "PLAYER" ? "player" : line.who, line.text];
    if (/Dialogue$/.test(line.who)) { /* a box */ } else if (lines.at(-1)?.[2] !== line.text) lines.push(row);
    if (line.text === last) break;
    // Artima's stitching goes on by itself.
    if (/^(Let's see\.\.\. Thread|Grab some of that|Tie off the end)/.test(line.text)) h.tick(f);
    else await h.continueLine(f);
  }
  return lines;
}

test("8904ca58: every talk of the quest has the recorded words, in order, each with its recorded chat animation", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const name of Object.keys(LINES).filter((talk) => TALKS[talk])) {
    Math.random = () => (name === "tourist" ? 0.9 : 0); // which of the two answers a visitor who saw nothing gives
    const f = await E.begin(name), picks = TALKS[name][2];
    t.after(() => f.leave());
    const expected = LINES[name].map(([, ...row]) => row);
    for (const [head, who, text] of expected) assert.equal(headOf(who, text), head, text);
    assert.deepEqual(await spoken(f, picks, expected.at(-1)[2]), expected, name);
  }
});

test("Betty advances on her notes line (A 856, B 26292, N 7518), then gives the notes in 193", async (t) => {
  const f = await E.begin("betty");
  t.after(() => f.leave());
  await until(f, says("Have you got any idea what runes"), TALKS.betty[2]);
  assert.equal(h.stage(f), 18);
  assert.match(await next(f), /^I did take some notes/);
  assert.deepEqual([h.stage(f), sets(f, VB.STAGE), count(f, E.NOTES), sets(f, VB.NOTES)], [20, [20], 0, []]);
  await until(f, () => E.chat(f) === 193);
  assert.deepEqual([count(f, E.NOTES), sets(f, VB.NOTES)], [1, [1]]);
});

test("visitor roles, alternate favour, the notes thought and N t7269 use the recorded heads", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const check = async (f, text, animation, picks = []) => {
    await until(f, (line) => line.text === text && line.who !== "menu", picks);
    const who = h.shown(f).who;
    assert.equal(headOf(who === "PLAYER" ? "player" : who, text), animation, text);
    assert.equal(f.calls.findLast((c) => c.name === "sendInterfaceAnimation").args[1], animation, text);
  };
  for (const [name, informant] of [["tourist", "citizen"], ["citizen", "tourist"], ["academic", "tourist"]]) {
    for (const draw of [0, 0.9]) {
      Math.random = () => draw;
      const f = await E.begin(name, { attributes: { [ATTR("informant")]: informant } });
      t.after(() => f.leave());
      if (!draw) await check(f, "No, I don't think so...", 588);
      else {
        await check(f, "What sort of unusual?", 554);
        await check(f, "Oh... Sorry, but I don't think I can be much help.", 588);
      }
    }
  }
  Math.random = random;
  const tourist = await E.begin("tourist", { attributes: { [ATTR("informant")]: "tourist" } });
  t.after(() => tourist.leave());
  await check(tourist, "Now you mention it, I did see somebody skulking around here recently... I thought they looked a little shifty at the time!", 594);
  await check(tourist, "They left through the front door and turned right, towards where they have those big birds.", 589);
  await check(tourist, "Ah that'll be the quetzals. Thanks!", 567);
  await check(tourist, "Quetzals? You learn something new every day!", 554);
  const crew = await E.begin("crew", { done: [...E.DONE, "one_small_favour"] });
  t.after(() => crew.leave());
  await check(crew, "As long as it is just the one favour...", 588, [TALKS.crew[2][0], "As long as it is just the one favour..."]);
  const decline = await E.begin("crew");
  t.after(() => decline.leave());
  await check(decline, "No thanks.", 610, ["No thanks."]);
  const notes = actor(t, { stage: 20, items: [E.NOTES] });
  await h.dispatch(notes, { type: "inventory_action", itemId: E.NOTES, slot: 0, widgetId: 149 << 16, option: "Read" });
  assert.equal(notes.player.getInterfaceId(), 291);
  await h.dispatch(notes, { type: "interface_close" });
  await check(notes, "What could this mean?", 554);
});

test("the journal points to the next step at every stage", async (t) => {
  const { questMetadata } = require("../plugins/quests/QuestList.QuestRuntime");
  const slot = questMetadata(h.quest(), h.core.CacheDefinitions).id[0];
  const next = [
    /Ethically Acquired Antiquities/, /should speak to Curator Herminius/, /investigate the tools/, /should ask the museum visitors/,
    /ask Regulus Cento/, /ask a trader crewmember/, /tattered sails/, /should ask them about the man/, /southern dock/,
    /should ask Betty/, /should read Betty's notes/, /should ask him about Xerna/, /pickpocket him/, /search the crate/,
    /should confront/, /should shame/, /hear his explanation/, /ask him to send it back/, /should tell Curator Herminius/, /QUEST COMPLETE/,
  ];
  for (const [index, expectation] of next.entries()) {
    const stage = index * 2, f = actor(t, { stage });
    await h.dispatch(f, { type: "widget_action", widgetId: (399 << 16) | 7, groupId: 399, childId: 7, slot, buttonNum: 2, option: "Read journal" });
    const text = f.calls.filter((c) => c.name === "sendString" && (!stage || c.args[1] >>> 16 === 119))
      .map((c) => c.args[0]).join(" ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    assert.match(text, expectation, String(stage));
  }
});
