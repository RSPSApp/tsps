// Shared by the One Small Favour talk tests (one-small-favour-chat-heads, one-small-favour-stale-lines): every talk of the
// quest's page, driven with real packets on the quest capture harness.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const HERE = [3222, 3218, 0];
const AWAY = [3200, 3200, 0];
const N = {
  YANNI: 5361, FORESTER: 3955, SHANKS: 5364, BRIAN: 2892, AGGIE: 120, JOHANHUS: 2535, FRED: 732, SETH: 1351, HORVIK: 2882,
  APOTHECARY: 5036, TASSIE: 1352, HAMMERSPIKE: 1353, GANG: 1354, SANFEW: 5044, BLEEMADGE: 10459, ARHEIN: 3200, FARSIGHT: 1357,
  CROMPERTY: 8480, TINDEL: 1358, RANTZ: 14794, GNORMADIUM: 7516,
};
const I = {
  COINS: 995, STEEL_BAR: 2353, BLUNT_AXE: 4415, TINCTURE: 4416, TEA: 4419, STODGY: 4425, COMFY: 4426, OXIDE: 4427, SCROLL: 4428,
  REPORT: 4435, AIRTIGHT_POT: 4436, SALTS: 4442, CHICKEN_CAGE: 4443, SHARP_AXE: 4444, LOG: 4445, KEY_RING: 4446, LAMP: 4447,
  PIGEON_CAGE: 424, CHISEL: 1755, SOFT_CLAY: 1761,
};
const ARHEIN_MET = 18283;
const five = (id) => Array(5).fill(id);
/** Every light searched and none fixed: varp 417's bits 1-8. */
const LIGHTS_TAKEN = { "one-small-favour:multi": 0xff << 1 };

