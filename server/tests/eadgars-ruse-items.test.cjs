// Run after `yarn build`: node --test tests/eadgars-ruse-items.test.cjs
//
// Eadgar's Ruse outside its talks: the hatch, the rack, the thistle, the potion, the drawers, Eadgar's stew, what becomes
// of a dropped parrot or thistle, whose robe, parrot and key count as owned, and a full pack at every hand-out.
// Ticks are rsprox.com ecddac52ebfe4430917c02d771fcb34f's. Real packets, every plugin, the real transcripts and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, PLACES, setup, id, leaveWorld, player, open, watch, goOn, pack, count, dropped, fill, play, useOnItem, useOnLoc } = require("./helpers/eadgars-ruse.cjs");
const { INTERRUPTIONS, each, send, clicks } = require("./helpers/enlightened-journey-interrupts.cjs");

const SUPPLIES = "quest.eadgars_ruse.supplies", PETE = "quest.eadgars_ruse.pete";
const MESSAGE_BOX = 229, PLAYER_BOX = 217;
const DRAWERS = [2852, 10049], AT_DRAWERS = [2852, 10050, 1], SPAM = 105;
const BY_FIRE = [2890, 3676, 0];
/** Real locs: Tegid's basket, Eadgar's fire and the fire on the way up Trollheim (bf3b46f2 t9856). */
const BASKET = { tile: [2912, 3418], at: [2912, 3417, 0] }, STEW = { tile: [2893, 10075], at: [2892, 10075, 2] };
const FIRE = { tile: [2848, 3677], at: [2849, 3676, 0] };
let ground;

before(async () => {
  await setup();
  ground = h.PM.createApi("EadgarsRuseItems").getItemOnGroundManager();
});
after(h.teardown);

const group = (f) => f.player.getPacketSender().getChatboxGroupId();
const herblore = (f) => f.player.getSkillManager().getExperience(h.core.Skill.HERBLORE);
const said = (f) => f.messages.map(({ text }) => text);
const drop = (f, name) => h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id(name)), itemId: id(name), widgetId: 149 << 16, option: "Drop", optionIndex: 5 });

const search = async (f) => {
  await h.clickObject(f, 3816, DRAWERS, 1);
  h.ticks(f, 4);
  await f.connection.dispatch([{ type: "object_option", id: 3817, x: DRAWERS[0], y: DRAWERS[1], clickType: 2 }]);
  for (let i = 0; i < 6 && !said(f).includes("You search the drawers..."); i++) h.tick(f);
};
const WORK = ["?Ask general questions.", "Have you any more work for me, to help reclaim the circle?"];

/** Where an item can still be the player's, besides the pack. */
const ELSEWHERE = {
  "in the bank": (f, name) => f.player.getBank(0).add(new h.core.Item(id(name), 1), false),
  "in the grave": (f, name) => f.player.setAttribute("gravestones:grave", { x: 3222, y: 3218, z: 0, items: [{ id: id(name), amount: 1 }] }),
  "at Death's Office": (f, name) => f.player.setAttribute("gravestones:office", [null, { id: id(name), amount: 1 }]),
  "on the ground": (f, name) => ground.registerLocation(f.player, new h.core.Item(id(name), 1), new h.core.Location(3222, 3218, 0)),
};

// ---- Boxes

