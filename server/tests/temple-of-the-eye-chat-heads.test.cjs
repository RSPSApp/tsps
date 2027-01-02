// Run after `yarn build`: node --test tests/temple-of-the-eye-chat-heads.test.cjs
//
// Temple of the Eye: a line of its talks has the chat head live sends with it, and any other line the shared lookup's.
// fixtures/temple-of-the-eye-recorded-heads.json holds the chatbox rows of the recordings as they came, [tick, speaker, head, words]:
// rsprox.com bf3f07c4 (the whole quest), 82ff82a5 (the Mage on the Abyss), 758e69e1 (one line), rsprox.net 1693 (three). They were read
// from the decoded packets alone, without the plugin's data or the page, so a wrong entry in the data fails here. Whom the player talks
// to is the NPC that speaks beside them there. The heads are read from the client's messages.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const RECORDED = require("./fixtures/temple-of-the-eye-recorded-heads.json");
const SHARED = require("../plugins/quests/data/chathead-animations.json");
/** Rune Mysteries gives two of the player's questions to Sedridor their heads on every page. */
const RUNE_MYSTERIES = require("../plugins/quests/data/rune-mysteries-chatheads.json").player;

const PAGE = "Temple of the Eye", DEFAULT = 589, NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const PERSTEN = 11436, PERSTEN_TOWER = 11437, PERSTEN_SCENE = 11438, PERSTEN_TEMPLE = 11439, MAGE = 2582, TEA_SELLER = 8687, DARK_MAGE = 2583;
const SEDRIDOR = 11433, TRAIBORN = 5081, CORDELIA = [11443, 11444, 11445], FELIX = [11446, 11447, 11448], TAMARA = [11440, 11441, 11442];
const GUARDIAN = 11456, GUARDIAN_SCENE = 11455;
/** Whom the quest plays each talk with: the first pattern its name has. Persten and Sedridor share one. */
const TALKERS = [
  [/abyssal-rift-cutscene$|temple-of-the-eye-cutscene$/, PERSTEN_SCENE],
  [/great-guardian-cutscene$/, CORDELIA[1]],
  [/closing-the-rift$|sedridor-cutscene$/, GUARDIAN_SCENE],
  [/rift-powering.*(great-guardian|second-time)$/, GUARDIAN],
  [/^enter.*(persten-upon|persten-after-s)/, PERSTEN_TEMPLE],
  [/or-persten$/, PERSTEN_TOWER, SEDRIDOR],
  [/^enter.*(incantation-talking-to-wizard-persten|incantation-cutscene)/, PERSTEN_TOWER],
  [/^(an-eye|help).*to-wizard-persten/, PERSTEN],
  [/^guardians.*to-felix/, FELIX[2]],
  [/tamara-after|tamara-again|to-tamara$|-cell$|inactive-cell-tile$/, TAMARA[2]],
  [/^guardians.*(felix|essence-pile|fragments|medium-elemental)/, FELIX[2]],
  [/^enter.*felix/, FELIX[2]], [/^enter.*cordelia/, CORDELIA[2]], [/^enter.*tamara/, TAMARA[2]],
  [/^help.*cordelia/, CORDELIA[0]], [/^help.*felix/, FELIX[0]], [/^help.*tamara/, TAMARA[0]],
  [/sedridor/, SEDRIDOR], [/traiborn/, TRAIBORN], [/tea-seller/, TEA_SELLER], [/mage-of-zamorak/, MAGE], [/dark-mage/, DARK_MAGE],
];
const talkersOf = (variant) => TALKERS.find(([pattern]) => pattern.test(variant)).slice(1);

let variants;
before(async () => {
  h.key = "temple_of_the_eye";
  await h.setup([[3291, 3186], [3615, 9500]], { definitions: true });
  variants = h.QuestRuntime.loadTranscripts(h.PM.createApi("EyeHeads"))[PAGE].variants;
});
after(() => h.teardown());

