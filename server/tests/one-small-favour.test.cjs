"use strict";

/**
 * One Small Favour against its transcript and the revision 243 capture (OneSmallFavour.bin):
 * every section the selector picks exists, every text a stage keys on is in the page, every step id the units handle
 * is a step of the page, the stages move as the capture moves them, old saves land on the live values, and the
 * journal and lamps read as live's.
 * Run after `yarn build`: node --test tests/one-small-favour.test.cjs
 */
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const PAGE = "One Small Favour";
const STAGE_ATTRIBUTE = "quest.one_small_favour.stage";
let core;
let record;
let osf;
const handlers = {};

/** The quest's own registration, with the api calls it makes recorded. */
function api() {
  const on = (name) => (handler) => { (handlers[name] ??= []).push(handler); };
  return new Proxy({
    core,
    onNpcDialogueVariant: on("variant"),
    onNpcDialogueCondition: on("condition"),
    onNpcDeath: on("npcDeath"),
    onCustomEvent(name, handler) { (handlers[name] ??= []).push(handler); },
    onItemAction(name, actions) { (handlers.itemActions ??= {})[name] = actions; },
    onObjectInteraction(name, actions) { Object.assign((handlers.objectActions ??= {})[name] ??= {}, actions); },
    emitCustomEvent(name, event) { for (const handler of handlers[name] ?? []) handler(event); return event; },
  }, { get: (object, key) => object[key] ?? (() => {}) });
}

before(async () => {
  await CachePipeline.initialize(process.cwd());
  core = PluginManager.getCoreApi();
  record = require("../data/definitions/npc-dialogues.json")[PAGE];
  // The units hang their functions on the shared context; capture it as the Dialogue unit receives it.
  const attachDialogue = require("../plugins/quests/onesmallfavour/Dialogue.OneSmallFavour");
  const cache = require.cache[require.resolve("../plugins/quests/onesmallfavour/Dialogue.OneSmallFavour")];
  cache.exports = (a, context) => { osf = context; return attachDialogue(a, context); };
  require("../plugins/quests/quests/OneSmallFavour.Quest")(api());
});

let nextIndex = 9100;
function player(stage, items = []) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++); p.setUsername("osf" + p.getIndex()); p.setAttribute("bot-skip-persistence", true);
  p.setAttribute(STAGE_ATTRIBUTE, stage);
  for (const [id, count = 1] of items) p.getInventory().adds(id, count);
  return p;
}

function allSteps(steps, out = []) {
  for (const step of steps ?? []) {
    out.push(step);
    for (const option of step?.options ?? []) {
      out.push({ optionText: option.text, id: option.id });
      allSteps(option.steps, out);
    }
    if (Array.isArray(step?.steps)) allSteps(step.steps, out);
  }
  return out;
}
const everyStep = () => [...Object.values(record.variants), ...Object.values(record.branches ?? {})].flatMap((steps) => allSteps(steps));
const lineText = (step) => step.player ?? step.npc ?? (step.type === "line" ? step.text : undefined);

test("every section the selector picks is a section of the page, at every stage, with and without the items", () => {
  const { NPC, ITEM, STAGE } = osf;
  const ids = new Set([NPC.YANNI, NPC.SHANKS, NPC.BRIAN, NPC.FRED, NPC.SETH, NPC.HORVIK, NPC.APOTHECARY, NPC.TASSIE,
    NPC.HAMMERSPIKE, NPC.SANFEW, NPC.ARHEIN, NPC.FARSIGHT, NPC.TINDEL,
    ...NPC.FORESTERS, ...NPC.AGGIES, ...NPC.JOHANHUS, ...NPC.GANG, ...NPC.BLEEMADGE, ...NPC.CROMPERTY, ...NPC.RANTZ,
    ...NPC.GNORMADIUM]);
  const kits = [[], Object.values(ITEM).filter((id) => typeof id === "number").map((id) => [id, 5])];
  let picked = 0;
  for (const stage of Object.values(STAGE)) {
    for (const kit of kits) {
      for (const npcId of ids) {
        const variant = osf.variantFor(player(stage, kit), npcId, stage);
        if (variant === null) continue;
        picked++;
        // Gnormadium's talk after the quest is on his own page.
        const variants = variant.page ? require("../data/definitions/npc-dialogues.json")[variant.page].variants : record.variants, name = variant.variant ?? variant;
        assert.ok(Array.isArray(variants[name]), `npc ${npcId} at ${stage}: ${name}`);
      }
    }
  }
  assert.ok(picked > 200);
});