test("the rack, the hatch, Sanfew's requirements and the laundry basket are message boxes", async (t) => {
  const rack = await open(t, { stage: 30, on: "rack" });
  assert.deepEqual([group(rack), h.shown(rack).text], [MESSAGE_BOX, "You look under the rack but find nothing."]);
  const early = await open(t, { stage: 60, on: "rack" });
  assert.deepEqual([group(early), h.shown(early).text], [MESSAGE_BOX, "You look under the rack and find the drunk parrot."]);
  const lines = await play(early);
  assert.match(lines[1], /^Parrot: (Polly wanna cracker!|Pieces of eight! Pieces of eight!|Who's a pretty boy then\?)$/);
  assert.equal(lines[2], "player: I don't think it's done yet.");
  assert.deepEqual([h.stage(early), pack(early)], [60, []]);

  const hatch = await open(t, { stage: 30, on: "hatch", items: ["ALCO_CHUNKS", "PINEAPPLE_CHUNKS"] });
  assert.deepEqual(hatch.watch.of("sendSound").map(({ args }) => args[0]).filter((sound) => sound === 1498), [1498], "the catch, t1286");
  const pineapple = player(t, { stage: 30, at: [2610, 3287, 0], items: ["PINEAPPLE_CHUNKS"] });
  await useOnLoc(pineapple, "PINEAPPLE_CHUNKS", { objectId: 4043, x: 2611, y: 3287 });
  assert.deepEqual([group(pineapple), h.shown(pineapple).text, count(pineapple, "PINEAPPLE_CHUNKS")],
    [MESSAGE_BOX, "You manage to attract a parrot, but it flies away when you try to catch it.", 0]);

  const low = await open(t, { stage: 0, npc: "SANFEW", herblore: 30 });
  assert.equal((await play(low, WORK)).at(-1), "StatementDialogue: You do not meet all of the requirements to start the Eadgar's Ruse quest.");
  const boosted = player(t, { stage: 0, at: PLACES.SANFEW[0], herblore: 30 });
  boosted.player.getSkillManager().setCurrentLevel(h.core.Skill.HERBLORE, 31, false);
  await h.talk(boosted, h.spawn(boosted, h.core.NpcIdentifiers.SANFEW, PLACES.SANFEW[1]));
  assert.ok((await play(boosted, WORK)).includes("StatementDialogue: Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it."));

  const basket = player(t, { stage: 70, at: BASKET.at });
  await h.clickObject(basket, 4039, BASKET.tile);
  assert.deepEqual([group(basket), h.shown(basket).text], [MESSAGE_BOX, "You search the laundry basket... It's full of dirty robes."]);
});

test("the quest starts with a boosted Herblore level of 31, and not below it", async (t) => {
  const low = await open(t, { stage: 0, npc: "SANFEW", herblore: 30 });
  await play(low, WORK);
  assert.equal(h.stage(low), 0);

  const boosted = player(t, { stage: 0, at: PLACES.SANFEW[0], herblore: 30 });
  boosted.player.getSkillManager().setCurrentLevel(h.core.Skill.HERBLORE, 31, false);
  await h.talk(boosted, h.spawn(boosted, h.core.NpcIdentifiers.SANFEW, PLACES.SANFEW[1]));
  const lines = await play(boosted, [...WORK, "Yes."]);
  assert.ok(lines.includes("Sanfew: Thank you, adventurer!"), JSON.stringify(lines));
  assert.equal(h.stage(boosted), 10);
});

test("a boost that runs out before \"Yes.\" ends the talk there: no \"I'll do it.\", and the quest is not started", async (t) => {
  const f = player(t, { stage: 0, at: PLACES.SANFEW[0], herblore: 30 });
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HERBLORE, 31, false);
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.SANFEW, PLACES.SANFEW[1]));
  assert.equal((await play(f, WORK)).at(-1), "menu: Yes.|No.");
  const level = () => f.player.getSkillManager().getCurrentLevel(h.core.Skill.HERBLORE);
  for (let i = 0; i < 200 && level() > 30; i++) { h.PM.emitPlayerProcess({ player: f.player }); h.tick(f); }
  assert.equal(level(), 30, "the game's own decay");
  await goOn(f, 1);
  assert.deepEqual([h.shown(f), h.stage(f)], [null, 0]);
});

// ---- Sanfew's menus

test("Sanfew offers his serum only once Zogre Flesh Eaters is started", async (t) => {
  for (const [stage, options] of [[0, "Have you any more work for me, to help reclaim the circle?|Actually, I don't need to speak to you."],
    [10, "What was I meant to be doing again?|Actually, I don't need to speak to you."]]) {
    const f = await open(t, { stage, npc: "SANFEW" });
    await goOn(f);
    assert.equal(h.shown(f).text, options, "t415");
    const zogre = player(t, { stage, at: PLACES.SANFEW[0] });
    h.quest("zogre_flesh_eaters").setStage(zogre.player, h.quest("zogre_flesh_eaters").startedValue ?? 1);
    await h.talk(zogre, h.spawn(zogre, h.core.NpcIdentifiers.SANFEW, PLACES.SANFEW[1]));
    await goOn(zogre);
    assert.equal(h.shown(zogre).text, "Ask about Sanfew Serum.|Ask general questions.");
    await goOn(zogre, 2);
    assert.equal(h.shown(zogre).text, options);
  }
  const f = await open(t, { stage: 0, npc: "SANFEW" });
  assert.deepEqual((await play(f, ["Actually, I don't need to speak to you."])).slice(-2),
    ["player: Actually, I don't need to speak to you.", "Sanfew: Well, we all make mistakes sometimes."]);
});

