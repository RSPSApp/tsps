// Run after `yarn build`: node --test tests/great-brain-robbery-capture.test.cjs
//
// The Great Brain Robbery as RSProx 20261225T122747-4522a0d has it (revision 243, normal members' world): client messages,
// the real plugins, map and dialogue. Ticks in comments are the recording's. Each test begins at the stage it is about; the
// player's own fight, travel and supplies are given.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { diver, own, throughDoor, confront, tile } = require("./helpers/great-brain-robbery.cjs")(h);

const V = { intro: 3383, flood: 3384, steps: 3385, prayers: 3386, words: 3387, fenk: 3388, crate: 3390, cats: 3392, jars: 3399, staples: 3400,
  statue: 3401, wall: 3404, operation: 3408, lampUsed: 3409, wallbreaker: 3410, fenkList: 13715 };
const VARP = 980, FENK_VARP = 399;
const Q = "quest.great_brain_robbery.";
const OVERLAY = (161 << 16) | 1, GAS = 515, CURTAIN = 514;
const TRANQUILITY = { mos: [1953, [3681, 2963, 0]], harmony: [1954, [3787, 2824, 0]] };
const PORT = [3680, 2963, 0], GRANARY = [3786, 2824, 0], TOWER = [3550, 3553, 2];
const CRATE = [22489, 3550, 3554], STATUE = [22355, 3795, 2844], STAIRS = [22370, 3829, 9254];
let I;