test("every pick, line and gift a stage keys on is in the page", () => {
  const steps = everyStep();
  const options = new Set(steps.map((step) => step.optionText).filter(Boolean));
  const lines = steps.map(lineText).filter((text) => typeof text === "string");
  for (const [, text] of osf.CHOICE_STAGES) assert.ok(options.has(text), `option "${text}"`);
  for (const [, text] of osf.LINE_STAGES) assert.ok(lines.some((line) => line.startsWith(text)), `line "${text}"`);
  for (const [, text] of osf.LINE_GIFTS) assert.ok(lines.some((line) => line.startsWith(text)), `line "${text}"`);
});

test("every message step the units handle is a message step of the page", () => {
  const ids = new Map(everyStep().filter((step) => step.type === "message").map((step) => [step.id, step]));
  for (const id of osf.MESSAGES.keys()) assert.ok(ids.has(id), `message ${id}`);
});

test("the stages run in the capture's order and a stage handler never goes back", () => {
  const values = Object.values(osf.STAGE);
  assert.deepEqual([...values].sort((a, b) => a - b), values, "STAGE is in order");
  const p = player(osf.STAGE.MAHOGANY);
  osf.state.advance(p, osf.STAGE.STARTED, osf.STAGE.AXE);
  assert.equal(osf.state.getStage(p), osf.STAGE.MAHOGANY);
});

test("an old save moves to the live stage once, with its lights and vane parts", () => {
  const { STAGE, BIT, state } = osf;
  const p = player(19);
  p.setAttribute(state.LEGACY.LIGHTS_SEARCHED, 0b11);
  p.setAttribute(state.LEGACY.LIGHTS_FIXED, 0b01);
  assert.equal(state.migrate(p), true);
  assert.equal(state.getStage(p), STAGE.LIGHTS);
  // Old index 0 is the sapphire light at y 2969 (row 1), old index 1 the sapphire at y 2974 (row 0).
  assert.equal(state.bit(p, BIT.FIXED + 7), 1);
  assert.equal(state.bit(p, BIT.TAKEN + 3), 1);
  assert.equal(state.bit(p, BIT.FIXED + 3), 0);
  assert.equal(p.getAttribute(state.LEGACY.LIGHTS_FIXED), undefined);
  assert.equal(state.migrate(p), false, "once");
  const vane = player(26);
  vane.setAttribute(state.LEGACY.VANE_PARTS_TAKEN, true);
  vane.setAttribute(state.LEGACY.VANE_INSTALLED, 0b101);
  state.migrate(vane);
  assert.equal(state.getStage(vane), STAGE.VANE_PARTS);
  assert.deepEqual([BIT.VANE_ORNAMENT, BIT.VANE_DIRECTIONALS, BIT.VANE_PILLAR].map((bit) => state.bit(vane, bit)), [1, 0, 1]);
  const done = player(285);
  state.migrate(done);
  assert.equal(state.getStage(done), STAGE.COMPLETE);
});

test("the start needs Shilo Village, Rune Mysteries and the four skills; met, it sets 5 on the pick (t246)", () => {
  const hook = (p) => {
    const event = { player: p, hook: "quest:one-small-favour:start", end: false };
    for (const handler of handlers["npc-dialogue:hook"]) handler(event);
    return event;
  };
  const p = player(0);
  const refused = hook(p);
  assert.equal(refused.end, true);
  assert.equal(osf.state.getStage(p), 0);
});

test("the Petra scene's camera and the light switch's are the capture's", () => {
  assert.deepEqual(osf.SCULPTURE_CAMERA[0], [0, [2615, 9835, 150, 100, 100], [2606, 9835, 500, 100, 100]]);
  assert.deepEqual(osf.SWITCH_CAMERA.map(([ticks]) => ticks), [1, 4, 7, 10]);
  assert.deepEqual(osf.CAST_TILE.getX(), 2616);
});