// ---- The thistle and the potion

test("the potion gives 77 Herblore experience (t2661; the Wiki's 77.5), and a boosted level will do", async (t) => {
  for (const [level, boost, made] of [[31, 31, true], [30, 31, true], [31, 30, false]]) {
    const f = player(t, { stage: 80, at: BY_FIRE, herblore: level, items: ["GROUND_THISTLE", "RANARR_POTION_UNF_"] });
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.HERBLORE, boost, false);
    const xp = herblore(f);
    await useOnItem(f, "GROUND_THISTLE", "RANARR_POTION_UNF_");
    assert.deepEqual(pack(f), made ? ["TROLL_POTION"] : ["GROUND_THISTLE", "RANARR_POTION_UNF_"], `${level}, now ${boost}`);
    assert.equal(herblore(f) - xp, made ? 77 : 0, `${level}, now ${boost}`);
    assert.ok(said(f).includes(made ? "You add the ground Troll Thistle to the potion." : "You need a Herblore level of 31 to mix this potion."));
  }
});

test("mixing it before Eadgar asks is the player's own thought", async (t) => {
  const f = player(t, { stage: 70, at: BY_FIRE, items: ["GROUND_THISTLE", "RANARR_POTION_UNF_"] });
  await useOnItem(f, "GROUND_THISTLE", "RANARR_POTION_UNF_");
  assert.deepEqual([group(f), h.shown(f).text], [PLAYER_BOX, "Hmmm...perhaps I shouldn't try and mix these together. It might have unpredictable results..."]);
  assert.deepEqual(pack(f), ["GROUND_THISTLE", "RANARR_POTION_UNF_"]);
});

test("drying and grinding are spam lines, as recorded (t2651, t2656)", async (t) => {
  const f = player(t, { stage: 80, at: BY_FIRE, items: ["DRIED_THISTLE", "PESTLE_AND_MORTAR"] });
  const seen = watch(f);
  await useOnItem(f, "DRIED_THISTLE", "PESTLE_AND_MORTAR");
  assert.deepEqual(seen.of("sendTypedMessage").map(({ args }) => args.slice(0, 2)), [[SPAM, "You grind the Troll Thistle."]]);
  assert.deepEqual(pack(f), ["GROUND_THISTLE", "PESTLE_AND_MORTAR"]);

  const drying = player(t, { stage: 80, at: FIRE.at, items: ["TROLL_THISTLE"] });
  const heard = watch(drying);
  await useOnLoc(drying, "TROLL_THISTLE", { objectId: 3769, x: FIRE.tile[0], y: FIRE.tile[1] });
  assert.deepEqual(heard.of("sendTypedMessage").map(({ args }) => args.slice(0, 2)), [[SPAM, "You dry the troll thistle over the fire."]]);
  assert.deepEqual(pack(drying), ["DRIED_THISTLE"]);
});

test("with a full pack the thistle stays where it grows", async (t) => {
  const f = player(t, { stage: 80, at: BY_FIRE });
  fill(f);
  const thistle = h.spawn(f, h.core.NpcIdentifiers.THISTLE, [2891, 3676, 0]);
  await h.talk(f, thistle);
  h.ticks(f, 2);
  assert.equal(count(f, "TROLL_THISTLE") + dropped(f, "TROLL_THISTLE").length, 0);
  assert.ok(!said(f).includes("You pick the Troll Thistle."));
  assert.deepEqual([thistle.getLocation().getX(), thistle.getLocation().getY()], [2891, 3676]);
});

test("Eadgar's own fire dries and cooks nothing: the player leaves his stew alone, in words", async (t) => {
  for (const item of ["TROLL_THISTLE", "RAW_CHICKEN", "LOGS", "TINDERBOX"]) {
    const f = player(t, { stage: 80, at: STEW.at, items: [item] });
    await useOnLoc(f, item, { objectId: 3775, x: STEW.tile[0], y: STEW.tile[1] });
    assert.deepEqual([group(f), h.shown(f)?.text], [PLAYER_BOX, "I'd better not mess around with Eadgar's stew!"], item);
    await goOn(f);
    assert.ok(said(f).includes("You decide to leave Eadgar's stew alone."), item);
    assert.deepEqual(pack(f), [item]);
  }
});

