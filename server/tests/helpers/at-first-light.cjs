// Shared by the At First Light tests: who stands where, a player in a given state of the quest at the start of a talk, and what a talk can change.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
h.key = "at_first_light";

const APATURA = 13120, VERITY = 13127, WOLF = 13126, KIKO = 12934, ATZA = 12933, FOX = 13400;
/** Who, where they stand, and where the player talks to them. */
const NPCS = {
  [APATURA]: [[1554, 3033, 0], [1555, 3034, 0]], [VERITY]: [[1559, 9464, 0], [1559, 9463, 0]], [WOLF]: [[1554, 9462, 0], [1555, 9462, 0]],
  [KIKO]: [[1552, 9460, 0], [1552, 9459, 0]], [ATZA]: [[1698, 3062, 0], [1698, 3063, 0]], [FOX]: [[1623, 2982, 0], [1623, 2981, 0]],
};
const BED = [50878, [1552, 9460]], LEAFY = [50876, [1618, 2979]], PILE = [52976, [1697, 3063]];
const [HAMMER, NEEDLE, MOUSE, WOUND, SMOOTH, STICKY, POULTICE, SAMPLE, FUR, REPORT, TAIL, AMULET] =
  [2347, 1733, 7767, 7769, 28978, 28979, 28980, 28981, 28982, 28983, 29166, 4677];
const LUMBRIDGE = [3222, 3218, 0], FILLER = 1925;
const VARS = "at-first-light:vars";
const [CHECKED, REPAIRED, DISTRACTED, ASKED, BUILT, SAMPLED, TOLD, REPORTED] = [1 << 6, 1 << 7, 1 << 8, 1 << 9, 2 << 9, 1 << 12, 1 << 14, 1 << 5];
const ELSE = "Something else altogether.";
const partners = new Map();

