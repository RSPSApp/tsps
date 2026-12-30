// Shared by the Ethically Acquired Antiquities tests: who and what stands where, and a player at any point of the quest.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
h.key = "ethically_acquired_antiquities";

const HERMINIUS = 13297, HAIG = 5214, REGULUS = 12885, ARTIMA = 13342, BETTY = 5905, CREW = 9371, STAN = 1328, CITIZEN = 13200, TOURIST = 13206, ACADEMIC = 13298;
/** The world's own tile (npc-spawns.json; Trader Stan's in recording 8904ca58 t734), and where the player talks to them. */
const NPCS = {
  [HERMINIUS]: [[1712, 3163, 0], [1712, 3162, 0]], [HAIG]: [[3257, 3447, 0], [3257, 3446, 0]], [REGULUS]: [[1700, 3143, 0], [1700, 3144, 0]],
  [ARTIMA]: [[1766, 3101, 0], [1766, 3102, 0]], [BETTY]: [[3012, 3259, 0], [3012, 3258, 0]], [CREW]: [[1742, 3133, 0], [1742, 3134, 0]],
  [STAN]: [[3040, 3192, 0], [3039, 3192, 0]], [CITIZEN]: [[1713, 3166, 0], [1713, 3165, 0]], [TOURIST]: [[1708, 3161, 0], [1709, 3161, 0]],
  [ACADEMIC]: [[1706, 3164, 0], [1707, 3164, 0]],
};
/** The display's multiloc, the tools', and the storeroom's crates and door, as the recordings click them. */
const DISPLAY = [55377, [1721, 3165]], TOOLS = [55378, [1722, 3167]], CRATE = [54697, [3266, 3458]], CRATES = [54698, [3267, 3458]], DOOR = [54695, [3266, 3456]];
const [TATTERED, SAILS, NOTES, KEY, DIADEM, COINS] = [29903, 29904, 29905, 29906, 29907, 995];
const VB = { STAGE: 11193, DISPLAY: 11194, TOOLS: 11195, CITIZEN: 11196, TOURIST: 11197, ACADEMIC: 11198, SHAME: 11199, CREW_FAVOUR: 11200, CRAFT_FAVOUR: 11201,
  BETTY_TOLD: 11202, GIVEN_SAILS: 11204, FIXED_SAILS: 11205, NOTES: 11206, DIADEM: 11207, CRATES: 11208 };
const ATTR = (name) => `quest.ethically_acquired_antiquities.${name}`;
const LUMBRIDGE = [3222, 3218, 0], FILLER = 1925;
const npcs = new Map();

async function setup() {
  await h.setup([[1712, 3163], [1700, 3143], [1742, 3133], [1766, 3101], [3257, 3447], [3012, 3259], [3040, 3192], [3222, 3218]]);
  new (require("../../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  assert.equal(new (require("../../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load(), true, "the server's shops");
  h.core.ShopManager.initialize();
  for (const [id, [tile]] of Object.entries(NPCS)) npcs.set(Number(id), h.spawn({ npcs: [] }, Number(id), tile));
}

const DONE = ["children_of_the_sun", "shield_of_arrav"];
/** A player at `stage`, with every packet the tests read recorded in `f.calls`. */
function actor(t, { at = NPCS[HERMINIUS][1], stage = 0, items = [], attributes = {}, done = DONE, thieving = 25 } = {}) {
  const f = h.actor(t, { at, stage, done, items, attributes });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.THIEVING, thieving).setCurrentLevel(h.core.Skill.THIEVING, thieving, false);
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  const sender = f.player.getPacketSender();
  for (const name of ["sendInterfaceAnimation", "sendClientScript", "sendInterface", "sendInterfacePosition", "sendJingle", "sendSound", "sendHideNpcOps", "sendHideObjOps", "sendCameraMoveTo",
    "sendCameraLookAt", "sendCameraRotateBy", "sendCameraReset", "closeSubInterface", "sendTabInterface", "sendObject"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return original(...args); };
  }
  h.tick(f);
  clear(f);
  return f;
}
const clear = (f) => { f.calls.length = f.messages.length = f.animations.length = f.said.length = 0; };
const talkTo = (f, id, clickType = 1) => h.talk(f, npcs.get(id), clickType);
/** A click on a loc as the client sends it, up to its result. */
async function click(f, [id, [x, y]], clickType = 1) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  h.tick(f);
}
/** The server's own move. */
function place(f, tile) {
  f.player.moveTo(new h.core.Location(...tile));
  f.player.setNeedsPlacement(false);
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().add(new h.core.Item(FILLER, 1), false); };
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const sets = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const sounds = (f) => f.calls.filter((c) => c.name === "sendSound").map((c) => [c.args[0], c.args[2] ?? 0]);
/** The group in the chatbox's place, a make menu included. */
const chat = (f) => f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568)?.groupId ?? -1;

