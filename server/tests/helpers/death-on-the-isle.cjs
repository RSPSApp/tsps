// Real server, packets, definitions and ticks shared by Death on the Isle's tests.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
const LUMBRIDGE = [3222, 3218, 0];
const PATZI = [1413, 2936, 0], VILLA = [1446, 2934, 0], CELLAR = [1446, 9336, 0], TOP = [1444, 2935, 2], BACKSTAGE = [1468, 9329, 0], THEATRE = [1474, 2926, 0];
const STAGE = "quest.death_on_the_isle.stage", KEY = "quest.death_on_the_isle.";
/** The placed (multi) NPCs, which the client clicks and whose ids its chat heads carry. */
const NPC = {
  PATZI: 14065, PATZI_INSIDE: 14066, PATZI_TOP: 14067, ADALA: 14069, ADALA_INSIDE: 14070, ADALA_TOP: 14071, CONSTANTINIUS: 14073, CONSTANTINIUS_TOP: 14074,
  COZYAC: 14076, COZYAC_TOP: 14077, XOCOTLA: 14079, XOCOTLA_TOP: 14080, PAVO: 14082, PAVO_INVESTIGATION: 14083, PAVO_TOP: 14084, HEAD_BUTLER: 14086,
  STRADIUS_ROOM: 14089, STRADIUS: 14090, STRADIUS_TOP: 14091, STRADIUS_THEATRE: 14092, HUTZA_ROOM: 14093, HUTZA: 14094, HUTZA_TOP: 14095, HUTZA_THEATRE: 14096,
  COSTUMER: 14097, GUARD: 13840,
};
const LOC = { WINDOW: 54701, WARDROBE: 54723, CELLAR: 55047, STAIRS: 54716, WINE: 54704 };
/** The cellar's clues: the placed loc and its tile (rsprox.net 1695 t6290-6340). */
const CLUE = { JUG: [55380, [1445, 9336]], BOX: [55383, [1439, 9321]], STOOL: [55384, [1446, 9315]], STORAGE: [55382, [1451, 9335]], POTTERY: [55381, [1456, 9328]] };
const BY = { JUG: [1446, 9336, 0], BOX: [1440, 9321, 0], STOOL: [1446, 9316, 0], STORAGE: [1451, 9334, 0], POTTERY: [1456, 9329, 0] };
const ON_STAGE = [1472, 2929, 0];
let core;

async function setup() {
  h.key = "death_on_the_isle";
  await h.setup([PATZI, VILLA, [1401, 2966], CELLAR, [1420, 9320], [1470, 2920], [1485, 2945], LUMBRIDGE], { definitions: true });
  core = h.core;
  return { core, N: core.NpcIdentifiers, I: core.ItemIdentifiers };
}

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const flag = (name) => KEY + name;
const has = (f, name) => f.player.getAttribute(flag(name)) === true;
const varbit = (f, id) => Number(f.player.getPacketSender().getVarbit(id)) || 0;
const tick = (f, count = 1) => h.ticks(f, count);
const send = (f, packet) => f.connection.dispatch([packet]);
const pack = (f, id) => f.player.getInventory().getAmount(id);

/** Logged in at `stage` with the quest's requirements; `flags` are the quest's own, set before the login. */
function actor(t, { stage = 0, at: tile = PATZI, items = [], flags = [], attributes = {}, done = ["children_of_the_sun"], name = null } = {}) {
  const f = h.actor(t, {
    stage, at: tile, items: typeof items === "function" ? items() : items, done,
    attributes: { ...Object.fromEntries(flags.map((entry) => [flag(entry), true])), "death-on-the-isle:stage-version": 1, "account:onboarded": true, ...attributes },
  });
  const skills = f.player.getSkillManager();
  for (const [skill, level] of [["THIEVING", 40], ["AGILITY", 40], ["HITPOINTS", 60]]) skills.setMaxLevels(core.Skill[skill], level).setCurrentLevel(core.Skill[skill], level, false);
  if (name) f.player.setUsername(name);
  if (stage > 0) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 3);
  return f;
}

/** One actor's scope, taken out of the world after: a sweep over lines and ticks stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    core.World.getNpcs().releaseHeldSlots?.();
  }
}

/** The actor of the player's own scene whose cache name is `name`. */
const ownActor = (f, name) => [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getDefinition()?.getName?.() === name);
/** Someone in the player's own scene (upstairs, the stage), by an op. */
const toActor = (name, option = 1) => async (f) => { const npc = ownActor(f, name); assert.ok(npc, name); await h.talk(f, npc, option); };
/** One of the quest's NPCs, as placed, beside the player; `option` 1 is Talk-to. */
const talkTo = (id, option = 1) => async (f) => {
  const [x, y, z] = at(f);
  await h.talk(f, h.spawn(f, NPC[id] ?? id, [x + 1, y, z]), option);
};
const click = (id, tile, option = 1) => async (f) => { await h.clickObject(f, id, tile, option); };
const packetFor = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : [11, 229].includes(group) ? 4 : 0), childIndex: -1 };
};
async function proceed(f) { await send(f, packetFor(f)); tick(f); }


