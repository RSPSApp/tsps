// Run after `yarn build`: node --test tests/family-crest-parity.test.cjs
//
// Family Crest against the public normal-world recordings of revision 243 and 242 on rsprox.com, cited by their first
// eight characters. docs/quests/family-crest/README.md has the table of them.
// Real Player, PlayerSession and ClientConnection, plugins, cache and map: clicks are packets, ticks are World.process's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");

const S = { UNSTARTED: 0, DIMINTHEIS: 1, CALEB: 2, CALEB_PIECE: 3, SEEKING_AVAN: 4, GEM_TRADER: 5, AVAN: 6, BOOT: 7, AVAN_PIECE: 8,
  JOHNATHON: 9, CURED: 10, COMPLETE: 11 };
const NPC = { DIMINTHEIS: [4984, [3280, 3403]], CALEB: [4986, [2818, 3448]], AVAN: [4983, [3300, 3279]], GEM_TRADER: [2874, [3286, 3213]],
  BOOT: [4985, [2980, 9808]], JOHNATHON: [4988, [3280, 3502, 1]], CHRONOZON: [4987, [3089, 9934]] };
const FAR = [3222, 3218, 0];
const MESSAGEBOX = 229;

let I;
before(async () => {
  h.key = "family_crest";
  await h.setup([[3280, 3403], [2818, 3448], [3300, 3279], [3286, 3213], [2980, 9808], [3280, 3502], [2722, 9690], [3089, 9934], [3222, 3218], [3272, 3185]],
    { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
/** Game messages; the music tracks of the places the tests move a player through aside. */
const texts = (f) => f.messages.filter((m) => m.type === undefined).map((m) => String(m.text))
  .filter((text) => !text.startsWith("You have unlocked a new music track"));
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const clear = (f) => { f.calls.length = 0; f.messages.length = 0; f.animations.length = 0; };

function actor(t, { at, stage = 0, items = [], level = 70 } = {}) {
  const f = h.actor(t, { at, stage, done: [] });
  const skills = f.player.getSkillManager(), { Skill } = h.core;
  for (const skill of [Skill.MAGIC, Skill.MINING, Skill.SMITHING, Skill.CRAFTING, Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, level);
    skills.setCurrentLevel(skill, level, false);
  }
  for (const id of items) f.player.getInventory().add(new h.core.Item(id, 1), false);
  clear(f);
  return f;
}
const beside = ([, [x, y, z = 0]]) => [x + 1, y, z];

const TELEPORT_SUPPLIES = () => [I.LAW_RUNE, I.AIR_RUNE, I.FIRE_RUNE, I.VARROCK_TELEPORT];
/** What the quest keeps of the player: stage, pack, experience, and what it has told them. */
function kept(f) {
  const skills = f.player.getSkillManager(), { Skill } = h.core;
  return {
    stage: h.stage(f),
    pack: f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && !TELEPORT_SUPPLIES().includes(item.getId())).map((item) => `${item.getId()}x${item.getAmount()}`).sort(),
    xp: [Skill.MINING, Skill.SMITHING, Skill.CRAFTING].map((skill) => skills.getExperience(skill)),
    told: texts(f),
    attributes: ["family-crest:crest-handed", "family-crest:gauntlets"].map((key) => f.player.getAttribute(key)),
  };
}

/** Continues the talk (answering menus with `picks`) until `at` shows: a piece of the line, box or menu entry. */
async function until(f, npc, at, picks = []) {
  const queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk ended before "${at}"`);
    if (line.text.includes(at)) return line;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  return assert.fail(`"${at}" never came`);
}
const goOn = (f, pick) => (pick ? h.choose(f, pick) : h.continueLine(f));

// --- A talk its player has left ------------------------------------------------------------------------

const CREST_PARTS = ["CREST_PART", "CREST_PART_2", "CREST_PART_3"];
/** Every step that changes something: who, the stage, what is carried, the line or menu it hangs on, and the menu's answer. */
const STEPS = [
  ["the start", "DIMINTHEIS", S.UNSTARTED, [], "Yes.|No.", ["Why would a nobleman live in a dump like this?", "So where is this crest?"], "Yes."],
  ["the fish list, 'Ok, I will get those.'", "CALEB", S.DIMINTHEIS, [], "Ok, I will get those.|", ["Are you Caleb Fitzharmon?", "So can I have your bit?"], "Ok, I will get those."],
  ["the fish list, 'just give me the crest'", "CALEB", S.DIMINTHEIS, [], "Why don't you just give me the crest?", ["Are you Caleb Fitzharmon?", "So can I have your bit?"], null, "Why don't you just give me the crest?"],
  ["the fish", "CALEB", S.CALEB, ["SHRIMPS", "SALMON", "TUNA", "BASS", "SWORDFISH"], "You exchange the fish"],
  ["where Avan is", "CALEB", S.CALEB_PIECE, [], "Avan a while ago though.", ["Uh.. what happened to the rest of the crest?"]],
  ["the Gem trader", "GEM_TRADER", S.SEEKING_AVAN, [], "Maybe we'll all get lucky", ["I'm in search of a man named Avan Fitzharmon."]],
  ["Avan's errand", "AVAN", S.GEM_TRADER, [], "Unfortunately he has apparently returned", ["I'm looking for a man named Avan Fitzharmon."]],
  ["Boot", "BOOT", S.AVAN, [], "Hello. I'm in search of very high quality gold.", ["Hello. I'm in search of very high quality gold."], null, "Hello. I'm in search of very high quality gold."],
  ["the jewellery", "AVAN", S.BOOT, ["PERFECT_RING", "PERFECT_NECKLACE"], "You hand Avan the perfect gold"],
  ["Johnathon", "JOHNATHON", S.AVAN_PIECE, [], "I am here to retrieve your fragment"],
  ["the crest", "DIMINTHEIS", S.CURED, ["FAMILY_CREST"], "You hand the crest over"],
  ["the crest in pieces", "DIMINTHEIS", S.CURED, CREST_PARTS, "You hand the crest pieces over"],
  ["the reward", "DIMINTHEIS", S.CURED, ["FAMILY_CREST"], "They can also be granted extra powers"],
  ["Avan's lost piece", "AVAN", S.CURED, ["CREST_PART_2", "CREST_PART_3"], "In hindsight, it seems I was right.", ["I have lost the fragment you gave me..."]],
  ["Caleb's lost piece", "CALEB", S.AVAN_PIECE, ["CREST_PART"], "Caleb hands over his crest piece", ["I have lost the piece you gave me."]],
  ["the lost gauntlets", "DIMINTHEIS", S.COMPLETE, [], "Here you go.", ["Other", "Yes please."]],
  ["an imbue", "AVAN", S.COMPLETE, ["STEEL_GAUNTLETS"], "That sounds good, improve them for me.", ["That sounds good, improve them for me."], null, "That sounds good, improve them for me."],
];

/** Plays up to the step. `spoken`: the player's own line has the menu entry's words, so it is the one after the pick. */
async function reach(t, [, who, stage, items, at, picks = [], , spoken]) {
  const f = actor(t, { at: beside(NPC[who]), stage, items: items.map((name) => I[name]) });
  const npc = h.spawn(f, ...NPC[who]);
  await until(f, npc, at, picks);
  if (spoken) await h.choose(f, spoken);
  clear(f);
  return { f, npc };
}

const give = (f, id, amount = 1) => f.player.getInventory().add(new h.core.Item(id, amount), false);
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
/** What takes a player out of a talk, or away from a lever; the spell and the tablet by their clicks. */
const WAYS_OUT = {
  "moved away": (f) => f.player.moveTo(new h.core.Location(...FAR)),
  dead: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "in a forced move": (f) => {
    const { ForceMovement, Location } = h.core;
    f.player.setForceMovement(new ForceMovement(f.player.getLocation().clone(), new Location(1, 0), 0, 60, 1, 819));
  },
  "casting a teleport": async (f) => {
    for (const [id, amount] of [[I.LAW_RUNE, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1]]) give(f, id, amount);
    await f.connection.dispatch([{ type: "widget_action", widgetId: (218 << 16) | 26, groupId: 218, childId: 26, buttonNum: 1 }]);
    f.connection.processTurnPackets();
    assert.equal(f.player.isTeleportingReturn(), true, "the cast has begun");
  },
  "breaking a teleport tablet": async (f) => {
    give(f, I.VARROCK_TELEPORT);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, option: "Break" }]);
    f.connection.processTurnPackets();
    assert.equal(f.player.isTeleportingReturn(), true, "the tablet is broken");
  },
  "logged out": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
  },
};
for (const step of STEPS) {
  test(`a talk left behind: ${step[0]}`, async (t) => {
    const { f } = await reach(t, step);
    const was = kept(f);
    await goOn(f, step[6]);
    assert.notDeepEqual(kept(f), was, "the step changes something for a player who is there");
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      const { f: g } = await reach(t, step);
      const before = kept(g);
      await leave(g);
      // The client's click is on its way as the player goes: the box it answers is the one that was up.
      if (h.shown(g)) await goOn(g, step[6]);
      assert.deepEqual({ ...kept(g), told: kept(g).told.filter((m) => m !== "Oh dear, you are dead!") }, before, way);
      assert.equal(h.shown(g), null, `${way}: no line, box or menu comes after it`);
    }
  });
}

/**
 * The client's answer to the box or menu that is up now, for whatever is up by then: in the turn that opened it (`sameTurn`), or as
 * the packet of a later one.
 */
function answerNow(f, pick) {
  const group = chatbox(f);
  const packet = pick
    ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: h.MultiChatboxPrompt.getPending(f.player).options.indexOf(pick) + 1 }
    : { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
  return async (sameTurn) => {
    await f.connection.dispatch([packet], sameTurn);
    if (!sameTurn) h.tick(f);
  };
}

/** Another feature's lone box, sent as features send one: over whatever is up, with nothing closed first. */
const LONE_BOXES = {
  229: (f) => h.core.StatementDialogue.send(f.player, "Something else entirely."),
  193: (f) => h.core.ItemStatementDialogue.send(f.player, I.BRONZE_DAGGER, "Something else entirely."),
  231: (f) => new h.core.NpcDialogue(0, NPC.BOOT[0], "Something else entirely.").send(f.player),
  217: (f) => h.core.PlayerDialogue.send(f.player, "Something else entirely.", 588),
};
/** Two boxes their talks end on, one with a line to come, and a line: how each is come to from its step. */
const DISPLACED = {
  "Avan's imbue": ["an imbue", true],
  "Johnathon's sweat": ["Johnathon", true, "Sweat is pouring"],
  "the gauntlets given back": ["the lost gauntlets", true],
  "the last line of the quest": ["the reward", false],
};
for (const [what, [name, box, words]] of Object.entries(DISPLACED)) {
  test(`another's box over ${what}: continued, it ends the talk and stays`, async (t) => {
    for (const [group, open] of Object.entries(LONE_BOXES)) {
      for (const later of [0, 1]) {
        const { f } = await reach(t, STEPS.find(([step]) => step === name));
        if (box) await h.continueLine(f);
        while (words && !h.shown(f).text.includes(words)) await h.continueLine(f);
        const label = `${group}, ${later} ticks later`, before = kept(f);
        open(f);
        h.ticks(f, later);
        assert.equal(chatbox(f), Number(group), `${label}: it is up`);
        clear(f);
        if (later) {
          assert.equal(f.player.getDialogueManager().isActive(), false, `${label}: the talk is over by itself`);
          await h.continueLine(f);
          assert.deepEqual(kept(f), { ...before, told: [] }, `${label}: nothing comes of it`);
          assert.equal(chatbox(f), -1, `${label}: the Continue is the box's own`);
          assert.deepEqual(f.calls.filter((c) => c.name === "sendInterfaceRemoval"), [], label);
          continue;
        }
        await answerNow(f)(true);
        assert.deepEqual(kept(f), { ...before, told: [] }, `${label}: nothing comes of it`);
        assert.equal(chatbox(f), Number(group), `${label}: it is still up`);
        assert.deepEqual(f.calls.filter((c) => c.name === "sendInterfaceRemoval"), [], label);
        assert.equal(h.shown(f), null, `${label}: the talk is over`);
      }
    }
  });
}

const MAIN_MODAL = (161 << 16) | 16, CHAT_MODAL = (162 << 16) | 568;
const mounted = (f, target) => f.player.getPacketSender().getSubInterfaceAt(target)?.groupId;
/** Windows, opened by the calls features open them with: how, and whether it is still there. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12 && mounted(f, MAIN_MODAL) === 12],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_MODAL, 259, 0), (f) => mounted(f, MAIN_MODAL) === 259],
  "a creation menu": [(f) => {
    f.picked = [];
    f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute: (...pick) => f.picked.push(pick) }));
  }, (f) => mounted(f, CHAT_MODAL) === 270 && f.player.getCreationMenu() !== null && f.player.getPacketSender().getVarbit(10670) === 1],
  "an amount prompt": [(f) => {
    f.player.setEnteredAmountAction({ execute() {} });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getEnteredAmountAction() !== null],
  "a name prompt": [(f) => {
    f.player.setEnteredSyntaxAction({ execute() {} });
    f.player.getPacketSender().sendEnterInputPrompt("What name?");
  }, (f) => f.player.getEnteredSyntaxAction() !== null],
};
/** Every step, and the boxes two talks end on. */
const OPENED_OVER = [...STEPS.map((step) => [step[0], step, 0]),
  ["Avan's imbue box", STEPS.find(([name]) => name === "an imbue"), 1], ["Johnathon's sweat box", STEPS.find(([name]) => name === "Johnathon"), 2]];
for (const [what, step, further] of OPENED_OVER) {
  test(`a window opened over a talk ends it and stays, but for a creation menu when they are moved: ${what}`, async (t) => {
    for (const [window, [open, isUp]] of Object.entries(WINDOWS)) {
      for (const [later, moved] of [[0, false], [1, false], [0, true]]) {
        const { f } = await reach(t, step);
        for (let i = 0; i < further; i++) await h.continueLine(f);
        const label = `${window}, ${later} ticks later${moved ? ", moved away" : ""}`, before = kept(f), answer = answerNow(f, further ? null : step[6]);
        const stays = !(moved && window === "a creation menu");
        open(f);
        if (moved) f.player.moveTo(new h.core.Location(...FAR));
        h.ticks(f, later);
        assert.equal(isUp(f), stays, `${label}: it is up`);
        if (later) assert.deepEqual([h.shown(f), chatbox(f)], [null, -1], `${label}: the talk is over by itself`);
        clear(f);
        await answer(!later);
        assert.deepEqual(kept(f), { ...before, told: [] }, `${label}: nothing comes of the answer`);
        assert.equal(isUp(f), stays, `${label}: it is still up`);
        assert.deepEqual([h.shown(f), chatbox(f)], [null, -1], `${label}: the talk is over`);
        assert.deepEqual(f.calls.filter((c) => c.name === "sendInterfaceRemoval"), [], label);
        if (window !== "a creation menu") continue;
        await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 3 }], true);
        assert.deepEqual(f.picked, stays ? [[I.BRONZE_DAGGER, 3]] : [], `${label}: its own answer counts while it is up`);
      }
    }
  });
}

