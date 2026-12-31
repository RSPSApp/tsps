// Run after `yarn build`: node --test tests/hell-rat-behemoths.test.cjs
//
// The hell-rat behemoths behind the curtains of Evil Dave's basement: a cat goes in, fights, is fed, and wins the spice, dies or
// is called off. Every plugin loaded, real packets, World.process ticks. The ticks are rsprox 3213's (revision 232, a normal
// members world, ticks 87 to 321: a kitten at the south-western curtain); the words are the Wiki's (Transcript:Curtain).
// The dice are fixed: at WIN every blow of a grown cat lands and none of the rat's does, at LOSE the other way round.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { visitor, CURTAINS, NORTH, NORTH_WEST, SOUTH_WEST, SOUTH, KITTEN, CAT, OVERGROWN, HELLCAT, WIN, LOSE, MISS, DAVE_NOT_DONE } = require("./helpers/hell-rat-behemoths.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const SPECTATE = 7012, REACH = 827;
const TOO_BIG = "You're too big to enter the narrow alcove.";
const A_CAT_COULD = "You're too big to enter the narrow alcove, but a cat could get in.";
const YOUR_CAT_COULD = "You're too big to enter the narrow alcove, but your cat could get in.";
const WALK_AWAY = "If you walk away, your cat will retreat from the fight to follow you. You may like to pass food through the curtain to support your cat.";
const NOT_A_CAT = "Regrettably, that pet isn't sufficiently interested in killing rats.";
const NOTHING_GAINED = "If you were to insert that, the rat might eat it, and you would gain nothing.";
const PASSED_AWAY = "Your cat has passed away.";
const LEAVE_IT = "Don't insert your cat.";
/** Ticks from the box's close to the splat that ends it: the first blow 3 on, a round of 4 ticks, 15 hits to win, 6 to lose. */
const WON = 3 + 1 + 14 * 4, LOST = 3 + 3 + 5 * 4;

test("the way in, the first round and the way out, on the recorded ticks", async (t) => {
  const v = await visitor(t, { cat: KITTEN });
  await v.enter();
  await v.step(2);
  assert.deepEqual(v.menu(), { title: TOO_BIG, options: ["Insert your cat (Pet kitten).", LEAVE_IT] });
  const before = v.follower();
  await v.choose(1);
  v.mark();
  const places = [];
  for (let i = 0; i < 22; i++) { await v.step(); places.push(v.inside() ? "in" : "out"); }
  // Tick 0 is the click's, 103 in the recording: black at 1, the copy at 2, back in sight at 3.
  assert.deepEqual(places.slice(0, 4), ["out", "out", "in", "in"]);
  assert.deepEqual(v.kinds("fade", "cat says", "rat does", "cat does"), [[1, "fade", "out 15"], [3, "fade", "in 50"], [3, "cat says", "Miaow!"]], "nobody strikes while the box is open");
  assert.equal(v.box(), WALK_AWAY);
  assert.deepEqual(v.kinds("anim"), [[3, "anim", SPECTATE], [11, "anim", SPECTATE], [19, "anim", SPECTATE]]);
  v.base = [v.at()[0] - 3073, v.at()[1] - 9882];
  const cat = v.follower(), [rat] = v.rats();
  assert.equal(cat === before, false, "another NPC");
  assert.deepEqual([cat.getLocation().getX(), cat.getLocation().getY()], v.tile([3072, 9882]));
  assert.deepEqual([rat.getLocation().getX(), rat.getLocation().getY()], v.tile([3070, 9881]));
  assert.deepEqual([v.rats().length, v.at().slice(0, 2)], [1, v.tile([3073, 9882])]);

  await v.proceed();
  v.mark();
  await v.step(8);
  // 124 in the recording; the first blow at 127.
  assert.deepEqual(v.kinds("cat does", "rat does", "cat splat", "rat splat"), [
    [3, "cat does", 315], [3, "rat does", 2706], [4, "rat splat", "0 (12) 15/15"],
    [5, "rat does", 2705], [5, "cat does", 316], [6, "cat splat", "0 (13) 4/4"],
    [7, "cat does", 315], [7, "rat does", 2706],
  ]);
  assert.deepEqual(v.kinds("sound").slice(0, 4).map(([at, , id]) => [at, id]), [[3, 332], [4, 713], [5, 710], [6, 338]]);

  await v.walk([4, 0]);
  v.mark();
  const seen = [];
  for (let i = 0; i < 6; i++) { await v.step(); seen.push([v.inside(), v.at()[0] - (v.inside() ? v.base[0] : 0), v.rats().length]); }
  // 316 in the recording: a step off the tile, black with the behemoth gone, the curtain's tile again, back in sight, "Miaow!".
  assert.equal(seen[0][0] && seen[0][1] > 3073, true);
  assert.deepEqual(seen[1], [true, seen[0][1], 0], "no further step");
  assert.deepEqual(seen[2], [false, 3073, 0]);
  assert.deepEqual(v.kinds("fade", "cat says"), [[1, "fade", "out 15"], [3, "fade", "in 50"], [4, "cat says", "Miaow!"]]);
  assert.deepEqual(v.at(), [3073, 9882, 0]);
  assert.equal(v.follower().getId(), KITTEN.follower);
  assert.deepEqual([v.follower().getLocation().getX(), v.follower().getLocation().getY()], [3073, 9882], "on the player's own tile");
  assert.deepEqual(v.messages, []);
});