/** "speaker|words" of a recorded line, with its head and, for the player's, the NPCs that speak next before and after it, or within 30 ticks. */
const recorded = new Map();
for (const rows of Object.values(RECORDED)) for (const [at, [tick, speaker, head, words]] of rows.entries()) {
  const key = [speaker, words].join("|"), old = recorded.get(key);
  if (old) assert.equal(head, old.head, `${key} has two heads`);
  const isNpc = (row) => row && row[1] !== "player";
  const beside = speaker === "player"
    ? [rows.slice(0, at).findLast(isNpc), rows.slice(at + 1).find(isNpc), ...rows.filter((row) => isNpc(row) && Math.abs(row[0] - tick) <= 30)].filter(Boolean).map((row) => row[1])
    : [];
  recorded.set(key, { head, beside: new Set([...(old?.beside ?? []), ...beside]) });
}
/** In these the talk is another NPC's than the one who speaks: the scene's. */
const SCENE = /cutscene$|closing-the-rift$/;
/** The recorded head for a line as `heard` keys it. */
function expectedHead(key, variant = "") {
  const [speaker, listener, ...words] = key.split("|"), line = recorded.get([speaker, words.join("|")].join("|"));
  return line && (speaker !== "player" || line.beside.has(listener) || SCENE.test(variant)) ? line.head : undefined;
}
const nameOf = (npcId) => h.core.NpcDefinition.forId(npcId).getName();
const plain = (f, text) => text.replace(/<br>/g, " ").replace(/\s+/g, " ").trim().replaceAll(f.player.getDisplayName(), "[player name]");
/** A chatbox line as [speaker, "" or whom the player talks to, words], with the head the client was sent. */
function listener(t, options = {}) {
  const f = h.actor(t, { at: [3291, 3186, 0], done: ["enter_the_abyss"].filter((key) => h.quest(key)), ...options });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.RUNECRAFTING, 10);
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (widget, id) => { f.heads[widget] = id; return animate(widget, id); };
  return f;
}
function heard(f, npcId) {
  const line = h.shown(f), kind = f.player.getDialogueManager().getCurrent?.()?.constructor.name;
  if (kind === "PlayerDialogue") return { key: ["player", nameOf(npcId), plain(f, line.text)].join("|"), head: f.heads[PLAYER_HEAD] };
  if (kind === "NpcDialogue") return { key: [line.who, "", plain(f, line.text)].join("|"), head: f.heads[NPC_HEAD] };
  return null;
}
/** What a line this quest has no head for is sent with. */
const other = (key) => {
  const [speaker, listener, ...rest] = key.split("|"), words = rest.join("|");
  return (listener === "Archmage Sedridor" ? RUNE_MYSTERIES[words] : undefined) ?? SHARED[speaker]?.[words] ?? DEFAULT;
};
const spoken = (steps) => (steps ?? []).flatMap((step) => [
  ...(typeof step.player === "string" || step.type === "line" ? [{ ...step, steps: undefined }] : []),
  ...spoken(step.steps), ...(step.options ?? []).flatMap((option) => spoken(option.steps)),
]);

/** Gives the page's lines to the dialogue runner one after another, whatever the quest would choose. */
async function read(t, page, variant, npcId, lines) {
  const f = listener(t), seen = [];
  const start = { player: f.player, npcId, variant: { page, variant }, exact: true, select: () => lines, handled: false };
  h.PM.emitCustomEvent("npc-dialogue:start", start);
  assert.ok(start.handled, variant);
  for (let i = 0; i < lines.length; i++) {
    const line = heard(f, npcId);
    if (line) seen.push(line);
    await h.continueLine(f);
  }
  return seen;
}
/** The player's own lines at the tutorial's rocks and cells: the quest says them, not the page. */
const OFF_PAGE = ["player|I think I have enough fragments for now.", "player|I don't think I need any more of these right now."];
/** Still different: in the talk Sedridor and Persten share, started on her (bf3f07c4 t5861), the player's t5869 and t5891. [words, sent, live] */
const STILL = [["You're inspecting the amulet now? Does that mean the incantation is safe?", 589, 555], ["So we can go ahead?", 589, 554]]
  .map(([words, sent, live]) => ["enter-the-gate-talking-to-sedridor-or-persten", `player|Wizard Persten|${words}`, sent, live]);