test("Family Pest's own creation menu, in a talk this quest plays for it, is the talk's: the pairs and the box come", async (t) => {
  const f = actor(t, { at: beside(NPC.AVAN), stage: S.COMPLETE, items: [I.GOLDSMITH_GAUNTLETS] });
  h.quest("family_pest").setStage(f.player, 3);
  const npc = h.spawn(f, ...NPC.AVAN);
  await h.talk(f, npc, h.core.NpcDefinition.forId(387).getActions().indexOf("Gauntlets") + 1);
  for (let i = 0; i < 12 && mounted(f, CHAT_MODAL) !== 270; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.split("|")[0]);
    else await h.continueLine(f);
  }
  assert.equal(mounted(f, CHAT_MODAL), 270);
  h.ticks(f, 3);
  assert.equal(mounted(f, CHAT_MODAL), 270, "it waits for its answer");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 }]);
  h.tick(f);
  assert.equal(count(f, I.GOLDSMITH_GAUNTLETS), 3);
  assert.equal(chatbox(f), 193, "the talk goes on");
});

test("the steps Family Pest's menus lead to, left behind: no gauntlets back and no imbue for a player moved away", async (t) => {
  for (const [who, items, at, picks, id] of [
    ["DIMINTHEIS", [], "Here you go.", ["Other", "Yes please."], I.STEEL_GAUNTLETS],
    ["AVAN", [I.STEEL_GAUNTLETS], "That sounds good, improve them for me.", ["Gauntlets", "That sounds good, improve them for me."], I.GOLDSMITH_GAUNTLETS],
  ]) {
    for (const moved of [false, true]) {
      const f = actor(t, { at: beside(NPC[who]), stage: S.COMPLETE, items });
      h.quest("family_pest").setStage(f.player, 1);
      await until(f, h.spawn(f, ...NPC[who]), at, picks);
      if (h.shown(f).who === "menu") await h.choose(f, at);
      if (moved) f.player.moveTo(new h.core.Location(...FAR));
      await h.continueLine(f);
      assert.equal(count(f, id), moved ? 0 : 1, `${who}, ${moved ? "moved away" : "there"}`);
      assert.equal(chatbox(f), moved ? -1 : 193, `${who}: the box`);
    }
  }
});