/** Continues until `done(line)` (the line on show is then still open); menus take `picks` in turn. */
async function until(f, done, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 200; i++) {
    const line = h.shown(f);
    if (line && done(line)) return line;
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, queue.shift() ?? assert.fail(`no pick for ${line.text}`));
    else await h.continueLine(f);
  }
  return assert.fail(`never came: last ${JSON.stringify(f.said.at(-1))}`);
}
const says = (start) => (line) => line.text.startsWith(start);
const key = (line) => `${line.who}: ${line.text}`;

const by = { display: [1721, 3164, 0], tools: [1721, 3167, 0], crate: [3266, 3457, 0] };
const at = (npc) => NPCS[npc][1];
const F = { DISPLAY: 1, TOOLS: 2, CREW: 1 << 5, CRAFT: 1 << 6, GIVEN: 1 << 8, FIXED: 1 << 9, NOTES: 1 << 10 };
const flags = (value, more = {}) => ({ [ATTR("flags")]: value, ...more });
const visited = flags(F.DISPLAY | F.TOOLS, { [ATTR("informant")]: "citizen" });
const talk = (npc) => (f) => talkTo(f, npc);
const search = (loc) => (f) => click(f, loc);
/** The quest's talks and boxes: the player's state, how each opens, and the choices that lead through the recording's (rsprox.com 8904ca58). */
const TALKS = {
  notice: [{ stage: 0, at: by.display }, async (f) => { await click(f, DISPLAY); f.player.getPacketSender().sendInterfaceRemoval(); }, ["Yes."]],
  herminius: [{ stage: 2 }, talk(HERMINIUS), ["Could you tell me more about that empty display?"]],
  tools: [{ stage: 4, at: by.tools }, search(TOOLS), []],
  closer: [{ stage: 4, attributes: flags(F.TOOLS), at: by.display }, search(DISPLAY), []],
  academic: [{ stage: 6, attributes: visited, at: at(ACADEMIC) }, talk(ACADEMIC), []],
  tourist: [{ stage: 6, attributes: visited, at: at(TOURIST) }, talk(TOURIST), []],
  citizen: [{ stage: 6, attributes: visited, at: at(CITIZEN) }, talk(CITIZEN), []],
  regulus: [{ stage: 8, at: at(REGULUS) }, talk(REGULUS), ["Have you seen anybody suspicious around?"]],
  crew: [{ stage: 10, at: at(CREW) }, talk(CREW), ["Have you seen a man with a case?", "Sure. What do you need?"]],
  artima: [{ stage: 12, items: [TATTERED], at: at(ARTIMA) }, talk(ARTIMA), ["I was hoping for some help.", "Go on then."]],
  sails: [{ stage: 12, items: [SAILS], at: at(CREW) }, talk(CREW), ["So, about that man with the case."]],
  stan: [{ stage: 16, at: at(STAN) }, talk(STAN), ["Have you seen a grey-haired man with a case?"]],
  betty: [{ stage: 18, at: at(BETTY) }, talk(BETTY), ["Have you seen a grey-haired man with a case?"]],
  haig: [{ stage: 22, at: at(HAIG) }, talk(HAIG), ["I'm looking for Xerna's Diadem."]],
  pocket: [{ stage: 24, at: at(HAIG) }, (f) => talkTo(f, HAIG, 3), []],
  crate: [{ stage: 24, at: by.crate }, search(CRATE), []],
  crates: [{ stage: 24, at: by.crate }, search(CRATES), []],
  found: [{ stage: 28, at: at(HAIG) }, talk(HAIG), ["I found Xerna's Diadem..."]],
  after: [{ stage: 34, at: at(HAIG) }, talk(HAIG), []],
  reward: [{ stage: 36 }, talk(HERMINIUS), ["About that empty display..."]],
  // The Wiki's, which no recording has.
  "the crew, put off": [{ stage: 10, at: at(CREW), attributes: { [ATTR("declined-favour")]: true } }, talk(CREW), []],
  "the crew, once there is room": [{ stage: 10, at: at(CREW), attributes: { [ATTR("pending-sails")]: true } }, talk(CREW), ["So, about that man with the case."]],
  "the tattered sails lost": [{ stage: 12, at: at(CREW), attributes: flags(F.GIVEN) }, talk(CREW), ["So, about that man with the case."]],
  "the repaired sails lost": [{ stage: 12, items: [TATTERED], at: at(ARTIMA), attributes: flags(F.GIVEN | F.CRAFT | F.FIXED) }, talk(ARTIMA), ["So about those sails..."]],
  "the notes lost": [{ stage: 20, at: at(BETTY), attributes: flags(F.NOTES) }, talk(BETTY), ["About those notes..."]],
};

