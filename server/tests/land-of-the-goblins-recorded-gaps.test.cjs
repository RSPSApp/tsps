// Run after `yarn build`: node --test tests/land-of-the-goblins-recorded-gaps.test.cjs
// Land of the Goblins gaps from rsprox 1694/1702 (revision 226) and the Wiki: the guards' goblin name
// ("Is it Wormnose?", ticks 977-982), Oldak's fairy-ring box on Confirm (ticks 2515-2519), Grubfoot's
// city and walked-too-far lines (Wiki transcript, "Walking with Grubfoot"), the Preacher's sermon
// (ticks 1017-1909) and the goblin form ending in sunlight and on attacking (Wiki: Goblin potion).
// Every plugin is loaded, on the real cache and map, and each click is the client's own packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GOBLIN_STAGE = 18, TEMPLE_STAGE = 22, STARTED_STAGE = 2, MACHINE_STAGE = 50;
const GUARD_1 = 11314, GRUBFOOT = 11255, GRUBFOOT_FOLLOWER = 11259, DIPFLIP = 11383, PREACHER = 11382;
const OLDAK_RING = 11385, GOBLIN = 655;
const MACHINE = 43101, MACHINE_TILE = [2738, 5218];
const MACHINE_INTERFACE = 738, MACHINE_CONFIRM = 38;
const GOBLIN_FORM_VARBIT = 13612, GOBLIN_FORM_BIT = 1 << 6, FOLLOWING_BIT = 1 << 0;
const NAME_ATTRIBUTE = "land-of-the-goblins:goblin-name";
const ASTRAY = "I want go into Dorgesh-city, not go that way. I meet you back at Dorgesh mines.";
// Bighead, the Preacher, the caged Zanik, and each tribe's priest and guard.
const TEMPLE_NPC_IDS = new Set([11267, 11382, 11264, 11309, 11313, 11307, 11303, 11305, 11311, 11319, 11321, 11318, 11316, 11317, 11320]);
// Wiki (Goblin name): 31 prefixes x 32 body parts.
const PREFIXES = ["Beetle", "Bent", "Blob", "Bone", "Dirt", "Drip", "Earth", "Fat", "Foul", "Frog", "Grass", "Grub",
  "Lump", "Maggot", "Moss", "Mud", "Roach", "Slime", "Slug", "Small", "Smelly", "Snail", "Snot", "Stupid", "Thick",
  "Thin", "Toad", "Ugly", "Wart", "Weed", "Worm"];
const BODY_PARTS = ["arms", "beard", "blood", "bones", "bottom", "brain", "brains", "chin", "ear", "ears", "eye",
  "eyes", "face", "feet", "finger", "fingers", "fists", "foot", "hair", "hands", "head", "knees", "knuckles", "legs",
  "nails", "neck", "nose", "teeth", "thighs", "thumb", "toes", "tongue"];
const NAME_SET = new Set(PREFIXES.flatMap((prefix) => BODY_PARTS.map((part) => prefix + part)));
// The sermon in the recorded words: rsprox 1694 ticks 1225 ("say!"), 1177 ("someday") and 1185 ("lead").
const SERMON = ["You goblins listen!", "This is what Big High War God say!", "Slay enemies of Big High War God!",
  "Enemies must die!", "Not to run from battle!", "Cowards must die!", "Not to show mercy!", "Merciful must die!",
  "Not to doubt Big High War God!", "Doubters must die!", "Not to make own plans!", "Thinkers must die!",
  "In beginning, goblins weak.", "Big High War God make us strong!", "In beginning, goblins have no commander.",
  "Big High War God send commander!", "In time of great war...", "He send commander to lead us.",
  "Now we have no commander.", "But someday he send new commander!", "New commander lead goblins to victory!",
  "Goblins conquer all of world!", "Then Big High War God return!"];
let core;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[2582, 9850], [3744, 4320], [3720, 4300], [3770, 4340], [2739, 5220], [3318, 9613], [2704, 5366], [3222, 3218]]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, { bits = 0, attributes = {}, ...options } = {}) {
  return h.actor(t, { done: [], ...options, attributes: {
    ...attributes, "land-of-the-goblins:migration": 3, ...(bits && { "quest.land_of_the_goblins.bits": bits }),
  } });
}
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
const owned = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === id);
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const guesses = (f) => f.said.map((line) => /Is it (.+)\?$/.exec(line.text)?.[1]).filter(Boolean);
const told = (f) => [...f.messages.map((m) => m.text), ...f.calls.filter((c) => c.name === "sendString").map((c) => c.args[0])];

