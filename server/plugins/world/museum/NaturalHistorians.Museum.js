/**
 * The natural historians of the Varrock Museum basement and their lectures at the 14 display cases.
 *
 * From the cache: one historian per section (vm_natural_historian_north/south/east/west, 6002-6005), the one who lectures
 * (vm_natural_historian_cutscene, 6006), his pose for each animal (vm_natural_historian_*) and the varbit for having
 * heard his introduction (vm_nathis_got_spiel, 3687).
 * From the OSRS Wiki (Transcript:Natural historian): the introduction once, then each section's own menu; the fade to
 * the case with its visitors, the pose he keeps repeating, and no lecture for a player with a follower.
 *
 * Ours, as no recording has a lecture: the fades' timing, where everyone stands (data/natural-historian-lectures.json),
 * the private copy of the hall, and the camera left as the player has it.
 */
"use strict";

const runtime = require("../../quests/QuestRuntime");
const { createQuestScenes } = require("../../quests/QuestScenes");
const DATA = require("../data/natural-historian-lectures.json");

const PAGE = "Natural historian";
const MET_ATTRIBUTE = "museum:natural-historian-met";
const EXIT_ATTRIBUTE = "museum:lecture-exit";
const PET_ATTRIBUTE = "pets:current";
const INTRODUCTION = "initial-dialogue";
const FOLLOWER_VARIANT = "attempting-to-bring-a-follower-to-one-of-the-lectures";
const SECTION_NPCS = Object.freeze({
  vm_natural_historian_north: "dialogue-in-the-northern-section",
  vm_natural_historian_east: "dialogue-in-the-eastern-section",
  vm_natural_historian_south: "dialogue-in-the-southern-section",
  vm_natural_historian_west: "dialogue-in-the-western-section",
});
const VISITOR_NPCS = Object.freeze({ teacher: "vm_teacher_girl_multi", boy: "vm_school_boy_blonde", girl: "vm_school_girl_blonde" });
/** The whole basement hall, and the chunks its copy takes. */
const HALL = [[1728, 1791, 4928, 4991, 0]];
const HALL_COPY = Object.freeze({ sourceChunk: [216, 616], size: 8 });
/** Ticks for the screen to go dark before the move to or from the case. */
const FADE_TICKS = 3;
const CYCLES_PER_TICK = 30;