before(async () => {
  h.key = "great_brain_robbery";
  await h.setup([[3805, 2844], [3681, 2963], [3785, 9225], [3550, 3554], [3507, 3494]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

/** An actor whose quest starts at `stage`, with nothing left over from logging in. */
function actor(t, options) {
  const f = diver(t, options);
  h.ticks(f, 2);
  for (const list of [f.calls, f.messages, f.said, f.animations]) list.length = 0;
  return f;
}
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, id, count = 1) => f.player.getInventory().add(new h.core.Item(id, count), false);
const varbit = (f, name) => f.player.getPacketSender().getVarbit(V[name]) || 0;
const varp = (f, id = VARP) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === id).at(-1)?.args[1];
const overlay = (f) => f.player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId ?? null;
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
/** The first tick a varbit was sent as `value`. */
const sentAt = (f, name, value) => f.calls.find((c) => c.name === "sendVarbit" && c.args[0] === V[name] && c.args[1] === value)?.tick;
const spokenAt = (f, words) => f.said.find((s) => s.text.startsWith(words))?.tick;
const toldAt = (f, words) => f.messages.find((m) => m.text.startsWith(words))?.tick;
const click = (f, [id, x, y], clickType = 1) => h.dispatch(f, { type: "object_option", id, x, y, clickType });
const item = (f, itemId, option) => h.dispatch(f, { type: "inventory_action", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 3214, option });
function put(f, ...where) {
  f.player.moveTo(tile(...where));
  f.player.setNeedsPlacement(false);
}
/** A tick with the Barrelchest's own turn in it, as World.process has it. */
function fightTick(f, boss) {
  h.tick(f);
  boss.setNeedsPlacement(false);
  boss.getMovementQueue().beginCycle();
  boss.process();
  f.player.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
}
/** Plays a talk through every wait of up to `idle` ticks in it; a menu gets the next pick. */
async function play(f, start, picks = [], idle = 14) {
  const queue = [...picks], from = f.said.length;
  await start();
  for (let quiet = 0; quiet < idle;) {
    const line = h.shown(f);
    if (!line) { quiet++; h.tick(f); continue; }
    quiet = 0;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  return f.said.slice(from);
}

test("the first talk goes on at Harmony, where the player agrees to help (1065-1159)", async (t) => {
  const f = actor(t, { at: PORT, gear: false });
  for (const skill of [h.core.Skill.CRAFTING, h.core.Skill.CONSTRUCTION, h.core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false);
  for (const key of ["creature_of_fenkenstrain", "cabin_fever"]) h.quest(key).setStage(f.player, h.quest(key).completionValue);
  f.player.setAttribute("recipe-for-disaster:rescues", 4);
  const npc = h.spawn(f, ...TRANQUILITY.mos);
  await play(f, () => h.talk(f, npc), ["Yes."]);
  assert.ok(sentAt(f, "intro", 1) <= spokenAt(f, "Undead pirates?"));
  assert.equal(sentAt(f, "intro", 2), spokenAt(f, "Oh, you'll help?"));
  const cast = f.animations.find(({ id }) => id === 714).tick;
  assert.equal(spokenAt(f, "Zombies! Back away"), cast + 7, "two ticks after landing at five (1092-1099)");
  assert.deepEqual([at(f), h.stage(f), varp(f)], [[3785, 2826, 0], 1, 10]);
  assert.equal(f.said.at(-1).text.startsWith("There is a secret tunnel into the monastery"), true);
});

test("somebody who walks off from his story on Harmony goes back to port to hear it again (1100-1114)", async (t) => {
  const f = actor(t, { at: GRANARY, attributes: { [`${Q}intro`]: 2 }, gear: false });
  await play(f, () => h.talk(f, h.spawn(f, ...TRANQUILITY.harmony)));
  assert.deepEqual(f.said.map((s) => s.text), ["Well, if you aren't going to listen to what I have to say, you can come back when you have learned about patience!"]);
  assert.deepEqual([at(f), h.stage(f)], [[3679, 2961, 0], 0]);
  assert.ok(toldAt(f, "It seems that Brother Tranquility wants you to hear the full story"));
  f.said.length = 0;
  await h.talk(f, h.spawn(f, ...TRANQUILITY.mos));
  assert.equal(h.shown(f).text, "Hello there, all ready to go to the island?");
});

test("the statue gives way in eight ticks, and the hole leads to the flooded tunnel (1185-1203)", async (t) => {
  const f = actor(t, { stage: 1, at: [3794, 2844, 0], gear: false });
  await click(f, STATUE);
  h.ticks(f, 9);
  const pulled = f.animations.find(({ id }) => id === 5860).tick;
  assert.deepEqual([sentAt(f, "statue", 1), sentAt(f, "statue", 2)], [pulled + 4, pulled + 8]);
  assert.equal(toldAt(f, "You pull the statue, revealing the hole underneath..."), pulled + 8);
  await click(f, STATUE);
  h.ticks(f, 8);
  assert.deepEqual([at(f), varbit(f, "flood")], [[3785, 9254, 0], 1]);
  assert.equal(h.shown(f).text, "The tunnel is flooded! You will need to bring your diving gear to go further.");
});

test("the stairs take a nail a tick, and a second click changes nothing (1256-1266)", async (t) => {
  const f = actor(t, { stage: 1, at: [3828, 9254, 1], items: [I.HAMMER] });
  await click(f, STAIRS);
  assert.match(f.messages.at(-1)?.text ?? h.shown(f).text, /plank|nail|hammer/i, "nothing is built without the wood");
  f.player.getDialogueManager().reset();
  for (let i = 0; i < 4; i++) give(f, I.PLANK);
  give(f, I.BRONZE_NAILS, 12);
  f.messages.length = 0;
  await click(f, STAIRS);
  h.ticks(f, 4);
  await click(f, STAIRS);
  h.ticks(f, 10);
  const nails = f.messages.filter((m) => m.text === "You use a nail.").map((m) => m.tick);
  assert.deepEqual(nails, Array.from({ length: 10 }, (_, i) => nails[0] + i));
  assert.deepEqual([sentAt(f, "steps", 1), toldAt(f, "You repair the steps.")], [nails[9], nails[9]]);
  assert.deepEqual([amount(f, I.PLANK), amount(f, I.BRONZE_NAILS), amount(f, I.HAMMER)], [0, 2, 1]);
  assert.equal(f.messages.length, 11, "no word on what is missing");
});

test("out in the gas without the diving gear the player falls and wakes in the granary (2995-3006)", async (t) => {
  const f = actor(t, { stage: 5, at: GRANARY, gear: false });
  h.ticks(f, 3);
  assert.equal(overlay(f), null, "none in the granary");
  put(f, 3786, 2821, 0);
  h.ticks(f, 13);
  const fell = f.animations.find(({ id }) => id === 5862).tick;
  assert.deepEqual([spokenAt(f, "Are you alright? We dragged you back inside") - fell, at(f)], [10, [3787, 2823, 0]]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);

  const g = actor(t, { stage: 5, at: [3786, 2821, 0] });
  assert.equal(overlay(g), GAS);
  h.ticks(g, 12);
  assert.deepEqual(at(g), [3786, 2821, 0], "the gear keeps it out");
  const m = diver(t, { at: GRANARY, gear: false });
  m.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(I.MEDALLION_OF_THE_DEEP, 1));
  h.quest().setStage(m.player, 5);
  put(m, 3786, 2821, 0);
  h.ticks(m, 14);
  assert.deepEqual([at(m), overlay(m)], [[3786, 2821, 0], GAS], "and so does the Medallion of the Deep (Wiki)");
  put(g, ...GRANARY);
  h.ticks(g, 2);
  assert.equal(overlay(g), null);
});

test("the prayer wards the granary with the symbol worn, and only there (1619-1629)", async (t) => {
  const f = actor(t, { stage: 5, at: GRANARY, items: [I.PRAYER_BOOK_2], attributes: { [`${Q}book-read`]: true } });
  await item(f, I.PRAYER_BOOK_2, "Recite-prayer");
  assert.equal(f.messages.at(-1).text, "You need to be wearing a blessed symbol of Saradomin for the prayer to work.");
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(I.HOLY_SYMBOL, 1));
  put(f, 3786, 2819, 0);
  await item(f, I.PRAYER_BOOK_2, "Recite-prayer");
  assert.equal(h.stage(f), 5, "out in the gas it wards nothing");
  f.player.getDialogueManager().reset();
  put(f, ...GRANARY);
  await item(f, I.PRAYER_BOOK_2, "Recite-prayer");
  h.ticks(f, 3);
  const recited = toldAt(f, "You recite the prayer and the monks chant along with you.");
  assert.equal(toldAt(f, "The smell of gas vanishes; the granary has been warded"), recited + 2);
  assert.deepEqual([h.stage(f), varp(f)], [6, 50]);
});

test("the crate, its false bottom and the cats (2226-2263)", async (t) => {
  const f = actor(t, { stage: 9, at: TOWER, items: [I.HAMMER] });
  for (let i = 0; i < 6; i++) give(f, I.CRATE_PART);
  for (let i = 0; i < 4; i++) give(f, I.PLANK);
  for (let i = 0; i < 10; i++) give(f, I.WOODEN_CAT);
  give(f, I.BRONZE_NAILS, 28);
  await click(f, CRATE);
  h.ticks(f, 22);
  assert.deepEqual([varbit(f, "crate"), varbit(f, "fenk"), amount(f, I.CRATE_PART), amount(f, I.BRONZE_NAILS)], [2, 4, 0, 8]);
  await click(f, CRATE);
  h.ticks(f, 10);
  assert.deepEqual([varbit(f, "crate"), amount(f, I.PLANK), amount(f, I.BRONZE_NAILS)], [3, 0, 0]);
  await click(f, CRATE);
  assert.deepEqual([varbit(f, "crate"), varbit(f, "cats"), amount(f, I.WOODEN_CAT), h.stage(f)], [4, 10, 0, 12]);
  assert.deepEqual(f.messages.map((m) => m.text).filter((text) => text !== "You use a nail."),
    ["You build the crate.", "You build a false bottom into the crate.", "You fill the crate with fake cats."]);
});

test("Rufus inspects the crate and swaps the whistle for the order, with a full pack too (2522-2667)", async (t) => {
  const f = actor(t, { stage: 12, at: [3507, 3494, 0], items: [I.WOLF_WHISTLE] });
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS, 1));
  while (f.player.getInventory().getFreeSlots() > 0) give(f, I.BONES);
  await item(f, I.WOLF_WHISTLE, "Blow");
  assert.equal(f.messages.at(-1).text, "You are nowhere near the crate; how do you expect Rufus to inspect it?");
  put(f, ...TOWER);
  await item(f, I.WOLF_WHISTLE, "Blow");
  assert.ok(toldAt(f, "You should take your diving helmet off before you try to blow the whistle."));
  f.player.getDialogueManager().reset();
  f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(-1, 0));
  const said = await play(f, () => item(f, I.WOLF_WHISTLE, "Blow"), [], 25);
  const heads = Object.fromEntries(said.map((s) => [s.who, s.npcId]));
  assert.deepEqual([heads.Rufus, heads["Box of cats"], heads["Fenkenstrain in a box"]], [546, 541, 1269]);
  assert.deepEqual([h.stage(f), amount(f, I.WOLF_WHISTLE), amount(f, I.SHIPPING_ORDER)], [13, 0, 1]);
  assert.deepEqual([varbit(f, "crate"), varbit(f, "fenk"), at(f)], [5, 5, [3549, 3555, 2]]);
  const boxed = await play(f, () => click(f, CRATE));
  assert.deepEqual(boxed.map((s) => [s.who, s.npcId ?? null]), [["PLAYER", null], ["Fenkenstrain in a box", 1269], ["PLAYER", null]]);
});

