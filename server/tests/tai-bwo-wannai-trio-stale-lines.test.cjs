// Run after `yarn build`: node --test tests/tai-bwo-wannai-trio-stale-lines.test.cjs
// Tai Bwo Wannai Trio's stale lines: a line, a box, a menu or a pause still open when something has moved the player away
// (`moveTo`, a teleport). Continued, chosen or waited out, it moves no stage, takes and gives nothing, trains nothing, opens
// nothing, starts no hunt and says nothing more. First the steps that matter, by name, each with the same step played on the
// spot as its control; then every line and every option of every talk of the five, found by walking through them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
h.key = "tai_bwo_wannai_trio";

const TIMFRAKU = 4698, TIADECHE = 4699, TINSAY = 4701, TAMAYU = 4703, LUBUFU = 4707;
const AT = {
  [TIMFRAKU]: [2782, 3088, 1], [TIADECHE]: [2911, 3117, 0], [TINSAY]: [2767, 2971, 0], [TAMAYU]: [2842, 3044, 0], [LUBUFU]: [2773, 3171, 0],
};
const LUMBRIDGE = [3222, 3218, 0];
const [KARAMBWANJI, KARAMBWAN, VESSEL, BAITED, MANUAL, RUM, BANANA_RUM] = [3150, 3142, 3157, 3159, 3161, 3164, 3165];
const [CORPSE, SKIN, SANDWICH, STUFFED, BONES, SEAWEED, SPEAR] = [3166, 3167, 3168, 3169, 3130, 401, 3171];
const [JOGRE_BONES, PASTY_BONES, KARAMBWAN_PASTE] = [3125, 3128, 3152];
const [POTION, THREE_DOSES] = [3032, 3034];
const SCROLL = 153;
const KEYS = ["tiadeche", "tinsay", "tamayu", "lubufu", "agility", "spear", "title", "karambwan", "lubufu-count", "karambwan-named", "reward-pending"];
const K = (name) => `quest.tai_bwo_wannai_trio.${name}`;
const attrs = (values) => Object.fromEntries(Object.entries(values).map(([name, value]) => [K(name), value]));
const partners = new Map();

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[2782, 3089], [2773, 3170], [2912, 3118], [2841, 3044], [2766, 2971], [2520, 4568], [3222, 3218]]);
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  require("../dist/game/model/container/shop/ShopManager").ShopManager.initialize(); // the stalls
  for (const [id, [x, y, z]] of Object.entries(AT)) partners.set(Number(id), h.spawn({ npcs: [] }, Number(id), [x + 1, y, z]));
});
after(() => h.teardown());

const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const items = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => `${item.getId()} x${item.getAmount()}`).sort();
/** All a talk of the quest can change, but where the player is. */
const progress = (f) => ({
  stage: h.stage(f),
  ...Object.fromEntries(KEYS.map((key) => [key, Number(f.player.getAttribute(K(key))) || 0])),
  xp: ["ATTACK", "STRENGTH", "FISHING", "COOKING", "FIREMAKING"].map((skill) => f.player.getSkillManager().getExperience(h.core.Skill[skill])).join(),
  floor: h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length,
});
/** What is open: a line, box or menu, the chat's idle entry of a pause, the main interface. */
const open = (f) => ({
  line: h.shown(f)?.text ?? null, chat: f.player.getPacketSender().getChatboxGroupId(),
  talk: f.player.getDialogueManager().isActive(), panel: f.player.getInterfaceId(),
});
const CLOSED = { line: null, chat: -1, talk: false, panel: -1 };