// ---- what the curtain says ----

test("Enter: the four answers, and the cat in the pack is shown before the menu", async (t) => {
  const none = await visitor(t, { cat: null });
  await none.enter();
  await none.step(2);
  assert.equal(none.box(), A_CAT_COULD);
  assert.equal(none.menu(), null);

  const early = await visitor(t, { dave: DAVE_NOT_DONE });
  await early.enter();
  await early.step(2);
  assert.equal(early.box(), TOO_BIG, "before the subquest");
  assert.equal(early.menu(), null);

  const packed = await visitor(t, { packed: true });
  await packed.enter();
  await packed.step(2);
  assert.equal(packed.box(), YOUR_CAT_COULD);
  await packed.proceed();
  await packed.step(1);
  assert.deepEqual(packed.menu(), { title: "Select an Option", options: ["Insert your cat (Pet cat).", LEAVE_IT] });
  await packed.choose(2);
  await packed.step(4);
  assert.deepEqual([packed.has(CAT.item), packed.follower(), packed.inside(), packed.box()], [1, null, false, null], "left alone");

  await none.enter();
  await none.step(2);
  assert.deepEqual([none.messages, packed.messages, early.messages], [[], [], []]);
});

test("an item used on the curtain: another pet, food for nobody, a note, and a cat, which is offered the menu", async (t) => {
  const v = await visitor(t, { cat: null, items: ["HERON", "RAW_KARAMBWANJI", "BUCKET_OF_MILK", ["RAW_LOBSTER", 1], CAT.item] });
  for (const [item, words] of [["HERON", NOT_A_CAT], ["RAW_KARAMBWANJI", NOTHING_GAINED], ["BUCKET_OF_MILK", NOTHING_GAINED], ["RAW_LOBSTER", NOTHING_GAINED], [CAT.item, YOUR_CAT_COULD]]) {
    await v.use(item);
    await v.step(2);
    assert.equal(v.box(), words, String(item));
    assert.equal(v.has(item), 1, "nothing used up");
    await v.proceed();
    await v.step(1);
  }
  assert.deepEqual(v.menu(), { title: "Select an Option", options: ["Insert your cat (Pet cat).", LEAVE_IT] });
  assert.deepEqual(v.messages, []);
});

test("while the cat fights, Enter and anything but food only get their words, and nothing is used", async (t) => {
  const v = await visitor(t, { items: ["HERON", CAT.item, ["BONES", 1]] });
  const note = v.id("RAW_LOBSTER") + 1;
  assert.equal(v.core.ItemDefinition.forId(note).isNoted(), true);
  v.player.getInventory().adds(note, 5);
  await v.fight();
  const cat = v.follower();
  await v.enter();
  await v.step(1);
  assert.deepEqual([v.box(), v.menu()], [TOO_BIG, null]);
  for (const [item, words] of [["HERON", NOT_A_CAT], ["BONES", NOTHING_GAINED], [note, NOTHING_GAINED], [CAT.item, TOO_BIG]]) {
    const before = v.has(item);
    await v.use(item);
    await v.step(1);
    assert.equal(v.box(), words, String(item));
    assert.equal(v.has(item), before);
  }
  assert.deepEqual([v.inside(), v.follower() === cat, v.rats().length], [true, true, 1]);
  assert.deepEqual(v.messages, []);
});