/** All a talk of the quest can change. */
const progress = (f) => ({
  stage: h.stage(f), saved: ["flags", "shame", "pending-sails", "declined-favour", "crates"].map((name) => f.player.getAttribute(ATTR(name)) || 0),
  pack: f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => `${item.getId()} x${item.getAmount()}`).sort(),
  floor: h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length, xp: f.player.getSkillManager().getExperience(h.core.Skill.THIEVING),
});

/** A player with `name`'s talk just opened; `f.leave()` takes them out of the world. */
async function begin(name, extra = {}) {
  const over = [], [state, open] = TALKS[name];
  const f = actor({ after: (leave) => over.push(leave) }, { ...state, ...extra });
  f.leave = () => over[0]();
  await open(f);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  return f;
}
const SELF_GOING = /^(Let's see\.\.\. Thread|Grab some of that|Tie off the end)/;
/** One step of a talk: the given choice, a Continue, or a tick where it goes on by itself. */
async function step(f, option) {
  const line = h.shown(f);
  if (line?.who === "menu") return h.choose(f, option);
  if (line && !SELF_GOING.test(line.text)) return h.continueLine(f);
  h.tick(f);
}

/** Walks the talk's own choices and calls `probe` with a new player at each line, box and option on the way; `last` is the final line. */
async function walkThrough(name, probe, last = null) {
  const seen = new Set(), faults = [];
  for (let steps = 0, ended = false; !ended && steps < 90; steps++) {
    const reach = async () => {
      const f = await begin(name), queue = [...TALKS[name][2]];
      for (let i = 0; i < steps; i++) await step(f, h.shown(f)?.who === "menu" ? queue.shift() : undefined);
      return [f, queue];
    };
    const [f, queue] = await reach(), line = h.shown(f);
    if (!line) {
      ended = !f.player.getDialogueManager().isActive();
      f.leave();
      continue;
    }
    ended = line.text === last || (line.who === "menu" && !queue.length);
    let g = f;
    for (const option of seen.has(key(line)) ? [] : line.who === "menu" ? line.text.split("|") : [undefined]) {
      g ??= (await reach())[0];
      try { await probe(g, option); }
      catch (error) { faults.push(`${key(line)} ${option ?? ""}: ${error.message.replace(/\s+/g, " ").slice(0, 300)}`); }
      g.leave();
      g = null;
    }
    g?.leave();
    seen.add(key(line));
  }
  assert.deepEqual(faults, [], name);
  return seen.size;
}

const ELSE = "Something else altogether.";
/** The ways another feature opens a chatbox: a dialogue of its own, a message or an item box on its own, a menu. */
const OTHERS = {
  "a dialogue": [229, (player) => player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, ELSE)))],
  "a lone message box": [229, (player) => h.core.StatementDialogue.send(player, ELSE)],
  "a lone item box": [193, (player) => h.core.ItemStatementDialogue.send(player, FILLER, ELSE)],
  "a lone line of the player's": [217, (player) => h.core.PlayerDialogue.send(player, ELSE, 554)],
  "a lone line of an NPC's": [231, (player) => new h.core.NpcDialogue(0, HERMINIUS, ELSE).send(player)],
  "a menu": [219, (player) => h.PM.createApi("EthicallyAcquiredOtherMenu").sendMultiChatboxPrompt(player, ELSE, "One", () => {}, "Two", () => {})],
  "a creation menu": [270, (player) => player.getPacketSender().sendCreationMenu(new h.core.CreationMenu(ELSE, [FILLER], { execute() {} }))],
  "an amount prompt": [-1, (player) => { player.setEnteredAmountAction({ execute() {} }); player.getPacketSender().sendEnterAmountPrompt(ELSE); }],
};
const continueOf = { 229: (229 << 16) | 4, 193: 193 << 16, 217: (217 << 16) | 5, 231: (231 << 16) | 5 };
/** The box's continue, read before the tick's tasks have run: the same tick as whatever came before it. */
async function continueNow(f, group) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: continueOf[group], childIndex: -1 }]);
  f.connection.processTurnPackets();
}