test("a talk left behind: the hand-in is there again for a player who comes back", async (t) => {
  const { f, npc } = await reach(t, STEPS.find(([name]) => name === "the reward"));
  f.player.moveTo(new h.core.Location(...FAR));
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(...beside(NPC.DIMINTHEIS)));
  h.ticks(f, 2);
  await until(f, npc, "They can also be granted extra powers");
  await h.continueLine(f);
  assert.equal(h.stage(f), S.COMPLETE);
  assert.equal(count(f, I.STEEL_GAUNTLETS), 1);
});

test("Dimintheis's talks of other quests still come first: Defender of Varrock's while it needs him, Family Pest's own while it is under way", async (t) => {
  const after = async (key, stage) => {
    const f = actor(t, { at: beside(NPC.DIMINTHEIS), stage: S.COMPLETE, items: [I.STEEL_GAUNTLETS] });
    if (key) h.quest(key).setStage(f.player, stage);
    const npc = h.spawn(f, ...NPC.DIMINTHEIS);
    await h.talk(f, npc);
    const first = h.shown(f).text;
    await h.choose(f, "Other");
    await h.continueLine(f);
    return [first, h.shown(f).text];
  };
  assert.deepEqual(await after(), ["Have you got any quests for me?|Other", "Do you have any gauntlets for me?"]);
  assert.deepEqual(await after("family_pest", 1), ["Family Pest|Other", "Do you have any gauntlets for me?"]);
  assert.deepEqual(await after("defender_of_varrock", 48),
    ["Have you got any quests for me?|Other", "Do you have any gauntlets for me?|I need your help with the zombie invasion."]);
});