test("every kind of cat goes in under its item's name, with its own hitpoints, and comes back as itself", async (t) => {
  const { core } = await visitor(t, { cat: null });
  const request = { pets: [] };
  PM.emitCustomEvent("pets:definitions", request);
  const { catInfoOf } = require("../plugins/npcs/Pets.plugin").__internals;
  const hitpoints = { kitten: 4, hellkitten: 4, cat: 6, hellcat: 6, overgrown: 10, overgrown_hellcat: 10, wily: 12, wily_hellcat: 12, lazy: 14, lazy_hellcat: 14 };
  const seen = new Set();
  for (const pet of request.pets) {
    const stage = catInfoOf(pet)?.stage;
    if (!stage || seen.has(stage)) continue;
    seen.add(stage);
    const v = await visitor(t, { cat: { item: pet.itemId, follower: pet.petId }, roll: LOSE });
    await v.enter();
    await v.step(2);
    assert.equal(v.menu().options[0], `Insert your cat (${core.ItemDefinition.forId(pet.itemId).getName()}).`, stage);
    await v.fight();
    await v.step(6);
    assert.deepEqual(v.kinds("cat splat").map(([, , text]) => text), [`1 (17) ${hitpoints[stage] - 1}/${hitpoints[stage]}`], stage);
    await v.walk([2, 0]);
    await v.step(6);
    assert.deepEqual([v.inside(), v.follower().getId(), v.messages], [false, pet.petId, []], stage);
    await v.logOut();
  }
  assert.deepEqual([...seen].sort(), Object.keys(hitpoints).sort());
});

test("the behemoth's share of hits is the recorded one, and less against a wily cat; a cat's follows its level", () => {
  const { bite } = require("../plugins/npcs/hellratbehemoths/Fight.HellRatBehemoths");
  const { CATS, blow } = require("../plugins/npcs/pets/CatFight.Pets");
  const share = (roll) => { let hits = 0; for (let i = 0; i < 1000; i++) hits += roll((i + 0.5) / 1000) > 0 ? 1 : 0; return hits / 10; };
  // rsprox 3213: 13 of 47 blows on the kitten. Defence 2 keeps 80 of every 90 that get past Defence 0.
  assert.deepEqual(["kitten", "cat", "overgrown", "wily", "lazy"].map((stage) => Math.round(share((x) => bite(CATS[stage], () => x)))), [28, 28, 28, 25, 25]);
  // The King Rat fight's roll, both rats having Defence 1; half of those that land are a 0, for all but a wily cat.
  const lands = (stage) => share((x) => { const rolls = [x, 0.5]; return blow(CATS[stage], { defence: 1 }, () => rolls.shift()); });
  assert.deepEqual(["kitten", "cat", "overgrown", "lazy", "wily"].map((stage) => Math.round(lands(stage))), [25, 70, 63, 79, 89]);
});

test("the cat behind the curtain can't be picked up or sent chasing twice over: one cat, in or out", async (t) => {
  const v = await visitor(t);
  await v.fight();
  const actions = v.follower().getCurrentDefinition(v.player).getActions();
  for (const option of actions.filter(Boolean)) {
    const cat = v.follower();
    if (!v.inside()) await v.fight();
    await v.send({ type: "npc_option", index: cat.getIndex(), clickType: actions.indexOf(option) + 1 });
    await v.step(8);
    assert.equal((v.follower() ? 1 : 0) + v.has(CAT.item) + v.floor(CAT.item).length, 1, option);
    if (!v.follower()) return;
  }
  await v.walk([2, 0]);
  await v.step(6);
  assert.deepEqual([v.inside(), v.follower()?.getId(), v.has(CAT.item)], [false, CAT.follower, 0]);
});

// ---- the fight won ----