test("the shipping order sends the crate off, and the doctor is gone from his castle (2667-2694)", async (t) => {
  const f = actor(t, { stage: 12, at: TOWER, items: [I.SHIPPING_ORDER, I.SHIPPING_ORDER], done: ["creature_of_fenkenstrain"] });
  assert.equal(varbit(f, "fenkList"), 9);
  h.quest().setStage(f.player, 13);
  assert.deepEqual([varbit(f, "fenkList"), varp(f, FENK_VARP)], [10, 9]);
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: I.SHIPPING_ORDER, target: { kind: "loc", id: CRATE[0], x: CRATE[1], y: CRATE[2] } });
  h.ticks(f, 2);
  assert.deepEqual([h.stage(f), varp(f), varbit(f, "crate"), amount(f, I.SHIPPING_ORDER)], [14, 70, 0, 0]);
  assert.equal(f.messages.some((m) => m.text === "You paste the shipping order to the crate and it vanishes!"), true);
  assert.equal(h.shown(f).text, "It teleported...but didn't he say he was allergic...");
});

test("the doctor takes the equipment one by one and operates behind a curtain (3383-3406)", async (t) => {
  const f = actor(t, { stage: 16, at: [3784, 9224, 0], items: [I.CRANIAL_CLAMP, I.HAMMER, I.BRAIN_TONGS, I.BELL_JAR, I.BELL_JAR, I.BELL_JAR],
    attributes: { [`${Q}doctor-list`]: true } });
  give(f, I.SKULL_STAPLE, 30);
  const doctor = h.spawn(f, 1955, [3784, 9225, 0]);
  const curtain = [];
  await h.talk(f, doctor);
  for (let i = 0; i < 40 && h.stage(f) < 17; i++) {
    if (h.shown(f) && overlay(f) !== CURTAIN) await h.continueLine(f);
    else h.tick(f);
    if (overlay(f) === CURTAIN) curtain.push(f.tick);
  }
  const mine = f.said.filter((s) => s.who === "PLAYER").map((s) => s.text);
  assert.deepEqual(mine.slice(0, 6), ["I have a cranial clamp for you, doctor.", "I have a hammer for you, doctor.", "I have some brain tongs for you, doctor.",
    "I have some bell jars for you, doctor.", "I have some skull staples for you, doctor.", "So we can begin immediately?"]);
  assert.equal(sentAt(f, "jars", 3), spokenAt(f, "It's exactly this style of jar"));
  assert.equal(curtain.length, 6);
  assert.deepEqual([sentAt(f, "operation", 1), overlay(f), varp(f)], [curtain[5] + 1, null, 100]);
});

