// Run after `yarn build`: node --test tests/eyes-of-glouphrie-stages.test.cjs
//
// The Eyes of Glouphrie's varbits and Oaknock's machine, as five public rsprox.com recordings on normal
// worlds step them (docs/quests/eyes-of-glouphrie-stages.md). Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEY = "the_eyes_of_glouphrie";
const QUEST = 2497, MACHINE = 2502, BOWL_SEEN = 2515, MACHINE_SEEN = 2516;
const MACHINE_LOC = [17282, [2390, 9826]], EXCHANGER_LOC = [17283, [2391, 9826]], BOWL_LOC = [17239, [2388, 9813]], PANEL = 17272;
const UNLOCK = 17247, REPAIR = 17246, OPERATE = 17245;
const BY_MACHINE = [2390, 9825, 0], BY_BRIMSTAIL = [2409, 9816, 0], BRIMSTAIL = 4913;
const TABLE_LOC = [17235, [2408, 9818]], BY_TABLE = [2409, 9820, 0], MESSAGE_BOX = 229; // the tile and box of 0854cee5 tick 2286
const REACH = "StatementDialogue: You reach over to pick up the bowl of water...";
const SCOLDED = "Brimstail: Hey! Leave the bowl alone. Where would all the drips go? All over my books that's where.";
const LOOK = "You look at the machine. It's an impressive piece of work, though it looks like it was made using a strange "
  + "combination of materials. There seem to be two parts with apparently differing functions. It is made from maple and oak wood "
  + "with crystal all stuck together with a strange glue. You have no idea how it works or what it does.";

before(async () => {
  h.key = KEY;
  await h.setup([[2390, 9825], [2409, 9816]], { definitions: true });
});
after(h.teardown);

const actor = (t, stage, at = BY_MACHINE, extra = {}) => {
  const f = h.actor(t, { stage, at, done: ["the_grand_tree", "grand_tree"].filter((key) => h.quest(key)), ...extra });
  const { Skill } = h.core;
  for (const [skill, level] of [[Skill.MAGIC, 50], [Skill.CONSTRUCTION, 10]]) {
    f.player.getSkillManager().setMaxLevels(skill, level);
    f.player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  return f;
};
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const sent = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const shownLoc = (f, [id]) => h.core.ObjectDefinition.forPlayer(id, f.player).id;

/** The first menu's pick, then the rest of the talk. */
const talk = (f, picks) => h.converse(f, () => h.talk(f, f.brimstail ??= h.spawn(f, BRIMSTAIL, [2409, 9817, 0])), picks);
const HAD_A_LOOK = "I've had a look in the other room now.";

test("the look around: the bowl counts at once, the machine when its box is continued, and both make 2", async (t) => {
  const f = actor(t, 1, [2388, 9817, 0]);
  await h.clickObject(f, ...BOWL_LOC);
  assert.equal(varbit(f, BOWL_SEEN), 1);
  assert.deepEqual([varbit(f, QUEST), varbit(f, MACHINE_SEEN)], [1, 0]);
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(...BY_MACHINE));
  await h.clickObject(f, ...MACHINE_LOC);
  assert.equal(h.shown(f).text, LOOK);
  assert.deepEqual([varbit(f, QUEST), varbit(f, MACHINE_SEEN)], [1, 0], "not before the box is continued");
  await h.continueLine(f);
  assert.deepEqual([varbit(f, QUEST), varbit(f, MACHINE_SEEN)], [2, 1]);
  assert.equal(h.shown(f), null, "the box closes");
  assert.equal(h.stage(f), 1, "Brimstail has not been told yet");
});

test("walking off from the machine's box does not count as a look", async (t) => {
  const f = actor(t, 1);
  await h.clickObject(f, ...MACHINE_LOC);
  await h.dispatch(f, { type: "move", worldX: 2390, worldY: 9822, modifierFlags: 0 });
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(varbit(f, MACHINE_SEEN), 0);
});

test("the machine first and the bowl second make 2 as well", async (t) => {
  const f = actor(t, 1);
  await h.clickObject(f, ...MACHINE_LOC);
  await h.continueLine(f);
  assert.equal(varbit(f, QUEST), 1);
  f.player.moveTo(new h.core.Location(2388, 9817, 0));
  await h.clickObject(f, ...BOWL_LOC);
  assert.equal(varbit(f, QUEST), 2);
});