module.exports = function attach(api) {
  const { Animation, CacheDefinitions, Location } = api.core;
  const npcId = (name) => {
    const id = CacheDefinitions.getNpcId(name);
    if (!Number.isInteger(id)) throw new Error(`[museum] unknown npc gameval ${name}`);
    return id;
  };
  const sections = new Map(Object.entries(SECTION_NPCS).map(([name, variant]) => [npcId(name), variant]));
  const lecturer = npcId("vm_natural_historian_cutscene");
  const visitors = Object.fromEntries(Object.entries(VISITOR_NPCS).map(([key, name]) => [key, npcId(name)]));
  const metVarbit = CacheDefinitions.getVarbitId("vm_nathis_got_spiel");
  const byStep = new Map(DATA.lectures.flatMap((lecture) => {
    const poseId = CacheDefinitions.getSeqId(lecture.sequence);
    if (!Number.isInteger(poseId)) throw new Error(`[museum] unknown seq gameval ${lecture.sequence}`);
    return ["enter", "pose", "leave"].map((part) => [lecture[part], { part, lecture, poseId }]);
  }));
  /** Player -> { exit, historian, poseId, nextPose } while a lecture runs. */
  const attending = new WeakMap();
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });

  function selectVariant({ npcId: id, player }) {
    const section = sections.get(id);
    if (!section) return undefined;
    return player.getAttribute(MET_ATTRIBUTE) === true ? section : INTRODUCTION;
  }

  const pageSteps = (variant) => runtime.loadTranscripts(api)?.[PAGE]?.variants?.[variant] ?? [];
  const lastLine = (variant) => pageSteps(variant).filter((step) => typeof step.npc === "string").at(-1);

  function sendMet(player) {
    if (player.getAttribute(MET_ATTRIBUTE) === true) player.getPacketSender().sendVarbit(metVarbit, 1);
  }

  /** The introduction ends on "the section's menu below": his section's menu, without its "Hello again". */
  function onLine(request) {
    const { player, npc, npcId: id, step } = request;
    if (!sections.has(id) || typeof step?.npc !== "string" || step.npc !== lastLine(INTRODUCTION)?.npc) return;
    request.after = () => {
      player.setAttribute(MET_ATTRIBUTE, true);
      sendMet(player);
      api.emitCustomEvent("npc-dialogue:start", {
        player, npc, npcId: id, variant: sections.get(id), exact: true, select: (steps) => steps.filter((entry) => entry.type === "choice"),
      });
    };
  }

  function onAction(action) {
    if (!sections.has(action.npcId)) return;
    const found = byStep.get(action.stepId);
    if (!found) return;
    if (found.part === "enter") return enter(action, found);
    action.handled = true;
    const state = attending.get(action.player);
    if (!state) return;
    if (found.part === "pose") {
      state.poseId = found.poseId;
      state.nextPose = 0;
      return;
    }
    action.wait = (resume) => {
      Scenes.fade(action.player, true);
      Scenes.later(action.player, FADE_TICKS, () => {
        if (attending.get(action.player) !== state) return;
        leave(action.player);
        resume();
      });
    };
  }

  function enter(action, { lecture }) {
    const { player } = action;
    if (player.getAttribute(PET_ATTRIBUTE)) {
      const refusal = lastLine(FOLLOWER_VARIANT);
      action.steps = [...(refusal ? [refusal] : []), { type: "end" }];
      return;
    }
    const from = player.getLocation();
    const state = { exit: [from.getX(), from.getY(), from.getZ()], historian: null, poseId: null, nextPose: 0 };
    attending.set(player, state);
    action.wait = (resume) => {
      player.getMovementQueue().reset().setBlockMovement(true);
      Scenes.fade(player, true);
      Scenes.later(player, FADE_TICKS, () => {
        if (attending.get(player) !== state) return;
        // The conversation was closed while the screen went dark.
        if (!player.getDialogueManager().isActive()) return release(player);
        open(player, state, lecture);
        Scenes.fade(player, false);
        resume();
      });
    };
  }

  function open(player, state, lecture) {
    const rules = { barsFollowers: true, process: (mobile) => attend(mobile, player, state) };
    const scene = Scenes.open(player, "museum-lecture", HALL, rules, { instance: HALL_COPY, at: [...lecture.player, 0], exit: state.exit });
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    for (const [id, x, y] of DATA.displays) Scenes.actor(scene, id, [x, y, 0]);
    state.historian = Scenes.actor(scene, lecturer, [...lecture.historian, 0], lecture.player);
    for (const [who, x, y] of lecture.audience) Scenes.actor(scene, visitors[who], [x, y, 0], lecture.historian);
    Scenes.face(player, lecture.historian);
  }

  /** Each tick at the case: the pose again when it has played out, and the end of a lecture whose chat was closed. */
  function attend(mobile, player, state) {
    if (mobile !== player || attending.get(player) !== state) return;
    if (!player.getDialogueManager().isActive()) return leave(player);
    if (state.poseId === null || !state.historian) return;
    if (state.nextPose > 0) {
      state.nextPose -= 1;
      return;
    }
    state.historian.performAnimation(new Animation(state.poseId));
    const cycles = (CacheDefinitions.getSeq(state.poseId)?.frameLengths ?? []).reduce((sum, length) => sum + length, 0);
    state.nextPose = Math.max(1, Math.ceil(cycles / CYCLES_PER_TICK)) - 1;
  }

  /** Back to where the player asked. */
  function leave(player) {
    const state = attending.get(player);
    if (!state) return;
    attending.delete(player);
    Scenes.end(player, false);
    player.moveTo(new Location(...state.exit));
    Scenes.fade(player, false);
  }

  function release(player) {
    attending.delete(player);
    Scenes.controls(player, false);
    Scenes.fade(player, false);
  }

  /** The copy is gone: after the lecture, or some other way (a logout, or something moved the player out). */
  function sceneEnded(player, scene, logout) {
    const cutShort = attending.delete(player);
    if (logout) return;
    Scenes.restoreTabs(player);
    if (cutShort) Scenes.fade(player, false);
  }

  /** A drop clicked as the tabs close stays in the pack: the copy goes with whatever lies on its floor. */
  function keepInLecture(event) {
    if (Scenes.get(event.player)) event.handled = true;
  }

  api.persistAttribute(MET_ATTRIBUTE, false);
  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("npc-dialogue:line", onLine);
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onItemDropPolicy(keepInLecture);
  api.onPlayerLogin(({ player }) => sendMet(player));
};