test("Mi-Gor's bodyguard breaks through the wall and walks out of it to fight (3506-3553)", async (t) => {
  const f = actor(t, { stage: 18, at: [3804, 2844, 0] });
  for (const skill of [h.core.Skill.HITPOINTS, h.core.Skill.PRAYER, h.core.Skill.DEFENCE]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  await throughDoor(f);
  const area = f.player.getPrivateArea();
  const on = (npc) => { const l = area.toMap(npc.getLocation()); return [l.getX(), l.getY()]; };
  assert.deepEqual(on(own(f, 547)), [3815, 2844]);
  const boss = await confront(f);
  const boast = spokenAt(f, "Hah, I don't care how muscular");
  assert.deepEqual([sentAt(f, "wall", 1), sentAt(f, "wall", 2), sentAt(f, "wallbreaker", 1), spokenAt(f, "What...what is that?")],
    [boast + 3, boast + 6, boast + 6, boast + 8]);
  assert.deepEqual(on(boss), [3816, 2843]);

  boss.isRegistered = () => true;
  const { PrayerHandler, Skill } = h.core;
  const skills = f.player.getSkillManager(), prayer = () => skills.getCurrentLevel(Skill.PRAYER);
  const drained = [];
  f.calls.length = 0;
  for (let i = 0, before = prayer(); i < 60 && drained.length < 8; i++) {
    f.player.setHitpoints(99);
    if (drained.length === 3) PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PROTECT_FROM_MELEE);
    fightTick(f, boss);
    if (prayer() < before) drained.push([f.tick, before - prayer()]);
    if (drained.length === 4) assert.equal(PrayerHandler.isActivated(f.player, PrayerHandler.PROTECT_FROM_MELEE), true, "the slam leaves prayers on");
    before = prayer();
  }
  assert.equal(on(boss)[0] < 3816, true, "he left the wall");
  assert.deepEqual(drained.map(([, points]) => points >= 10 ? "slam" : "swing"), ["swing", "swing", "swing", "slam", "swing", "swing", "swing", "slam"]);
  assert.ok(drained.slice(1).every(([tick], i) => tick - drained[i][0] === 5), "an attack every five ticks");
  assert.deepEqual(sounds(f).filter((id) => [3455, 3460].includes(id)), [3455, 3455, 3455, 3460, 3455, 3455, 3455, 3460]);
  assert.equal(f.messages.filter((m) => m.text === "The Barrelchest strikes you with such force that you cannot keep praying.").length, 1);

  // As NPCDeathTask has it: the tile is a plain { x, y, z }.
  const at = boss.getLocation();
  h.PM.emitNpcDeath({ npc: boss, npcId: 600, killer: f.player, player: f.player, location: { x: at.getX(), y: at.getY(), z: at.getZ() } });
  assert.equal(f.messages.at(-2).text, "<col=ef1020>Untradeable drop: Barrelchest anchor</col>");
  assert.match(h.shown(f).text, /^The Barrelchest has dropped its anchor!/);
  assert.deepEqual([h.stage(f), varp(f), varbit(f, "wall")], [19, 120, 2]);
});

