// Shared by the Wanted! tests: a player in a given state of the quest at the start of a talk, every line and option of it, and what a
// talk can change. Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./isolated-plugin-runtime.cjs")("wanted-talks");
const h = require("../quest-capture-harness.cjs");
require("./clean-hook-log.cjs");
h.key = "wanted";

const TIFFY = 4687, AMIK = 4771, DAQUARIUS = 4929, MAGE_WILD = 2580, MAGE = 2582;
const COMMORB = 6635, HAT = 6636, COINS = 995, ESSENCE = 7936, FILLER = 1925, COMPONENTS = [563, 4155, 1775];
/** Falador Park, where the partners stand around the player; Canifis; and where a moved player goes. */
const AT = [2996, 3373, 0], CANIFIS = [3489, 3482, 0], LUMBRIDGE = [3222, 3218, 0], CASTLE = [2970, 3340, 0];
const DONE = ["lost_city", "nature_spirit", "the_lost_tribe", "recruitment_drive", "priest_in_peril"];
const S = { STARTED: 1, DECLINED: 2, CRISIS: 3, MISSION: 4, COMMORB: 5, CONTACTED: 6, DAQUARIUS: 7, FUR: 8, MAGE_DEAL: 9, EAST: 10, HUNT: 11, DEFEATED: 12, COMPLETE: 13 };
const ATTRIBUTES = ["quest.wanted.mission", "wanted:destination", "wanted:pending-destination", "wanted:completed-missions", "quest.wanted.squire",
  "quest.wanted.black-knight-dead", "wanted:commorb-intel", "wanted:daquarius-hint", "wanted:lord-d-exposition", "wanted:zammy-mage-hint", "mage-of-zamorak:varrock-invitation"];
const partners = new Map();

async function setup() {
  await h.setup([AT, CANIFIS, LUMBRIDGE, CASTLE, [3263, 3381], [2892, 9681]], { definitions: true });
  for (const [id, dx, dy] of [[TIFFY, 0, -1], [AMIK, 1, 0], [DAQUARIUS, 0, 1], [MAGE_WILD, -1, 0], [MAGE, -1, 0]]) {
    partners.set(id, h.spawn({ npcs: [] }, id, [AT[0] + dx, AT[1] + dy, 0]));
  }
}

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const packet = async (f, sent) => { await f.connection.dispatch([sent]); f.connection.processTurnPackets(); };
/** One of the CommOrb's options, clicked. */
const orb = (option) => (f) => packet(f, { type: "inventory_action", itemId: COMMORB, slot: slotOf(f, COMMORB), widgetId: 3214, option });
const pack = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => `${item.getId()} x${item.getAmount()}`).sort();
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
/** All a talk of the quest can change, but where the player is. */
const progress = (f) => ({
  stage: h.stage(f), wire: varbit(f, 1051), saved: ATTRIBUTES.map((key) => Number(f.player.getAttribute(key)) || 0).join(), pack: pack(f),
  xp: f.player.getSkillManager().getExperience(h.core.Skill.SLAYER), floor: h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length,
});
const chat = (f) => f.player.getPacketSender().getChatboxGroupId();

function stand(talk = {}) {
  const over = [];
  const f = h.actor({ after: (leave) => over.push(leave) }, { done: DONE, at: talk.at ?? AT, stage: talk.stage ?? 0, attributes: talk.attributes ?? {} });
  f.leave = () => { over[0](); h.core.World.getNpcs().releaseHeldSlots(); };
  f.player.setAttribute("quest.points", 40);
  for (const [id, amount = 1] of (talk.items ?? []).map((item) => [item].flat())) f.player.getInventory().add(new h.core.Item(id, amount), false);
  f.player.getPacketSender().sendInterfaceRemoval(); // the scroll of the quests done before it
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  h.tick(f);
  return f;
}
async function begin(talk) {
  const f = stand(talk);
  await talk.before?.(f);
  if (talk.start) await talk.start(f);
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
/** Continues, with these picks, until the line that starts with `text` is up. */
async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 90 && !h.shown(f)?.text.startsWith(text); i++) await answer(f, h.shown(f)?.who === "menu" ? queue.shift() : undefined);
  assert.ok(h.shown(f)?.text.startsWith(text), `"${text}", not ${JSON.stringify(h.shown(f))}`);
  return f;
}