test("the guards guess a goblin name, guess again, and the taken name is kept (1694 ticks 977-982)", async (t) => {
  const f = actor(t, { stage: GOBLIN_STAGE, at: [2581, 9851, 0], bits: GOBLIN_FORM_BIT });
  login(f);
  const guard = owned(f, GUARD_1);
  assert.ok(guard, "the entrance guard stands by the stairs");

  await h.converse(f, () => h.talk(f, guard), ["Me want get into temple.", "No. You guess again."]);
  const [first, second] = guesses(f);
  assert.ok(NAME_SET.has(first), `first guess is a goblin name: ${first}`);
  assert.ok(NAME_SET.has(second), `second guess is a goblin name: ${second}`);
  assert.equal(h.shown(f)?.who, "menu");
  assert.ok(h.shown(f).text.includes(`Yes, me ${second}.`), "the menu names the guards' latest guess");

  const said = await h.converse(f, async () => {}, [`Yes, me ${second}.`]);
  assert.ok(said.some((line) => line.endsWith(`You go into temple now, ${second}.`)), JSON.stringify(said));
  assert.equal(f.player.getAttribute(NAME_ATTRIBUTE), second, "the taken name is kept");
  const stageVarbits = f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 13599).map((c) => c.args[1]);
  assert.ok(stageVarbits.includes(20), `naming sets stage 20 (1694 tick 980): ${stageVarbits}`);
  h.ticks(f, 8);
  assert.equal(h.stage(f), 22, "arriving in the temple sets stage 22 (1694 tick 988)");
  assert.ok(where(f)[1] > 4260 && where(f)[1] < 4420, `descended into the temple: ${where(f)}`);

  // The same name answers Dipflip in the temple (his "Me [goblin name]. Who you?").
  f.player.setLocation(new core.Location(3744, 4320, 0));
  const dipflip = h.spawn(f, DIPFLIP, [3745, 4320, 0]);
  const dipSaid = await h.converse(f, () => h.talk(f, dipflip));
  assert.ok(dipSaid.some((line) => line === `PLAYER: Me ${second}. Who you?`), JSON.stringify(dipSaid));
  // His own lines are titled with the goblin name while a goblin (217:4, 1694 ticks 980-1920), head still his own.
  assert.ok(f.calls.some((c) => c.name === "sendString" && c.args[0] === second && c.args[1] === ((217 << 16) | 4)),
    "217:4 titles him with the taken name");
  assert.ok(f.messages.some((m) => typeof m.text === "string" && m.text.startsWith(`${second}|Me ${second}. Who you?`)),
    "the chat history line carries the goblin name too");
  // To Zanik he is himself again (1694 tick 1037).
  f.player.getDialogueManager().reset();
  f.player.closeInterruptibleInterfaces();
  core.World.getNpcs().remove(dipflip);
  const zanik = h.spawn(f, 11264, [3745, 4319, 0]);
  const beforeZanik = f.calls.length;
  const zanikSaid = await h.converse(f, () => h.talk(f, zanik));
  assert.ok(zanikSaid.some((line) => line.startsWith("PLAYER:")), JSON.stringify(zanikSaid));
  assert.ok(!f.calls.slice(beforeZanik).some((c) => c.name === "sendString" && c.args[0] === second && c.args[1] === ((217 << 16) | 4)),
    "Zanik hears his own name, not the goblin one");

  const shown = [...f.said.map((line) => line.text), ...told(f).map(String)];
  assert.ok(!shown.some((text) => text.includes("[goblin name]") || text.includes("[tribe name]")), "no bracketed placeholder reaches the player");
});