test("a player who steps back to the entrance catches him on the first pew (Wiki, The Great Brain Robbery)", async (t) => {
  const f = actor(t, { stage: 18, at: [3804, 2844, 0] });
  await throughDoor(f);
  const boss = await confront(f), area = f.player.getPrivateArea();
  boss.isRegistered = () => true;
  f.player.setAutoRetaliate(false);
  f.player.moveTo(area.fromMap(tile(3806, 2844)));
  f.player.setNeedsPlacement(false);
  for (let i = 0; i < 30; i++) fightTick(f, boss);
  const held = area.toMap(boss.getLocation());
  assert.deepEqual([held.getX(), held.getY()], [3814, 2844], "by the pew at (3813, 2846)");
  assert.deepEqual(sounds(f).filter((id) => [3455, 3460].includes(id)), []);
});

test("the last talk gives the lamp, the locusts come, and the quest is over (3648-3670)", async (t) => {
  const f = actor(t, { stage: 19, at: GRANARY });
  const { Skill } = h.core, xp = (skill) => f.player.getSkillManager().getExperience(skill);
  const before = [Skill.PRAYER, Skill.CRAFTING, Skill.CONSTRUCTION].map(xp);
  await play(f, () => h.talk(f, h.spawn(f, ...TRANQUILITY.harmony)));
  assert.equal(f.said.at(-1).text, "Er, time for me to be off, I think.");
  assert.deepEqual(sounds(f).filter((id) => id === 818), [818, 818]);
  assert.deepEqual([h.stage(f), varp(f), amount(f, I.BLESSED_LAMP)], [20, 130, 1]);
  assert.deepEqual([Skill.PRAYER, Skill.CRAFTING, Skill.CONSTRUCTION].map((skill, i) => xp(skill) - before[i]), [6000, 3000, 2000]);
  assert.deepEqual(["intro", "flood", "words", "cats", "jars", "staples", "operation", "wallbreaker"].map((name) => varbit(f, name)), Array(8).fill(0));
});

