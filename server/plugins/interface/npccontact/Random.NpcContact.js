/**
 * NPC Contact's Random: one of 26 characters answers, each as likely (ours: the Wiki gives no odds). Who they are and what is
 * said is ../data/npc-contact-random.json; a character with more than one talk has one for the player's quests, or any of them.
 */
const { talks } = require("../data/npc-contact-random.json");

const FIRE_BLAST = "npc-contact:fire-blast";
const LAUGHTER = "npc-contact:laughter";
const FIRE_BLAST_IMPACT = "fireblast_impact";
const FIRE_BLAST_HIT_SOUND = 156; // fireblast_hit
const GRAPHIC_HEIGHT = 100;

let api = null;
let core = null;

function bind(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function quest(player, question, key) {
  const request = { player, key, complete: false, started: false };
  api.emitCustomEvent(`quest:is-${question}`, request);
  return request[question] === true;
}

const BIG_ADVENTURE = "my_arms_big_adventure";
const MAKING_FRIENDS = "making_friends_with_my_arm";
/**
 * A talk's `when` -> whether it is the player's. The Wiki: Selim answers instead of Osman after Beneath Cursed Sands, and Bob
 * no longer does after Dragon Slayer II.
 */
const WHEN = {
  "before-big-adventure": (player) => !quest(player, "started", BIG_ADVENTURE),
  "before-making-friends": (player) => quest(player, "started", BIG_ADVENTURE) && !quest(player, "started", MAKING_FRIENDS),
  "during-making-friends": (player) => quest(player, "started", MAKING_FRIENDS) && !quest(player, "complete", MAKING_FRIENDS),
  "after-making-friends": (player) => quest(player, "complete", MAKING_FRIENDS),
  "before-beneath-cursed-sands": (player) => !quest(player, "complete", "beneath_cursed_sands"),
  "after-beneath-cursed-sands": (player) => quest(player, "complete", "beneath_cursed_sands"),
  "before-dragon-slayer-ii": (player) => !quest(player, "complete", "dragon_slayer_ii"),
};

function npcIdOf(talk) {
  const npcId = core.CacheDefinitions.getNpcId(talk.npc);
  if (npcId === null || npcId === undefined) throw new Error(`NPC Contact: no NPC ${talk.npc}`);
  return npcId;
}

/** The talks each character could have with this player. */
function choices(player) {
  const byNpc = new Map();
  for (const talk of talks) {
    if (talk.when && !WHEN[talk.when](player)) continue;
    byNpc.set(talk.npc, [...(byNpc.get(talk.npc) ?? []), talk]);
  }
  return [...byNpc.values()];
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

/** The character's lines, under the name the Wiki gives them where their NPC's is another. */
function stepsOf(talk, npcId) {
  if (!talk.name) return talk.steps;
  return talk.steps.map((step) => (step.npc ? { type: "line", speaker: talk.name, speaker_ids: [npcId], text: step.npc } : step));
}

function contactRandom(player, random = Math.random) {
  const talk = pick(pick(choices(player), random), random);
  const npcId = npcIdOf(talk);
  const request = { player, npc: null, npcId, steps: stepsOf(talk, npcId), whileTalking: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

/** The Wise Old Man's fire blast, which does no damage, and the box between Blurberry's lines. */
function onStep(event) {
  const { player, stepId } = event;
  if (stepId === LAUGHTER) {
    event.box = { statement: true };
  } else if (stepId === FIRE_BLAST) {
    event.handled = true;
    player.performGraphic(core.Graphic.atHeight(core.CacheDefinitions.getSpotanimId(FIRE_BLAST_IMPACT), core.GraphicHeight?.HIGH ?? GRAPHIC_HEIGHT));
    player.getPacketSender().sendSoundEffect(FIRE_BLAST_HIT_SOUND, 1, 0);
  }
}

function attach(pluginApi) {
  bind(pluginApi);
  pluginApi.onCustomEvent("npc-dialogue:action", onStep);
}

module.exports = { attach, contactRandom, choices, talks, WHEN };