const EVIDENCE = ["WINE_LABELS", "THREATENING_NOTE", "DRINKING_FLASK", "SHIPPING_CONTRACT"];
const evidence = () => EVIDENCE.map((name) => core.ItemIdentifiers[name]);
const UNIFORM = () => [core.ItemIdentifiers.BUTLERS_UNIFORM_3, core.ItemIdentifiers.BUTLERS_UNIFORM_5];
const MET = ["met.const", "met.cozyac", "met.pavo", "met.xocotla"], ASKED = ["questioned.const", "questioned.cozyac", "questioned.pavo", "questioned.xocotla"];
const CLUES = ["clue.jug", "clue.pottery", "clue.storage", "clue.box", "clue.stool", "body"];
const LIFTED = ["pickpocket.adala", "pickpocket.cozyac", "pickpocket.pavo", "pickpocket.xocotla", "inspected.labels", "inspected.letter", "inspected.flask", "inspected.contract"];
const FOUND = ["backstage.bookshelf", "backstage.poison", "backstage.clothing"];
const MASKED = "I think I've found everything there is to find so far. What now?";

/** An op of an item in the pack, as the client sends it. */
const onItem = (id, buttonNum) => async (f) => {
  const itemId = core.ItemIdentifiers[id] ?? id;
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum, slot, itemId });
  tick(f);
};
/** The butler's uniform as the player wears it. */
function wear(f) {
  const { Equipment, Item } = core, [top, bottom] = UNIFORM();
  f.player.getEquipment().setItem(Equipment.BODY_SLOT, new Item(top, 1));
  f.player.getEquipment().setItem(Equipment.LEG_SLOT, new Item(bottom, 1));
}
const dressed = (open) => async (f) => { wear(f); await open(f); };

