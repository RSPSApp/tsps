// Shared by the Meat and Greet talk tests: who stands where, a player in a given state of the quest at the start of a talk, every
// line and option of it, and what a talk can change.
const assert = require("node:assert/strict");
if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./isolated-plugin-runtime.cjs")("meat-and-greet-talks");
const h = require("../quest-capture-harness.cjs");
require("./clean-hook-log.cjs");
h.key = "meat_and_greet";

const EMELIO = 13804, SPICE_MERCHANT = 13337, ALBA = 13807, LELIA = 13806, LUCAS = 13808, RENATA = 13809, VINCENS = 13810;
/** Where the player talks to them: a tile beside each, all in Emelio's street but Lelia's, whose scene starts in the lobby. */
const AT = [1754, 3075, 0], LOBBY = [1820, 9484, 0], LUMBRIDGE = [3222, 3218, 0];
const TEST_KEBAB = 29898, KEBAB = 29899, FILLER = 1925;
const VARS = "meat-and-greet:vars", FAILED = "meat-and-greet:failed-test", SENT_BACK = "meat-and-greet:sent-back";
const DONE = 4 << 7 | 4 << 11, BASIC = 1 << 15 | 1 << 18 | 1 << 21 | 1 << 24, RIGHT = 4 << 15 | 2 << 18 | 1 << 21 | 3 << 24, TESTING = 1 << 27;
const ELSE = "Something else altogether.";
const partners = new Map();

async function setup() {
  await h.setup([AT, LOBBY, LUMBRIDGE, [1824, 3105]], { definitions: true });
  for (const id of [EMELIO, SPICE_MERCHANT, ALBA, LUCAS, RENATA, VINCENS]) partners.set(id, h.spawn({ npcs: [] }, id, [AT[0], AT[1] - 1, 0]));
  partners.set(LELIA, h.spawn({ npcs: [] }, LELIA, [LOBBY[0], LOBBY[1] + 1, 0]));
}

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const use = (itemId) => async (f, npc) => h.dispatch(f, { type: "item_on_npc", targetIndex: partners.get(npc).getIndex(), itemId, slot: slotOf(f, itemId), widgetId: 149 << 16 });
const pack = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => `${item.getId()} x${item.getAmount()}`).sort();
/** All a talk of the quest can change, but where the player is. */
const progress = (f) => ({
  stage: h.stage(f), vars: Number(f.player.getAttribute(VARS)) || 0, failed: f.player.getAttribute(FAILED) === true, back: f.player.getAttribute(SENT_BACK) === true,
  pack: pack(f), xp: f.player.getSkillManager().getExperience(h.core.Skill.COOKING), floor: h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length,
});
const chat = (f) => f.player.getPacketSender().getChatboxGroupId();
const closed = (f) => assert.deepEqual([h.shown(f), chat(f), f.player.getDialogueManager().isActive(), f.player.getInterfaceId()], [null, -1, false, -1]);

async function begin(talk) {
  const over = [];
  const f = h.actor({ after: (leave) => over.push(leave) }, {
    done: ["children_of_the_sun"], at: talk.npc === LELIA ? LOBBY : AT, stage: talk.stage, items: talk.items ?? [],
    attributes: { "meat-and-greet:stage-version": 1, [VARS]: (talk.vars ?? 0) >>> 0, ...talk.attributes },
  });
  f.leave = () => over[0]();
  f.player.getPacketSender().sendInterfaceRemoval(); // the scroll of the quest done before it
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  h.tick(f);
  talk.before?.(f);
  if (talk.start) await talk.start(f, talk.npc);
  else await h.talk(f, partners.get(talk.npc));
  for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  return f;
}
async function answer(f, option) {
  const line = h.shown(f);
  if (line?.who === "menu") return h.choose(f, option);
  if (line) return h.continueLine(f);
  h.tick(f);
}

