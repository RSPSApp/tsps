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
const BACKSTAGE_CLUE = { RACK: [55387, [1469, 9330]], SHELF: [54734, [1461, 9331]], CRATE: [55385, [1464, 9337]] }; // f56c6e47712843e9a9e87cd26aec2db0 t2255-2282
const CLUE = { JUG: [55380, [1445, 9336]], BOX: [55383, [1439, 9321]], STOOL: [55384, [1446, 9315]], STORAGE: [55382, [1451, 9335]], POTTERY: [55381, [1456, 9328]] };
const BY = { JUG: [1446, 9336, 0], BOX: [1440, 9321, 0], STOOL: [1446, 9316, 0], STORAGE: [1451, 9334, 0], POTTERY: [1456, 9329, 0] };
const ON_STAGE = [1472, 2929, 0];
const FADE_SCRIPT = 948;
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
  if (flags.includes("on.stage")) f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.PROP_SWORD_3, 1));
  if (name) f.player.setUsername(name);
  f.opened = [];
  f.boxes = [];
  f.sounds = [];
  f.fades = [];
  const sender = f.player.getPacketSender();
  for (const [method, list] of [["sendInterface", f.opened], ["sendChatboxInterface", f.boxes]]) {
    const real = sender[method];
    sender[method] = function (id, ...rest) { list.push(id); return real.call(this, id, ...rest); };
  }
  const sound = sender.sendSound, mount = sender.mountSubInterface;
  sender.sendSound = function (id, ...rest) { f.sounds.push({ tick: f.tick, id }); return sound.call(this, id, ...rest); };
  sender.mountSubInterface = function (uid, group, type, options) {
    const fade = options?.postScripts?.find(({ scriptId }) => scriptId === FADE_SCRIPT);
    if (fade) f.fades.push({ tick: f.tick, out: fade.args[1] === 255 });
    return mount.call(this, uid, group, type, options);
  };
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
const toActor = (name, option = 1) => async (f) => {
  const npc = ownActor(f, name);
  assert.ok(npc, name);
  if (name !== "Naiatli" && name !== "Clodius") return h.talk(f, npc, option);
  // On the stage the option is whichever the play has on: Naiatli's is Talk-to (1) or Attack (3).
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: npc.getEnabledOps() === 0b00100 ? 3 : option });
  for (let i = 0, blows = f.sounds.length; i < 20 && !h.shown(f) && f.sounds.length === blows; i++) fightTick(f);
};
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

/** One exchange of the play, by a click on who has the next turn: chat, blows and the cast's runs, until all is still. */
async function perform(f, name, see = () => {}) {
  await toActor(name)(f);
  for (let i = 0, still = 0; i < 200 && still < 9; i++) {
    see(shownText(f));
    if (shownText(f)) { still = 0; await goOn(f, []); } else { still++; fightTick(f); }
  }
}
const shownText = (f) => h.shown(f)?.text;
/** Who has a turn, in order. */
const PLAY = ["Naiatli", "Naiatli", "Clodius", "Naiatli", "Naiatli"];
/** On the stage, with Naiatli struck `step` times. */
const stageStep = (step) => ({ stage: 45, at: ON_STAGE, flags: ["on.stage"], attributes: { [flag("fight.step")]: step, "death-on-the-isle:final-fight": [0, 1, 3, 4][step] } });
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
  for (const npc of [boss(f), ownActor(f, "Naiatli"), ownActor(f, "Clodius")]) npc?.process();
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

const near = (f, [x, y], reach = 12) => Math.abs(at(f)[0] - x) <= reach && Math.abs(at(f)[1] - y) <= reach;
const widget = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, itemId: -1, ...extra });
const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType[type], false);
/** As the world logs a player out: their area, every plugin, their tasks. */
function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  f.player.onLogout();
  f.player.setRegistered(false);
}
function login(f) {
  f.player.setRegistered(true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
}
/** These take the player away. */
const AWAY = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a spell": teleport("NORMAL"),
  "a teleport tab": teleport("TELE_TAB"),
  "a move by the server": (f) => { f.player.moveTo(new core.Location(...LUMBRIDGE)); },
};
/** These are the player's own clicks, which close a chat. */
const CLICKS = {
  "a one-tile walk": (f) => send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1] - 1, modifierFlags: 0, run: false }),
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, widget(216, 2, { slot: 0 })),
  "a side tab": (f) => send(f, widget(149, 0, { buttonNum: 2, slot: 27, itemId: core.ItemIdentifiers.TINDERBOX })),
};