test("a look before the quest starts shows the box and keeps nothing", async (t) => {
  const f = actor(t, 0);
  await h.clickObject(f, ...MACHINE_LOC);
  assert.equal(h.shown(f).text, LOOK);
  await h.continueLine(f);
  assert.deepEqual([varbit(f, QUEST), varbit(f, MACHINE_SEEN)], [0, 0]);
});

test("Hazelmere's errand starts on \"Of course, I'd love to!\", not on the report before it", async (t) => {
  const f = actor(t, 1, BY_BRIMSTAIL, { attributes: { "quest.the_eyes_of_glouphrie.bits": 3 } });
  await talk(f, [HAD_A_LOOK, "Actually, I'm a bit busy right now."]);
  assert.equal(h.stage(f), 1);
  assert.equal(varbit(f, QUEST), 2);
  const lines = await talk(f, [HAD_A_LOOK]);
  assert.match(lines.at(-1), /Of course, I'd love to!/, "he asks again");
  await h.choose(f, "Of course, I'd love to!");
  assert.equal(varbit(f, QUEST), 5);
  assert.equal(h.stage(f), 2);
});

test("the quest starts as \"Of course!\" is continued", async (t) => {
  const f = actor(t, 0, BY_BRIMSTAIL);
  const npc = f.brimstail = h.spawn(f, BRIMSTAIL, [2409, 9817, 0]);
  let i = 0;
  const picks = ["What's that cute creature wandering around?", "Yes, that sounds fascinating...", "Oh, yes I love a bit of History.", "Yes."];
  await h.talk(f, npc);
  while (picks.length && i++ < 80) {
    if (h.shown(f)?.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.equal(h.shown(f).text, "Of course!");
  assert.deepEqual([h.stage(f), varbit(f, QUEST)], [0, 0]);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Well, have a careful look around/);
  assert.deepEqual([h.stage(f), varbit(f, QUEST)], [1, 1]);
});

test("Brimstail's two discs come mid-talk and eyeglo_quest 27 when the talk ends", async (t) => {
  const f = actor(t, 7, BY_BRIMSTAIL);
  const { RED_SQUARE, YELLOW_TRIANGLE } = h.core.ItemIdentifiers;
  const discs = () => [RED_SQUARE, YELLOW_TRIANGLE].map((id) => f.player.getInventory().getAmount(id));
  await h.talk(f, f.brimstail = h.spawn(f, BRIMSTAIL, [2409, 9817, 0]));
  await h.continueLine(f);
  await h.choose(f, "I think I've fixed the machine now!");
  for (let i = 0; i < 20 && !h.shown(f).text.startsWith("That reminds me"); i++) {
    assert.deepEqual(discs(), [0, 0]);
    await h.continueLine(f);
  }
  await h.continueLine(f);
  assert.deepEqual(discs(), [1, 1]);
  for (let i = 0; i < 20 && h.shown(f); i++) {
    assert.equal(varbit(f, QUEST), 25);
    await h.continueLine(f);
  }
  assert.equal(varbit(f, QUEST), 27);
  assert.deepEqual(discs(), [1, 1], "once");
});

test("without room for the two discs the talk can be had again", async (t) => {
  const f = actor(t, 7, BY_BRIMSTAIL);
  const items = f.player.getInventory();
  for (let slot = 0; slot < 27; slot++) items.setItem(slot, new h.core.Item(h.core.ItemIdentifiers.HAMMER, 1));
  await talk(f, ["I think I've fixed the machine now!"]);
  assert.equal(varbit(f, QUEST), 25);
  items.setItem(0, new h.core.Item(-1, 0));
  await talk(f, ["I think I've fixed the machine now!"]);
  assert.equal(varbit(f, QUEST), 27);
});

/** [stage, eyeglo_quest, eyeglo_machine_broken, the machine's form]. */
const STEPS = [[2, 5, 0, UNLOCK], [3, 15, 0, UNLOCK], [4, 20, 1, REPAIR], [6, 23, 1, REPAIR], [7, 25, 0, UNLOCK], [8, 27, 0, UNLOCK],
  [9, 30, 2, OPERATE], [10, 36, 2, OPERATE], [11, 50, 2, OPERATE], [12, 60, 0, UNLOCK]];

test("eyeglo_quest, eyeglo_machine_broken and the machine's form at each stage, and again at login", (t) => {
  const f = actor(t, 1);
  for (const [stage, value, broken, form] of STEPS) {
    h.quest().setStage(f.player, stage);
    assert.deepEqual([varbit(f, QUEST), varbit(f, MACHINE), shownLoc(f, MACHINE_LOC)], [value, broken, form], `stage ${stage}`);
    f.player.getPacketSender().sendVarbit(MACHINE, 3).sendVarbit(QUEST, 0);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual([varbit(f, QUEST), varbit(f, MACHINE), shownLoc(f, MACHINE_LOC)], [value, broken, form], `stage ${stage} after login`);
  }
});

test("the repaired machine's Unlock opens the lock and the unlocked one's Operate the panel", async (t) => {
  for (const [stage, group] of [[7, 145], [8, 145], [9, 189]]) {
    const f = actor(t, stage);
    await h.clickObject(f, ...MACHINE_LOC);
    assert.equal(f.player.getInterfaceId(), group, `stage ${stage}`);
  }
});

test("the exchanger is usable while the machine is locked and unlocked", async (t) => {
  for (const stage of [7, 9]) {
    const f = actor(t, stage, [2391, 9825, 0]);
    await h.clickObject(f, ...EXCHANGER_LOC);
    assert.equal(f.player.getInterfaceId(), 111, `stage ${stage}`);
  }
});

// Live's box: rsprox.com 0854cee5 ticks 2286 and 2287. Its player never continues it: what follows is the Wiki's (Transcript:Brimstail).
for (const [name, stage, extra] of [
  ["without The Grand Tree", 0, { done: [] }],
  ["before the quest", 0],
  ["while asked to look around", 1],
  ["with the machine's discs in hand (0854cee5)", 8],
  ["after the quest", 12],
]) {
  test(`Brimstail's bowl of water stays on its table, ${name}`, async (t) => {
    const f = actor(t, stage, BY_TABLE, extra);
    const before = [QUEST, MACHINE, BOWL_SEEN, MACHINE_SEEN].map((id) => varbit(f, id));
    const lines = await h.converse(f, async () => {
      await h.clickObject(f, ...TABLE_LOC);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), MESSAGE_BOX);
    });
    assert.deepEqual(lines.map((line) => line.replace(/^null:/, "Brimstail:")), [REACH, SCOLDED]); // 4913 has no name in the cache
    const { args } = f.calls.find(({ name }) => name === "sendNpcHeadOnInterface");
    assert.deepEqual(args, [BRIMSTAIL, (231 << 16) | 2], "the head live sends for him");
    assert.equal(h.shown(f), null, "the talk ends there");
    assert.deepEqual([QUEST, MACHINE, BOWL_SEEN, MACHINE_SEEN].map((id) => varbit(f, id)), before, "the other bowl is the one to look at");
    assert.equal(h.stage(f), stage);
    assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.BOWL_OF_WATER), 0);
    // The kinds live gives a message box and a spoken line, his with his name.
    assert.deepEqual(f.messages.filter(({ text }) => /bowl|Nothing interesting/.test(text)).map(({ type, text }) => [type, text]),
      [[115, REACH.split(": ")[1]], [114, SCOLDED.replace(": ", "|")]]);
  });
}

test("a second Take-bowl opens the box again, and walking off ends it without a word from Brimstail", async (t) => {
  const f = actor(t, 8, BY_TABLE);
  await h.clickObject(f, ...TABLE_LOC);
  await h.continueLine(f);
  assert.equal(`Brimstail: ${h.shown(f).text}`, SCOLDED);
  await h.dispatch(f, { type: "object_option", id: TABLE_LOC[0], x: 2408, y: 9818, clickType: 1 });
  assert.equal(`${h.shown(f).who}: ${h.shown(f).text}`, REACH, "from the start");
  const said = f.said.length;
  await h.dispatch(f, { type: "move", worldX: 2408, worldY: 9824, modifierFlags: 0 });
  h.ticks(f, 6);
  assert.equal(h.shown(f), null);
  assert.equal(f.said.length, said);
});
