/**
 * The strange wall in the tunnels beneath the Meiyerditch Laboratories (myq5_wall_cave_shortcut_6_parent, 43840 at
 * 3535,9768): rubble a pickaxe clears to reveal a cave, kept per player in myq5_lab_sc_unlocked (13719), whose
 * multiloc turns the Strange Wall (Inspect) into a Cave (Enter).
 *
 * Recorded (other-submissions/Blood_moon_rises_p1.txt, rev 241 members world, ticks 2447-2464: a bronze pickaxe,
 * Mining 86, Agility 77; rsprox_transcripts/226/1636.txt ticks 5137-5147, members world: an infernal pickaxe, Mining 99):
 * - Inspect: the box "A strange wall which appears to have rubble blocking it, perhaps it can be cleared away?", then on
 *   Continue "Would you like to swing your pick at this wall?" Yes/No.
 * - Yes: "You swing your pick at the wall." in chat with the pickaxe's wall-mining animation; seven ticks later 13719 = 1,
 *   the animation stops and the box "You reveal a tunnel behind the wall."
 * - Enter on the cave under 93 Agility: the box "You need an Agility level of 93 to do that." (the Wiki's Meiyerditch
 *   Laboratories advanced shortcut).
 * The later recordings of that account log in with 13719 = 1 (p2-p5), so it stays.
 *
 * The Wiki (Meiyerditch Laboratories) asks for 78 Mining with the pickaxe the first time; both recordings are above it.
 *
 * Ours: without a pickaxe, or below 78 Mining, the wall's box shows and no question follows (no refusal is recorded);
 * walking off before the seventh tick leaves the rubble. The cave's way through at 93 Agility is not recorded and is left to other handlers.
 */
const { wallAnimation } = require("./motherlode/Veins.MotherlodeMine");

const UNLOCKED_ATTRIBUTE = "meiyerditch-lab:cave-wall-unlocked";
const UNLOCKED_VARBIT = 13719; // myq5_lab_sc_unlocked
const WALL_IDS = new Set([43840, 43760, 43761]); // the parent, Strange Wall (blocked), Cave (cleared)
const WALL_TILE = Object.freeze({ x: 3535, y: 9768, z: 0 });
const REVEAL_TICKS = 7;
const AGILITY_LEVEL = 93;
const MINING_LEVEL = 78;
const TEXT = Object.freeze({
  inspect: "A strange wall which appears to have rubble blocking it, perhaps it can be cleared away?",
  question: "Would you like to swing your pick at this wall?",
  swing: "You swing your pick at the wall.",
  revealed: "You reveal a tunnel behind the wall.",
  agility: `You need an Agility level of ${AGILITY_LEVEL} to do that.`,
});

let api;
let core;

const unlocked = (player) => player.getAttribute(UNLOCKED_ATTRIBUTE) === true;

function box(player, text, then = null) {
  const chain = new core.DialogueChainBuilder().add(new core.StatementDialogue(0, text));
  if (then) chain.add(new core.ActionDialogue(1, { execute: then }));
  player.getDialogueManager().startDialogues(chain);
}

function bestPickaxe(player) {
  const request = { player, pickaxe: null };
  api.emitCustomEvent("mining:best-pickaxe", request);
  return request.pickaxe;
}

function after(ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(ticks, undefined, false); }
    execute() { this.stop(); action(); }
  })());
}

const canSwing = (player) => player.getSkillManager().getCurrentLevel(core.Skill.MINING) >= MINING_LEVEL;

function swing(player) {
  const pickaxe = bestPickaxe(player);
  if (!pickaxe || !canSwing(player) || unlocked(player)) return;
  const start = player.getLocation().clone();
  player.performAnimation(wallAnimation(pickaxe));
  player.sendMessage(TEXT.swing);
  after(REVEAL_TICKS, () => {
    if (!player.isRegistered() || unlocked(player) || !player.getLocation().equals(start)) return;
    player.setAttribute(UNLOCKED_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(UNLOCKED_VARBIT, 1);
    player.performAnimation(new core.Animation(-1));
    box(player, TEXT.revealed);
  });
}

function wall(event) {
  const { player, location } = event;
  if (!player || !WALL_IDS.has(event.objectId) || location?.x !== WALL_TILE.x || location?.y !== WALL_TILE.y ||
    location?.z !== WALL_TILE.z) return;
  if (unlocked(player)) {
    if (player.getSkillManager().getCurrentLevel(core.Skill.AGILITY) >= AGILITY_LEVEL) return;
    event.handled = true;
    box(player, TEXT.agility);
    return;
  }
  event.handled = true;
  box(player, TEXT.inspect, () => {
    if (!bestPickaxe(player) || !canSwing(player)) return;
    api.sendMultiChatboxPrompt(player, TEXT.question, "Yes", () => swing(player), "No", () => {});
  });
}

function login({ player }) {
  if (unlocked(player)) player.getPacketSender().sendVarbit(UNLOCKED_VARBIT, 1);
}

module.exports = {
  name: "MeiyerditchLabCaveWall",
  description: "The rubble-blocked strange wall beneath the Meiyerditch Laboratories: a pickaxe and 78 Mining reveal the cave for good, which needs 93 Agility.",
  members: true,
  _test: { UNLOCKED_ATTRIBUTE, UNLOCKED_VARBIT, WALL_TILE, REVEAL_TICKS, MINING_LEVEL, TEXT },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(UNLOCKED_ATTRIBUTE, false);
    api.onObjectInteraction(wall);
    api.onPlayerLogin(login);
  },
};