/** The talks of the five: who with, in what state, and how it starts (an item used, or Talk-to). */
const TALKS = {
  "Timfraku, first": { npc: TIMFRAKU, stage: 0 },
  "Timfraku, sent away": { npc: TIMFRAKU, stage: 1, jungle: false },
  "Timfraku, with the news": { npc: TIMFRAKU, stage: 1 },
  "Timfraku, after a refused start": { npc: TIMFRAKU, stage: 2 },
  "Timfraku, during the quest": { npc: TIMFRAKU },
  "Timfraku's reward": { npc: TIMFRAKU, stage: 4 },
  "Timfraku, after the quest": { npc: TIMFRAKU, stage: 6, state: { tiadeche: 7, tinsay: 8, tamayu: 5 } },
  "Lubufu, first": { npc: LUBUFU },
  "Lubufu, again": { npc: LUBUFU, state: { lubufu: 2, "karambwan-named": 1 } },
  "Lubufu's bait, all of it": { npc: LUBUFU, state: { lubufu: 5 }, items: Array(20).fill(KARAMBWANJI) },
  "Lubufu's bait, some of it": { npc: LUBUFU, state: { lubufu: 5 }, items: Array(7).fill(KARAMBWANJI) },
  "Lubufu's bait, the rest": { npc: LUBUFU, state: { lubufu: 12, "lubufu-count": 7 }, items: Array(13).fill(KARAMBWANJI) },
  "Lubufu's bait, none": { npc: LUBUFU, state: { lubufu: 5 } },
  "Lubufu after the bait": { npc: LUBUFU, state: { lubufu: 25 } },
  "Lubufu's offer": { npc: LUBUFU, state: { lubufu: 27 } },
  "Lubufu, refused": { npc: LUBUFU, state: { lubufu: 28 } },
  "Lubufu's apprentice": { npc: LUBUFU, state: { lubufu: 31 } },
  "Tiadeche, first": { npc: TIADECHE },
  "Tiadeche and a Karambwan": { npc: TIADECHE, state: { tiadeche: 2 }, use: KARAMBWAN },
  "Tiadeche and an empty vessel": { npc: TIADECHE, state: { tiadeche: 2 }, use: VESSEL },
  "Tiadeche and a Karambwanji": { npc: TIADECHE, state: { tiadeche: 2 }, use: KARAMBWANJI },
  "Tiadeche's catch": { npc: TIADECHE, state: { tiadeche: 2 }, use: BAITED },
  "Tiadeche, his catch made": { npc: TIADECHE, state: { tiadeche: 3 } },
  "Tiadeche, his request made": { npc: TIADECHE, state: { tiadeche: 4 } },
  "Tiadeche, the manual lost": { npc: TIADECHE, state: { tiadeche: 5, karambwan: 1 } },
  "Tiadeche's manual, the last of the three": { npc: TIADECHE, state: { tiadeche: 5, karambwan: 1, tinsay: 7, tamayu: 4 }, items: [MANUAL] },
  "Tiadeche, the manual his": { npc: TIADECHE, state: { tiadeche: 6, karambwan: 1, tinsay: 7, tamayu: 4 } },
  "Tiadeche home": { npc: TIADECHE, stage: 6, state: { tiadeche: 6 } },
  "Tiadeche's stall": { npc: TIADECHE, stage: 6, state: { tiadeche: 7 } },
  "Tinsay, first": { npc: TINSAY },
  "Tinsay, a vessel too early": { npc: TINSAY, state: { tinsay: 2 }, use: VESSEL },
  "Tinsay's rum": { npc: TINSAY, state: { tinsay: 2 }, items: [RUM] },
  "Tinsay's rum, the banana whole": { npc: TINSAY, state: { tinsay: 2 }, items: [BANANA_RUM] },
  "Tinsay's sandwich": { npc: TINSAY, state: { tinsay: 4 }, items: [SANDWICH] },
  "Tinsay's sandwich, a stuffed monkey": { npc: TINSAY, state: { tinsay: 4 }, items: [STUFFED] },
  "Tinsay's bones, the last of the three": { npc: TINSAY, state: { tinsay: 6, tiadeche: 6, tamayu: 4 }, items: [BONES] },
  "Tinsay's bones, plain": { npc: TINSAY, state: { tinsay: 6 }, items: [JOGRE_BONES] },
  "Tinsay's bones, not marinated": { npc: TINSAY, state: { tinsay: 6 }, items: [PASTY_BONES] },
  "Tinsay, later": { npc: TINSAY, state: { tinsay: 7, tiadeche: 6, tamayu: 4 } },
  "Tinsay studies the vessel": { npc: TINSAY, state: { tinsay: 7, tiadeche: 4 }, use: VESSEL },
  "Tinsay studies the baited vessel": { npc: TINSAY, state: { tinsay: 7, tiadeche: 4 }, use: BAITED },
  "Tinsay home": { npc: TINSAY, stage: 6, state: { tinsay: 7 } },
  "Tinsay, after the quest": { npc: TINSAY, stage: 6, state: { tinsay: 8 } },
  "Tamayu, first": { npc: TAMAYU },
  "Tamayu, again": { npc: TAMAYU, state: { tamayu: 2 } },
  "Tamayu, later": { npc: TAMAYU, state: { tamayu: 3 } },
  "Tamayu, ready to win": { npc: TAMAYU, state: { tamayu: 3, agility: 4, spear: 7, tiadeche: 6, tinsay: 7 } },
  "Tamayu and a potion": { npc: TAMAYU, state: { tamayu: 3 }, use: POTION },
  "Tamayu and a partial potion": { npc: TAMAYU, state: { tamayu: 3 }, use: THREE_DOSES },
  "Tamayu and a partial potion, after the spear": { npc: TAMAYU, state: { tamayu: 3, spear: 7 }, use: THREE_DOSES },
  "Tamayu and a spear": { npc: TAMAYU, state: { tamayu: 3 }, use: SPEAR },
  "Tamayu and a monkey, too early": { npc: TAMAYU, state: { tamayu: 3 }, use: CORPSE },
  "Tamayu and a monkey, once helped": { npc: TAMAYU, state: { tamayu: 3, agility: 4, spear: 7 }, use: CORPSE },
  "Tamayu and a stuffed monkey": { npc: TAMAYU, state: { tamayu: 3, agility: 4, spear: 7 }, use: STUFFED },
  "Tamayu and a monkey, after his win": { npc: TAMAYU, state: { tamayu: 4 }, use: CORPSE },
  "Tamayu and a monkey skin": { npc: TAMAYU, state: { tamayu: 4 }, use: SKIN },
  "Tamayu, after his win, the last of the three": { npc: TAMAYU, state: { tamayu: 4, tiadeche: 6, tinsay: 7 } },
  "Tamayu home": { npc: TAMAYU, stage: 6, state: { tamayu: 4 } },
  "Tiadeche, before the quest": { npc: TIADECHE, stage: 0 },
  "Tinsay, before the quest": { npc: TINSAY, stage: 0 },
  "Tamayu, before the quest": { npc: TAMAYU, stage: 0 },
  "Lubufu, before the quest": { npc: LUBUFU, stage: 0 },
  "Lubufu, after the quest": { npc: LUBUFU, stage: 6, state: { lubufu: 31 } },
  "Tamayu's stall": { npc: TAMAYU, stage: 6, state: { tamayu: 5 } },
};
/** The Karambwan paste's advice, a line of the page with nobody there. */
const PASTE = { npc: TIMFRAKU, items: [KARAMBWAN_PASTE, JOGRE_BONES], start: (f) => h.dispatch(f, {
  type: "inventory_use_on", itemId: KARAMBWAN_PASTE, slot: 0, target: { kind: "inventory", itemId: JOGRE_BONES, slot: 1 },
}) };