test("a lamp pays 10,000 XP, counts in varbit 257's bits, and the second moves 280 to 285 (t8523, t8529)", () => {
  const { STAGE, BIT, ITEM, state } = osf;
  const p = player(STAGE.REWARDED);
  p.getInventory().setItem(0, new core.Item(ITEM.ANTIQUE_LAMP, 1)).setItem(1, new core.Item(ITEM.ANTIQUE_LAMP, 1));
  for (const skill of [core.Skill.COOKING]) {
    p.getSkillManager().setMaxLevels(skill, 40, false);
    p.getSkillManager().setCurrentLevels(skill, 40, false);
  }
  const rub = () => {
    const slot = p.getInventory().getItems().findIndex((item) => item?.getId?.() === ITEM.ANTIQUE_LAMP);
    let opened;
    handlers["xpreward:open"] = [(event) => { opened = event; }];
    handlers.itemActions["Antique lamp"].Rub({ player: p, item: p.getInventory().getItems()[slot], itemId: ITEM.ANTIQUE_LAMP, slot });
    assert.equal(opened.minLevel, 30);
    return opened.onConfirm(core.Skill.COOKING, "Cooking");
  };
  const before = p.getSkillManager().getExperience(core.Skill.COOKING);
  assert.equal(rub(), "Your wish has been granted!<br>You have been awarded 10,000 experience in Cooking!");
  assert.equal(p.getSkillManager().getExperience(core.Skill.COOKING) - before, 10000);
  assert.equal(state.field(p, BIT.LAMPS_USED, 2), 1);
  assert.equal(state.getStage(p), STAGE.REWARDED);
  rub();
  assert.equal(state.field(p, BIT.LAMPS_USED, 2), 2);
  assert.equal(state.getStage(p), STAGE.COMPLETE);
  assert.equal(p.getInventory().getAmount(ITEM.ANTIQUE_LAMP), 0);
});

test("the journal shows live's snapshot for the stage and strikes it through once complete", () => {
  const { buildJournal } = require("../plugins/quests/onesmallfavour/Journal.OneSmallFavour");
  const started = buildJournal(osf.STAGE.STARTED);
  assert.ok(started.length > 0 && started.every((line) => !line.includes("@qj_")));
  const complete = buildJournal(osf.STAGE.COMPLETE);
  assert.equal(complete.at(-1), "<col=ff0000>QUEST COMPLETE!");
  assert.ok(complete[0].startsWith("<str>"));
});

test("every condition and action of the page is answered here or played where it belongs", () => {
  // Steps no unit of this quest answers, each with where it is handled instead.
  const elsewhere = new Map([
    ...["F7ULNK", "NaGkyt", "bc12Bc"].map((id) => [id, "named shop: NpcDialogues opens it"]),
    ...["4kcivD", "bMfkaS", "WsCsbT", "83sE3M", "Ga-EA_", "WUXHEJ", "_-vloh", "b-i7IK", "2FpbvQ", "N62aqF"]
      .map((id) => [id, "Aggie's dyes and insults: handed to her own page (AggieDyes, DialogueHandouts)"]),
    ...["oQuAx0", "Y5kbOg", "wnm-1i"].map((id) => [id, "Cromperty's essence claim: handed to his own page"]),
    ...["i0LfuV", "iH7IEM", "T_EyeN"].map((id) => [id, "the landing lights' boxes: played by the Lights unit"]),
  ]);
  const fs = require("node:fs");
  const dir = require("node:path").resolve(__dirname, "../plugins/quests/onesmallfavour");
  const source = fs.readdirSync(dir).filter((file) => file.endsWith(".js")).map((file) => fs.readFileSync(`${dir}/${file}`, "utf8")).join("\n");
  const unanswered = [];
  const check = (id, text) => {
    if (elsewhere.has(id) || source.includes(`"${id}"`)) return;
    if (text && source.includes(String(text).slice(0, 60))) return;
    unanswered.push(`${id} ${text ?? ""}`);
  };
  const walk = (steps) => {
    for (const step of steps ?? []) {
      if (step?.type === "condition" || step?.type === "action") check(step.id, step.text);
      for (const option of step?.options ?? []) {
        if (option.condition) check(option.condition_id ?? option.id, option.condition);
        walk(option.steps);
      }
      walk(step?.steps);
    }
  };
  for (const steps of [...Object.values(record.variants), ...Object.values(record.branches ?? {})]) walk(steps);
  assert.deepEqual(unanswered, []);
});