test("with no room for the lamp he keeps it until the next talk, and gives a lost one again but not a used one", async (t) => {
  const f = actor(t, { stage: 19, at: GRANARY, items: [I.BARRELCHEST_ANCHOR] });
  while (f.player.getInventory().getFreeSlots() > 0) give(f, I.BONES);
  const npc = h.spawn(f, ...TRANQUILITY.harmony);
  const talk = async () => {
    f.player.getPacketSender().sendInterfaceRemoval();
    await play(f, () => h.talk(f, npc), ["Not right now, thanks."]);
    return amount(f, I.BLESSED_LAMP);
  };
  await play(f, () => h.talk(f, npc));
  assert.deepEqual([h.stage(f), amount(f, I.BLESSED_LAMP)], [20, 0]);
  f.player.getInventory().deleteNumber(I.BONES, 1);
  assert.equal(await talk(), 1);
  assert.equal(await talk(), 1, "one is enough");
  f.player.getInventory().deleteNumber(I.BLESSED_LAMP, 1);
  assert.equal(await talk(), 1, "a lost one");
  f.player.getInventory().deleteNumber(I.BLESSED_LAMP, 1);
  f.player.setAttribute(`${Q}lamp-used`, true);
  assert.equal(await talk(), 0, "a used one");
});

/** Leaves the world as its own logout does it (the area first, then every plugin), and comes back. */
function relog(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
}

test("a logout in the scene outside Rufus' shop still leaves the player with the plan (ours)", async (t) => {
  const f = actor(t, { stage: 8, at: [3507, 3494, 0] });
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS, 1));
  await h.talk(f, h.spawn(f, 6478, [3507, 3495, 0]));
  for (let i = 0; i < 80 && spokenAt(f, "Well, at least I got him to agree") === undefined; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Talk about the meat shipment");
    else if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(f.player.getPrivateArea(), "in the scene's copy");
  relog(f);
  assert.deepEqual([h.stage(f), amount(f, I.CRATE_PART), !!f.player.getPrivateArea()], [9, 6, false]);
  assert.ok(at(f)[0] < 6400, "on the real map");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a logout in Rufus' inspection: before the order nothing has changed, after it the player has it (ours)", async (t) => {
  for (const [words, stage, whistles, orders] of [["Pining?", 12, 1, 0], ["Although I'd prefer it if you took", 13, 0, 1]]) {
    const f = actor(t, { stage: 12, at: TOWER, items: [I.WOLF_WHISTLE], gear: false });
    f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS, 1));
    await item(f, I.WOLF_WHISTLE, "Blow");
    for (let i = 0; i < 120 && spokenAt(f, words) === undefined; i++) {
      if (h.shown(f)) await h.continueLine(f);
      else h.tick(f);
    }
    relog(f);
    assert.deepEqual([h.stage(f), amount(f, I.WOLF_WHISTLE), amount(f, I.SHIPPING_ORDER)], [stage, whistles, orders], words);
    assert.ok(at(f)[0] < 6400, "on the real map");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  }
});