/** The talks of the page: who with, at which stage, and with what in the pack. */
const TALKS = {
  "Yanni, the start": { npc: N.YANNI, stage: 0 },
  "Yanni, during the quest": { npc: N.YANNI, stage: 5 },
  "Yanni, the finish": { npc: N.YANNI, stage: 275, items: [I.LOG] },
  "the forester, first": { npc: N.FORESTER, stage: 5 },
  "the forester, the axe with him": { npc: N.FORESTER, stage: 10, items: [I.BLUNT_AXE] },
  "the forester, the axe lost": { npc: N.FORESTER, stage: 10 },
  "the forester, the axe sharp": { npc: N.FORESTER, stage: 270, items: [I.SHARP_AXE] },
  "the forester, the log given": { npc: N.FORESTER, stage: 275, items: [I.LOG] },
  "the forester, the log lost": { npc: N.FORESTER, stage: 275, items: [I.COINS], coins: 200 },
  "Captain Shanks, first": { npc: N.SHANKS, stage: 10, items: [I.BLUNT_AXE] },
  "Captain Shanks, again": { npc: N.SHANKS, stage: 15, items: [I.BLUNT_AXE] },
  "Brian, first": { npc: N.BRIAN, stage: 10, items: [I.BLUNT_AXE] },
  "Brian, first, without the axe": { npc: N.BRIAN, stage: 10 },
  "Brian, waiting": { npc: N.BRIAN, stage: 20 },
  "Brian, the good news": { npc: N.BRIAN, stage: 265 },
  "Brian, the axe given": { npc: N.BRIAN, stage: 270, items: [I.SHARP_AXE] },
  "Brian, the axe lost": { npc: N.BRIAN, stage: 270 },
  "Aggie, first": { npc: N.AGGIE, stage: 20 },
  "Aggie, waiting": { npc: N.AGGIE, stage: 25 },
  "Aggie, the good news": { npc: N.AGGIE, stage: 260 },
  "Johanhus, first": { npc: N.JOHANHUS, stage: 25 },
  "Johanhus, waiting": { npc: N.JOHANHUS, stage: 45 },
  "Johanhus, the chickens arranged": { npc: N.JOHANHUS, stage: 255 },
  "Fred, first": { npc: N.FRED, stage: 45 },
  "Fred, again": { npc: N.FRED, stage: 50 },
  "Fred, the good news": { npc: N.FRED, stage: 255 },
  "Seth, first": { npc: N.SETH, stage: 50 },
  "Seth, again": { npc: N.SETH, stage: 55 },
  "Seth, waiting": { npc: N.SETH, stage: 60 },
  "Seth, no cages": { npc: N.SETH, stage: 250 },
  "Seth, some cages": { npc: N.SETH, stage: 250, items: [I.CHICKEN_CAGE] },
  "Seth, five cages": { npc: N.SETH, stage: 250, items: five(I.CHICKEN_CAGE) },
  "Seth, the cages delivered": { npc: N.SETH, stage: 255 },
  "Horvik, first": { npc: N.HORVIK, stage: 55, items: [I.STEEL_BAR, I.STEEL_BAR, I.STEEL_BAR] },
  "Horvik, first, without the bars": { npc: N.HORVIK, stage: 55 },
  "Horvik, waiting": { npc: N.HORVIK, stage: 60 },
  "Horvik, the tincture alone": { npc: N.HORVIK, stage: 240, items: [I.TINCTURE] },
  "Horvik, the salts alone": { npc: N.HORVIK, stage: 240, items: [I.SALTS] },
  "Horvik, the medicine": { npc: N.HORVIK, stage: 240, items: [I.TINCTURE, I.SALTS] },
  "Horvik, no pigeon cages": { npc: N.HORVIK, stage: 245 },
  "Horvik, some pigeon cages": { npc: N.HORVIK, stage: 245, items: [I.PIGEON_CAGE] },
  "Horvik, five pigeon cages": { npc: N.HORVIK, stage: 245, items: five(I.PIGEON_CAGE) },
  "Horvik, chicken cages lost": { npc: N.HORVIK, stage: 250, items: [...five(I.PIGEON_CAGE), I.COINS], coins: 500 },
  "Horvik, the chicken cages": { npc: N.HORVIK, stage: 250, items: five(I.CHICKEN_CAGE) },
  "the Apothecary, first": { npc: N.APOTHECARY, stage: 60 },
  "the Apothecary, the salts not shown yet": { npc: N.APOTHECARY, stage: 62, items: [I.TINCTURE] },
  "the Apothecary, the pot smashed": { npc: N.APOTHECARY, stage: 63, items: [I.TINCTURE] },
  "the Apothecary, waiting": { npc: N.APOTHECARY, stage: 65, items: [I.TINCTURE] },
  "the Apothecary, the tincture lost": { npc: N.APOTHECARY, stage: 65 },
  "the Apothecary, the airtight pot": { npc: N.APOTHECARY, stage: 235, items: [I.AIRTIGHT_POT, I.TINCTURE] },
  "the Apothecary, the salts given": { npc: N.APOTHECARY, stage: 240, items: [I.SALTS, I.TINCTURE] },
  "the Apothecary, the salts lost": { npc: N.APOTHECARY, stage: 240, items: [I.AIRTIGHT_POT, I.COINS, I.TINCTURE], coins: 200 },
  "Tassie, first": { npc: N.TASSIE, stage: 65 },
  "Tassie, waiting": { npc: N.TASSIE, stage: 70 },
  "Tassie, Hammerspike dealt with": { npc: N.TASSIE, stage: 230 },
  "Hammerspike, first": { npc: N.HAMMERSPIKE, stage: 70 },
  "Hammerspike, waiting": { npc: N.HAMMERSPIKE, stage: 75 },
  "Hammerspike, Sanfew agreed": { npc: N.HAMMERSPIKE, stage: 205 },
  "Hammerspike, his men called": { npc: N.HAMMERSPIKE, stage: 210 },
  "Hammerspike, his men dead": { npc: N.HAMMERSPIKE, stage: 225 },
  "a gang member": { npc: N.GANG, stage: 70 },
  "Sanfew, first": { npc: N.SANFEW, stage: 75 },
  "Sanfew, waiting": { npc: N.SANFEW, stage: 80 },
  "Sanfew, the trip arranged": { npc: N.SANFEW, stage: 200 },
  "Bleemadge, no tea": { npc: N.BLEEMADGE, op: 3, stage: 80 },
  "Bleemadge, the tea": { npc: N.BLEEMADGE, op: 3, stage: 84, items: [I.TEA] },
  "Bleemadge, the tea drunk": { npc: N.BLEEMADGE, op: 3, stage: 86 },
  "Bleemadge, waiting": { npc: N.BLEEMADGE, op: 3, stage: 88 },
  "Bleemadge, the T.R.A.S.H. fitted": { npc: N.BLEEMADGE, op: 3, stage: 195 },
  "Arhein, never met": { npc: N.ARHEIN, stage: 88, attributes: { "current-affairs:arhein-met": false } },
  "Arhein, first": { npc: N.ARHEIN, stage: 88 },
  "Arhein, the report": { npc: N.ARHEIN, stage: 190, items: [I.REPORT] },
  "Arhein, the report given": { npc: N.ARHEIN, stage: 195 },
  "Phantuwti, first": { npc: N.FARSIGHT, stage: 90 },
  "Phantuwti, waiting": { npc: N.FARSIGHT, stage: 95 },
  "Phantuwti, Petra freed": { npc: N.FARSIGHT, stage: 160 },
  "Phantuwti, threatened": { npc: N.FARSIGHT, stage: 165 },
  "Phantuwti, it's complicated": { npc: N.FARSIGHT, stage: 170 },
  "Phantuwti, the vane broken": { npc: N.FARSIGHT, stage: 175 },
  "Phantuwti, the parts lost": { npc: N.FARSIGHT, stage: 180, items: [I.COINS], coins: 1000 },
  "Phantuwti, the parts taken": { npc: N.FARSIGHT, stage: 180, items: [4429, 4431, 4433] },
  "Phantuwti, the vane fixed": { npc: N.FARSIGHT, stage: 185 },
  "Phantuwti, the report given": { npc: N.FARSIGHT, stage: 190, items: [I.REPORT] },
  "Phantuwti, the report lost": { npc: N.FARSIGHT, stage: 190 },
  "Cromperty, first": { npc: N.CROMPERTY, stage: 100 },
  "Cromperty, waiting": { npc: N.CROMPERTY, stage: 105 },
  "Cromperty, the oxide": { npc: N.CROMPERTY, stage: 140, items: [I.OXIDE] },
  "Cromperty, the scroll given": { npc: N.CROMPERTY, stage: 145, items: [I.SCROLL] },
  "Cromperty, the scroll lost": { npc: N.CROMPERTY, stage: 145, items: [I.COINS], coins: 100 },
  "Tindel, first": { npc: N.TINDEL, stage: 105 },
  "Tindel, waiting": { npc: N.TINDEL, stage: 110, items: [I.STODGY] },
  "Tindel, the mattress lost": { npc: N.TINDEL, stage: 110, items: [I.COINS], coins: 100 },
  "Tindel, the mattress filled": { npc: N.TINDEL, stage: 135, items: [I.COMFY] },
  "Tindel, the oxide given": { npc: N.TINDEL, stage: 140, items: [I.OXIDE] },
  "Tindel, the oxide lost": { npc: N.TINDEL, stage: 140, items: [I.COINS], coins: 200 },
  "Rantz, first": { npc: N.RANTZ, stage: 110, items: [I.STODGY] },
  "Rantz, waiting": { npc: N.RANTZ, stage: 115, items: [I.STODGY] },
  "Rantz, the lights on": { npc: N.RANTZ, stage: 130, items: [I.STODGY] },
  "Rantz, the lights on, without the mattress": { npc: N.RANTZ, stage: 130 },
  "Rantz, the mattress filled": { npc: N.RANTZ, stage: 135, items: [I.COMFY] },
  "Rantz, the filled mattress lost": { npc: N.RANTZ, stage: 135, items: [I.STODGY, I.COINS], coins: 200 },
  "Gnormadium, first": { npc: N.GNORMADIUM, stage: 115 },
  "Gnormadium, no chisel": { npc: N.GNORMADIUM, stage: 120, items: [I.COINS], coins: 10 },
  "Gnormadium, a gem broken": { npc: N.GNORMADIUM, stage: 120, items: [I.CHISEL, I.COINS], coins: 500, attributes: LIGHTS_TAKEN },
  "Gnormadium, waiting": { npc: N.GNORMADIUM, stage: 120, items: [I.CHISEL] },
  "Gnormadium, the lights fixed": { npc: N.GNORMADIUM, stage: 125 },
  "Gnormadium, the lights on": { npc: N.GNORMADIUM, stage: 130 },
};