async function setup() {
  await h.setup([[1554, 3033], [1552, 9460], [1623, 2982], [1697, 3063], [1618, 2979], [3222, 3218]]);
  new (require("../../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  for (const [id, [tile]] of Object.entries(NPCS)) partners.set(Number(id), h.spawn({ npcs: [] }, Number(id), tile));
}

const use = (itemId) => async (f, npc) => h.dispatch(f, { type: "item_on_npc", targetIndex: partners.get(npc).getIndex(), itemId, slot: slotOf(f, itemId), widgetId: 149 << 16 });
const click = ([id, [x, y]]) => async (f) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const useOn = ([objectId, [x, y]], itemId) => async (f) => h.dispatch(f, { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16, objectId, x, y });
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const pack = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => `${item.getId()} x${item.getAmount()}`).sort();
/** All a talk of the quest can change, but where the player is. */
const progress = (f) => ({
  stage: h.stage(f), vars: Number(f.player.getAttribute(VARS)) || 0, pack: pack(f),
  xp: ["CRAFTING", "HUNTER", "CONSTRUCTION", "HERBLORE"].map((skill) => f.player.getSkillManager().getExperience(h.core.Skill[skill])),
  floor: h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length, verity: f.player.getAttribute("hunter.rumours")?.unlocked === true,
});
const chat = (f) => f.player.getPacketSender().getChatboxGroupId();
const closed = (f) => assert.deepEqual([h.shown(f), chat(f), f.player.getDialogueManager().isActive(), f.player.getInterfaceId()], [null, -1, false, -1]);

/** The varbit the pile's loc goes by, as a login sends it: setting the saved attribute alone does not. */
const sendVars = (f, vars = 0) => f.player.getPacketSender().sendVarbit(9840, (vars >>> 9) & 3);

async function begin(talk, extra = []) {
  const over = [];
  const f = h.actor({ after: (leave) => over.push(leave) }, {
    done: ["children_of_the_sun", "eagles_peak"], at: NPCS[talk.npc][1], stage: talk.stage, items: [...(talk.items ?? []), ...extra],
    attributes: { "at-first-light:stage-version": 1, [VARS]: talk.vars ?? 0 },
  });
  f.leave = () => over[0]();
  sendVars(f, talk.vars);
  const skills = f.player.getSkillManager();
  for (const [skill, level] of [["HUNTER", 46], ["HERBLORE", 30], ["CONSTRUCTION", 27], ["MAGIC", 99]]) skills.setMaxLevels(h.core.Skill[skill], level).setCurrentLevel(h.core.Skill[skill], level, false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  h.tick(f);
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
/** The talks and boxes of the quest: with whom, in what state, and how each starts (Talk-to, or `start`). */
const TALKS = {
  "Apatura, first": { npc: APATURA, stage: 0 },
  "Apatura, met": { npc: APATURA, stage: 0, vars: 1 << 11 },
  "Apatura, started": { npc: APATURA, stage: 1 },
  "Apatura, Verity seen": { npc: APATURA, stage: 2 },
  "Apatura, the bed seen": { npc: APATURA, stage: 4, vars: CHECKED },
  "Apatura, Fox found": { npc: APATURA, stage: 5 },
  "Apatura, Fox healed": { npc: APATURA, stage: 7 },
  "Apatura, the end": { npc: APATURA, stage: 11, vars: REPORTED | REPAIRED },
  "Verity, first": { npc: VERITY, stage: 1 },
  "Verity, again": { npc: VERITY, stage: 2 },
  "Verity, Wolf seen": { npc: VERITY, stage: 3 },
  "Verity, Fox found": { npc: VERITY, stage: 5 },
  "Verity, Fox healed": { npc: VERITY, stage: 7 },
  "Verity's report": { npc: VERITY, stage: 10, items: [REPORT] },
  "Verity, before the repair": { npc: VERITY, stage: 10, vars: REPORTED },
  "Verity, after the repair": { npc: VERITY, stage: 11, vars: REPORTED | REPAIRED },
  "Wolf, first": { npc: WOLF, stage: 2 },
  "Wolf, again": { npc: WOLF, stage: 3 },
  "Wolf, the bed seen": { npc: WOLF, stage: 3, vars: CHECKED | DISTRACTED },
  "Wolf's hint again": { npc: WOLF, stage: 4 },
  "Wolf, Fox found": { npc: WOLF, stage: 5 },
  "Wolf, Fox healed": { npc: WOLF, stage: 7 },
  "Wolf, told": { npc: WOLF, stage: 7, vars: TOLD },
  "Wolf, after the report": { npc: WOLF, stage: 10, vars: REPORTED },
  "Wolf, after the repair": { npc: WOLF, stage: 11, vars: REPORTED | REPAIRED },
  "Kiko petted": { npc: KIKO, stage: 3, items: [AMULET] },
  "Kiko petted before the quest": { npc: KIKO, stage: 0, items: [AMULET] },
  "Kiko's unwound mouse": { npc: KIKO, stage: 3, items: [MOUSE], start: use(MOUSE) },
  "Kiko's mouse": { npc: KIKO, stage: 3, items: [WOUND], start: use(WOUND) },
  "Kiko's mouse, with catspeak": { npc: KIKO, stage: 3, items: [WOUND, AMULET], start: use(WOUND) },
  "the bed, with the mouse": { npc: KIKO, stage: 3, items: [WOUND, AMULET], start: click(BED) },
  "the bed, without catspeak": { npc: KIKO, stage: 3, items: [WOUND], start: click(BED) },
  "the bed": { npc: KIKO, stage: 3, vars: DISTRACTED, start: click(BED) },
  "the bed repaired": { npc: KIKO, stage: 10, items: [FUR, TAIL, NEEDLE, AMULET], start: useOn(BED, TAIL) },
  "the bed, nothing to repair it with": { npc: KIKO, stage: 10, items: [TAIL], start: useOn(BED, TAIL) },
  "Fox, first": { npc: FOX, stage: 4 },
  "Fox, the leaves missing": { npc: FOX, stage: 5 },
  "Fox, the leaves found": { npc: FOX, stage: 5, items: [SMOOTH, STICKY] },
  "Fox's poultice": { npc: FOX, stage: 5, items: [POULTICE] },
  "Fox healed": { npc: FOX, stage: 6 },
  "Fox's sample": { npc: FOX, stage: 7 },
  "Fox's sample held": { npc: FOX, stage: 7, vars: SAMPLED, items: [SAMPLE] },
  "Fox's sample lost": { npc: FOX, stage: 7, vars: SAMPLED },
  "Fox, the sample given": { npc: FOX, stage: 8 },
  "Fox, the fur": { npc: FOX, stage: 9, items: [FUR] },
  "Fox's report lost": { npc: FOX, stage: 10, items: [FUR] },
  "Fox's report held": { npc: FOX, stage: 10, items: [FUR, REPORT] },
  "Fox, after the report": { npc: FOX, stage: 10, vars: REPORTED },
  "Atza before": { npc: ATZA, stage: 1 },
  "Atza, first": { npc: ATZA, stage: 7, items: [SAMPLE] },
  "Atza, no sample": { npc: ATZA, stage: 7 },
  "Atza waiting": { npc: ATZA, stage: 8, vars: ASKED },
  "Atza's pile": { npc: ATZA, stage: 8, vars: ASKED, items: [HAMMER], start: click(PILE) },
  "Atza's pile, no hammer": { npc: ATZA, stage: 8, vars: ASKED, start: click(PILE) },
  "Atza, the pile built": { npc: ATZA, stage: 8, vars: BUILT },
  "Atza's fur lost": { npc: ATZA, stage: 9 },
  "Atza's fur held": { npc: ATZA, stage: 9, items: [FUR] },
  "Atza after": { npc: ATZA, stage: 12 },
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
  "a lone line of an NPC's": [231, (player) => new h.core.NpcDialogue(0, APATURA, ELSE).send(player)],
  "a menu": [219, (player) => h.PM.createApi("AtFirstLightOtherMenu").sendMultiChatboxPrompt(player, ELSE, "One", () => {}, "Two", () => {})],
};
const continueOf = { 229: (229 << 16) | 4, 193: 193 << 16, 217: (217 << 16) | 5, 231: (231 << 16) | 5 };

module.exports = {
  TALKS, OTHERS, continueOf, ELSE, walkThrough, nothingMore,
  h, partners, setup, use, click, useOn, slotOf, pack, progress, chat, closed, sendVars, begin, answer,
  APATURA, VERITY, WOLF, KIKO, ATZA, FOX, BED, LEAFY, PILE, HAMMER, NEEDLE, MOUSE, WOUND, SMOOTH, STICKY, POULTICE, SAMPLE, FUR, REPORT, TAIL, AMULET,
  LUMBRIDGE, FILLER, VARS, CHECKED, REPAIRED, DISTRACTED, ASKED, BUILT, SAMPLED, TOLD, REPORTED,
};