// ---- Dropped

test("a dropped parrot flies away and a dropped thistle withers; the ground thistle and the potion lie there", async (t) => {
  const WITHERS = "The Troll Thistle withers away as soon as it hits the ground.";
  for (const [name, words] of [["DRUNK_PARROT", "You release the parrot, and it flies away."], ["TROLL_THISTLE", WITHERS],
    ["DRIED_THISTLE", WITHERS], ["GROUND_THISTLE", null], ["TROLL_POTION", null]]) {
    const f = player(t, { stage: 80, at: BY_FIRE, items: ["LOGS", name] });
    const seen = watch(f);
    await drop(f, name);
    assert.deepEqual(pack(f), ["LOGS"], name);
    assert.equal(dropped(f, name).length, words ? 0 : 1, name);
    if (words) assert.ok(f.messages.some(({ text, type }) => text === words && type === undefined), `${name}: a game message`);
    if (name === "TROLL_THISTLE") assert.equal(seen.of("sendSound").filter(({ args }) => args[0] === 2739).length + seen.of("sendSoundEffect").filter(({ args }) => args[0] === 2739).length, 1, "rsprox.net 738 t1457");
  }
});

// ---- Whose it is

test("a parrot in the bank, a grave, Death's Office or on the ground is still one: no more chunks, no second parrot", async (t) => {
  for (const [where, put] of Object.entries(ELSEWHERE)) {
    const mixing = player(t, { stage: 30, at: BY_FIRE, items: ["PINEAPPLE_CHUNKS", "VODKA"], attributes: { [PETE]: 3 } });
    put(mixing, "DRUNK_PARROT");
    await useOnItem(mixing, "PINEAPPLE_CHUNKS", "VODKA");
    assert.deepEqual(pack(mixing), ["PINEAPPLE_CHUNKS", "VODKA"], where);
    assert.ok(said(mixing).includes("You don't need to make any more."), where);

    const hatch = player(t, { stage: 30, at: [2610, 3287, 0], items: ["ALCO_CHUNKS"] });
    put(hatch, "DRUNK_PARROT");
    await useOnLoc(hatch, "ALCO_CHUNKS", { objectId: 4043, x: 2611, y: 3287 });
    h.ticks(hatch, 3);
    assert.deepEqual(pack(hatch), ["ALCO_CHUNKS"], where);
    assert.ok(said(hatch).includes("You've already caught one."), where);

    const eadgar = player(t, { stage: 50, at: PLACES.EADGAR[0] });
    put(eadgar, "DRUNK_PARROT");
    await h.talk(eadgar, h.spawn(eadgar, h.core.NpcIdentifiers.EADGAR, PLACES.EADGAR[1]));
    assert.equal(h.shown(eadgar).text, "What should I do with this parrot?", where);
  }
});

test("a parrot lost after Eadgar has seen it is his to give back, once, and with room for it", async (t) => {
  const f = await open(t, { stage: 50, npc: "EADGAR" });
  const lines = await play(f);
  assert.deepEqual(lines.slice(0, 4), [
    "Eadgar: Oh, it's you. You didn't lose your parrot did you? One flew over here and I managed to capture it.",
    "player: ...", "Eadgar: That's what I thought. Have it back.", "player: What should I do with this parrot?"]);
  assert.match(lines.at(-1), /^menu: How are we going to make it look like a human\?/);
  assert.deepEqual(pack(f), ["DRUNK_PARROT"]);

  const full = player(t, { stage: 50, at: PLACES.EADGAR[0] });
  fill(full);
  await h.talk(full, h.spawn(full, h.core.NpcIdentifiers.EADGAR, PLACES.EADGAR[1]));
  assert.deepEqual((await play(full)).slice(1), ["player: ...", "Eadgar: That's what I thought. Clear some space and take it back."], "and nothing after it");
  assert.equal(count(full, "DRUNK_PARROT") + dropped(full, "DRUNK_PARROT").length, 0);
});

