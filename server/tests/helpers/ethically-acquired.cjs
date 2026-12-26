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
    "sendCameraLookAt", "sendCameraReset", "closeSubInterface", "sendTabInterface", "sendObject"]) {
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
const place = (f, tile) => f.player.setLocation(new h.core.Location(...tile));
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().add(new h.core.Item(FILLER, 1), false); };
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const sets = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect" || c.name === "sendSound").map((c) => [c.args[0], c.args[2] ?? 0]);
const chat = (f) => f.player.getPacketSender().getChatboxGroupId();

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

module.exports = { h, setup, actor, clear, talkTo, click, place, count, slotOf, fill, varbit, sets, sounds, chat, until, says, key, npcs, NPCS, VB, ATTR, DONE, LUMBRIDGE, FILLER,
  HERMINIUS, HAIG, REGULUS, ARTIMA, BETTY, CREW, STAN, CITIZEN, TOURIST, ACADEMIC, DISPLAY, TOOLS, CRATE, CRATES, DOOR, TATTERED, SAILS, NOTES, KEY, DIADEM, COINS };