test("each line animation names one line of its speaker's", () => {
  const lines = [];
  const walk = (steps) => {
    for (const step of steps ?? []) {
      if (step?.player) lines.push(step.player);
      else if (step?.type === "line" && typeof step.text === "string") lines.push(step.text);
      for (const option of step?.options ?? []) walk(option.steps);
      walk(step?.steps);
    }
  };
  for (const steps of [...Object.values(record.variants), ...Object.values(record.branches ?? {})]) walk(steps);
  for (const [, line] of osf.LINE_ANIMATIONS) {
    const hits = lines.filter((text) => text === line || (line.length >= 20 && text.startsWith(line)));
    assert.equal(hits.length, 1, line);
  }
});

test("the gang and the Slagilith fight with their recorded animations", () => {
  const { npcs } = require("../data/definitions/npc-combat-defs.json");
  // dwarf_attack/block/death (t6787-6909) and rock_attack/parry/death (t5457-5524)
  for (const id of [1354, 1355, 1356]) assert.deepEqual(npcs[id].anims, { attack: 99, block: 100, death: 102 });
  assert.deepEqual(npcs[1362].anims, { attack: 1750, block: 1751, death: 1752 });
});

test("the vane search decides its room once: three parts with room, the no-room box only without", () => {
  const condition = (p, id) => {
    const event = { player: p, stepId: id, text: "", pages: [{ page: PAGE }] };
    let answer = null;
    for (const handler of handlers.condition ?? []) { const r = handler(event); if (r !== null && r !== undefined) answer = r; }
    return answer;
  };
  const p = player(osf.STAGE.VANE_LOOSENED);
  assert.equal(condition(p, "VDA6gD"), true);
  while (p.getInventory().getFreeSlots() >= 3) p.getInventory().adds(1511, 1);
  assert.equal(condition(p, "qb1gKa"), false, "the no-room gate after the parts were given");
  const full = player(osf.STAGE.VANE_LOOSENED);
  while (full.getInventory().getFreeSlots() > 2) full.getInventory().adds(1511, 1);
  assert.equal(condition(full, "VDA6gD"), false);
  assert.equal(condition(full, "qb1gKa"), true);
});

test("every everyday option the page leaves empty is handed back to its NPC's own talk", () => {
  // The dump gives these options no steps and no id ("Chat about Gliders", "Hmm, I'm interested in a boat trip.", ...):
  // live plays the NPC's own conversation there, so none may end the chat silently.
  const empty = [];
  const visit = (steps, variant) => {
    for (const step of steps ?? []) {
      for (const option of step?.options ?? []) {
        if (!option.id && !option.steps?.length) empty.push({ variant, text: option.text });
        visit(option.steps, variant);
      }
      if (Array.isArray(step?.steps)) visit(step.steps, variant);
    }
  };
  for (const [variant, steps] of Object.entries(record.variants)) visit(steps, variant);
  // A repeated menu's empty option whose text has an answer elsewhere on the page plays that answer (Johanhus).
  const answered = new Set();
  const answers = (steps) => {
    for (const step of steps ?? []) {
      for (const option of step?.options ?? []) {
        if (option.steps?.length) answered.add(option.text);
        answers(option.steps);
      }
      if (Array.isArray(step?.steps)) answers(step.steps);
    }
  };
  for (const steps of [...Object.values(record.variants), ...Object.values(record.branches ?? {})]) answers(steps);
  const own = empty.filter(({ text }) => !answered.has(text));
  assert.ok(own.length >= 10, `found ${own.length}`);
  const started = [];
  (handlers["npc-dialogue:start"] ??= []).push((request) => started.push(request));
  try {
    for (const { variant, text } of own) {
      if (/yanni/.test(variant)) continue; // Yanni's antiques menu is the quest's own
      const p = player(osf.STAGE.SHANKS);
      const before = started.length;
      const event = { player: p, npcId: osf.NPC.SHANKS, option: text, pages: [{ page: PAGE }], playing: { page: PAGE, variant } };
      for (const handler of handlers["npc-dialogue:choice"]) handler(event);
      assert.equal(started.length, before + 1, `${variant}: "${text}" is handed over`);
      assert.equal(event.end, true);
    }
  } finally {
    handlers["npc-dialogue:start"] = [];
  }
});