async function begin(talk) {
  const over = [];
  const f = h.actor({ after: (leave) => over.push(leave) }, {
    done: talk.jungle === false ? [] : ["jungle_potion"], at: AT[talk.npc], stage: talk.stage ?? 3,
    items: [...(talk.use ? [talk.use] : []), ...(talk.items ?? [])], attributes: attrs(talk.state ?? {}),
  });
  f.leave = () => over[0]();
  // Past every level: no level-up box waits behind a talk.
  for (const skill of ["ATTACK", "STRENGTH", "FISHING", "COOKING"]) {
    f.player.getSkillManager().setExperience(h.core.Skill[skill], 14_000_000);
    f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 99).setCurrentLevel(h.core.Skill[skill], 99, false);
  }
  h.tick(f);
  f.carried = items(f);
  if (talk.start) await talk.start(f);
  else if (talk.use) {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: partners.get(talk.npc).getIndex(), itemId: talk.use, slot: 0, widgetId: 149 << 16 });
  } else await h.talk(f, partners.get(talk.npc));
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  return f;
}

/** Answers what is open, once: a line continued, `option` chosen, the scroll closed; a pause is only waited for. */
async function answer(f, option) {
  const line = h.shown(f);
  if (line?.who === "menu") return h.choose(f, option);
  if (line) return h.continueLine(f);
  if (f.player.getInterfaceId() === SCROLL) await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
}
const moved = (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE));