/** Talk -> [the player, how it opens, the menus' picks]. */
const TALKS = {
  "Patzi, the start": [{}, talkTo("PATZI"), ["Yes."]],
  "Patzi, turned down": [{}, talkTo("PATZI"), ["No."]],
  "Patzi, no uniform yet": [{ stage: 4 }, talkTo("PATZI"), []],
  "Adala, no uniform yet": [{ stage: 4 }, talkTo("ADALA"), []],
  "the uniform": [{ stage: 6, items: UNIFORM }, talkTo("ADALA"), []],
  "Patzi, Adala gone": [{ stage: 8 }, talkTo("PATZI"), []],
  "the head butler, no uniform": [{ stage: 10, at: [1425, 2919, 0] }, talkTo("HEAD_BUTLER"), []],
  "the head butler": [{ stage: 10, at: [1425, 2919, 0] }, dressed(talkTo("HEAD_BUTLER")), ["I am."]],
  "the head butler, not ready": [{ stage: 10, at: [1425, 2919, 0] }, dressed(talkTo("HEAD_BUTLER")), ["Not quite."]],
  "Patzi inside": [{ stage: 14, at: VILLA }, talkTo("PATZI_INSIDE"), []],
  "Constantinius before Patzi": [{ stage: 14, at: VILLA }, talkTo("CONSTANTINIUS"), []],
  "Patzi inside, a visitor to Fremennik": [{ stage: 14, at: VILLA, done: ["children_of_the_sun", "the_fremennik_isles"] }, talkTo("PATZI_INSIDE"), []],
  "Patzi inside again": [{ stage: 15, at: VILLA }, talkTo("PATZI_INSIDE"), []],
  Constantinius: [{ stage: 15, at: VILLA }, talkTo("CONSTANTINIUS"), []],
  "Constantinius again": [{ stage: 15, at: VILLA, flags: MET }, talkTo("CONSTANTINIUS"), []],
  Cozyac: [{ stage: 15, at: VILLA }, talkTo("COZYAC"), []],
  "Cozyac again": [{ stage: 15, at: VILLA, flags: MET }, talkTo("COZYAC"), []],
  Pavo: [{ stage: 15, at: VILLA }, talkTo("PAVO"), []],
  "Pavo again": [{ stage: 15, at: VILLA, flags: MET }, talkTo("PAVO"), []],
  Xocotla: [{ stage: 15, at: VILLA }, talkTo("XOCOTLA"), []],
  "Xocotla again": [{ stage: 15, at: VILLA, flags: MET }, talkTo("XOCOTLA"), []],
  "Patzi and the wine": [{ stage: 15, at: VILLA, flags: MET }, talkTo("PATZI_INSIDE"), []],
  "Patzi, the wine to come": [{ stage: 16, at: VILLA, flags: MET }, talkTo("PATZI_INSIDE"), []],
  "the wine": [{ stage: 18, at: [1440, 9315, 0] }, click(LOC.WINE, [1439, 9314]), []],
  "the man on the floor": [{ stage: 19, at: CELLAR, flags: ["wine"] }, talkTo(13872), []],
  "the guards after the arrest": [{ stage: 22, at: VILLA, flags: ["wine"] }, talkTo("STRADIUS"), []],
  "Patzi and Livius": [{ stage: 22, at: VILLA }, talkTo("PATZI_INSIDE"), []],
  "Constantinius and Livius": [{ stage: 22, at: VILLA }, talkTo("CONSTANTINIUS"), []],
  "Cozyac and Livius": [{ stage: 22, at: VILLA }, talkTo("COZYAC"), []],
  "Pavo and Livius": [{ stage: 22, at: VILLA }, talkTo("PAVO_INVESTIGATION"), []],
  "Xocotla and Livius": [{ stage: 22, at: VILLA }, talkTo("XOCOTLA"), []],
  "the body": [{ stage: 22, at: CELLAR }, talkTo(13873), []],
  "the body again": [{ stage: 22, at: CELLAR, flags: ["body"] }, talkTo(13873), []],
  "the clues reported": [{ stage: 22, at: VILLA, flags: CLUES }, talkTo("HUTZA"), [MASKED]],
  "the clues, not finished": [{ stage: 22, at: VILLA, flags: CLUES }, talkTo("HUTZA"), ["I'm not finished yet."]],
  "Adala's pocket": [{ stage: 26, at: VILLA }, talkTo("ADALA_INSIDE", 3), []],
  "Cozyac's pocket": [{ stage: 26, at: VILLA }, talkTo("COZYAC", 3), []],
  "Pavo's pocket": [{ stage: 26, at: VILLA }, talkTo("PAVO_INVESTIGATION", 3), []],
  "Xocotla's pocket": [{ stage: 26, at: VILLA }, talkTo("XOCOTLA", 3), []],
  "the flask": [{ stage: 26, at: VILLA, items: evidence }, onItem("DRINKING_FLASK", 2), []],
  "the evidence": [{ stage: 26, at: VILLA, items: evidence, flags: LIFTED }, talkTo("HUTZA"), ["I'm ready."]],
  "the evidence, not ready": [{ stage: 26, at: VILLA, items: evidence, flags: LIFTED }, talkTo("HUTZA"), ["I want to review the evidence a bit more."]],
  "Constantinius upstairs": [{ stage: 28, at: TOP }, toActor("Constantinius"), ["Yes."]],
  "Cozyac upstairs": [{ stage: 28, at: TOP }, toActor("Cozyac"), ["Yes."]],
  "Pavo upstairs": [{ stage: 28, at: TOP }, toActor("Pavo"), ["Yes."]],
  "Xocotla upstairs": [{ stage: 28, at: TOP }, toActor("Xocotla"), ["Yes."]],
  "Constantinius accused": [{ stage: 28, at: TOP, flags: ASKED }, toActor("Constantinius"), ["Yes."]],
  "Cozyac accused": [{ stage: 28, at: TOP, flags: ASKED }, toActor("Cozyac"), ["Yes."]],
  "Pavo accused": [{ stage: 28, at: TOP, flags: ASKED }, toActor("Pavo"), ["Yes."]],
  "Xocotla accused": [{ stage: 28, at: TOP, flags: ASKED }, toActor("Xocotla"), ["Yes."]],
  "Patzi accused": [{ stage: 28, at: TOP, flags: ASKED }, toActor("Patzi"), ["Accuse Patzi."]],
  "Adala accused": [{ stage: 28, at: TOP, flags: ASKED }, toActor("Adala"), ["Accuse Adala."]],
  "Adala, not yet": [{ stage: 28, at: TOP }, toActor("Adala"), ["Do nothing."]],
  "the guards by the theatre": [{ stage: 36, at: THEATRE }, talkTo("HUTZA_THEATRE"), []],
  "the Costumer": [{ stage: 36, at: BACKSTAGE, flags: ["backstage.intro"] }, talkTo("COSTUMER"),
    ["What can you tell me about the actors?", "I'm going to keep looking around."]],
  "the Costumer and the clues": [{ stage: 38, at: BACKSTAGE, flags: ["backstage.intro", ...FOUND] }, talkTo("COSTUMER"),
    ["What's the crate of poison for?", "It seems one of the costumes has a stain on it.", "Did you know there was a hidden passage in here?",
      "I'm going to keep looking around."]],
  "the killer named": [{ stage: 40, at: THEATRE, flags: ["backstage.intro", ...FOUND] }, talkTo("STRADIUS_THEATRE"), ["More options...", "Naiatli."]],
};