test("a parrot fetched and then banked, dropped or in a grave is not lost: Eadgar waits for it, and makes no fake man", async (t) => {
  for (const [where, put] of Object.entries(ELSEWHERE)) {
    const f = player(t, { stage: 86, at: PLACES.EADGAR[0] });
    put(f, "DRUNK_PARROT");
    await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.EADGAR, PLACES.EADGAR[1]));
    assert.deepEqual((await play(f, ["No thanks, Eadgar."])).slice(0, 3), ["Eadgar: Did you get that parrot back?", "player: Not yet.", "Eadgar: Hurry up then."], where);
    assert.deepEqual([h.stage(f), pack(f)], [86, []], where);
  }
  const lost = await open(t, { stage: 86, npc: "EADGAR" });
  assert.match((await play(lost))[0], /You didn't lose your parrot did you\?/);
  assert.deepEqual([h.stage(lost), pack(lost)], [87, ["FAKE_MAN"]]);
});

test("a parrot gone while Eadgar asks for it makes no fake man", async (t) => {
  const f = await open(t, { stage: 86, npc: "EADGAR", items: ["DRUNK_PARROT"] });
  await goOn(f);
  assert.match(h.shown(f).text, /^Hand it here/);
  f.player.getInventory().deleteNumber(id("DRUNK_PARROT"), 1);
  await play(f);
  assert.deepEqual([h.stage(f), pack(f)], [86, []]);
});

test("Tegid gives no second robe to someone who has one banked, dropped or in a grave", async (t) => {
  for (const [where, put] of Object.entries(ELSEWHERE)) {
    const f = player(t, { stage: 60, at: PLACES.TEGID[0] });
    put(f, "DIRTY_ROBE");
    await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.TEGID, PLACES.TEGID[1]));
    assert.equal((await play(f)).at(-1), "Tegid: I suppose it is.", where);
    assert.equal(count(f, "DIRTY_ROBE"), 0, where);
  }
});

// ---- A full pack at each hand-out

test("with a full pack the parrot, the robe and the goutweed land under the player, once, and the quest goes on", async (t) => {
  const hatch = await open(t, { stage: 30, on: "hatch", items: ["ALCO_CHUNKS"] });
  fill(hatch);
  await play(hatch);
  assert.deepEqual([count(hatch, "DRUNK_PARROT"), dropped(hatch, "DRUNK_PARROT").length], [0, 1]);

  const tegid = player(t, { stage: 60, at: PLACES.TEGID[0] });
  fill(tegid);
  await h.talk(tegid, h.spawn(tegid, h.core.NpcIdentifiers.TEGID, PLACES.TEGID[1]));
  await play(tegid, ["You'll give me those robes right now..."]);
  assert.deepEqual([count(tegid, "DIRTY_ROBE"), dropped(tegid, "DIRTY_ROBE").length], [0, 1]);

  const rack = player(t, { stage: 85, at: [2828, 10095, 0] });
  fill(rack);
  await h.clickObject(rack, 3821, [2828, 10096]);
  await play(rack);
  assert.deepEqual([h.stage(rack), count(rack, "DRUNK_PARROT"), dropped(rack, "DRUNK_PARROT").length], [86, 0, 1]);

  const crate = player(t, { stage: 100, at: [2858, 10074, 0] });
  fill(crate);
  await h.clickObject(crate, 3822, [2857, 10074]);
  assert.deepEqual([count(crate, "GOUTWEED"), dropped(crate, "GOUTWEED").length], [0, 1]);
});

test("a talk goes no further without the item it is about, and gives no robe to who has banked one since", async (t) => {
  const robe = await open(t, { stage: 60, npc: "TEGID" });
  for (let i = 0; i < 6; i++) await goOn(robe);
  await goOn(robe, 2);
  ELSEWHERE["in the bank"](robe, "DIRTY_ROBE");
  await play(robe);
  assert.equal(count(robe, "DIRTY_ROBE"), 0);

  const take = (f, name) => f.player.getInventory().deleteNumber(id(name), 1);
  const potion = await open(t, { stage: 80, npc: "EADGAR", items: ["TROLL_POTION"] });
  take(potion, "TROLL_POTION");
  await play(potion);
  assert.equal(h.stage(potion), 80);

  const meat = await open(t, { stage: 87, npc: "BURNTMEAT", items: ["FAKE_MAN"] });
  await goOn(meat);
  take(meat, "FAKE_MAN");
  await play(meat);
  assert.deepEqual([h.stage(meat), pack(meat)], [87, []]);

  const goutweed = await open(t, { stage: 100, npc: "SANFEW", items: ["GOUTWEED"] });
  take(goutweed, "GOUTWEED");
  await play(goutweed);
  assert.equal(h.stage(goutweed), 100);
});