/**
 * Moves the player away from what is open and answers it from there. `f.owed`: the monkey or the vessel in his hands, which
 * comes back, as the pack was before the talk.
 */
async function stale(f, option) {
  const [was, pack, said, messages] = [progress(f), items(f), f.said.length, f.messages.length];
  moved(f);
  await answer(f, option);
  assert.equal(h.shown(f)?.text ?? null, null, "nothing more is said, at once");
  for (let i = 0; i < 16; i++) {
    h.tick(f);
    if (f.player.getInterfaceId() === SCROLL) await answer(f);
  }
  assert.deepEqual(progress(f), was);
  if (f.owed) assert.deepEqual(items(f), f.owed);
  else assert.deepEqual(items(f), pack);
  assert.deepEqual(open(f), CLOSED);
  assert.deepEqual(where(f), LUMBRIDGE);
  assert.deepEqual(f.said.slice(said), []);
  assert.deepEqual(f.messages.slice(messages).map(({ text }) => text).filter((text) => !/unlocked a new music track/.test(text)), []);
}

/** Whose hands hold something until a later box: the pack a player moved away has again. */
function owes(f, line) {
  if (/^You hand over the Karambwan vessel to Tinsay/.test(line)) f.owed = f.carried;
  if (/^You hand over the (stuffed )?monkey corpse to Tamayu/.test(line)) f.owed = /stuffed/.test(line) ? [`${CORPSE} x1`, `${SEAWEED} x1`].sort() : f.carried;
  if (/^(Tinsay|Tamayu) hands you/.test(line)) f.owed = null;
}

/** Plays `talk` with these answers until `text` shows. */
async function playTo(talk, picks, text) {
  const f = await begin(talk);
  const queue = [...picks];
  for (let i = 0; i < 120; i++) {
    const line = h.shown(f);
    if (line) owes(f, line.text);
    if (line && line.text.startsWith(text) && (line.who === "menu" ? !queue.length : true)) return f;
    await answer(f, line?.who === "menu" ? queue.shift() : undefined);
  }
  assert.fail(`"${text}" never showed: ${JSON.stringify(f.said.slice(-4))}`);
}

// ------------------------------------------------------------------ the steps that matter, by name