// --- Completion ----------------------------------------------------------------------------------------

test("8a4df274 t2952, 4e067f43 t4419: jingle 152, and the gauntlets on the scroll at zoom 400, 73,128", async (t) => {
  const { f } = await reach(t, STEPS.find(([name]) => name === "the reward"));
  const sender = f.player.getPacketSender(), jingles = [], places = [];
  const jingle = sender.sendJingle.bind(sender), place = sender.sendInterfacePosition.bind(sender);
  sender.sendJingle = (...args) => { jingles.push(args); return jingle(...args); };
  sender.sendInterfacePosition = (...args) => { places.push(args); return place(...args); };
  await h.continueLine(f);
  assert.equal(f.player.getInterfaceId(), 153, "the scroll is up");
  assert.deepEqual(jingles, [[152, 6325]]);
  const model = (153 << 16) | 5;
  assert.deepEqual(f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[0] === model).map((c) => c.args), [[model, I.STEEL_GAUNTLETS, 400]]);
  assert.deepEqual(places.filter(([uid]) => uid === model), [[model, 73, 128]]);
});

// --- Chronozon -----------------------------------------------------------------------------------------

const BLASTS = ["Wind Blast", "Water Blast", "Earth Blast", "Fire Blast"];

/** World ticks with combat in them, in World.process's order: tasks, clicks, combat around the movement, hits. */
function fight(f, npc, ticks) {
  const { World, TaskManager } = h.core, combat = f.player.getCombat();
  for (let i = 0; i < ticks; i++) {
    f.tick++;
    World.processCycle++;
    TaskManager.process();
    f.connection.processTurnPackets();
    combat.preMovementProcess();
    f.player.getMovementQueue().process();
    combat.postMovementProcess();
    if (npc.isRegistered()) npc.process();
    HitQueue.processAll(World.processCycle);
    f.player.getSession().flushClient(World.processCycle);
    f.player.resetUpdating();
  }
}
async function cast(f, npc, name) {
  const spell = h.core.CombatSpells.getCombatSpellByName(name), widget = h.core.CacheDefinitions.getSpellByName(name);
  for (const rune of spell.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
  await f.connection.dispatch([{ type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
  f.connection.processTurnPackets();
}
/** Casts each Blast at him, every one hitting for real damage. */
async function weaken(t, f, npc, names = BLASTS) {
  const accurate = t.mock.method(h.core.PendingHit.prototype, "isAccurate", () => true);
  const damage = t.mock.method(h.core.PendingHit.prototype, "getTotalDamage", () => 5);
  for (const name of names) {
    clear(f);
    await cast(f, npc, name);
    for (let i = 0; i < 12 && !texts(f).includes("Chronozon weakens..."); i++) fight(f, npc, 1);
    assert.ok(texts(f).includes("Chronozon weakens..."), name);
    fight(f, npc, 5);
    npc.setHitpoints(npc.getMaxHitpoints()); // the player hits back between casts, which could finish him early
  }
  accurate.mock.restore();
  damage.mock.restore();
  f.player.getCombat().reset();
}
/** His last hit points go to a hit through his real hit queue, as he stands still; the kill is the player's. */
function finish(f, npc) {
  npc.getMovementQueue().setBlockMovement(true).reset();
  fight(f, npc, 4);
  npc.setHitpoints(1);
  npc.getCombat().getHitQueue().addPendingHit(new h.core.PendingHit(f.player, npc, h.core.CombatFactory.MELEE_COMBAT,
    { delay: 0, damage: 5, rollAccuracy: false, experience: false, handleAfterHitEffects: false }), 0);
  fight(f, npc, 1);
}
/** A player who has cured Johnathon, and Chronozon. */
function lair(t, { stage = S.CURED, items = [], at = [3089, 9938, 0] } = {}) {
  const f = actor(t, { at, stage, items, level: 99 });
  f.player.setHitpoints(990);
  const npc = h.spawn(f, ...NPC.CHRONOZON);
  h.tick(f);
  return { f, npc };
}
/** Taken out of the world (World.process empties the queue). */
const gone = (npc) => h.core.World.getRemoveNPCQueue().includes(npc);
const ground = (f, id) => h.core.World.getItems().filter((item) => item.getOwner() === f.player.getUsername() && item.getItem().getId() === id
  && !item.isPendingRemoval());

test("8a4df274 t2828-2835, 4e067f43 t4295-4302: Johnathon's piece the tick he starts to die, his ashes and his going six ticks later", async (t) => {
  const { f, npc } = lair(t);
  await weaken(t, f, npc);
  finish(f, npc);
  assert.deepEqual([ground(f, I.CREST_PART_3).length, npc.getAnimation()?.getId() === 68], [0, false], "the hit's own tick (t2828)");
  clear(f);
  fight(f, npc, 1);
  assert.equal(npc.getAnimation()?.getId(), 68, "demon_death_greater (t2829)");
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]), [398], "black_demon_death with it");
  const [piece, ...more] = ground(f, I.CREST_PART_3);
  assert.ok(piece, "the piece with it");
  assert.equal(more.length, 0);
  assert.deepEqual([piece.getPosition().getX(), piece.getPosition().getY()], [npc.getLocation().getX(), npc.getLocation().getY()], "on his own tile");
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const timing = ItemOnGroundManager.getTiming(piece);
  assert.deepEqual([timing.privateUntilTick, timing.expiresTick - timing.createdTick], [0, 200], "neverturnpublic, despawn=200");
  fight(f, npc, 5);
  assert.deepEqual([ground(f, I.VILE_ASHES).length, gone(npc)], [0, false], "five ticks on");
  fight(f, npc, 1);
  assert.deepEqual([ground(f, I.VILE_ASHES).length, ground(f, I.CREST_PART_3).length, gone(npc)], [1, 1, true], "six ticks on (t2835)");
});

test("the piece is owed only from Johnathon's cure to the crest: no piece at his fall otherwise", async (t) => {
  for (const [why, options] of [["before the cure", { stage: S.JOHNATHON }], ["after the quest", { stage: S.COMPLETE }], ["carried", { items: [781] }], ["the crest made", { items: [782] }]]) {
    const { f, npc } = lair(t, options);
    await weaken(t, f, npc);
    finish(f, npc);
    fight(f, npc, 7);
    assert.ok(gone(npc), why);
    assert.deepEqual([ground(f, I.CREST_PART_3).length, ground(f, I.VILE_ASHES).length], [0, 1], why);
  }
});

test("the Blasts count for the life of his they hit: a new Chronozon needs all four again", async (t) => {
  const { f, npc } = lair(t);
  await weaken(t, f, npc);
  h.core.World.getNpcs().remove(npc);
  const next = h.spawn(f, ...NPC.CHRONOZON);
  h.tick(f);
  finish(f, next);
  clear(f);
  fight(f, next, 1);
  assert.equal(next.getHitpoints(), next.getMaxHitpoints(), "back to full");
  assert.deepEqual(texts(f), ["Chronozon regenerates..."]);
});

/** What can become of the player Johnathon's piece is owed to, once the last hit has landed. */
const FATES = {
  "stays": () => {},
  "dies": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "teleports away": (f) => f.player.moveTo(new h.core.Location(...FAR)),
  "logs out": (f) => h.core.World.removeNow(f.player),
};
/** Two players at one Chronozon, both owed the piece; `first`: which of them casts the Blasts. */
async function twoAtChronozon(t, first, options) {
  const { f, npc } = lair(t, options);
  const g = actor(t, { at: [3090, 9938, 0], stage: S.CURED, level: 99 });
  g.player.setHitpoints(990);
  h.tick(g);
  const [blaster, other] = first ? [f, g] : [g, f];
  await weaken(t, blaster, npc);
  return { blaster, other, npc };
}
/** Whose pieces lie in the world, of these two. */
const pieces = (blaster, other) => ({ blaster: ground(blaster, I.CREST_PART_3).length, other: ground(other, I.CREST_PART_3).length });

for (const first of [true, false]) for (const lastHit of ["blaster", "other"]) {
  const who = `the ${first ? "first" : "second"} player casts the Blasts, ${lastHit === "blaster" ? "and lands the last hit" : "the other lands the last hit"}`;
  for (const [fate, happen] of Object.entries(FATES)) for (const when of fate === "stays" ? ["throughout"] : ["before he starts to die", "as he dies"]) {
    test(`two at Chronozon, one piece and it is the Blaster's: ${who}; the Blaster ${fate} ${when}`, async (t) => {
      const { blaster, other, npc } = await twoAtChronozon(t, first);
      npc.getCombat().addDamage(other.player, 1);
      finish(lastHit === "blaster" ? blaster : other, npc);
      assert.deepEqual(pieces(blaster, other), { blaster: 0, other: 0 }, "the last hit's own tick");
      if (when === "before he starts to die") happen(blaster);
      fight(other, npc, 1);
      assert.equal(npc.getAnimation()?.getId(), 68, "he starts to die");
      assert.deepEqual(pieces(blaster, other), { blaster: 1, other: 0 }, "as he starts to die");
      if (when === "as he dies") happen(blaster);
      fight(other, npc, 6);
      assert.ok(gone(npc), "his loot has been dealt with");
      assert.deepEqual(pieces(blaster, other), { blaster: 1, other: 0 }, "after his ashes");
    });
  }
}

test("two at Chronozon: damage that lands between the last hit and his fall moves his ashes, not the piece", async (t) => {
  const { blaster, other, npc } = await twoAtChronozon(t, true);
  finish(blaster, npc);
  npc.getCombat().addDamage(other.player, 500);
  fight(blaster, npc, 7);
  assert.deepEqual([ground(blaster, I.VILE_ASHES).length, ground(other, I.VILE_ASHES).length], [0, 1], "the kill's loot is the other's");
  assert.deepEqual(pieces(blaster, other), { blaster: 1, other: 0 });
});

test("two at Chronozon: a Blaster who is not owed the piece leaves none for the other", async (t) => {
  const { blaster, other, npc } = await twoAtChronozon(t, true, { items: [781] });
  npc.getCombat().addDamage(other.player, 1);
  finish(blaster, npc);
  h.core.World.removeNow(blaster.player);
  fight(other, npc, 7);
  assert.ok(gone(npc));
  assert.deepEqual([ground(other, I.VILE_ASHES).length, pieces(blaster, other)], [1, { blaster: 0, other: 0 }]);
});

test("two at Chronozon: he regenerates for a killer who cast no Blasts, and nobody has a piece", async (t) => {
  const { blaster, other, npc } = await twoAtChronozon(t, true);
  npc.getCombat().addDamage(other.player, 500);
  finish(blaster, npc);
  fight(blaster, npc, 7);
  assert.equal(gone(npc), false);
  assert.deepEqual(pieces(blaster, other), { blaster: 0, other: 0 });
});

// --- The levers of the Witchaven Dungeon -----------------------------------------------------------------

const LEVER_AT = [2722, 9710];
const LEVERS = "family-crest:witchaven-levers";
const pull = (f, id) => f.connection.dispatch([{ type: "object_option", id, x: LEVER_AT[0], y: LEVER_AT[1], clickType: 1 }]);
const pulls = (f) => texts(f).filter((text) => text.startsWith("The lever is now"));
/** Ticks until the lever's message, with the player's step before what they walked to do, as World.process has it. */
function ticksToPull(f, most = 12) {
  for (let i = 1; i <= most; i++) {
    h.worldTick(f);
    if (pulls(f).length) return i;
  }
  return null;
}

/** A player on `tile` who has been there two ticks, so nothing of the arrival is left. */
async function idleAt(t, tile) {
  const f = actor(t, { at: [...tile, 0], stage: S.BOOT });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.worldTick(f);
  h.worldTick(f);
  h.worldTick(f);
  clear(f);
  return f;
}

test("8a4df274 t1400-1403, 4e067f43 t3140-3142: a lever turns two ticks after the last step of a player who walks up", async (t) => {
  const f = await idleAt(t, [2722, 9709]);
  let stepped = null;
  await pull(f, h.core.ObjectIdentifiers.LEVER_11);
  for (let i = 1; i <= 12 && !pulls(f).length; i++) {
    const from = f.player.getLocation().clone();
    h.worldTick(f);
    if (!f.player.getLocation().equals(from)) stepped = f.tick;
  }
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], LEVER_AT, "on the lever's own tile, as recorded");
  assert.deepEqual([pulls(f), f.tick - stepped], [["The lever is now up."], 2]);
});