// ---- The hand-in's words

test("Eadgar counts what he is given in words, and says what is missing", async (t) => {
  const give = async (items, attributes = {}, stage = 70) => (await play(await open(t, { stage, npc: "EADGAR", items, attributes }))).slice(stage === 70 ? 1 : 2, stage === 70 ? 3 : 4);
  assert.deepEqual(await give(["LOGS", "RAW_CHICKEN", "GRAIN"]), [
    "player: I have the logs, one chicken, one bundle of grain and no dirty clothes.",
    "Eadgar: You now need no logs, four chickens, nine bundles of grain and the dirty clothes."]);
  assert.deepEqual(await give([]), ["player: I don't have anything.",
    "Eadgar: You now need the logs, five chickens, ten bundles of grain and the dirty clothes."]);
  // Logs given before are not counted again (1 | 5 chickens | 10 grain), and the last piece ends it.
  assert.deepEqual(await give(["LOGS", "DIRTY_ROBE"], { [SUPPLIES]: 1 | (5 << 2) | (10 << 5) }), [
    "player: I have no logs, no chickens, no grain and the dirty clothes.", "Eadgar: That's everything!"]);
  assert.deepEqual(await give(["RAW_CHICKEN", "RAW_CHICKEN"], {}, 60), [
    "player: I have no logs, two chickens, no grain and no dirty clothes.",
    "Eadgar: You now need the logs, three chickens, ten bundles of grain and the dirty clothes."]);
});

test("after everything but the parrot's hiding place, his usual menu follows \"Anything else I can do for you?\"", async (t) => {
  const USUAL = "menu: Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.";
  for (const [stage, items = []] of [[15], [25], [70], [80], [85], [87], [87, ["FAKE_MAN"]], [90], [100]]) {
    const f = await open(t, { stage, npc: "EADGAR", items });
    assert.equal((await play(f)).at(-1), USUAL, `stage ${stage}`);
    assert.deepEqual((await play(f, ["No thanks, Eadgar."])).slice(1), ["player: No thanks, Eadgar.", "Eadgar: Your loss!"], `stage ${stage}`);
  }
  const zoo = await open(t, { stage: 30, npc: "EADGAR" });
  assert.equal((await play(zoo, ["Where's the zoo?"])).at(-1), USUAL);
});

test("the two other talks the transcript lacks", async (t) => {
  assert.deepEqual((await play(await open(t, { stage: 15, npc: "EADGAR" }))).slice(0, 4), ["Eadgar: Oh, it's you. Have you talked to the troll cook yet?",
    "player: Not yet.", "Eadgar: Well, you should do that then.", "Eadgar: Anything else I can do for you?"]);
  assert.deepEqual((await play(await open(t, { stage: 85, npc: "EADGAR" }))).slice(0, 4), ["Eadgar: Did you get that parrot back?",
    "player: Not yet.", "Eadgar: Hurry up then.", "Eadgar: Anything else I can do for you?"]);
});

// ---- The stew

const PICKS = ["What do you have to offer?", "I'd like some mountain goat stew, please."];
const STEW_WORDS = ["You get a bowl of mountain goat stew.", "You eat the mountain goat stew.", "It heals some health."];
/** Every stew message and its type ("game" for a plain one), by tick from `since`. */
const stewSaid = (f, since) => f.messages.filter(({ text }) => STEW_WORDS.includes(text)).map(({ tick, text, type }) => [tick - since, type ?? "game", text]);

/** At Eadgar's "Here you go! Enjoy!". */
async function served(t, { stage = 110, items = ["LOGS"], hp = 60, picks = PICKS } = {}) {
  const f = await open(t, { stage, npc: "EADGAR", items });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 60, false);
  f.player.setHitpoints(hp);
  const left = [...picks];
  for (let i = 0; i < 40 && h.shown(f)?.text !== "Here you go! Enjoy!"; i++) {
    const line = h.shown(f);
    await goOn(f, line.who === "menu" ? line.text.split("|").indexOf(left.shift()) + 1 : 1);
  }
  assert.equal(h.shown(f)?.text, "Here you go! Enjoy!");
  return f;
}

