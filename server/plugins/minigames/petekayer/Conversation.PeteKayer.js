/**
 * Pete in the Ferox Enclave (pvptut_tutor), in the words of Transcript:Pete Kayer: who he is, once; after that straight
 * to the options, which open his menu. Information opens the load-outs and hands out what finished challenges left.
 * Bowman67, whom he kills to prove his skills, is the cache's own NPC (pvptut_npc_to_kill_1).
 */
const TRANSCRIPTS = require("../../../data/definitions/npc-dialogues.json");
const Common = require("./Common.PeteKayer");
const Completion = require("./Completion.PeteKayer");
const Menu = require("./Menu.PeteKayer");
const Loadouts = require("./Loadouts.PeteKayer");

const { data } = Common;
const { outside } = data;
const NAME = "Pete Kayer";
/** The cache's own mark of a player who has heard who he is. */
const MET = "pvptut_tutor_intro_chat_complete";
const VARIANT = {
  first: "standard-dialogue-initial-dialogue",
  later: "standard-dialogue-subsequent-dialogue",
  information: "standard-dialogue-right-click-information-option",
  reclaim: "standard-dialogue-right-click-reclaim-items-option",
  overhead: "overhead-dialogue",
};
const FIRST_QUESTION = "Can you teach me?";
/** What the transcript says opens, and what opens it. */
const WINDOWS = { "PvP Challenges": Menu.open, "Loadout customisation": Loadouts.open };
const SHOW = /^Pete kills Bowman67/;
const HANDED_OVER = /^You receive /;

const tutorId = () => Common.core.CacheDefinitions.getNpcId(outside.npc);
const isTutor = ({ npcId }) => npcId === tutorId();

function selectVariant(event) {
  if (!isTutor(event)) return null;
  return Common.saved(event.player, MET) ? VARIANT.later : VARIANT.first;
}

/** The options that follow his introduction: he has said who he is. Information has options too, and isn't one. */
function onMenu(event) {
  if (!isTutor(event) || Common.saved(event.player, MET)) return;
  if (event.options.some(({ text }) => text === FIRST_QUESTION)) Common.saveVarbit(event.player, MET, 1);
}

/** A challenge gives everything back as it ends, so he never holds anything. */
function answerCondition({ player, npcId, text }) {
  if (npcId !== tutorId()) return null;
  const about = String(text);
  if (/not eligible for rewards/.test(about)) return Completion.due(player).length === 0;
  if (/eligible for rewards/.test(about)) return Completion.due(player).length > 0;
  if (/^With items held/.test(about)) return false;
  return /^Without items held/.test(about) ? true : null;
}

function onAction(event) {
  if (!isTutor(event)) return;
  const { player } = event;
  if (event.kind === "message" && HANDED_OVER.test(event.text)) {
    // The transcript lists every challenge's supplies: what is due comes at the first of its lines, and ends the talk.
    Completion.claim(player);
    event.end = true;
  } else if (event.action === "open_interface" && WINDOWS[event.target]) {
    event.handled = true;
    event.end = true;
    openNext(player, WINDOWS[event.target]);
  } else if (SHOW.test(event.text ?? "")) {
    event.wait = (resume) => showOff(player, event.npc, resume);
  }
}

/** Whether Pete can go on: the player still stands where they did, and has opened nothing else meanwhile. */
function stillListening(player, at) {
  return player.isRegistered() && player.getLocation().equals(at) && !player.busy() && !player.getPacketSender().hasModalInterface();
}

/** A conversation closes every window as it ends, so the one he opens follows a tick later. */
function openNext(player, open) {
  const { CountdownTask, TaskManager } = Common.core;
  const at = player.getLocation().clone();
  TaskManager.submit(new CountdownTask(player, 1, () => {
    if (stillListening(player, at)) open(player);
  }));
}

/** Bowman67 appears near him, for this player alone, and falls to the strikes in the data file. */
function showOff(player, pete, resume) {
  const { Animation, CacheDefinitions, Graphic, HitDamage, HitMask, Task, TaskManager } = Common.core;
  const [x, y] = outside.show.victim;
  const at = player.getLocation().clone();
  const victim = Common.api.spawnNpc({ id: CacheDefinitions.getNpcId(outside.show.npc), x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
  if (!victim) return resume();
  victim.setFlag("combat:no-retaliate", true);
  let tick = 0;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      tick++;
      for (const { at, anim, spot, hits } of outside.show.strikes) {
        if (at !== tick) continue;
        pete.setPositionToFace(victim.getLocation());
        pete.performAnimation(new Animation(anim));
        if (spot) pete.performGraphic(new Graphic(spot));
        victim.getCombat().getHitQueue().addPendingDamage(hits.map((damage) => new HitDamage(damage, HitMask.RED)));
      }
      if (tick < outside.show.ticks) return;
      this.stop();
      if (stillListening(player, at)) resume();
    }
  })());
}

const play = (variant) => ({ player, npc, npcId }) => {
  if (npcId !== tutorId()) return false;
  Common.api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant, exact: true, handled: false });
  return true;
};

/** What he calls out to passers-by, one line at random; the same one can come twice running. */
function callOut() {
  const { World } = Common.core;
  const { options } = TRANSCRIPTS[NAME].variants[VARIANT.overhead].find((step) => step.type === "random");
  const id = tutorId();
  World.getNpcs().forEach((npc) => {
    if (npc?.getId?.() === id && npc.isRegistered()) npc.forceChat(options[Math.floor(Math.random() * options.length)].steps[0].npc);
  });
}

/** Recorded: 26 waits of 20 to 34 ticks from one call to the next, 27 on average (docs/pete-kayers-challenges.md). */
function untilNextCall() {
  const [least, most] = outside.callEvery;
  return least + Math.floor(Math.random() * (most - least + 1));
}

function startCalling() {
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(untilNextCall(), null, false);
    }

    execute() {
      callOut();
      this.setDelay(untilNextCall());
    }
  })());
}

function login({ player }) {
  if (Common.saved(player, MET)) Common.varbit(player, MET, 1);
}

function attachConversation(api) {
  api.persistAttribute(Common.savedKey(MET), 0);
  api.onPlayerLogin(login);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", onMenu);
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onNpcInteraction(NAME, { Information: play(VARIANT.information), "Reclaim-items": play(VARIANT.reclaim) });
  api.onServerStartup(startCalling);
}

module.exports = { attachConversation, MET, _test: { callOut, selectVariant, onMenu, answerCondition, onAction } };