test("8a4df274 t1480-1482, t1508-1510, 4e067f43 t3220-3222, t3248-3250: standing on its tile, the player faces the lever on the first tick and it turns on the second", async (t) => {
  const O = h.core.ObjectIdentifiers, f = await idleAt(t, LEVER_AT);
  for (const [id, way] of [[O.LEVER_11, "up"], [O.LEVER_12, "down"], [O.LEVER_11, "up"]]) {
    const faced = [], face = f.player.setDirection;
    f.player.setDirection = function (direction) { faced.push([f.tick, direction.getY()]); return face.call(this, direction); };
    const clicked = f.tick;
    await pull(f, id);
    assert.equal(ticksToPull(f), 2, way);
    assert.deepEqual(pulls(f), [`The lever is now ${way}.`]);
    assert.deepEqual(faced.map(([tick, y]) => [tick - clicked, y]), [[1, 1]], "faced once, north to 2722,9711, on click+1");
    delete f.player.setDirection;
    for (let i = 0; i < 3; i++) h.worldTick(f);
    clear(f);
  }
});

test("8a4df274 t1483, t1511: a second click on the lever as it stood before the pull does nothing", async (t) => {
  const O = h.core.ObjectIdentifiers, f = await idleAt(t, LEVER_AT);
  await pull(f, O.LEVER_11);
  assert.equal(ticksToPull(f), 2);
  await pull(f, O.LEVER_11);
  for (let i = 0; i < 4; i++) h.worldTick(f);
  assert.deepEqual([pulls(f), f.player.getAttribute(LEVERS)], [["The lever is now up."], 1]);
});