test("a teleport out of the wall's scene frees the player, and Mi-Gor starts over (ours)", async (t) => {
  const f = actor(t, { stage: 18, at: [3804, 2844, 0] });
  await throughDoor(f);
  await h.talk(f, own(f, 547));
  for (let i = 0; i < 30 && varbit(f, "wall") !== 1; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  put(f, 3222, 3218, 0);
  h.ticks(f, 12);
  assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), varbit(f, "wall"), h.stage(f), h.shown(f)], [false, 0, 18, null]);
  put(f, 3804, 2844, 0);
  await throughDoor(f);
  assert.ok(own(f, 547), "he is there again");
  await confront(f);
});

test("walking away from Mi-Gor once his bodyguard is out starts the fight all the same (3519-3523)", async (t) => {
  const f = actor(t, { stage: 18, at: [3804, 2844, 0] });
  await throughDoor(f);
  await h.talk(f, own(f, 547));
  for (let i = 0; i < 40 && spokenAt(f, "What...what is that?") === undefined; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 5);
  assert.ok(own(f, 600).getCombat().getTarget() === f.player);
  assert.equal([...h.core.World.getNpcs()].some((npc) => npc?.getId() === 547 && npc.getOwner?.() === f.player && npc.isRegistered?.()), false);
});

const AWAY = [3222, 3218, 0];
const FADE = 174;
/** Moves the player away, and nothing of what was going on may follow them: no hold, no fade, no talk or box. */
function leftAlone(f, what) {
  const said = f.said.length;
  put(f, ...AWAY);
  h.ticks(f, 2);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: at once`);
  h.ticks(f, 2); // a fade that was already clearing takes three
  assert.equal(overlay(f), null, `${what}: soon`);
  h.ticks(f, 12);
  assert.deepEqual([at(f), f.player.getMovementQueue().isMovementBlocked(), overlay(f), f.said.length - said, h.shown(f) ?? null],
    [AWAY, false, null, 0, null], `${what}: later`);
}

/** The same for a death: they come back at the respawn, free and with nothing of it left. */
function deadAndGone(f, what) {
  const said = f.said.length;
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(-1, 0)); // nothing to lose: Death has no talk
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 20);
  assert.ok(f.player.getHitpoints() > 0 && at(f)[0] < 3600, `${what}: respawned`);
  assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), overlay(f), f.said.length - said, f.player.getPrivateArea() == null],
    [false, null, 0, true], what);
}
const ENDS = { moved: leftAlone, killed: deadAndGone };

for (const [how, end] of Object.entries(ENDS)) test(`somebody ${how} on any tick of the fall in the gas is left alone (ours)`, (t) => {
  const fades = new Set();
  for (let ticks = 1; ticks <= 13; ticks++) {
    const f = actor(t, { stage: 5, at: GRANARY, gear: false });
    put(f, 3786, 2821, 0);
    h.ticks(f, ticks);
    if (overlay(f) === FADE) fades.add(ticks);
    if (spokenAt(f, "Are you alright?") !== undefined) break;
    end(f, `tick ${ticks}`);
  }
  assert.ok(fades.size >= 2, "some of them under the green fade");
});

test("a hold of somebody else's outlives the fall in the gas (ours)", (t) => {
  const f = actor(t, { stage: 5, at: GRANARY, gear: false });
  put(f, 3786, 2821, 0);
  h.ticks(f, 5);
  put(f, ...AWAY);
  f.player.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 14);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
});

/** Both cutscenes, as far as the fade into them (`in`) or out of them (`out`); what they owe the player is had either way. */
const FADES = {
  "into the cats' scene": { async play(t) { return cats(t, () => true); } },
  "out of the cats' scene": { has: [9], async play(t) { return cats(t, (f) => f.player.getPrivateArea()); } },
  "into the inspection": { has: [12], async play(t) { return inspection(t, () => true); } },
  "out of the inspection": { has: [13], async play(t) { return inspection(t, (f) => f.player.getPrivateArea()); } },
};
/** Plays on until the fade to black is up and `when(f)` holds, in the scene once it has been there. */
async function untilFade(f, when, menu) {
  let inside = false;
  const wantsInside = !when({ player: { getPrivateArea: () => null } });
  for (let i = 0; i < 300; i++) {
    const area = f.player.getPrivateArea();
    if (area && overlay(f) === null) inside = true;
    if (overlay(f) === FADE && when(f) && (inside || !wantsInside)) return f;
    if (h.shown(f)?.who === "menu") await h.choose(f, menu);
    else if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail("no fade");
}
async function cats(t, when) {
  const f = actor(t, { stage: 8, at: [3507, 3494, 0], gear: false });
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS, 1));
  await h.talk(f, h.spawn(f, 6478, [3507, 3495, 0]));
  return untilFade(f, when, "Talk about the meat shipment");
}
async function inspection(t, when) {
  const f = actor(t, { stage: 12, at: TOWER, items: [I.WOLF_WHISTLE], gear: false });
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(I.RING_OF_CHAROS, 1));
  await item(f, I.WOLF_WHISTLE, "Blow");
  return untilFade(f, when);
}
for (const [name, { has, play }] of Object.entries(FADES)) for (const [how, end] of Object.entries(ENDS)) {
  test(`somebody ${how} on any tick of the fade ${name} is left alone (ours)`, async (t) => {
    for (let ticks = 0; ticks < 7; ticks++) {
      const f = await play(t);
      h.ticks(f, ticks);
      end(f, `tick ${ticks}`);
      assert.ok(f.player.getPrivateArea() == null, "out of the copy");
      if (has) assert.deepEqual([h.stage(f)], has, `tick ${ticks}: what the scene owed`);
    }
  });
}

/** Something else moves the player and holds them there: what was going on ends without letting them go. */
function heldElsewhere(f, what) {
  put(f, ...AWAY);
  const queue = f.player.getMovementQueue().setBlockMovement(true), hold = queue.getBlockMovementGeneration();
  for (let i = 1; i <= 14; i++) {
    h.tick(f);
    assert.deepEqual([queue.isMovementBlocked(), queue.getBlockMovementGeneration()], [true, hold], `${what}: ${i} later`);
  }
  assert.deepEqual([at(f), overlay(f), f.player.getPrivateArea() == null], [AWAY, null, true], what);
}
for (const [name, { play }] of Object.entries(FADES)) {
  test(`a hold of somebody else's outlives the fade ${name}, taken on any tick of it (ours)`, async (t) => {
    for (let ticks = 0; ticks < 7; ticks++) {
      const f = await play(t);
      h.ticks(f, ticks);
      heldElsewhere(f, `tick ${ticks}`);
    }
  });
}

test("a teleport on the way down in the gas leaves nobody held (ours)", (t) => {
  const f = actor(t, { stage: 5, at: [3786, 2821, 0], gear: false });
  h.ticks(f, 3);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  put(f, 3222, 3218, 0);
  h.ticks(f, 12);
  assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), at(f), overlay(f)], [false, [3222, 3218, 0], null]);
});