const pageLines = (variant) => spoken(variants[variant]).filter((step) => step.presentation !== "overhead");

test("every line of the page has its recorded head, every other line the shared lookup's, and each recorded line is there", async (t) => {
  const wrong = [], left = new Set(recorded.keys());
  let count = 0;
  for (const variant of Object.keys(variants)) {
    const lines = pageLines(variant);
    if (!lines.length) continue;
    for (const npcId of talkersOf(variant)) {
      const seen = await read(t, PAGE, variant, npcId, lines);
      assert.equal(seen.length, lines.length, variant);
      for (const { key, head } of seen) {
        count++;
        const live = expectedHead(key, variant), [speaker, , ...words] = key.split("|");
        if (live !== undefined) left.delete([speaker, words.join("|")].join("|"));
        if (head !== (live ?? other(key))) wrong.push([variant, key, head, live]);
      }
    }
  }
  assert.deepEqual(wrong, STILL);
  assert.deepEqual([...left], OFF_PAGE, "recorded lines no talk has");
  assert.ok(count > 1000, `${count} lines`);
});

test("the same lines on another page, or the player's to somebody else, keep the shared lookup's", async (t) => {
  const own = (key) => expectedHead(key) !== undefined && expectedHead(key) !== other(key);
  const variant = "an-eye-for-a-favour-talking-to-wizard-persten", lines = pageLines(variant);
  const elsewhere = await read(t, "Tea Seller", "standard-dialogue", PERSTEN, lines);
  assert.ok(elsewhere.filter(({ key }) => own(key)).length > 30);
  for (const { key, head } of elsewhere) assert.equal(head, other(key), key);
  const toHim = (await read(t, PAGE, variant, TEA_SELLER, lines)).filter(({ key }) => key.startsWith("player|"));
  assert.equal(toHim.length, lines.filter((step) => typeof step.player === "string").length);
  for (const { key, head } of toHim) assert.equal(head, other(key), key);
});

/** Talks by packet: [stage, NPC, tile, what the player picks, at least so many recorded lines, items, attributes]. */
const TALKS = {
  "Persten's offer (1693 t3701-3768)": [0, PERSTEN, ["What's a wizard doing in Al Kharid?", "Yes."], 50],
  "the Mage's first (1693 t3897-3925)": [10, MAGE, ["I need your help with an amulet."], 20, [26903]],
  "the tea seller's (1693 t3950-3958)": [15, TEA_SELLER, ["Could I have a strong cup of tea?"], 5],
  "the Mage's, with the tea (1693 t3977-3994)": [15, MAGE, ["Could you help me with that amulet now?"], 14, [26903, 1929, 26904], { "quest.temple_of_the_eye.tea": 1 }],
  "the Dark Mage's (1693 t4007-4039)": [25, DARK_MAGE, ["I need your help with an amulet."], 20, [26903, 1929]],
  "Persten's with the incantation (1693 t4163-4202)": [45, PERSTEN, [], 30, [26903, 26905], { "quest.temple_of_the_eye.incantation-given": true }],
  "Sedridor's (1693 t4229-4255)": [60, SEDRIDOR, ["I need your help with an incantation."], 20, [26905]],
  "Traiborn's (1693 t4278-4303)": [65, TRAIBORN, ["I need your apprentices to help with an incantation."], 20],
};
/** Reads a talk on to its end or to a menu with no pick left, and checks every head. */
async function readOn(f, npcId, name, atLeast, picks = []) {
  const left = [...picks], seen = [];
  for (let i = 0, quiet = 0; i < 150 && quiet < 8; i++) {
    const line = h.shown(f);
    if (!line) { quiet++; h.tick(f); continue; }
    quiet = 0;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    const said = heard(f, npcId);
    if (said) seen.push(said);
    await h.continueLine(f);
  }
  const known = seen.filter(({ key }) => expectedHead(key) !== undefined);
  assert.ok(known.length >= atLeast, `${name}: ${known.length} of ${seen.length}: ${JSON.stringify(seen.slice(0, 4))}`);
  for (const { key, head } of seen) assert.equal(head, expectedHead(key) ?? other(key), `${name}: ${key}`);
  return seen;
}