test("8a4df274 t1483, t1511: a pull that comes to nothing holds nothing up: the next tick's walk goes ahead", async (t) => {
  const O = h.core.ObjectIdentifiers, at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
  const walk = (f, y) => f.connection.dispatch([{ type: "move", worldX: LEVER_AT[0], worldY: y, modifierFlags: 0, run: false }]);
  const stale = await idleAt(t, LEVER_AT);
  await pull(stale, O.LEVER_11);
  assert.equal(ticksToPull(stale), 2);
  for (let i = 0; i < 2; i++) h.worldTick(stale);
  await pull(stale, O.LEVER_11);
  h.worldTick(stale);
  await walk(stale, 9709);
  h.worldTick(stale);
  assert.deepEqual(at(stale), [2722, 9709], "after a click on the lever as it stood before");
  const left = await idleAt(t, LEVER_AT);
  await pull(left, O.LEVER_11);
  h.worldTick(left);
  left.player.setLocation(new h.core.Location(2722, 9709, 0)); // `moveTo` drops that tick's walk by itself, pull or no pull
  await walk(left, 9708);
  h.worldTick(left);
  assert.deepEqual([at(left), pulls(left)], [[2722, 9708], []], "after a pull left before the lever turned");
  const turning = await idleAt(t, LEVER_AT);
  await pull(turning, O.LEVER_11);
  h.worldTick(turning);
  await walk(turning, 9709);
  h.worldTick(turning);
  assert.deepEqual([at(turning), pulls(turning)], [LEVER_AT, ["The lever is now up."]], "the tick the lever turns is the lever's");
});

test("a lever left on the tick before it turns stays as it was, for a player who walked up and for one who stood there", async (t) => {
  const O = h.core.ObjectIdentifiers;
  for (const [how, from] of [["walked up", [2722, 9709]], ["stood there", LEVER_AT]]) {
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      const f = await idleAt(t, from);
      await pull(f, O.LEVER_11);
      for (let i = 0; i < 6 && f.player.getLocation().getY() !== LEVER_AT[1]; i++) h.worldTick(f);
      h.worldTick(f);
      assert.deepEqual(pulls(f), [], "not yet");
      await leave(f);
      for (let i = 0; i < 4; i++) h.worldTick(f);
      assert.deepEqual([pulls(f), f.player.getAttribute(LEVERS) ?? 0], [[], 0], `${how}, ${way}`);
    }
    const stays = await idleAt(t, from);
    await pull(stays, O.LEVER_11);
    assert.ok(ticksToPull(stays), `${how}: it turns for a player who stays`);
  }
});

test("8a4df274 t1438-1440: a door the levers keep shut answers the tick after the last step, with no delay of its own", async (t) => {
  const O = h.core.ObjectIdentifiers;
  const f = actor(t, { at: [2723, 9669, 0], stage: S.BOOT });
  f.player.setAttribute(LEVERS, 3);
  h.worldTick(f);
  h.worldTick(f);
  let stepped = null;
  await f.connection.dispatch([{ type: "object_option", id: O.DOOR_75, x: 2722, y: 9671, clickType: 1 }]);
  for (let i = 1; i <= 12 && !texts(f).length; i++) {
    const from = f.player.getLocation().clone();
    h.worldTick(f);
    if (!f.player.getLocation().equals(from)) stepped = f.tick;
  }
  assert.deepEqual([texts(f), f.tick - stepped], [["This door is locked."], 1]);
});

// --- What the player has lost -----------------------------------------------------------------------------

/** What the player's grave and Death's Office hold. */
function put(f) {
  const stored = { player: f.player, grave: null, office: [] };
  h.PM.emitCustomEvent("gravestones:state", stored);
  return stored;
}
/** A real death, among three whips that it keeps; the player comes back to where they were. */
function die(f) {
  const from = f.player.getLocation().clone();
  for (let i = 0; i < 3; i++) give(f, I.ABYSSAL_WHIP);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.tick(f);
  assert.equal(f.player.isDyingReturn(), true, "a real death");
  for (let i = 0; i < 40 && (f.player.isDyingReturn() || f.player.busy()); i++) h.tick(f);
  f.player.moveTo(from);
  h.ticks(f, 3);
}
function bury(f, id) {
  give(f, id);
  die(f);
  assert.ok(put(f).grave?.items.some((entry) => entry.id === id), "the grave has it");
}
/** Every place a thing can be without being lost, and how it gets there. */
const KEPT = {
  carried: (f, id) => f.player.getInventory().add(new h.core.Item(id, 1), false),
  banked: (f, id) => f.player.getBank(0).add(new h.core.Item(id, 1), false),
  "on the ground": (f, id) => h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(id, 1)),
  "in a gravestone": bury,
  "at Death's Office": (f, id) => {
    bury(f, id);
    h.PM.emitCustomEvent("gravestones:expire", { player: f.player });
    assert.ok(put(f).office.some((entry) => entry.id === id), "the office has it");
  },
};
const AVANS_QUESTION = "Greetings again, adventurer. How are you doing on retrieving the crest pieces?";