const NEWS = "Your gratitude is all I deserve.", HANDS = "Yes, I have it right here.";
/** What it is: the talk, the answers up to it, the line or menu open as the player is moved, the option chosen then, and what the step does on the spot. */
const STEPS = [
  ["Timfraku sends the player away (0 to 1)", "Timfraku, first", ["I am a roving adventurer."], "Well then adventurer", null, (f, was) => assert.equal(h.stage(f), was.stage + 1)],
  ["Timfraku concentrates (4 ticks)", "Timfraku, with the news", [], "Then it must be true.", null, (f) => assert.equal(h.shown(f)?.text, "I cannot thank you enough for what you have done so far.")],
  ["the start prompt opens (1 to 2)", "Timfraku, with the news", [NEWS], "I ask you to deliver the good news", null, (f) => assert.equal(h.stage(f), 2)],
  ["the quest starts (2 to 3)", "Timfraku, after a refused start", [], "Yes.|No.", "Yes.", (f) => assert.equal(h.stage(f), 3)],
  ["Timfraku's village menu", "Timfraku, during the quest", [], "Can you tell me more", "Ask about Village.", (f) => assert.match(h.shown(f).text, /^What do you do here/)],
  ["Timfraku's coins (4 to 5)", "Timfraku's reward", ["I'd rather have some gold please."], "Of course. That is in your nature.", null, (f) => assert.equal(h.stage(f), 5)],
  ["the coin box, and the completion (5 to 6)", "Timfraku's reward", ["I'd rather have some gold please."], "Timfraku hands you a big stack", null, (f) => assert.equal(h.stage(f), 6)],
  ["Lubufu names the Karambwan: who he is", "Lubufu, first", ["Who are you?"], "Who are you?", null, (f, was) => assert.equal(progress(f)["karambwan-named"], was["karambwan-named"] + 1)],
  ["Lubufu names the Karambwan: what he does", "Lubufu, again", ["Talk about him...", "What do you do?"], "What do you do?", null, (f) => assert.match(h.shown(f).text, /^Nowadays I mostly fish/)],
  ["Lubufu's offer to collect bait", "Lubufu, again", ["Talk about him...", "What do you do?", "I could help collect the bait."], "You sound like you could do", "You sound like you could do with the help.", (f) => assert.equal(progress(f).lubufu, 5)],
  ["Lubufu's twenty Karambwanji", "Lubufu's bait, all of it", [], "Yes, I have some here.", null, (f) => assert.equal(progress(f).lubufu, 25)],
  ["Lubufu's bait in part", "Lubufu's bait, some of it", [], "Yes, I have some here.", null, (f) => assert.equal(progress(f)["lubufu-count"], 7)],
  ["Lubufu thinks (3 ticks)", "Lubufu's offer", ["What do you use to catch Karambwan?"], "My, you're keen aren't you?", null, (f) => assert.ok(h.shown(f))],
  ["Lubufu's lesson: the vessel and 1,500 Fishing XP", "Lubufu's offer", ["What do you use to catch Karambwan?", "Yes!"], "Yes, I understand.", null, (f) => assert.equal(progress(f).lubufu, 31)],
  ["Lubufu's lesson refused", "Lubufu's offer", ["What do you use to catch Karambwan?"], "Yes!|No.", "No.", (f) => assert.equal(progress(f).lubufu, 28)],
  ["Lubufu's second vessel", "Lubufu's apprentice", ["Actually, I've lost my Karambwan vessel.", "... a shark ate it!"], "In the meantime, you can practise with this.", null, (f) => assert.deepEqual(items(f), [`${VESSEL} x1`])],
  ["Tiadeche wants a Karambwan (varp 321 at 2)", "Tiadeche, first", [], "Your father requests that you return", null, (f) => assert.equal(progress(f).tiadeche, 2)],
  ["Tiadeche takes the baited vessel (varp 321 at 3)", "Tiadeche's catch", [], "Tiadeche, instead of using your net", null, (f) => assert.equal(progress(f).tiadeche, 3)],
  ["Tiadeche's catch (12 ticks)", "Tiadeche's catch", [], "As you say, Bwana.", null, (f) => assert.equal(h.shown(f)?.text, "Bwana! I cannot believe my eyes!")],
  ["Tiadeche's first Karambwan", "Tiadeche's catch", [], "Yes|No", "Yes", (f) => assert.deepEqual(items(f), [`${KARAMBWAN} x1`])],
  ["Tiadeche's request (varp 321 at 4)", "Tiadeche, his catch made", [], "And that is?", null, (f) => assert.equal(progress(f).tiadeche, 4)],
  ["Tiadeche takes the manual (varp 321 at 6)", "Tiadeche's manual, the last of the three", [], "Yes. He gave me this.", null, (f) => assert.equal(progress(f).tiadeche, 6)],
  ["Tiadeche, the last of the three (3 to 4)", "Tiadeche's manual, the last of the three", [], "I will meet you in the village", null, (f) => assert.equal(h.stage(f), 4)],
  ["Tiadeche's 5,000 Fishing XP", "Tiadeche home", [], "I wish to reward you for helping me.", null, (f) => assert.equal(progress(f).tiadeche, 7)],
  ["Tinsay mutters (4 ticks)", "Tinsay, first", [], "Right ... what do you need?", null, (f) => assert.equal(progress(f).tinsay, 2)],
  ["Tinsay takes the rum", "Tinsay's rum", ["Yes."], HANDS, null, (f) => assert.equal(progress(f).tinsay, 4)],
  ["Tinsay drinks the rum (4 ticks)", "Tinsay's rum", ["Yes."], "You hand Tinsay the sliced bananas", null, (f) => assert.ok(h.shown(f))],
  ["Tinsay thinks (4 ticks)", "Tinsay's rum", ["Yes."], "I'm thinking...", null, (f) => assert.match(h.shown(f)?.text, /^Seaweed/)],
  ["Tinsay takes the sandwich", "Tinsay's sandwich", ["Yes."], HANDS, null, (f) => assert.equal(progress(f).tinsay, 6)],
  ["Tinsay eats the sandwich (5 ticks)", "Tinsay's sandwich", ["Yes."], "You hand Tinsay the seaweed", null, (f) => assert.ok(h.shown(f))],
  ["Tinsay takes the bones", "Tinsay's bones, the last of the three", ["Yes."], HANDS, null, (f) => assert.equal(progress(f).tinsay, 7)],
  ["Tinsay eats the bones (9 ticks)", "Tinsay's bones, the last of the three", ["Yes."], "You hand Tinsay the burnt Jogre bones", null, (f) => assert.equal(h.shown(f)?.text, "Finally! A near lifetime of craving satisfied!")],
  ["Tinsay, the last of the three (3 to 4)", "Tinsay's bones, the last of the three", ["Yes."], "Very well. I will meet you", null, (f) => assert.equal(h.stage(f), 4)],
  ["Tinsay takes the vessel", "Tinsay studies the vessel", [], "Very well - hand it over.", null, (f) => assert.deepEqual(items(f), [])],
  ["Tinsay studies the vessel (4 ticks): the manual", "Tinsay studies the vessel", [], "You hand over the Karambwan vessel", null, (f) => assert.deepEqual([items(f), progress(f).tiadeche], [[`${MANUAL} x1`], 5])],
  ["Tinsay's 5,000 Cooking XP", "Tinsay home", [], "Indeed. I have determined precisely", null, (f) => assert.equal(progress(f).tinsay, 8)],
  ["Tamayu's first hunt", "Tamayu, again", ["When will you succeed?", "Yes"], "Lead the way.", null, (f) => assert.deepEqual([where(f)[1] < 3100, progress(f).tamayu], [true, 3])],
  ["Tamayu's win", "Tamayu, ready to win", ["Take me on your next hunt for the Shaikahan."], "Very well, but you must not interfere.", null, (f) => assert.deepEqual([where(f), progress(f).tamayu, h.stage(f)], [[2848, 3040, 0], 4, 4])],
  ["Tamayu takes the potion", "Tamayu and a potion", [], "I've noticed you commenting", null, (f) => assert.equal(progress(f).agility, 4)],
  ["Tamayu drinks the potion (4 ticks)", "Tamayu and a potion", [], "Thank you Bwana. Now I must prepare", null, (f) => assert.equal(h.shown(f)?.text, "I feel agile enough to finally match the Shaikahan!")],
  ["Tamayu takes the spear", "Tamayu and a spear", [], "Tamayu, try using this weapon.", null, (f) => assert.equal(progress(f).spear, 7)],
  ["Tamayu takes the monkey", "Tamayu and a monkey, after his win", [], "Let me guess", null, (f) => assert.deepEqual(items(f), [])],
  ["Tamayu skins the monkey (4 ticks)", "Tamayu and a monkey, after his win", [], "You hand over the monkey corpse", null, (f) => assert.equal(items(f).length, 2)],
  ["Tamayu's spear and XP", "Tamayu home", [], "Tamayu trains you in fighting technique.", null, (f) => assert.equal(progress(f).tamayu, 5)],
  ["Tiadeche's stall opens", "Tiadeche's stall", ["Yes."], "Yes.", null, (f) => assert.ok(f.player.getInterfaceId() > 0)],
];
for (const [name, talk, picks, text, option, happens] of STEPS) test(`a stale line does nothing: ${name}`, async () => {
  const control = await playTo(TALKS[talk], picks, text);
  const was = progress(control);
  await answer(control, option);
  for (let i = 0; i < 32 && !h.shown(control); i++) h.tick(control);
  happens(control, was);
  control.leave();
  const f = await playTo(TALKS[talk], picks, text);
  await stale(f, option);
  f.leave();
});