for (const [name, curtain] of [["north", NORTH], ["north-west", NORTH_WEST], ["south-west", SOUTH_WEST], ["south", SOUTH]]) {
  test(`the ${name} curtain: the behemoth in its corner, the win and ${curtain.spice}, once`, async (t) => {
    const v = await visitor(t, { curtain, roll: WIN });
    const others = CURTAINS.filter((entry) => entry !== curtain);
    await v.fight();
    const [rat] = v.rats(), tile = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];
    assert.deepEqual([tile(rat), tile(v.follower())], [v.tile(curtain.rat), v.tile(curtain.cat)]);
    assert.equal(rat.getSize(), 2);
    let ticks = 0;
    while (!v.has(curtain.spice)) { await v.step(); assert.ok(++ticks < 80, "15 hits land"); }
    // First blow 3 ticks after the box, its splat the tick after; one hit a round, 15 rounds.
    assert.equal(ticks, WON);
    assert.equal(v.log.filter(([, kind, text]) => kind === "rat splat" && text.startsWith("1 (16)")).length, 15);
    assert.equal(v.inside(), true, "paid in the tick it dies");
    await v.step(2);
    const ashes = v.floor("ASHES");
    assert.equal(ashes.length, 1);
    assert.deepEqual([ashes[0].getPrivateArea() !== null, ashes[0].getEnabledOps?.() ?? ashes[0].enabledOps, v.floor("RAT_BONE").length], [true, 0, 0], "ashes nobody can take, and no bone");
    await v.step(6);
    assert.deepEqual([v.inside(), v.at(), v.follower()?.getId()], [false, curtain.stand, CAT.follower]);
    assert.deepEqual([tile(v.follower()), v.floor("ASHES").length, v.rats().length], [curtain.stand.slice(0, 2), 0, 0]);
    assert.deepEqual([v.has(curtain.spice), ...others.map((other) => v.has(other.spice))], [1, 0, 0, 0]);
    await v.step(20);
    assert.deepEqual([v.has(curtain.spice), tile(v.follower())], [1, curtain.stand.slice(0, 2)], "once, and the cat stays put");
    await v.walk(curtain === NORTH ? [0, -3] : [3, 0]);
    await v.step(4);
    assert.equal(v.follower().getLocation().getDistance(v.player.getLocation()) <= 2 && v.at()[0] + v.at()[1] !== curtain.stand[0] + curtain.stand[1], true, "until the player goes on");
    assert.deepEqual(v.messages, []);
  });
}

test("a full pack: the spice lies under the player, theirs alone, and can be taken", async (t) => {
  const v = await visitor(t, { roll: WIN, items: [["BONES", 28]] });
  await v.fight();
  for (let i = 0; i < 80 && !v.floor("YELLOW_SPICE_4_").length; i++) await v.step();
  const [spice] = v.floor("YELLOW_SPICE_4_");
  const at = spice.getPosition?.() ?? spice.getLocation();
  assert.deepEqual([[at.getX(), at.getY(), at.getZ()], spice.getPrivateArea() === null, v.has("YELLOW_SPICE_4_")], [SOUTH_WEST.stand, true, 0]);
  await v.step(10);
  assert.deepEqual([v.inside(), v.floor("YELLOW_SPICE_4_").length], [false, 1]);
  v.player.getInventory().deleteNumber(v.id("BONES"), 1);
  await v.send({ type: "ground_item_action", itemId: v.id("YELLOW_SPICE_4_"), x: SOUTH_WEST.stand[0], y: SOUTH_WEST.stand[1], option: "Take" });
  await v.step(2);
  assert.deepEqual([v.floor("YELLOW_SPICE_4_").length, v.has("YELLOW_SPICE_4_")], [0, 1]);
});

test("a rat task takes one kill and 15 experience; without one there is none", async (t) => {
  const Slayer = require("../plugins/skills/slayer/State.Slayer");
  const RATS = 3;
  for (const [task, left, xp] of [[true, 4, 15], [false, 0, 0]]) {
    const v = await visitor(t, { roll: WIN });
    if (task) Slayer.update(v.player, { slayer_master: 1 }, { slayer_count_original: 5, slayer_count: 5, slayer_target: RATS, slayer_area: 0 });
    const experience = () => v.player.getSkillManager().getExperience(v.core.Skill.SLAYER);
    const before = experience();
    await v.fight();
    await v.step(75);
    assert.equal(v.has("YELLOW_SPICE_4_"), 1);
    assert.deepEqual([Slayer.varp(v.player, "slayer_count"), experience() - before], [left, xp]);
  }
});

test("during Rag and Bone Man II a rat bone lies with the ashes, and neither can be taken", async (t) => {
  const v = await visitor(t, { roll: WIN });
  const asked = [];
  let on = true;
  PM.createApi("RatBoneTest").onCustomEvent("npc-drops:quest-item", (request) => {
    if (!on || request.player !== v.player) return;
    asked.push(request.itemId);
    request.allowed = true;
  });
  t.after(() => { on = false; });
  await v.fight();
  await v.step(WON + 2);
  assert.deepEqual(asked, [v.id("RAT_BONE")]);
  assert.deepEqual([v.floor("RAT_BONE").length, v.floor("RAT_BONE")[0].enabledOps ?? v.floor("RAT_BONE")[0].getEnabledOps()], [1, 0]);
});