const OTHER = "Something else has your attention.";
const COINS = 995;
/** The kinds of chat something else can open: how, on which interface, and what its Continue or first option sends. */
const chats = () => ({
  "another dialogue": [(f) => {
    f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER)));
  }, 229, { widgetId: (229 << 16) | 4, childIndex: -1 }],
  "a lone message box": [(f) => core.StatementDialogue.send(f.player, OTHER), 229, { widgetId: (229 << 16) | 4, childIndex: -1 }],
  "a lone item box": [(f) => core.ItemStatementDialogue.send(f.player, COINS, OTHER), 193, { widgetId: core.ItemStatementDialogue.UNIVERSE_UID, childIndex: -1 }],
  "a menu": [(f) => core.MultiChatboxPrompt.showPrompt("DeathOnTheIsleTest", f.player, OTHER, ["One", () => { f.picked = 1; }, "Two", () => {}]), 219,
    { widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }],
  "an NPC line": [(f) => new core.NpcDialogue(0, 13818, OTHER, "Patzi", 588).send(f.player), 231, { widgetId: (231 << 16) | 5, childIndex: -1 }],
});
const KINDS = ["another dialogue", "a lone message box", "a lone item box", "a menu", "an NPC line"];
/** Something else takes the chatbox, as a random event or another plugin's box does. */
function replaceTalk(f, kind) {
  const [open, group, answer] = chats()[kind];
  open(f);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, kind);
  return { kind, group, answer, boxes: f.boxes.length, current: f.player.getDialogueManager().getCurrent() };
}
/** That chat is still the one up, nothing has been opened over or behind it, and it has no dialogue but its own. */
function stillUp(f, other, what) {
  const manager = f.player.getDialogueManager();
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), other.group, `${what}: ${other.kind} is up`);
  assert.deepEqual(f.boxes.slice(other.boxes), [], `${what}: a box over ${other.kind}`);
  assert.equal(manager.isActive() ? manager.getCurrent() : undefined, other.kind === KINDS[0] ? other.current : undefined, `${what}: a talk behind ${other.kind}`);
}
/** Its Continue, or a pick from its menu, closes it, a tick later at the most. */
async function answer(f, other) {
  await send(f, { type: "dialogue_continue", ...other.answer });
  tick(f);
}
const MAIN = (161 << 16) | 16;
/** A window over the chat: how it opens, and whether it is still up. */
const WINDOWS = {
  "a bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
  "a modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN, 134, 0), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN)?.groupId === 134],
  "a creation menu": [(f) => {
    f.menu = new core.CreationMenu("How many?", [core.ItemIdentifiers.BRONZE_DAGGER], { execute() { f.created = true; } });
    f.player.getPacketSender().sendCreationMenu(f.menu);
  }, (f) => f.player.getCreationMenu() === f.menu && f.player.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(f) => {
    f.player.setEnteredAmountAction(f.input = { execute() { f.answered = true; } });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getEnteredAmountAction() === f.input],
};
/** A shove or an obstacle's forced movement. */
function force(f, delay = 2) {
  const move = new core.ForceMovement(f.player.getLocation().clone(), new core.Location(0, 2, 0), 0, 60, 0, 0xffff);
  core.TaskManager.submit(new core.ForceMovementTask(f.player, delay, move));
}
/** The client's answer to what it has on screen: Continue, or the pick it was to make. */
function reply(f, picks) {
  const line = h.shown(f);
  if (line.who !== "menu") return packetFor(f);
  return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").findIndex((option) => picks.includes(option)) + 1 };
}
/** Everything the quest keeps for a player. */
function state(f) {
  const kept = {};
  for (const [key, value] of f.player.attributes) if (/^(quest\.death_on_the_isle|death-on-the-isle)/.test(key) && value !== false && value != null) kept[key] = structuredClone(value);
  assert.ok("death-on-the-isle:stage-version" in kept, "the player's attributes are read");
  return kept;
}
const items = (f) => [f.player.getInventory(), f.player.getEquipment()].map((held) => held.getItems().map((item) => `${item?.getId?.() ?? -1}x${item?.getAmount?.() ?? 0}`).join());
/** Nothing of the quest is left on a player who is elsewhere. */
function free(f, what) {
  const sender = f.player.getPacketSender();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(varbit(f, 6719), 0, `${what}: the minimap`);
  assert.equal(sender.getSubInterfaceAt((161 << 16) | 1), undefined, `${what}: the dark`);
  assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: a talk`);
  assert.equal(sender.getChatboxGroupId(), -1, `${what}: a chatbox`);
}

const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
/** A tick of a scene, as `[ticks since the first, stage, tile, minimap state, chatbox, whether its Continue is there]`. */
const moment = (f, from) => [f.tick - from, h.stage(f), at(f), varbit(f, 6719), chatbox(f), !!h.shown(f)?.text];
/** What the client was told on each tick from now, over `count` ticks. */
function watch(f, count) {
  const from = f.tick, seen = [moment(f, from)];
  while (count-- > 0) { tick(f); seen.push(moment(f, from)); }
  return seen;
}
/** The fades since `from`: [ticks after it, out or in]. */
const fadesSince = (f, from) => f.fades.filter(({ tick }) => tick >= from).map(({ tick, out }) => [tick - from, out ? "out" : "in"]);

module.exports = { perform, PLAY, chatbox, watch, fadesSince, near, logout, login, AWAY, CLICKS, KINDS, replaceTalk, stillUp, answer, WINDOWS, force, reply, state, items, free, h, assert, setup, at, flag, has, varbit, tick, send, pack, actor, each, talkTo, click, packetFor, proceed, goOn, readThrough, toActor, ownActor, boss, fightTick, fightAdala, beatAdala, stageStep, onItem, wear, evidence, UNIFORM,
  TALKS, MET, ASKED, CLUES, LIFTED, FOUND, NPC, LOC, CLUE, BACKSTAGE_CLUE, BY, ON_STAGE, LUMBRIDGE, PATZI, VILLA, CELLAR, TOP, BACKSTAGE, THEATRE, STAGE };