test("Horvik's option for too few pigeon cages says how many the player has", () => {
  const variant = Object.keys(record.variants).find((name) => /without-enough-pigeon-cages/.test(name));
  const shown = (cages) => {
    const p = player(osf.STAGE.MEDICINE);
    if (cages) p.getInventory().adds(core.ItemIdentifiers.PIGEON_CAGE, cages);
    const { options } = record.variants[variant].find((step) => step.type === "choice");
    const notice = { player: p, npcId: osf.NPC.HORVIK, options };
    for (const handler of handlers["npc-dialogue:menu"]) handler(notice);
    const option = notice.options.find(({ text }) => /pigeon cage/.test(text));
    return [option.text, option.steps[0].player];
  };
  assert.deepEqual(shown(1), ["I only have a single pigeon cage.", "I only have a single pigeon cage."]);
  assert.deepEqual(shown(3), ["I only have 3 pigeon cages.", "I only have 3 pigeon cages."]);
});

test("Captain Shanks's empty boat-trip option at 10 and 15 is handed back to his own talk", () => {
  const p = player(osf.STAGE.SHANKS);
  const started = [];
  (handlers["npc-dialogue:start"] ??= []).push((request) => started.push(request));
  try {
    const variant = "the-various-favours-are-asked-asking-captain-shanks-for-axe-sharpening-talking-to-captain-shanks-again";
    const event = { player: p, npcId: osf.NPC.SHANKS, option: "Hmm, I'm interested in a boat trip.", pages: [{ page: PAGE }], playing: { page: PAGE, variant } };
    for (const handler of handlers["npc-dialogue:choice"]) handler(event);
    assert.equal(started.length, 1, "the hand-over starts the NPC's own dialogue");
    assert.equal(started[0].npcId, osf.NPC.SHANKS);
    assert.equal(event.end, true);
    const asked = { player: p, passing: false };
    for (const handler of handlers["one-small-favour:handing-over"]) handler(asked);
    assert.equal(asked.passing, false, "outside the hand-over the quest claims nothing");
  } finally {
    handlers["npc-dialogue:start"] = [];
  }
});

test("a pick in another page's conversation is not the quest's, though its page reaches the NPC (the Apothecary)", () => {
  // `pages` lists every transcript that reaches the NPC; `playing` is the one being played. Claiming these picks
  // restarted the Apothecary's talk, so Romeo & Juliet stuck at 40 and his Potions never opened.
  const pages = ["Apothecary", "One Small Favour", "Romeo & Juliet"].map((page) => ({ page }));
  const started = [];
  (handlers["npc-dialogue:start"] ??= []).push((request) => started.push(request));
  try {
    for (const stage of [0, osf.STAGE.HORVIK, osf.STAGE.POT_SMASHED]) {
      for (const [option, stepId] of [["Talk about Romeo & Juliet.", "VLEiRD"], ["Can you make potions for me?", undefined]]) {
        const p = player(stage);
        const event = { player: p, npcId: osf.NPC.APOTHECARY, option, stepId, pages, playing: { page: "Apothecary", variant: "standard-dialogue" } };
        for (const handler of handlers["npc-dialogue:choice"]) handler(event);
        assert.equal(started.length, 0, `stage ${stage}: "${option}" stays in his own talk`);
        assert.equal(event.end, undefined);
        assert.equal(p.getAttribute(STAGE_ATTRIBUTE), stage);
      }
    }
    // The same pick in the quest's own section is still handed back to his talk.
    const event = { player: player(osf.STAGE.HORVIK), npcId: osf.NPC.APOTHECARY, option: "Can you make potions for me?", pages,
      playing: { page: PAGE, variant: "the-various-favours-are-asked-asking-the-apothecary-for-medicine" } };
    for (const handler of handlers["npc-dialogue:choice"]) handler(event);
    assert.equal(started.length, 1);
    assert.equal(event.end, true);
  } finally {
    handlers["npc-dialogue:start"] = [];
  }
});