/** The talks of the quest: with whom, in what state, and how each starts (Talk-to, or `start`). */
const TALKS = {
  "Emelio, first": { npc: EMELIO, stage: 0 },
  "Emelio, started": { npc: EMELIO, stage: 2 },
  "Emelio, both deliveries open": { npc: EMELIO, stage: 4, vars: 1 << 7 | 1 << 11 },
  "Emelio, the spices sent": { npc: EMELIO, stage: 4, vars: 4 << 7 | 1 << 11 },
  "Emelio, the meat sent": { npc: EMELIO, stage: 4, vars: 1 << 7 | 4 << 11 },
  "Emelio, the ingredients": { npc: EMELIO, stage: 6, vars: DONE },
  "Emelio, the recipe": { npc: EMELIO, stage: 8, vars: DONE },
  "Emelio, the recipe found": { npc: EMELIO, stage: 8, vars: DONE | RIGHT },
  "Emelio, a failed test": { npc: EMELIO, stage: 8, vars: DONE | BASIC, attributes: { [FAILED]: true } },
  "Emelio, the test kebab held": { npc: EMELIO, stage: 8, vars: DONE | RIGHT | TESTING, items: [TEST_KEBAB] },
  "Emelio, the test kebab lost": { npc: EMELIO, stage: 8, vars: DONE | RIGHT | TESTING },
  "Emelio, the test passed": { npc: EMELIO, stage: 10, vars: DONE | RIGHT | TESTING },
  "Emelio, marketing": { npc: EMELIO, stage: 12, vars: DONE | RIGHT | TESTING },
  "Emelio, both kebabs held": { npc: EMELIO, stage: 14, vars: DONE | RIGHT, items: [KEBAB, KEBAB] },
  "Emelio, one kebab lost": { npc: EMELIO, stage: 14, vars: DONE | RIGHT, items: [KEBAB] },
  "Emelio, both kebabs lost": { npc: EMELIO, stage: 14, vars: DONE | RIGHT },
  "Emelio, Lelia ate one": { npc: EMELIO, stage: 16, vars: DONE | RIGHT, items: [KEBAB] },
  "Emelio, the last kebab lost": { npc: EMELIO, stage: 16, vars: DONE | RIGHT },
  "Emelio, before the minotaur is dead": { npc: EMELIO, stage: 20, vars: DONE | RIGHT },
  "Emelio, the end": { npc: EMELIO, stage: 24, vars: DONE | RIGHT },
  "Emelio, the minotaur dead": { npc: EMELIO, stage: 22, vars: DONE | RIGHT },
  "the Spice Merchant, first": { npc: SPICE_MERCHANT, stage: 4, vars: 1 << 7 | 1 << 11 },
  "the Spice Merchant, again": { npc: SPICE_MERCHANT, stage: 4, vars: 2 << 7 | 1 << 11 },
  "the Spice Merchant, the box open": { npc: SPICE_MERCHANT, stage: 4, vars: 3 << 7 | 1 << 11 },
  "the Spice Merchant, sent": { npc: SPICE_MERCHANT, stage: 4, vars: 4 << 7 | 1 << 11 },
  "Alba, first": { npc: ALBA, stage: 4, vars: 1 << 7 | 1 << 11 },
  "Alba, again": { npc: ALBA, stage: 4, vars: 1 << 7 | 2 << 11 },
  "Alba, the wolf dead": { npc: ALBA, stage: 4, vars: 1 << 7 | 3 << 11 },
  "Lucas": { npc: LUCAS, stage: 8, vars: DONE },
  "Renata, the test kebab": { npc: RENATA, stage: 8, vars: DONE | RIGHT | TESTING, items: [TEST_KEBAB] },
  "Vincens, the test kebab used on them": { npc: VINCENS, stage: 8, vars: DONE | RIGHT | TESTING, items: [TEST_KEBAB], start: use(TEST_KEBAB) },
  "Lucas, a bad test kebab": { npc: LUCAS, stage: 8, vars: DONE | BASIC | TESTING, items: [TEST_KEBAB] },
  "Lucas, after the test": { npc: LUCAS, stage: 10, vars: DONE | RIGHT },
  "Lelia, first": { npc: LELIA, stage: 14, vars: DONE | RIGHT, items: [KEBAB, KEBAB] },
  "Lelia, ready": { npc: LELIA, stage: 18, vars: DONE | RIGHT, items: [KEBAB] },
  "Lelia, without a kebab": { npc: LELIA, stage: 18, vars: DONE | RIGHT },
  "Lelia, out of the arena": { npc: LELIA, stage: 20, vars: DONE | RIGHT },
  "Lelia, out of it again": { npc: LELIA, stage: 20, vars: DONE | RIGHT, attributes: { [SENT_BACK]: true } },
  "Lelia, the minotaur dead": { npc: LELIA, stage: 22, vars: DONE | RIGHT },
  "Lelia, told": { npc: LELIA, stage: 24, vars: DONE | RIGHT },
};