const PAGE = "One Small Favour";
/** The page of what each player is hearing: a pick can go on in the NPC's own conversation, which is not the quest's. */
const pages = new WeakMap();
const onPage = (f) => pages.get(f.player) === PAGE;
/** The options the page leaves to the NPC's own conversation: no steps, or only a call to another transcript. */
const NOT_OURS = new Set();
function ownOptions() {
  const { variants, branches } = require("../data/definitions/npc-dialogues.json")[PAGE];
  const elsewhere = (steps = []) => !steps.length || (steps.length === 1 && steps[0].type === "call" && branches[steps[0].branch]?.[0]?.type === "reference");
  const walk = (steps) => {
    for (const step of steps ?? []) {
      for (const option of step.options ?? []) {
        if (elsewhere(option.steps)) NOT_OURS.add(option.text);
        walk(option.steps);
      }
      walk(step.steps);
    }
  };
  for (const steps of [...Object.values(variants), ...Object.values(branches)]) walk(steps);
  // Played by the NPCs' own pages' plugins too (Dialogue's OWN_PAGE_OPTIONS).
  for (const text of ["What could you make for me?", "You mad old witch, you can't help me.", "Can you make potions for me?"]) NOT_OURS.add(text);
}

const partners = new Map();
async function setup() {
  ownOptions();
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // its save is shared with the files run beside this
  await h.setup([HERE, AWAY]);
  const api = h.PM.createApi("OneSmallFavourTalkPages");
  for (const name of ["line", "menu"]) api.onCustomEvent(`npc-dialogue:${name}`, ({ player, playing }) => { if (player) pages.set(player, playing?.page); });
  for (const id of new Set(Object.values(TALKS).map((talk) => talk.npc))) {
    partners.set(id, h.spawn({ npcs: [] }, id, [HERE[0] + 1, HERE[1], HERE[2]]));
  }
}