/** On the stage, with Naiatli struck `step` times. */
const stageStep = (step) => ({ stage: 45, at: ON_STAGE, flags: ["on.stage"], attributes: { [flag("fight.step")]: step } });
const boss = (f) => ownActor(f, "Adala");
/** Accuses Adala and reads on to her fight. */
async function fightAdala(f) {
  await toActor("Adala")(f);
  for (const picks = ["Accuse Adala."]; h.shown(f)?.text;) await goOn(f, picks);
}
/** A tick in which the player and Adala fight, as Player.process and NPC.process have it. */
function fightTick(f) {
  const combat = f.player.getCombat();
  combat.getHitQueue().process(core.World.getProcessCycle());
  if (combat.hasPendingWork()) { combat.preMovementProcess(); combat.postMovementProcess(); }
  boss(f)?.process();
  tick(f);
}
/** The fight won with the player's own blows, from `hitpoints` she has left. */
async function beatAdala(f, hitpoints = 3) {
  await fightAdala(f);
  for (const skill of ["ATTACK", "STRENGTH"]) f.player.getSkillManager().setMaxLevels(core.Skill[skill], 99).setCurrentLevel(core.Skill[skill], 99, false);
  boss(f).setHitpoints(hitpoints);
  await send(f, { type: "npc_option", index: boss(f).getIndex(), clickType: 2 });
  for (let i = 0; i < 120 && !h.shown(f)?.text; i++) fightTick(f);
}
Object.assign(TALKS, {
  "the window, watched": [{ stage: 4, at: [1401, 2966, 0] }, async (f) => { h.spawn(f, NPC.GUARD, [1399, 2965, 0]); await click(LOC.WINDOW, [1401, 2967])(f); }, []],
  "the jug": [{ stage: 21, at: BY.JUG }, click(...CLUE.JUG), []],
  "the pottery": [{ stage: 21, at: BY.POTTERY }, click(...CLUE.POTTERY), []],
  "the wine storage": [{ stage: 21, at: BY.STORAGE }, click(...CLUE.STORAGE), []],
  "the small box": [{ stage: 21, at: BY.BOX }, click(...CLUE.BOX), []],
  "the broken stool": [{ stage: 21, at: BY.STOOL }, click(...CLUE.STOOL), []],
  "Adala beaten": [{ stage: 28, at: TOP, flags: ASKED }, beatAdala, []],
  "Naiatli, first": [{ stage: 42, at: ON_STAGE, flags: ["on.stage"] }, toActor("Naiatli"), []],
  "Naiatli, the trap": [{ ...stageStep(1) }, toActor("Naiatli"), []],
  "Naiatli, the second blow": [{ ...stageStep(2) }, toActor("Naiatli"), []],
  "Naiatli, the last stand": [{ ...stageStep(3) }, toActor("Naiatli"), []],
});

/** Continues the line on screen or picks from the menu; false once the talk is over. */
async function goOn(f, picks) {
  const line = h.shown(f);
  if (!line?.text) return false;
  if (line.who !== "menu") { await proceed(f); return true; }
  const pick = picks.findIndex((option) => line.text.split("|").includes(option));
  if (pick < 0) return false;
  await h.choose(f, picks.splice(pick, 1)[0]);
  return true;
}
/** Opens a talk of TALKS for `f`: waits out the walk and the fades, up to `idle` empty ticks. */
async function readThrough(f, open, picks, see = () => {}, idle = 9) {
  await open(f);
  for (let i = 0, empty = 0; i < 300 && empty < idle; i++) {
    if (!h.shown(f)?.text) { empty++; tick(f); continue; }
    empty = 0;
    see(h.shown(f));
    if (!await goOn(f, picks)) return;
  }
}

module.exports = { h, assert, setup, at, flag, has, varbit, tick, send, pack, actor, each, talkTo, click, packetFor, proceed, goOn, readThrough, toActor, ownActor, boss, fightTick, fightAdala, beatAdala, stageStep, onItem, wear, evidence, UNIFORM,
  TALKS, MET, ASKED, CLUES, LIFTED, FOUND, NPC, LOC, CLUE, BY, ON_STAGE, LUMBRIDGE, PATZI, VILLA, CELLAR, TOP, BACKSTAGE, THEATRE, STAGE };