const JOBS = "Do you have any jobs for me yet?", ASK = "Ask about the Wanted! Quest";
/** The talks of the quest: with whom, in what state, and how each starts (Talk-to, or `start`). `own`: the first pick leads to the quest's page. */
const TALKS = {
  "Tiffy, the offer": { npc: TIFFY, stage: 0, async before(f) { await h.talk(f, partners.get(TIFFY)); await until(f, JOBS); }, start: (f) => h.choose(f, JOBS) },
  "Tiffy, started": { npc: TIFFY, stage: S.STARTED },
  "Amik, the squireship": { npc: AMIK, stage: S.STARTED },
  "Amik, refused": { npc: AMIK, stage: S.DECLINED },
  "Amik, his squire": { npc: AMIK, stage: S.DECLINED, attributes: { "quest.wanted.squire": 1 } },
  "Tiffy, the crisis": { npc: TIFFY, stage: S.DECLINED },
  "Tiffy, the squire": { npc: TIFFY, stage: S.DECLINED, attributes: { "quest.wanted.squire": 1 } },
  "Tiffy, before Amik": { npc: TIFFY, stage: S.CRISIS },
  "Amik, deputised": { npc: AMIK, stage: S.CRISIS },
  "Amik, after it": { npc: AMIK, stage: S.MISSION },
  "Tiffy, the orb bought": { npc: TIFFY, stage: S.MISSION, items: [[COINS, 20000]] },
  "Tiffy, the orb made": { npc: TIFFY, stage: S.MISSION, items: COMPONENTS },
  "Tiffy, the orb lost": { npc: TIFFY, stage: S.CONTACTED },
  "Savant, first": { stage: S.COMMORB, items: [COMMORB], start: orb("Contact") },
  "Savant, again": { stage: S.CONTACTED, items: [COMMORB], start: orb("Contact") },
  "Daquarius, first": { npc: DAQUARIUS, stage: S.CONTACTED, items: [COMMORB] },
  "Daquarius, before a kill": { npc: DAQUARIUS, stage: S.DAQUARIUS, items: [COMMORB] },
  "Daquarius, after a kill": { npc: DAQUARIUS, stage: S.DAQUARIUS, items: [COMMORB], attributes: { "quest.wanted.black-knight-dead": 1 } },
  "Daquarius, told": { npc: DAQUARIUS, stage: S.FUR, items: [COMMORB] },
  "the mage in the Wilderness": { npc: MAGE_WILD, stage: S.FUR, items: [COMMORB] },
  "the mage, first": { npc: MAGE, stage: S.FUR, items: [COMMORB], attributes: { "mage-of-zamorak:varrock-invitation": 1 } },
  "the mage, paid": { npc: MAGE, stage: S.MAGE_DEAL, items: [COMMORB, ...Array(20).fill(ESSENCE)], attributes: { "mage-of-zamorak:varrock-invitation": 1 } },
  "Savant, a scan of the wrong place": { stage: S.HUNT, items: [COMMORB], attributes: { "quest.wanted.mission": 1, "wanted:destination": 1 }, start: orb("Scan") },
  "Savant, the hat": { stage: S.DEFEATED, items: [COMMORB], start: orb("Contact") },
  "Tiffy, Solus beaten": { npc: TIFFY, stage: S.DEFEATED, items: [COMMORB, HAT] },
  "Amik, no hat": { npc: AMIK, stage: S.DEFEATED, items: [COMMORB] },
  "Amik, the hat": { npc: AMIK, stage: S.DEFEATED, items: [COMMORB, HAT] },
};

/** Each player of a walk has a name of their own. */
const words = (text) => text?.replace(/fairy\d+/g, "[name]");
const key = (line) => `${line.who}: ${words(line.text)}`;

/** The same talk with the same answers, up to its `steps`th step. */
async function replay(talk, picks, steps) {
  const f = await begin(talk), queue = [...picks];
  for (let i = 0; i < steps; i++) await answer(f, h.shown(f)?.who === "menu" ? queue.shift() : undefined);
  return f;
}
const ELSEWHERE = /armour|respawns|Something else|abyss|runes|^Nothing/i;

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
      const options = line.who === "menu" ? line.text.split("|").filter((option) => !ELSEWHERE.test(option)) : [undefined];
      if (!seen.has(key(line))) {
        seen.add(key(line));
        for (const option of options) {
          const g = await replay(talk, picks, step);
          try {
            // Which of the ten scan answers comes is random.
            if (!/scan of the wrong/.test(talk.name)) assert.equal(words(h.shown(g)?.text), words(line.text));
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
for (const [name, talk] of Object.entries(TALKS)) talk.name = name;

/** Between them they have the quest's boxes, menus, stages and items. */
const TAKEN = ["Amik, the squireship", "Tiffy, the crisis", "Amik, deputised", "Tiffy, the orb bought", "Daquarius, after a kill", "the mage, paid", "Savant, the hat", "Amik, the hat"];

const closed = (f) => assert.deepEqual([h.shown(f), chat(f), f.player.getDialogueManager().isActive()], [null, -1, false]);
/** Nothing has come of what was open, and nothing is open now. */
async function nothingMore(f, was, said) {
  h.ticks(f, 8);
  assert.deepEqual(progress(f), was);
  assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
  closed(f);
}

const ELSE = "Something else altogether.";
/** The ways another feature opens a chatbox: a dialogue of its own, a message or an item box on its own, a menu. */
const OTHERS = {
  "a dialogue": [229, (player) => player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, ELSE)))],
  "a lone message box": [229, (player) => h.core.StatementDialogue.send(player, ELSE)],
  "a lone item box": [193, (player) => h.core.ItemStatementDialogue.send(player, FILLER, ELSE)],
  "a menu": [219, (player) => h.PM.createApi("WantedOtherMenu").sendMultiChatboxPrompt(player, ELSE, "One", () => {}, "Two", () => {})],
};
const continueOf = { 229: (229 << 16) | 4, 193: 193 << 16, 217: (217 << 16) | 5, 231: (231 << 16) | 5 };
/** The box's continue, read before the tick's tasks have run: the same tick as whatever came before it. */
async function continueNow(f, group, childIndex = -1) {
  await packet(f, { type: "dialogue_continue", widgetId: group === 219 ? h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID : continueOf[group], childIndex });
}

module.exports = {
  h, setup, partners, TALKS, TAKEN, OTHERS, ELSE, S, stand, begin, answer, until, walkThrough, nothingMore, continueNow, progress, closed, chat, words, slotOf, orb, packet, varbit, pack,
  TIFFY, AMIK, DAQUARIUS, MAGE, MAGE_WILD, AT, CANIFIS, LUMBRIDGE, CASTLE, COMMORB, HAT, COINS, ESSENCE, FILLER, COMPONENTS, JOBS, ASK,
};