const MODALS = [(161 << 16) | 16, (548 << 16) | 16, (161 << 16) | 74, (162 << 16) | 568];
async function answerPrompt(f, amount) {
  let answered;
  const action = { execute(value) { answered = value; } };
  if (amount) {
    f.player.setEnteredAmountAction(action);
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  } else {
    f.player.setEnteredSyntaxAction(action);
    f.player.getPacketSender().sendEnterInputPrompt("What name?");
  }
  await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" }]);
  f.connection.processTurnPackets();
  assert.ok(answered != null);
  assert.equal(f.player.getPacketSender().hasInputPrompt(), false);
}
function force(f) {
  const move = new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, 2), 0, 60, 0, 819);
  h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 2, move));
}
/** Another feature's make menu. `shown`: the chatbox group once it has opened (-1: opening it ended something whose teleport closed it). */
function make(f, execute = () => {}, shown = 270) {
  let opened = 0;
  h.PM.createApi("AntiquitiesMenu").onCustomEvent("interface:opened", ({ player, groupId }) => {
    if (player === f.player && groupId === 270) opened++;
  });
  f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu(ELSE, [FILLER], { execute }));
  assert.deepEqual([opened, chat(f)], [1, shown]);
}

module.exports = {
  MODALS, answerPrompt, force, make,
  by, at, F, TALKS, OTHERS, ELSE, continueOf, progress, begin, step, walkThrough, continueNow, h, setup, actor, clear, talkTo, click, place, count, slotOf, fill, varbit, sets, sounds, chat, until, says, key, npcs, NPCS, VB, ATTR, DONE, LUMBRIDGE, FILLER,
  HERMINIUS, HAIG, REGULUS, ARTIMA, BETTY, CREW, STAN, CITIZEN, TOURIST, ACADEMIC, DISPLAY, TOOLS, CRATE, CRATES, DOOR, TATTERED, SAILS, NOTES, KEY, DIADEM, COINS };