test("a stale line does nothing: the scroll closed from elsewhere, and Timfraku's last words", async () => {
  const f = await playTo(TALKS["Timfraku's reward"], ["I'd rather have some gold please."], "Timfraku hands you a big stack");
  await answer(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  await stale(f);
  f.leave();
});

for (const [name, talk, text, ticks] of [
  ["Timfraku concentrates", "Timfraku, with the news", "Then it must be true.", 4],
  ["Lubufu thinks", "Lubufu's offer", "My, you're keen aren't you?", 3],
  ["Tiadeche tries the vessel", "Tiadeche's catch", "As you say, Bwana.", 12],
  ["Tinsay mutters", "Tinsay, first", "Right ... what do you need?", 4],
  ["Tinsay drinks", "Tinsay's rum", "You hand Tinsay the sliced bananas", 4],
  ["Tinsay thinks", "Tinsay's rum", "I'm thinking...", 4],
  ["Tinsay eats", "Tinsay's sandwich", "You hand Tinsay the seaweed", 5],
  ["Tinsay eats the bones", "Tinsay's bones, the last of the three", "You hand Tinsay the burnt Jogre bones", 9],
  ["Tinsay studies the vessel", "Tinsay studies the vessel", "You hand over the Karambwan vessel", 4],
  ["Tamayu drinks", "Tamayu and a potion", "Thank you Bwana. Now I must prepare", 4],
  ["Tamayu skins", "Tamayu and a monkey, after his win", "You hand over the monkey corpse", 4],
]) test(`a pause is over once the player is moved, on each of its ticks, and what is opened since stays: ${name}`, async () => {
  const picks = talk === "Lubufu's offer" ? ["What do you use to catch Karambwan?"] : talk.startsWith("Timfraku") || talk.startsWith("Tamayu") || talk.startsWith("Tiadeche") ? [] : ["Yes."];
  let paused = 0;
  for (let at = 0; at < ticks; at++) {
    const f = await playTo(TALKS[talk], picks, text);
    await answer(f);
    h.ticks(f, at);
    if (h.shown(f)) { f.leave(); break; }
    paused++;
    moved(f);
    const was = progress(f);
    f.player.getPacketSender().sendInterface(SCROLL + 1);
    h.ticks(f, ticks + 4);
    assert.deepEqual(progress(f), was, `tick ${at}`);
    assert.deepEqual([h.shown(f), f.player.getDialogueManager().isActive(), f.player.getInterfaceId()], [null, false, SCROLL + 1], `tick ${at}`);
    f.leave();
  }
  assert.ok(paused >= ticks - 1, `paused for ${paused} ticks`);
});

// ------------------------------------------------------------------ every line and every option

/** Walks through `talk`, each new line and menu once, and tries each from Lumbridge; how many there were. */
async function walkThrough(talk) {
  const seen = new Set(), paths = [[]], faults = [];
  while (paths.length) {
    const picks = paths.shift();
    let f = await begin(talk);
    const queue = [...picks];
    for (let step = 0, idle = 0; step < 80 && idle < 34; step++) {
      const line = h.shown(f), scroll = f.player.getInterfaceId() === SCROLL;
      if (!line && !scroll) {
        idle++;
        h.tick(f);
        continue;
      }
      idle = 0;
      const options = line?.who === "menu" ? line.text.split("|") : [undefined];
      const key = line ? `${line.who}: ${line.text}` : "the scroll";
      if (!seen.has(key)) {
        seen.add(key);
        for (const option of options) {
          const g = await replay(talk, picks, step, f);
          if (!g) continue; // the hunt's first line, or a random topic, was the other one
          try { await stale(g, option); } catch (error) { faults.push(`${key} ${option ?? ""}: ${error.message.replace(/\s+/g, " ").slice(0, 300)}`); }
          g.leave();
          if (option && picks.length < 6) paths.push([...picks.slice(0, picks.length - queue.length), option]);
        }
      }
      if (line?.who === "menu" && !queue.length) break;
      await answer(f, line?.who === "menu" ? queue.shift() : undefined);
    }
    f.leave();
  }
  assert.deepEqual(faults, []);
  return seen.size;
}

/** A second player at the same step: the same answers, as many lines on. */
async function replay(talk, picks, steps, first) {
  const g = await begin(talk), queue = [...picks];
  for (let step = 0; step <= steps; step++) {
    const line = h.shown(g);
    if (line) owes(g, line.text);
    if (step === steps) break;
    if (!line && g.player.getInterfaceId() !== SCROLL) h.tick(g);
    else await answer(g, line?.who === "menu" ? queue.shift() : undefined);
  }
  if ((h.shown(g)?.text ?? null) === (h.shown(first)?.text ?? null)) return g;
  g.leave();
  return null;
}

for (const [name, talk] of [...Object.entries(TALKS), ["the Karambwan paste's advice", PASTE]]) test(`every line and option, stale: ${name}`, async (t) => {
  t.mock.method(Math, "random", () => 0.6);
  assert.ok(await walkThrough(talk) >= 1);
});