test("Eadgar's stew: the logs go as his line opens, the bowl comes as it closes, and it is eaten two ticks on (rsprox.net 739 t848-852)", async (t) => {
  for (const stage of [0, 10, 30, 87, 100, 110]) {
    const f = await served(t, { stage, hp: 15, items: ["LOGS", "LOGS"], picks: stage === 30 ? ["Okay, I'll be right back.", ...PICKS] : PICKS });
    f.player.getInventory().deleteNumber(id("FAKE_MAN"), 1); // stage 87's own
    assert.deepEqual([pack(f), f.player.getHitpoints()], [["LOGS"], 15], `stage ${stage}: his line is up`);
    const animated = f.animations.length;
    const since = f.tick;
    await goOn(f);
    assert.equal(h.shown(f), null);
    h.ticks(f, 5);
    const [bowl] = stewSaid(f, 0);
    assert.ok(bowl[0] - since <= 1, `${bowl[0] - since} ticks`);
    assert.deepEqual(stewSaid(f, bowl[0]), [[0, "game", STEW_WORDS[0]], [2, SPAM, STEW_WORDS[1]], [2, SPAM, STEW_WORDS[2]]], `stage ${stage}`);
    assert.deepEqual(f.animations.slice(animated).map(({ tick, id: animation }) => [tick - bowl[0], animation]), [[0, 829]]);
    assert.deepEqual(f.watch.of("sendSound").filter(({ args }) => args[0] === 2393).map(({ tick }) => tick - bowl[0]), [0]);
    assert.equal(f.player.getHitpoints(), 35, `stage ${stage}: 20 Hitpoints`);
    const none = await open(t, { stage, npc: "EADGAR" });
    none.player.setHitpoints(5);
    assert.equal((await play(none, stage === 30 ? ["Okay, I'll be right back.", ...PICKS] : PICKS)).at(-1), "Eadgar: You don't have any logs! I may be mad, but I'm not stupid!", `stage ${stage}`);
    assert.equal(none.player.getHitpoints(), 5);
  }
});

test("Eadgar's stew at full Hitpoints says nothing of healing, and takes the logs in the first slot (rsprox.net 739 t848-852)", async (t) => {
  for (const [items, kept] of [[["YEW_LOGS", "LOGS"], ["LOGS"]], [["LOGS", "YEW_LOGS"], ["YEW_LOGS"]], [["YEW_LOGS"], []]]) {
    const f = await served(t, { items });
    assert.deepEqual(pack(f), kept, String(items));
    await goOn(f);
    h.ticks(f, 5);
    assert.deepEqual(stewSaid(f, 0).map(([, , text]) => text), STEW_WORDS.slice(0, 2), String(items));
  }
});

test("Eadgar's stew: who dies, teleports, is moved or logs out before it is eaten is not healed by it", async () => {
  for (const [name, leave] of Object.entries({ ...INTERRUPTIONS, "a logout": leaveWorld })) await each(async (t) => {
    const f = await served(t, { hp: 15 });
    await goOn(f);
    leave(f);
    const hp = f.player.getHitpoints();
    h.ticks(f, 3);
    assert.deepEqual([f.player.getHitpoints(), stewSaid(f, 0).length], [hp, 1], name);
  });
});

// ---- The drawers

test("the key comes the tick after \"You search the drawers...\" (t3350-3351)", async (t) => {
  const f = player(t, { stage: 90, at: AT_DRAWERS });
  await search(f);
  assert.equal(count(f, "STOREROOM_KEY"), 0);
  h.tick(f);
  assert.equal(count(f, "STOREROOM_KEY"), 1);
  assert.equal(said(f).at(-1), "You open the fake bottom of the drawer and find the storeroom key.");
  const full = player(t, { stage: 90, at: AT_DRAWERS });
  fill(full);
  await search(full);
  h.ticks(full, 3);
  assert.equal(said(full).at(-1), "You open the fake bottom of the drawer and see a key, but don't have space to take it.");
  assert.equal(count(full, "STOREROOM_KEY") + dropped(full, "STOREROOM_KEY").length, 0);
});

test("the drawers have no second key for who has one banked, dropped or in a grave", async (t) => {
  for (const [where, put] of Object.entries(ELSEWHERE)) {
    const f = player(t, { stage: 90, at: AT_DRAWERS });
    put(f, "STOREROOM_KEY");
    await search(f);
    h.ticks(f, 3);
    assert.deepEqual([count(f, "STOREROOM_KEY"), said(f).at(-1)], [0, "You don't find anything."], where);
  }
});