/** What the talk comes to first: its next line or menu after `line`. */
async function answerTo(f, npc, line) {
  await until(f, npc, line);
  await h.continueLine(f);
  return h.shown(f)?.text;
}

test("the Wiki (Crest part): Avan's lost piece comes back once Johnathon's is had, and only if it is lost", async (t) => {
  const { f, npc } = await reach(t, STEPS.find(([name]) => name === "Avan's lost piece"));
  assert.equal(count(f, I.CREST_PART), 0);
  await h.continueLine(f);
  assert.equal(count(f, I.CREST_PART), 1);
  assert.equal(await answerTo(f, npc, AVANS_QUESTION), "I am still working on it.", "not twice");
  for (const [where, keep] of Object.entries(KEPT)) {
    const g = actor(t, { at: beside(NPC.AVAN), stage: S.CURED, items: [I.CREST_PART_2, I.CREST_PART_3] });
    keep(g, I.CREST_PART);
    assert.equal(await answerTo(g, h.spawn(g, ...NPC.AVAN), AVANS_QUESTION), "I am still working on it.", where);
  }
  const handed = actor(t, { at: beside(NPC.AVAN), stage: S.CURED });
  handed.player.setAttribute("family-crest:crest-handed", true);
  assert.equal(await answerTo(handed, h.spawn(handed, ...NPC.AVAN), AVANS_QUESTION), "I am still working on it.", "with Dimintheis, in the crest");
  const early = actor(t, { at: beside(NPC.AVAN), stage: S.CURED, items: [I.CREST_PART_2] });
  await h.talk(early, h.spawn(early, ...NPC.AVAN));
  assert.equal(h.shown(early).text, "Where did you say I could find your brother Johnathon again?", "before Johnathon's piece");
});

test("Caleb's piece and Dimintheis's gauntlets are not lost while they lie somewhere; the gauntlets never go to a grave", async (t) => {
  const has = "You must have them yourself somewhere.";
  for (const [where, keep] of Object.entries(KEPT)) {
    const f = actor(t, { at: beside(NPC.CALEB), stage: S.AVAN_PIECE });
    keep(f, I.CREST_PART_2);
    assert.equal(await answerTo(f, h.spawn(f, ...NPC.CALEB), "How are you doing getting the crest pieces?"), "I am still working on it.", where);
    if (where.includes("grave") || where.includes("Office")) continue;
    const g = actor(t, { at: beside(NPC.DIMINTHEIS), stage: S.COMPLETE });
    keep(g, I.STEEL_GAUNTLETS);
    assert.equal((await until(g, h.spawn(g, ...NPC.DIMINTHEIS), has, ["Other"])).who, "Dimintheis", where);
  }
  // The Wiki (Items kept on death): steel gauntlets are never kept and leave no trace, so after a death they are his to give back.
  const dead = actor(t, { at: beside(NPC.DIMINTHEIS), stage: S.COMPLETE, items: [I.STEEL_GAUNTLETS] });
  dead.player.setAttribute("family-crest:gauntlets", I.STEEL_GAUNTLETS);
  die(dead);
  assert.equal(put(dead).grave, null);
  await until(dead, h.spawn(dead, ...NPC.DIMINTHEIS), "Here you go.", ["Other", "Yes please."]);
  await h.continueLine(dead);
  assert.equal(count(dead, I.STEEL_GAUNTLETS), 1);
});

test("a lost piece handed to a full pack lies at the player's feet, and is not lost again", async (t) => {
  for (const [name, id] of [["Avan's lost piece", 779], ["Caleb's lost piece", 780], ["the lost gauntlets", 778]]) {
    const { f, npc } = await reach(t, STEPS.find(([step]) => step === name));
    while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(I.BRONZE_DAGGER, 1), false);
    await h.continueLine(f);
    assert.deepEqual([count(f, id), ground(f, id).length], [0, 1], name);
    if (name === "Avan's lost piece") assert.equal(await answerTo(f, npc, AVANS_QUESTION), "I am still working on it.");
  }
});

// --- Johnathon's cure ---------------------------------------------------------------------------------------

// 8a4df274 t2260-2261: slot 6 clears as Johnathon recovers. Add spares on both sides.
test("Johnathon takes the selected potion even in a full pack of identical cures", async (t) => {
  const itemId = I.SUPERANTIPOISON_4_;
  const f = actor(t, { at: beside(NPC.JOHNATHON), stage: S.JOHNATHON, items: Array(28).fill(itemId) });
  const npc = h.spawn(f, ...NPC.JOHNATHON);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: 6, widgetId: 149 << 16 }]);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.stage(f), S.CURED);
  assert.equal(h.shown(f)?.text, "Ooooh... thank you... Wow! That's completely cured me!");
  assert.equal(count(f, itemId), 27);
  assert.equal(f.player.getInventory().get(6).getId(), -1);
});

/** The potions of the Wiki's Poison page, by their cache names: every dose of each, and not their noted or other copies. */
const CURES = { "Antipoison": 4, "Superantipoison": 4, "Antidote+": 4, "Antidote++": 4, "Sanfew serum": 4, "Anti-venom": 4, "Anti-venom+": 4,
  "Extended anti-venom+": 4, "Antipoison mix": 2, "Anti-poison supermix": 2, "Antidote+ mix": 2 };