test("the seventh behemoth makes a hellcat, an overgrown cat's too, and each counts once on the medal's total", async (t) => {
  for (const [cat, hell] of [[CAT, 1625], [OVERGROWN, null]]) {
    const v = await visitor(t, { cat, roll: WIN });
    const hellNpc = hell ?? v.npcId("OVERGROWN_HELLCAT");
    const state = () => v.player.getAttribute("pets:cat");
    const caught = () => Number(state().ratsCaught) || 0;
    const start = caught();
    v.player.setAttribute("pets:cat", { ...state(), hellRats: 5 });
    await v.fight();
    await v.step(75);
    assert.deepEqual([v.follower().getId(), caught() - start, v.messages], [cat.follower, 1, []], "the sixth");
    await v.fight();
    await v.step(75);
    assert.deepEqual([v.follower().getId(), caught() - start], [hellNpc, 2], "the seventh");
    assert.deepEqual(v.messages, ["Your cat suddenly transforms!"]);
    assert.deepEqual([v.has("YELLOW_SPICE_4_"), v.at(), v.inside()], [2, SOUTH_WEST.stand, false]);
    v.player.getInventory().adds(v.id("BUCKET_OF_MILK"), 1);
    await v.useOnCat("BUCKET_OF_MILK");
    await v.step(2);
    assert.equal(v.follower().getId(), cat.follower, "milk gives it its own colour back");
  }
});

// ---- the fight lost ----

test("a cat that dies is gone for good, with its line and without a spice", async (t) => {
  const v = await visitor(t, { roll: LOSE });
  await v.fight();
  let ticks = 0;
  while (v.follower()) { await v.step(); assert.ok(++ticks < 60, "the sixth bite kills"); }
  assert.equal(ticks, LOST);
  assert.deepEqual([v.messages, v.inside()], [[PASSED_AWAY], true]);
  await v.step(8);
  assert.deepEqual([v.inside(), v.at(), v.follower(), v.rats().length], [false, SOUTH_WEST.stand, null, 0]);
  assert.equal([...v.core.World.getNpcs()].some((npc) => npc && npc.getOwner?.() === v.player), false, "its likeness too");
  for (const { spice } of CURTAINS) assert.deepEqual([v.has(spice), v.floor(spice).length], [0, 0]);
  assert.deepEqual([v.player.getAttribute("pets:active") ?? null, v.has(CAT.item)], [null, 0]);
  assert.deepEqual(v.messages, [PASSED_AWAY]);
  await v.enter();
  await v.step(2);
  assert.equal(v.box(), A_CAT_COULD);
});

// ---- food ----

test("food on the curtain or on the cat: one of a stack, the bucket back, a charge, and full hitpoints", async (t) => {
  const v = await visitor(t, { roll: LOSE, items: [["RAW_KARAMBWANJI", 10], ["BUCKET_OF_MILK", 2], "RAW_LOBSTER", "BOTTOMLESS_MILK_BUCKET"] });
  const Milk = require("../plugins/items/BottomlessMilkBucket.plugin");
  const spent = [];
  let on = true;
  PM.createApi("BehemothMilkTest").onCustomEvent("bottomless-milk:spend", (request) => { if (on && request.player === v.player) spent.push(request.type); });
  t.after(() => { on = false; });
  assert.ok(Milk.name);
  await v.fight();
  const hurt = async () => {
    v.log.length = 0;
    while (!v.kinds("cat splat").length) await v.step();
    return v.kinds("cat splat")[0][2];
  };
  const eats = async (use, item) => {
    assert.equal(await hurt(), "1 (17) 5/6");
    v.log.length = 0;
    const at = v.tick;
    await v[use](item);
    await v.step();
    assert.deepEqual(v.kinds("cat says", "cat splat", "anim").filter(([tick, , id]) => tick === at + 1 && id !== SPECTATE).sort(), [[at + 1, "anim", REACH], [at + 1, "cat says", "Meoow!"], [at + 1, "cat splat", "1 (17) 6/6"]].sort(), `${use} ${item}`);
  };
  for (const use of ["use", "useOnCat"]) {
    const [stack, milk] = [v.has("RAW_KARAMBWANJI"), v.has("BUCKET_OF_MILK")];
    await eats(use, "RAW_KARAMBWANJI");
    assert.equal(v.has("RAW_KARAMBWANJI"), stack - 1);
    await eats(use, "BUCKET_OF_MILK");
    assert.deepEqual([v.has("BUCKET_OF_MILK"), v.has("BUCKET")], [milk - 1, 3 - milk]);
  }
  await eats("useOnCat", "RAW_LOBSTER");
  assert.equal(v.has("RAW_LOBSTER"), 0);
  assert.deepEqual([v.at().slice(0, 2), v.inside()], [v.tile(SOUTH_WEST.stand), true], "the player stays at the curtain");
  assert.deepEqual(v.messages, []);
  const before = spent.length;
  await v.use("BOTTOMLESS_MILK_BUCKET");
  await v.step();
  assert.deepEqual([spent.length - before, v.has("BOTTOMLESS_MILK_BUCKET")], [1, 1]);
});