/** The player of `talk`, its first line or menu open. `leave` takes them out of the world. */
async function begin(talk) {
  const over = [];
  const f = h.actor({ after: (leave) => over.push(leave) }, {
    done: ["shilo_village", "rune_mysteries"], at: talk.at ?? HERE, stage: talk.stage,
    items: (talk.items ?? []).filter((id) => id !== I.COINS), attributes: { "one-small-favour:save-version": 3, "current-affairs:arhein-met": true, ...talk.attributes },
  });
  f.leave = () => over[0]();
  f.player.getPacketSender().sendVarbit(ARHEIN_MET, f.player.getAttribute("current-affairs:arhein-met") ? 1 : 0); // as Current Affairs sends at login
  talk.watch?.(f);
  if (talk.coins) f.player.getInventory().add(new h.core.Item(I.COINS, talk.coins), false);
  for (const skill of ["AGILITY", "CRAFTING", "HERBLORE", "SMITHING", "FARMING"]) {
    f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60).setCurrentLevel(h.core.Skill[skill], 60, false);
  }
  h.tick(f);
  await h.talk(f, partners.get(talk.npc), talk.op ?? 1);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  return f;
}

/** Answers what is open, once: a line continued, `option` chosen; with nothing open a tick goes by. */
async function answer(f, option) {
  const line = h.shown(f);
  if (line?.who === "menu") return h.choose(f, option);
  if (line) return h.continueLine(f);
  return h.tick(f);
}