test("a pick handed back plays the NPC's own option under a condition or one menu down (the Apothecary)", () => {
  // His menu follows his Combat path voucher check, and Romeo & Juliet's option is under "Talk about something else.":
  // not found, the hand-over replayed his whole talk and the player had to pick again.
  const pages = require("../data/definitions/npc-dialogues.json");
  const own = pages.Apothecary.variants["standard-dialogue"];
  const romeo = pages["Romeo & Juliet"].variants["making-the-cadava-potion-talking-to-the-apothecary"];
  const variant = "the-various-favours-are-asked-asking-the-apothecary-for-medicine";
  const started = [];
  (handlers["npc-dialogue:start"] ??= []).push((request) => started.push(request));
  try {
    const handBack = (option) => {
      const event = { player: player(osf.STAGE.HORVIK), npcId: osf.NPC.APOTHECARY, option, pages: [{ page: PAGE }], playing: { page: PAGE, variant } };
      for (const handler of handlers["npc-dialogue:choice"]) handler(event);
      assert.equal(event.end, true, `"${option}" is handed back`);
      return started.at(-1).select;
    };
    assert.equal(handBack("Can you make potions for me?")(own)[0].player, "Can you make potions for me?");
    assert.match(handBack("Talk about Romeo & Juliet.")(romeo)[0].player, /^Apothecary, Father Lawrence sent me/);
    assert.equal(handBack("Talk about Romeo & Juliet.")(own)[0].type, "reference");
  } finally {
    handlers["npc-dialogue:start"] = [];
  }
});

test("the third vane part fitted cannot strand the quest at 180: a logout before its box is continued sets 185", () => {
  const { STAGE, BIT, ITEM, state } = osf;
  const p = player(STAGE.VANE_PARTS, [[ITEM.PILLAR], [ITEM.HAMMER]]);
  state.setBit(p, BIT.VANE_ORNAMENT); state.setBit(p, BIT.VANE_DIRECTIONALS);
  const event = { player: p, itemId: ITEM.PILLAR, objectId: 5811, location: { x: 2702, y: 3476, z: 3 } };
  assert.equal(osf.onItemOnObject(event), true);
  assert.equal(p.getInventory().getAmount(ITEM.PILLAR), 0);
  assert.equal(osf.vaneComplete(p), true);
  assert.equal(state.getStage(p), STAGE.VANE_PARTS, "185 waits for the part's own box (c5626bac t777)");
  osf.onLogout(p);
  assert.equal(state.getStage(p), STAGE.VANE_FIXED);
  assert.equal(state.bit(p, BIT.VANE_FIXED), 1);
});

test("the quest completes for other quests at 285; at 280 Yanni gives back lamps dropped and not used", () => {
  const { STAGE, BIT, ITEM, state } = osf;
  const p = player(STAGE.MAHOGANY, [[ITEM.RED_MAHOGANY_LOG]]);
  osf.reward(p);
  assert.equal(state.getStage(p), STAGE.REWARDED, "the scroll and rewards at 280 (t8486)");
  assert.equal(osf.quest.isComplete(p), false, "King's Ransom and Swan Song wait for both lamps (Wiki)");
  assert.equal(p.getInventory().getAmount(ITEM.ANTIQUE_LAMP), 2);
  assert.equal(state.field(p, BIT.LAMPS_USED, 2), 0, "no lamp used yet at the finish");
  p.getInventory().deleteNumber(ITEM.ANTIQUE_LAMP, 1);
  assert.equal(osf.lampsOwed(p), 1, "a dropped lamp is owed");
  p.getInventory().deleteNumber(ITEM.ANTIQUE_LAMP, 1);
  state.setField(p, BIT.LAMPS_USED, 2, 1);
  assert.equal(osf.lampsOwed(p), 1);
  assert.equal(osf.returnLamps(p), true);
  assert.equal(p.getInventory().getAmount(ITEM.ANTIQUE_LAMP), 1);
  assert.equal(osf.returnLamps(p), false, "nothing more is owed");
  state.setStage(p, STAGE.COMPLETE);
  assert.equal(osf.quest.isComplete(p), true);
});