test("food in the fight is a meal for a kitten: its 24 minutes start again, and it doesn't run away", async (t) => {
  const MINUTE = 60_000;
  for (const use of ["use", "useOnCat"]) {
    const v = await visitor(t, { cat: KITTEN, items: ["RAW_SARDINE"] });
    const hunger = () => { const { hungerAt, hungerStage } = v.player.getAttribute("pets:cat"); return [Math.round((hungerAt - Date.now()) / MINUTE), hungerStage]; };
    await v.fight();
    v.player.setAttribute("pets:cat", { ...v.player.getAttribute("pets:cat"), hungerAt: Date.now() + MINUTE, hungerStage: 2 });
    await v[use]("RAW_SARDINE");
    await v.step();
    assert.deepEqual([v.has("RAW_SARDINE"), hunger()], [0, [24, 0]], use);
    await v.logOut();
  }
});

// Wiki, Kitten: which fish a cat eats; Ratcatchers: "leaping trout/salmon won't work".
test("only food is taken: no note, no leaping fish and nothing that is only named after a fish", async (t) => {
  const refused = ["LEAPING_TROUT", "LOBSTER_POT", "KARAMBWAN_VESSEL", "RED_HERRING", "MOUNTED_SHARK", "RAW_CAVE_EEL", "BURNT_LOBSTER"];
  const taken = ["TROUT", "RAW_RAINBOW_FISH", "ROE", "CAVIAR", "CAVE_EEL", "FROG_SPAWN", "SEASONED_SARDINE", "BLIGHTED_KARAMBWAN"];
  const v = await visitor(t, { cat: KITTEN, roll: MISS, items: [...refused, ...taken] });
  const note = v.id("RAW_SARDINE") + 1;
  assert.equal(v.core.ItemDefinition.forId(note).isNoted(), true);
  v.player.getInventory().adds(note, 2);
  await v.fight();
  for (const item of [note, ...refused]) {
    const before = v.has(item);
    for (const use of ["use", "useOnCat"]) {
      await v[use](item);
      await v.step(2);
      if (v.box()) await v.proceed();
    }
    assert.equal(v.has(item), before, `${item} is kept`);
  }
  for (const [i, item] of taken.entries()) {
    await v[i % 2 ? "use" : "useOnCat"](item);
    await v.step(2);
    assert.equal(v.has(item), 0, `${item} is eaten`);
  }
});

test("once the fight is decided no food is taken, and a hellcat isn't milked back", async (t) => {
  const v = await visitor(t, { cat: HELLCAT, roll: WIN, items: [["RAW_KARAMBWANJI", 5], ["BUCKET_OF_MILK", 5]] });
  await v.fight();
  await v.step(WON);
  assert.equal(v.has("YELLOW_SPICE_4_"), 1);
  for (let i = 0; i < 2; i++) {
    await v.useOnCat("BUCKET_OF_MILK");
    await v.useOnCat("RAW_KARAMBWANJI");
    await v.step();
  }
  assert.deepEqual([v.inside(), v.has("RAW_KARAMBWANJI"), v.has("BUCKET_OF_MILK"), v.follower().getId()], [true, 5, 5, HELLCAT.follower]);
  await v.step(8);
  assert.equal(v.inside(), false);
  await v.useOnCat("BUCKET_OF_MILK");
  await v.step(2);
  assert.deepEqual([v.has("BUCKET_OF_MILK"), v.follower().getId()], [4, 1619], "outside, milk does what it always did");
});