/** Plays `talk` with these answers until a line starting with `text` (or, the answers used up, that menu) shows. */
async function playTo(talk, picks, text) {
  const f = await begin(talk);
  const queue = [...picks];
  for (let i = 0; i < 120; i++) {
    const line = h.shown(f);
    if (line && line.text.startsWith(text) && (line.who !== "menu" || !queue.length)) return f;
    await answer(f, line?.who === "menu" ? queue.shift() : undefined);
  }
  assert.fail(`"${text}" never showed: ${JSON.stringify(f.said.slice(-4))}`);
}

/** Sets the player off on a forced move, one tile south, that lands `delay` ticks on. */
function shove(f, delay = 4) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, delay, new ForceMovement(f.player.getLocation().clone(), new Location(0, -1, 0), 0, 30, 0, -1)));
}

/** Whether prompt `kind` of `player` still waits for its answer. */
const waiting = { amount: (p) => p.getEnteredAmountAction() != null, name: (p) => p.getEnteredSyntaxAction() != null };
/** Windows opened over something of the quest, each as its own feature opens it: [open, whether it is still up]. */
const WINDOWS = {
  "a bank": [(p) => p.getBank(0).open(), (p) => p.getInterfaceId() === 12],
  "a main modal": [(p) => p.getPacketSender().sendSubInterface((161 << 16) | 16, 153, 0), (p) => p.getPacketSender().isSubInterfaceOpen(153)],
  "a creation menu": [(p) => p.getPacketSender().sendCreationMenu(new h.core.CreationMenu("What would you like?", [1931], { execute() {} })),
    (p) => p.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(p) => { p.setEnteredAmountAction({ execute() {} }); p.getPacketSender().sendEnterAmountPrompt("How many?"); }, waiting.amount],
  "a name prompt": [(p) => { p.setEnteredSyntaxAction({ execute() {} }); p.getPacketSender().sendEnterInputPrompt("Who?"); }, waiting.name],
};
// Answer before the next task tick can see the prompt. The replacement's own action must still run.
async function answerPrompt(f, kind) {
  const p = f.player, answers = [], action = { execute: (value) => answers.push(value) };
  if (kind === "amount") {
    p.setEnteredAmountAction(action);
    p.getPacketSender().sendEnterAmountPrompt("How many?");
    await f.connection.dispatch([{ type: "dialogue_amount", amount: 5 }]);
  } else {
    p.setEnteredSyntaxAction(action);
    p.getPacketSender().sendEnterInputPrompt("Who?");
    await f.connection.dispatch([{ type: "dialogue_input", value: "test" }]);
  }
  f.connection.processTurnPackets();
  assert.deepEqual(answers, [kind === "amount" ? 5 : "test"]);
  assert.equal(waiting[kind](p), false);
}

const OTHERS = {}; // whose the lone boxes are
const lone = (group, send) => [(p) => p.getPacketSender().withChatboxOwner(OTHERS, () => send(p)),
  (p) => p.getPacketSender().getChatboxGroupId() === group && p.getPacketSender().getChatboxOwner() === OTHERS];
const ELSE = "Something else altogether.";
/** Another feature's lone chatboxes, with an owner of their own. */
const LONE_BOXES = {
  "a player's box": lone(217, (p) => new h.core.PlayerDialogue(0, ELSE).send(p)),
  "an NPC's box": lone(231, (p) => new h.core.NpcDialogue(0, N.BRIAN, ELSE).send(p)),
  "a message box": lone(229, (p) => h.core.StatementDialogue.send(p, ELSE)),
  "an item box": lone(193, (p) => h.core.ItemStatementDialogue.send(p, I.LAMP, ELSE)),
};
const OVER = { ...WINDOWS, ...LONE_BOXES };

const items = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0)
  .map((item) => `${item.getId()} x${item.getAmount()}`).sort();
/** All that a talk of the quest can change: the stage, varp 417, the pack, the floor. */
const progress = (f) => ({
  stage: h.stage(f), multi: Number(f.player.getAttribute("one-small-favour:multi")) || 0, items: items(f),
  floor: h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length,
});

module.exports = { h, PAGE, onPage, NOT_OURS, HERE, AWAY, N, I, TALKS, partners, setup, begin, answer, playTo, shove, answerPrompt, WINDOWS, LONE_BOXES, OVER, items, progress };