test("by packets: each talk is sent with its recorded heads", async (t) => {
  for (const [name, [stage, npcId, picks, atLeast, items, attributes]] of Object.entries(TALKS)) {
    const f = listener(t, { stage, items, attributes });
    await h.talk(f, h.spawn(f, npcId, [3291, 3187, 0]));
    await readOn(f, npcId, name, atLeast, picks);
  }
});

/** A player in their own copy of the tutorial's temple, `progress` steps in, beside a tile of it. */
function inTutorial(t, progress, [x, y], items = []) {
  const f = listener(t, { at: [3613, 9496, 0], stage: 115, items, attributes: { "temple-of-the-eye:stage-schema": 2, "temple-of-the-eye:tutorial": progress } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.area = f.player.getPrivateArea();
  assert.equal(f.area?.getName(), "Temple of the Eye (tutorial)");
  f.player.setLocation(f.area.sourceTile(x, y, 0));
  f.player.needsPlacement = false;
  return f;
}
const castMember = (f, id) => {
  let found;
  h.core.World.getNpcs().forEach((npc) => { if (npc?.getId() === id && npc.getPrivateArea() === f.area) found = npc; });
  return found;
};

test("by packets: Felix and Tamara in the tutorial's own temple (1693 t8131-8139, t8189-8196, t8388-8396)", async (t) => {
  for (const [progress, npcId, tile, items, atLeast] of [
    [0, FELIX[2], [2464, 5711], [], 5], [20, FELIX[2], [2464, 5711], [], 5], [30, TAMARA[2], [2462, 5733], [26879], 7],
  ]) {
    const f = inTutorial(t, progress, tile, items);
    await h.talk(f, castMember(f, npcId));
    await readOn(f, npcId, `step ${progress}`, atLeast);
  }
});

const ROCKS = [43717, 43718, 43719, 43720];
function nearestRock(area, [x, y]) {
  for (let range = 0; range <= 8; range++) for (let dx = -range; dx <= range; dx++) for (let dy = -range; dy <= range; dy++) {
    const rock = area.getTemplateObjects(area.sourceTile(x + dx, y + dy, 0)).find((object) => ROCKS.includes(object.getId()));
    if (rock) return rock;
  }
  return assert.fail("no rock there");
}
test("by packets: five fragments held, the player says so (1693 t8330 with 589, t8523 with 588; bf3f07c4 t6745, t7001)", async (t) => {
  for (const [progress, words, head] of [
    [25, "I think I have enough fragments. I should speak to Felix about what to do with them.", 589], [45, "I think I have enough fragments for now.", 588],
  ]) {
    const f = inTutorial(t, progress, [2450, 5715], [h.core.ItemIdentifiers.BRONZE_PICKAXE]);
    f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.GUARDIAN_FRAGMENTS, 5), false);
    const rock = nearestRock(f.area, [2450, 5715]), at = rock.getLocation();
    f.player.setLocation(new h.core.Location(at.getX() - 1, at.getY(), 0));
    await h.clickObject(f, rock.getId(), [at.getX(), at.getY()]);
    assert.deepEqual(heard(f, FELIX[2]), { key: `player|Apprentice Felix|${words}`, head });
  }
});