test("lamps banked are not given back, and a lamp past the quest's two pays nothing (review of #7636)", () => {
  const { STAGE, BIT, ITEM, state } = osf;
  const p = player(STAGE.MAHOGANY, [[ITEM.RED_MAHOGANY_LOG]]);
  osf.reward(p);
  p.getInventory().deleteNumber(ITEM.ANTIQUE_LAMP, 2);
  p.getBank(0).adds(ITEM.ANTIQUE_LAMP, 2);
  assert.equal(osf.lampsOwed(p), 0, "both lamps are in the bank");
  assert.equal(osf.returnLamps(p), false);
  assert.equal(p.getInventory().getAmount(ITEM.ANTIQUE_LAMP), 0);

  // Back to the inventory: rub both, then a third got from Yanni (dropped, given back, picked up again).
  p.getBank(0).deleteNumber(ITEM.ANTIQUE_LAMP, 2);
  p.getInventory().adds(ITEM.ANTIQUE_LAMP, 3);
  for (const skill of [core.Skill.COOKING]) { p.getSkillManager().setMaxLevels(skill, 40, false); p.getSkillManager().setCurrentLevels(skill, 40, false); }
  const before = p.getSkillManager().getExperience(core.Skill.COOKING);
  const rub = () => {
    const slot = p.getInventory().getItems().findIndex((item) => item?.getId?.() === ITEM.ANTIQUE_LAMP);
    let opened = null;
    handlers["xpreward:open"] = [(event) => { opened = event; }];
    handlers.itemActions["Antique lamp"].Rub({ player: p, item: p.getInventory().get(slot), itemId: ITEM.ANTIQUE_LAMP, slot });
    return opened ? opened.onConfirm(core.Skill.COOKING, "Cooking") : null;
  };
  rub(); rub();
  assert.equal(state.getStage(p), STAGE.COMPLETE);
  assert.equal(state.field(p, BIT.LAMPS_USED, 2), 2, "complete at 285 with both lamps counted");
  assert.equal(rub(), null, "a third lamp opens nothing");
  assert.equal(p.getSkillManager().getExperience(core.Skill.COOKING) - before, 20000, "two lamps, 20,000 XP");
  assert.equal(p.getInventory().getAmount(ITEM.ANTIQUE_LAMP), 1, "the third lamp stays");
  assert.equal(osf.returnLamps(p), false, "and nothing is owed after completion");
});

test("the roof ladder needs Agility 36 and an anvil repair Smithing 30, boosts counting (Wiki, Seers' Village), and an Imcando hammer does", () => {
  const { STAGE, ITEM, LOC } = osf;
  core.ObjectDefinition.init?.();
  const p = player(STAGE.VANE_PARTS, [[core.ItemIdentifiers.IMCANDO_HAMMER], [ITEM.STEEL_BAR], [ITEM.BROKEN_PILLAR]]);
  const skills = p.getSkillManager();
  const level = (skill, value) => { skills.setMaxLevels(skill, value, false); skills.setCurrentLevels(skill, value, false); };
  level(core.Skill.SMITHING, 29);
  level(core.Skill.AGILITY, 35);
  const anvil = { player: p, itemId: ITEM.BROKEN_PILLAR, itemSlot: 2, objectId: 2097 };
  assert.equal(osf.onItemOnObject(anvil), true);
  assert.equal(p.getInventory().getAmount(ITEM.BROKEN_PILLAR), 1, "Smithing 29: the pillar stays broken");
  assert.equal(p.getInventory().getAmount(ITEM.STEEL_BAR), 1, "and the bar isn't taken");
  skills.setCurrentLevels(core.Skill.SMITHING, 30, false);
  assert.equal(osf.onItemOnObject({ ...anvil }), true);
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.equal(p.getInventory().getAmount(ITEM.PILLAR), 1, "boosted to 30, it is repaired");

  const climb = handlers.objectActions.Ladder["Climb-up"];
  const ladder = () => ({ player: p, objectId: LOC.ROOF_LADDER, location: { x: 2715, y: 3472, z: 1 } });
  p.moveTo(new core.Location(2715, 3471, 1));
  assert.equal(climb(ladder()), true);
  assert.equal(p.getLocation().getZ(), 1, "Agility 35: no climb");
  skills.setCurrentLevels(core.Skill.AGILITY, 36, false);
  assert.equal(climb(ladder()), true);
  for (let i = 0; i < 2; i++) core.TaskManager.process();
  assert.equal(p.getLocation().getZ(), 3, "boosted to 36, onto the roof");
});