test("the Wiki ('Any poison cure'): every dose of every poison cure heals Johnathon and goes; another potion doesn't", async (t) => {
  const ids = new Map();
  for (let id = 0; id < 30000; id++) {
    const name = h.core.CacheDefinitions.getItem(id)?.name;
    if (name && !ids.has(name)) ids.set(name, id);
  }
  const used = async (itemId) => {
    const f = actor(t, { at: beside(NPC.JOHNATHON), stage: S.JOHNATHON, items: [itemId] });
    const npc = h.spawn(f, ...NPC.JOHNATHON);
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: 0, widgetId: 149 << 16 }]);
    for (let i = 0; i < 20 && !h.shown(f) && h.stage(f) === S.JOHNATHON; i++) h.tick(f);
    if (h.stage(f) !== S.JOHNATHON && !h.shown(f)) h.tick(f);
    return [h.stage(f), count(f, itemId), h.shown(f)?.text];
  };
  for (const [name, most] of Object.entries(CURES)) {
    for (let dose = 1; dose <= most; dose++) {
      const id = ids.get(`${name}(${dose})`);
      assert.ok(id, `${name}(${dose})`);
      assert.deepEqual(await used(id), [S.CURED, 0, "Ooooh... thank you... Wow! That's completely cured me!"], `${name}(${dose})`);
    }
  }
  const [stage, left] = await used(ids.get("Attack potion(3)"));
  assert.deepEqual([stage, left], [S.JOHNATHON, 1]);
});

// --- The furnace ----------------------------------------------------------------------------------------------

test("8a4df274 t1910-1915, t1923-1926, t1936-1939: the bar four ticks after the smelt begins, the necklace and ring two ticks after their click acts", async (t) => {
  const f = actor(t, { at: [3277, 3185, 0], stage: S.BOOT, items: [I.PERFECT_GOLD_ORE, I.PERFECT_GOLD_BAR, I.RUBY, I.RUBY, I.RING_MOULD, I.NECKLACE_MOULD] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.worldTick(f);
  const FURNACE = 24009, used = (id) => f.connection.dispatch([{ type: "item_on_object", itemId: id, slot: f.player.getInventory().getSlotForItemId(id),
    widgetId: 149 << 16, objectId: FURNACE, x: 3272, y: 3185 }]);
  /** Ticks from the act's first animation to one more of the item. */
  const wait = (id) => {
    const had = count(f, id);
    for (let i = 0; i < 12; i++) {
      h.worldTick(f);
      if (count(f, id) > had) return f.tick - f.animations.find((a) => a.id === 899).tick;
    }
    return null;
  };
  clear(f);
  await used(I.PERFECT_GOLD_ORE);
  assert.equal(wait(I.PERFECT_GOLD_BAR), 4, "t1911 -> t1915");
  for (const [component, id] of [[26, I.PERFECT_NECKLACE], [11, I.PERFECT_RING]]) {
    for (let i = 0; i < 6; i++) h.worldTick(f);
    await used(I.PERFECT_GOLD_BAR);
    for (let i = 0; i < 6 && f.player.getInterfaceId() !== 446; i++) h.worldTick(f);
    clear(f);
    await f.connection.dispatch([{ type: "widget_action", widgetId: (446 << 16) | component, groupId: 446, childId: component, buttonNum: 1 }]);
    assert.equal(wait(id), 2, `${id}: t1924 -> t1926, t1937 -> t1939`);
  }
});

// --- Chat heads --------------------------------------------------------------------------------------------------

/** Each chatbox as the recordings send it, "speaker|its words", with the animation of its head (if_setanim): not the quest's own table. */
const RECORDED_HEADS = require("./data/family-crest-recorded-heads.json");
const HEAD_COMPONENTS = new Set([(231 << 16) | 2, (217 << 16) | 2]);
/** Who, the stage, what is carried, the menu answers. Together they reach every recorded box. */
const TALKS = [
  ["DIMINTHEIS", S.UNSTARTED, [], ["Why would a nobleman live in a dump like this?", "So where is this crest?", "Yes."]],
  ["DIMINTHEIS", S.UNSTARTED, [], ["Hi, I am a bold adventurer.", "So where is this crest?", "Yes."]],
  ["CALEB", S.DIMINTHEIS, [], ["Are you Caleb Fitzharmon?", "So can I have your bit?", "Ok, I will get those."]],
  ["CALEB", S.CALEB, ["SHRIMPS", "SALMON", "TUNA", "BASS", "SWORDFISH"], ["Uh... what happened to the rest of it?"]],
  ["GEM_TRADER", S.SEEKING_AVAN, [], ["I'm in search of a man named Avan Fitzharmon."]],
  ["AVAN", S.GEM_TRADER, [], ["I'm looking for a man named Avan Fitzharmon."]],
  ["BOOT", S.AVAN, [], ["Hello. I'm in search of very high quality gold."]],
  ["AVAN", S.BOOT, ["PERFECT_RING", "PERFECT_NECKLACE"], []],
  ["JOHNATHON", S.AVAN_PIECE, [], []],
  ["JOHNATHON", S.JOHNATHON, ["SUPERANTIPOISON_4_"], [], "use"],
  ["DIMINTHEIS", S.CURED, ["FAMILY_CREST"], []],
  ["DIMINTHEIS", S.COMPLETE, ["STEEL_GAUNTLETS"], ["Have you got any quests for me?", "Oh come on, however menial"]],
];

test("8a4df274, 4e067f43, 969d5633, e65065e2, e36febb5, 5ed5d2d9, and 7c04cf0c for the talk after the quest: every recorded line has its recorded head", async (t) => {
  const left = new Set(Object.keys(RECORDED_HEADS));
  for (const [who, stage, items, picks, how] of TALKS) {
    const f = actor(t, { at: beside(NPC[who]), stage, items: items.map((name) => I[name]) });
    const npc = h.spawn(f, ...NPC[who]), sender = f.player.getPacketSender(), queue = [...picks];
    let head = null;
    const animate = sender.sendInterfaceAnimation.bind(sender);
    sender.sendInterfaceAnimation = (uid, animation, ...rest) => {
      if (HEAD_COMPONENTS.has(uid)) head = animation;
      return animate(uid, animation, ...rest);
    };
    if (how === "use") {
      for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
      await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId: I[items[0]], slot: 0, widgetId: 149 << 16 }]);
      for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
    } else await h.talk(f, npc);
    for (let i = 0; i < 60; i++) {
      const line = h.shown(f);
      if (!line) break;
      if (line.who === "menu") {
        if (!queue.length) break;
        const pick = queue.shift();
        await h.choose(f, line.text.split("|").find((option) => option.startsWith(pick)) ?? pick);
        continue;
      }
      const key = `${line.who === "PLAYER" ? "player" : line.npcId}|${line.text}`;
      if (key in RECORDED_HEADS) {
        assert.equal(head, RECORDED_HEADS[key], key);
        left.delete(key);
      }
      await h.continueLine(f);
    }
  }
  assert.deepEqual([...left], [], "recorded lines no talk came to");
});