test("Confirm shows Oldak's fairy-ring box, he works the machine, and the scene follows (1694 ticks 2515-2519)", async (t) => {
  const f = actor(t, { stage: MACHINE_STAGE, at: [2739, 5220, 0], attributes: {
    "land-of-the-goblins:migration": 3,
    "land-of-the-goblins:machine-1": 9, "land-of-the-goblins:machine-2": 4, "land-of-the-goblins:machine-3": 1,
  } });
  h.tick(f);
  const oldak = owned(f, OLDAK_RING);
  assert.ok(oldak, "Oldak stands at the fungus ring");
  const played = [];
  oldak.performAnimation = (animation) => played.push(animation.getId?.() ?? animation);

  await h.clickObject(f, MACHINE, MACHINE_TILE);
  const confirmTick = f.tick;
  await f.connection.dispatch([{
    type: "widget_action", widgetId: (MACHINE_INTERFACE << 16) | MACHINE_CONFIRM,
    groupId: MACHINE_INTERFACE, childId: MACHINE_CONFIRM, buttonNum: 1,
  }]);
  h.tick(f);
  assert.ok(told(f).some((text) => String(text).includes("Oldak activates the fairy ring...")), "his box has no continue");
  assert.ok(f.calls.some((c) => c.name === "sendSoundEffect" && c.args[0] === 5332 && c.args[2] === 0 && c.tick === f.tick),
    "lotg_fairyring_adjust on Confirm");

  await f.connection.dispatch([{ type: "move", worldX: 2750, worldY: 5220, modifierFlags: 0, run: false }]);
  h.tick(f);
  assert.deepEqual(where(f), [2739, 5220], "held while Oldak works");
  assert.ok(played.includes(9318), "lotg_oldak_activating_hacking_machine a tick later");
  assert.ok(f.calls.some((c) => c.name === "sendSoundEffect" && c.args[0] === 5332 && c.args[2] === 50), "the sound again, delayed");

  for (let i = 0; i < 10 && !f.said.some((line) => line.text === "Oldak! It's working!"); i++) h.tick(f);
  assert.ok(f.tick - confirmTick <= 6, "the scene follows four ticks after Confirm");
  assert.ok(f.said.some((line) => line.text === "Oldak! It's working!"), "Zanik's line opens the activation scene");
});

test("Grubfoot's city line on talk in Dorgesh-Kaan, and his turning back when led astray (Wiki: Walking with Grubfoot)", async (t) => {
  const f = actor(t, { stage: STARTED_STAGE, at: [3318, 9613, 0] });
  h.tick(f);
  const waiting = owned(f, GRUBFOOT);
  assert.ok(waiting, "Grubfoot waits in the Dorgeshuun mines");
  await h.converse(f, () => h.talk(f, waiting), ["Follow me."]);
  const follower = owned(f, GRUBFOOT_FOLLOWER);
  assert.ok(follower, "he follows as the follower NPC");

  f.player.setLocation(new core.Location(2747, 5374, 0));
  h.ticks(f, 2);
  const citySaid = await h.converse(f, () => h.talk(f, follower), ["Follow me."]);
  assert.ok(citySaid.some((line) => line.endsWith("So big...so many Dorgesh-goblins...")), JSON.stringify(citySaid));
  // Walking away ends the looping city menu (his "Follow me." jumps back to the top).
  f.player.getDialogueManager().reset();
  f.player.closeInterruptibleInterfaces();

  // In the city's south end on the first floor (it runs down to y 5251) he keeps following.
  for (const y of [5274, 5266, 5252]) {
    f.player.setLocation(new core.Location(2703, y, 1));
    h.ticks(f, 2);
    assert.ok(f.player.getAttribute("quest.land_of_the_goblins.bits") & FOLLOWING_BIT, `still following at 2703,${y},1`);
  }
  assert.ok(!f.said.some((line) => line.text === ASTRAY), "no word inside the city");

  // A step out of Dorgesh-Kaan's south end (y 5250 the last row; the cave walls below start at y 5244) with him a
  // step behind: he says it, then goes back.
  f.player.setLocation(new core.Location(2747, 5250, 0));
  follower.moveTo(new core.Location(2747, 5251, 0));
  h.tick(f);
  f.player.setLocation(new core.Location(2747, 5249, 0));
  for (let i = 0; i < 8 && (f.player.getAttribute("quest.land_of_the_goblins.bits") & FOLLOWING_BIT); i++) h.tick(f);
  assert.equal(f.player.getAttribute("quest.land_of_the_goblins.bits") & FOLLOWING_BIT, 0, "he stops following");
  assert.ok(f.said.some((line) => line.text === ASTRAY), JSON.stringify(f.said.slice(-4)));
  const backAtMine = owned(f, GRUBFOOT);
  assert.ok(backAtMine, "Grubfoot is back");
  assert.deepEqual([backAtMine.getLocation().getX(), backAtMine.getLocation().getY()], [3318, 9613], "waiting at the mine");
  assert.equal(owned(f, GRUBFOOT_FOLLOWER), undefined, "the follower is gone");
});