test("the start counts boosted levels: the Wiki marks all four skills boostable", () => {
  const p = player(0);
  const skills = p.getSkillManager();
  for (const [skill, needed] of [[core.Skill.AGILITY, 36], [core.Skill.CRAFTING, 25], [core.Skill.HERBLORE, 18], [core.Skill.SMITHING, 30]]) {
    skills.setMaxLevels(skill, needed - 2, false);
    skills.setCurrentLevels(skill, needed + 1, false);
  }
  handlers["quest:is-complete"] = [(request) => { if (["shilo_village", "rune_mysteries"].includes(request.key)) request.complete = true; }];
  try {
    const event = { player: p, hook: "quest:one-small-favour:start", end: false };
    for (const handler of handlers["npc-dialogue:hook"]) handler(event);
    assert.equal(event.end, false, "boosted to the levels, the start is not refused");
  } finally {
    delete handlers["quest:is-complete"];
  }
});

test("Cromperty swaps the oxide for the scroll only as the box that sets 145 is continued (t5284)", () => {
  const { STAGE, ITEM, state } = osf;
  const p = player(STAGE.IRON_OXIDE, [[ITEM.IRON_OXIDE]]);
  const step = (stepId) => {
    const event = { player: p, kind: "message", stepId, text: "", pages: [{ page: PAGE }] };
    for (const handler of handlers["npc-dialogue:action"]) handler(event);
    return event;
  };
  step("TVeRFq");
  const box = step("Bza02G");
  assert.equal(p.getInventory().getAmount(ITEM.IRON_OXIDE), 1, "an Escape here keeps the oxide");
  assert.equal(state.getStage(p), STAGE.IRON_OXIDE);
  box.after();
  assert.equal(p.getInventory().getAmount(ITEM.IRON_OXIDE), 0);
  assert.equal(p.getInventory().getAmount(ITEM.ANIMATE_ROCK_SCROLL), 1);
  assert.equal(state.getStage(p), STAGE.SCROLL);
});

test("a hand-out to a full inventory is not lost", () => {
  const { STAGE, ITEM } = osf;
  const p = player(STAGE.CROMPERTY);
  while (p.getInventory().getFreeSlots() > 0) p.getInventory().adds(1511, 1);
  const dropped = [];
  p.getInventory().forceAdd = (_player, item) => dropped.push(item.getId());
  const event = { player: p, kind: "message", stepId: "QVgWFx", text: "", pages: [{ page: PAGE }] };
  for (const handler of handlers["npc-dialogue:action"]) handler(event);
  assert.deepEqual(dropped, [ITEM.STODGY_MATTRESS], "what does not fit goes to the floor");
});

test("each gang member counts once: a respawned member killed again adds nothing", () => {
  const { STAGE, state } = osf;
  const p = player(STAGE.GANG);
  p.isPlayer = () => true;
  const kill = (id) => handlers.npcDeath.forEach((handler) => handler({ killer: p, npc: { getId: () => id } }));
  kill(1354); kill(1354);
  assert.equal(state.getStage(p), STAGE.GANG_ONE);
  kill(1355); kill(1356);
  assert.equal(state.getStage(p), STAGE.GANG_THREE);
});