test("a search left on that tick finds nothing for who died, teleported, was moved or logged out; the other clicks change nothing", async () => {
  for (const [name, leave] of Object.entries({ ...INTERRUPTIONS, "a logout": leaveWorld })) await each(async (t) => {
    const f = player(t, { stage: 90, at: AT_DRAWERS });
    await search(f);
    leave(f);
    h.ticks(f, 14);
    assert.equal(count(f, "STOREROOM_KEY"), 0, name);
    assert.ok(!said(f).includes("You open the fake bottom of the drawer and find the storeroom key."), name);
  });
  for (const name of ["a walk", "Escape", "the run orb", "an emote", "a prayer"]) await each(async (t) => {
    const f = player(t, { stage: 90, at: AT_DRAWERS });
    await search(f);
    await send(f, clicks(f)[name]);
    h.ticks(f, 2);
    assert.equal(count(f, "STOREROOM_KEY"), 1, name);
  });
});

// ---- The reward

test("the reward: jingle 152, the goutweed at zoom 400 and its place, and the three recorded lines (t3769)", async (t) => {
  const f = await open(t, { stage: 100, npc: "SANFEW", items: ["GOUTWEED"] });
  const xp = herblore(f);
  await play(f, ["?Ask general questions."]);
  const SCROLL = 153;
  const text = (child) => f.watch.of("sendString").findLast(({ args }) => args[1] === ((SCROLL << 16) | child))?.args[0];
  assert.deepEqual(f.watch.of("sendJingle").map(({ args }) => args), [[152, 6325]]);
  assert.deepEqual(f.watch.of("sendItemOnInterfaces").at(-1).args.slice(0, 3), [(SCROLL << 16) | 5, id("GOUTWEED"), 400]);
  assert.deepEqual(f.watch.of("sendInterfacePosition").at(-1).args, [(SCROLL << 16) | 5, 78, 128]);
  assert.equal(text(4), "You have completed Eadgar's Ruse!");
  const lines = [];
  for (let child = 8; child < 20; child++) if (text(child)) lines.push(text(child));
  assert.deepEqual(lines, ["You are awarded:", "1 Quest Point", "11,000 Herblore XP", "The Trollheim Teleport Spell"]);
  assert.equal(herblore(f) - xp, 11000);
  assert.deepEqual([h.stage(f), pack(f)], [110, []]);
});

// The clicks and products are from ecddac52 t1277, t2651-2661. Spare copies are a local regression case.
for (const [used, target, product] of [
  ["PINEAPPLE_CHUNKS", "VODKA", "ALCO_CHUNKS"],
  ["PESTLE_AND_MORTAR", "DRIED_THISTLE", "GROUND_THISTLE"],
  ["DRIED_THISTLE", "PESTLE_AND_MORTAR", "GROUND_THISTLE"],
  ["GROUND_THISTLE", "RANARR_POTION_UNF_", "TROLL_POTION"],
]) {
  test(`${used} on ${target} keeps earlier copies in the pack`, async t => {
    const f = player(t, { stage: product === "ALCO_CHUNKS" ? 30 : 80, at: BY_FIRE, attributes: { [PETE]: 3 },
      items: [used, target, used, target] });
    await h.dispatch(f, { type: "inventory_use_on", itemId: id(used), slot: 2,
      target: { kind: "inventory", itemId: id(target), slot: 3 } });
    const pair = [used, target].map(name => name === "PESTLE_AND_MORTAR" ? id(name) : -1);
    pair[pair.indexOf(-1)] = id(product);
    assert.deepEqual(f.player.getInventory().getItems().slice(0, 4).map(item => item.getId()), [id(used), id(target), ...pair]);
  });
}

test("drying a thistle consumes the one used on the fire and fills the first free slot", async t => {
  const f = player(t, { stage: 80, at: FIRE.at, items: ["TROLL_THISTLE", "TROLL_THISTLE"] });
  const inv = f.player.getInventory();
  inv.swap(1, 7);
  await h.dispatch(f, { type: "item_on_object", objectId: 3769, x: FIRE.tile[0], y: FIRE.tile[1],
    itemId: id("TROLL_THISTLE"), slot: 7, widgetId: 149 << 16 });
  h.ticks(f, 10);
  assert.deepEqual([0, 1, 7].map(slot => inv.get(slot).getId()), [id("TROLL_THISTLE"), id("DRIED_THISTLE"), -1]);
});