test("teleported away from Grubfoot, he goes back to the mine without a word from out of view", async (t) => {
  const f = actor(t, { stage: STARTED_STAGE, at: [3318, 9613, 0] });
  h.tick(f);
  await h.converse(f, () => h.talk(f, owned(f, GRUBFOOT)), ["Follow me."]);
  assert.ok(owned(f, GRUBFOOT_FOLLOWER), "he follows");
  f.player.setLocation(new core.Location(3222, 3218, 0));
  for (let i = 0; i < 8 && (f.player.getAttribute("quest.land_of_the_goblins.bits") & FOLLOWING_BIT); i++) h.tick(f);
  assert.equal(f.player.getAttribute("quest.land_of_the_goblins.bits") & FOLLOWING_BIT, 0, "he stops following");
  h.ticks(f, 3);
  assert.ok(!f.said.some((line) => line.text === ASTRAY), "no line from a Grubfoot the player cannot see");
  const backAtMine = owned(f, GRUBFOOT);
  assert.deepEqual([backAtMine.getLocation().getX(), backAtMine.getLocation().getY()], [3318, 9613], "waiting at the mine");
});

test("the temple's own NPCs and the sermon exist only while the player is in the temple", async (t) => {
  const ownedTemple = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && TEMPLE_NPC_IDS.has(npc.getId()));
  const ownedTasks = (f) => [...core.TaskManager.activeTasks, ...core.TaskManager.pendingTasks.toArray()]
    .filter((task) => task.isRunning() && task.key?.getOwner?.() === f.player);
  const f = actor(t, { stage: TEMPLE_STAGE, at: [3222, 3218, 0] });
  login(f);
  h.ticks(f, 2);
  assert.deepEqual(ownedTemple(f).map((npc) => npc.getId()), [], "nothing spawned for a player logging in away");
  assert.deepEqual(ownedTasks(f).length, 0, "no sermon running");

  f.player.setLocation(new core.Location(3744, 4320, 0));
  h.tick(f);
  assert.ok(owned(f, PREACHER), "the Preacher is there on arrival");
  assert.ok(ownedTasks(f).length > 0, "and preaching");

  f.player.setLocation(new core.Location(2581, 9851, 0));
  h.tick(f);
  assert.deepEqual(ownedTemple(f).map((npc) => npc.getId()), [], "gone once the player leaves");
  assert.equal(ownedTasks(f).length, 0, "the sermon stops with him");
});

test("the Preacher stands at 3744,4319 and preaches every 8 ticks, 16 after Thinkers must die! and at a round's end (1694 ticks 1017-1909)", async (t) => {
  const f = actor(t, { stage: TEMPLE_STAGE, at: [3744, 4320, 0] });
  h.tick(f);
  const preacher = owned(f, PREACHER);
  assert.ok(preacher, "the Preacher stands in the temple");
  assert.deepEqual([preacher.getLocation().getX(), preacher.getLocation().getY()], [3744, 4319]);
  const heard = [];
  preacher.forceChat = (text) => heard.push({ tick: core.World.processCycle, text });
  h.ticks(f, 210);
  assert.ok(heard.length >= SERMON.length, `a line every 8 ticks: ${heard.length} in 210`);
  heard.forEach(({ tick, text }, index) => {
    const line = SERMON.indexOf(text);
    assert.ok(line >= 0, `a sermon line: ${text}`);
    if (!index) return;
    const prev = heard[index - 1];
    const prevLine = SERMON.indexOf(prev.text);
    assert.equal(line, (prevLine + 1) % SERMON.length, "the lines keep their order, round after round");
    const gap = prev.text === "Thinkers must die!" || prevLine === SERMON.length - 1 ? 16 : 8;
    assert.equal(tick - prev.tick, gap, `the pause after "${prev.text}"`);
  });
  assert.ok(heard.some(({ text }) => text === "This is what Big High War God say!"), "the recorded words, not the Wiki's");
});