const key = (line) => `${line.who}: ${line.text}`;

/** The same talk with the same answers, up to its `steps`th step. */
async function replay(talk, picks, steps) {
  const f = await begin(talk), queue = [...picks];
  for (let i = 0; i < steps; i++) await answer(f, h.shown(f)?.who === "menu" ? queue.shift() : undefined);
  return f;
}

/** Walks through `talk`, each new line, box and menu option once, and calls `probe` with a player standing at it. */
async function walkThrough(talk, probe) {
  const seen = new Set(), paths = [[]], faults = [];
  while (paths.length) {
    const picks = paths.shift(), f = await begin(talk), queue = [...picks];
    for (let step = 0, idle = 0; step < 80 && idle < 6; step++) {
      const line = h.shown(f);
      if (!line) {
        idle++;
        h.tick(f);
        continue;
      }
      idle = 0;
      const options = line.who === "menu" ? line.text.split("|") : [undefined];
      if (!seen.has(key(line))) {
        seen.add(key(line));
        for (const option of options) {
          const g = await replay(talk, picks, step);
          try {
            assert.equal(h.shown(g)?.text, line.text);
            await probe(g, option);
          } catch (error) { faults.push(`${key(line)} ${option ?? ""}: ${error.message.replace(/\s+/g, " ").slice(0, 300)}`); }
          g.leave();
          if (option && picks.length < 4) paths.push([...picks, option]);
        }
      }
      if (line.who === "menu" && !queue.length) break;
      await answer(f, line.who === "menu" ? queue.shift() : undefined);
    }
    f.leave();
  }
  assert.deepEqual(faults, []);
  return seen.size;
}

/** Nothing has come of what was open, and nothing is open now. */
async function nothingMore(f, was, said) {
  h.ticks(f, 8);
  assert.deepEqual(progress(f), was);
  assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
  closed(f);
}

/** The ways another feature opens a chatbox: a dialogue of its own, a message or an item box on its own, a menu. */
const OTHERS = {
  "a dialogue": [229, (player) => player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, ELSE)))],
  "a lone message box": [229, (player) => h.core.StatementDialogue.send(player, ELSE)],
  "a lone item box": [193, (player) => h.core.ItemStatementDialogue.send(player, FILLER, ELSE)],
  "a lone line of the player's": [217, (player) => h.core.PlayerDialogue.send(player, ELSE, 554)],
  "a lone line of an NPC's": [231, (player) => new h.core.NpcDialogue(0, EMELIO, ELSE).send(player)],
  "a menu": [219, (player) => h.PM.createApi("MeatAndGreetOtherMenu").sendMultiChatboxPrompt(player, ELSE, "One", () => {}, "Two", () => {})],
};
const continueOf = { 229: (229 << 16) | 4, 193: 193 << 16, 217: (217 << 16) | 5, 231: (231 << 16) | 5 };
/** The box's continue, read before the tick's tasks have run: the same tick as whatever came before it. */
async function continueNow(f, group, childIndex = -1) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: group === 219 ? h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID : continueOf[group], childIndex }]);
  f.connection.processTurnPackets();
}

module.exports = {
  h, setup, partners, TALKS, OTHERS, ELSE, begin, answer, walkThrough, nothingMore, continueNow, progress, closed, chat, slotOf, use,
  EMELIO, SPICE_MERCHANT, ALBA, LELIA, LUCAS, RENATA, VINCENS, AT, LOBBY, LUMBRIDGE, TEST_KEBAB, KEBAB, FILLER, VARS, SENT_BACK, DONE, RIGHT, TESTING,
};