test("leaving the Goblin Cave for the surface ends the goblin form (Wiki: Goblin potion, direct sunlight)", async (t) => {
  const f = actor(t, { stage: GOBLIN_STAGE, at: [2617, 9797, 0], bits: GOBLIN_FORM_BIT });
  login(f);
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 1, "a goblin in the cave");
  h.ticks(f, 2);
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 1, "still a goblin inside");
  f.player.setLocation(new core.Location(2700, 9800, 0));
  h.ticks(f, 3);
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 0, "human again in the sunlight");
});

test("goblin mail worn with a full pack is destroyed by a teleport out of the cave, and only by that (Wiki)", async (t) => {
  const MAIL = core.ItemIdentifiers.GOBLIN_MAIL, BODY = core.Equipment.BODY_SLOT;
  for (const [free, teleport, worn, packed] of [[0, true, -1, 0], [1, true, -1, 1], [0, false, MAIL, 0]]) {
    const f = actor(t, { stage: GOBLIN_STAGE, at: [2617, 9797, 0], bits: GOBLIN_FORM_BIT });
    login(f);
    h.ticks(f, 2); // the zone's exit is only told of a player it has seen inside
    f.player.getEquipment().set(BODY, new core.Item(MAIL, 1));
    const pack = f.player.getInventory();
    pack.resetItems();
    for (let slot = free; slot < 28; slot++) pack.setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
    const label = `${free} free, ${teleport ? "teleport" : "on foot"}`;
    const away = new core.Location(3222, 3218, 0);
    if (teleport) core.TeleportHandler.teleport(f.player, away, core.TeleportType.NORMAL, false);
    else f.player.setLocation(away);
    h.ticks(f, 10);
    assert.deepEqual(where(f), [3222, 3218]);
    assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 0, `human again, ${label}`);
    assert.equal(f.player.getEquipment().get(BODY).getId(), worn, label);
    assert.equal(pack.getAmount(MAIL), packed, label);
    assert.equal(pack.getAmount(core.ItemIdentifiers.LOGS), 28 - free, label);
  }
});

test("a goblin logging in out of the caves is human again (Wiki: Goblin potion, direct sunlight)", async (t) => {
  const f = actor(t, { stage: GOBLIN_STAGE, at: [3222, 3218, 0], bits: GOBLIN_FORM_BIT });
  login(f);
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 0, "no goblin in the sunlight");
  assert.equal(f.player.getAttribute("quest.land_of_the_goblins.bits") & GOBLIN_FORM_BIT, 0);
});

test("attacking something ends the goblin form (Wiki: Goblin potion)", async (t) => {
  const f = actor(t, { stage: GOBLIN_STAGE, at: [2617, 9797, 0], bits: GOBLIN_FORM_BIT });
  login(f);
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 1, "a goblin in the cave");
  const goblin = h.spawn(f, GOBLIN, [2618, 9797, 0]);
  h.ticks(f, 2);
  const clickType = goblin.getCurrentDefinition(f.player).getActions().findIndex((action) => action === "Attack") + 1;
  assert.ok(clickType > 0, "the goblin has an Attack option");
  await h.dispatch(f, { type: "npc_option", index: goblin.getIndex(), clickType });
  h.tick(f);
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 0, "human again on attacking");
});

test("a combat spell cast on a monster ends the goblin form too (Wiki: Goblin potion)", async (t) => {
  const f = actor(t, { stage: GOBLIN_STAGE, at: [2617, 9797, 0], bits: GOBLIN_FORM_BIT });
  login(f);
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 1, "a goblin in the cave");
  const goblin = h.spawn(f, GOBLIN, [2619, 9797, 0]);
  const { Item, ItemIdentifiers } = core;
  f.player.getInventory().add(new Item(ItemIdentifiers.AIR_RUNE, 10));
  f.player.getInventory().add(new Item(ItemIdentifiers.MIND_RUNE, 10));
  h.ticks(f, 2);
  const spell = core.CacheDefinitions.getSpellByName("Wind Strike");
  await h.dispatch(f, { type: "spell_on_npc", targetIndex: goblin.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId });
  // The harness's tick leaves combat alone (as cox-douse-sounds does, it is run here).
  for (let i = 0; i < 3; i++) {
    h.tick(f);
    f.player.getCombat().preMovementProcess();
    f.player.getCombat().postMovementProcess();
  }
  assert.ok(f.player.getInventory().getAmount(ItemIdentifiers.MIND_RUNE) < 10, "the spell was cast");
  assert.equal(f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT), 0, "human again on casting at it");
});
