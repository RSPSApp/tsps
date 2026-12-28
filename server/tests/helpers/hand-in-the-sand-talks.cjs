// The talks of The Hand in the Sand, how each starts and which options are picked: what this quest's stale-lines,
// scene-interrupts, chat-heads and rsprox-parity tests share. Real players, packets, maps and every plugin.
const h = require("../quest-capture-harness.cjs");
// A star that lands while a long test ticks would be written to the server's saves.
require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();

const PAGE = "The Hand in the Sand";
const SERUM = "quest.hand_in_the_sand.serum", COUNTER = "quest.hand_in_the_sand.counter", TELEPORTED = "hand-in-the-sand:teleported-to-betty";
const QUESTIONS = [1, 2, 3].map((n) => `quest.hand_in_the_sand.question${n}`);
const OPEN = Object.fromEntries(QUESTIONS.map((key) => [key, true])), ASKED = Object.fromEntries(QUESTIONS.map((key) => [key, false]));
const BELL = 6847, BELL_AT = [2598, 3085], DESK = 10805, DESK_AT = [2788, 3174], MUG = 10806, MUG_AT = [2789, 3176], COUNTER_LOC = 10812, COUNTER_AT = [3013, 3258];
/** Where each talk is had: the player's tile and the NPC's beside it. */
const PLACES = {
  BERT: [[2551, 3100, 0], [2551, 3101, 0]], GUARD_CAPTAIN: [[2551, 3079, 0], [2551, 3078, 0]], ZAVISTIC_RARVE: [[2590, 3088, 0], [2589, 3088, 0]],
  SANDY: [[2789, 3175, 0], [2788, 3176, 0]], BETTY: [[3014, 3259, 0], [3013, 3260, 0]], MAZION: [[2816, 3339, 0], [2817, 3340, 0]],
};
const AT_THE_BELL = [2598, 3086, 0];
const REGIONS = [[2551, 3100], [2598, 3086], [2789, 3175], [3014, 3259], [2816, 3339], [2536, 3109]];
const SANDY_PROBLEM = "I have a rather sandy problem that I'd like to palm off on you.", HAND = "Talk to Betty about the Hand in the Sand.";

/** What a chance comes out as: a pickpocket and a tall tale succeed at 0 and fail at 0.99. */
const luck = { roll: null };
const random = Math.random;
Math.random = () => luck.roll ?? random();

/** A tick, with the NPCs around the player in their view first, as the world keeps them. */
const tick = h.tick;
h.tick = (f) => {
  const { World } = h.core, seen = (npc) => npc?.isRegistered?.() && npc.getLocation().getDistance(f.player.getLocation()) <= 15;
  World.updateLocalNpcs(f.player, [...World.getNpcs()].filter(seen));
  tick(f);
};

const I = () => h.core.ItemIdentifiers;
/** Talk -> its stage, who it is with (or `bell`, `click`), what the player carries, and the menus' picks. */
const TALKS = {
  "the start": { stage: 0, npc: "BERT", picks: ["Eww a hand, in the sand! Why haven't you told the authorities?", "Yes."] },
  "the start, refused": { stage: 0, npc: "BERT", picks: ["Eww a hand, in the sand! Why haven't you told the authorities?", "No."] },
  "Bert before the Captain": { stage: 10, npc: "BERT", items: () => [I().SANDY_HAND] },
  "Bert's second hand": { stage: 10, npc: "BERT" },
  "the Captain without a beer": { stage: 10, npc: "GUARD_CAPTAIN", items: () => [I().SANDY_HAND] },
  "the Captain's beer": { stage: 10, npc: "GUARD_CAPTAIN", items: () => [I().SANDY_HAND, I().BEER] },
  "the Captain's second hand": { stage: 20, npc: "GUARD_CAPTAIN" },
  "Bert's wet hand": { stage: 20, npc: "BERT" },
  "the bell": { stage: 20, bell: true, items: () => [I().BEER_SOAKED_HAND] },
  "Zavistic in the guild": { stage: 20, npc: "ZAVISTIC_RARVE", items: () => [I().BEER_SOAKED_HAND] },
  "the bell without the hand": { stage: 20, bell: true },
  "Zavistic asks after Clarence": { stage: 30, npc: "ZAVISTIC_RARVE" },
  "the Captain afterwards": { stage: 30, npc: "GUARD_CAPTAIN" },
  "Bert's rota": { stage: 30, npc: "BERT" },
  "Bert's rota again": { stage: 40, npc: "BERT" },
  "Bert waits for the rotas": { stage: 40, npc: "BERT", items: () => [I().BERTS_ROTA] },
  "Sandy": { stage: 40, npc: "SANDY" },
  "Sandy, his rota taken": { stage: 50, npc: "SANDY", items: () => [I().SANDYS_ROTA] },
  "Sandy's desk": { stage: 40, click: [DESK, DESK_AT], at: "SANDY" },
  "the scroll": { stage: 50, npc: "BERT", items: () => [I().BERTS_ROTA, I().SANDYS_ROTA] },
  "Bert's second scroll": { stage: 60, npc: "BERT" },
  "the scroll at the bell": { stage: 60, bell: true, items: () => [I().A_MAGIC_SCROLL] },
  "the offer of a teleport": { stage: 70, bell: true, items: () => [I().MAGICAL_ORB, I().VIAL], picks: ["Can you help me more?", "No, I prefer using my legs, thanks all the same."] },
  "a lost orb": { stage: 70, bell: true, picks: ["I've lost my magical scrying orb!"] },
  "a lost orb, the serum made": { stage: 90, bell: true, picks: ["I've lost my magical scrying orb!"] },
  "Betty's vial": { stage: 70, npc: "BETTY", items: () => [I().VIAL], picks: [HAND] },
  "Betty without a vial": { stage: 70, npc: "BETTY", picks: [HAND] },
  "Betty waits for the lens": { stage: 70, serum: 1, npc: "BETTY", items: () => [I().BOTTLED_WATER], picks: [HAND, "I'm still working on it."] },
  "Betty's recipe": { stage: 70, serum: 1, npc: "BETTY", items: () => [I().BOTTLED_WATER], picks: [HAND, "I'm afraid I've forgotten how!"] },
  "the vial on the counter": { stage: 70, serum: 4, npc: "BETTY", items: () => [I().ROSE_TINTED_LENS], picks: [HAND] },
  "the sand": { stage: 70, serum: 5, npc: "BETTY", items: () => [I().TRUTH_SERUM, I().SAND], picks: [HAND] },
  "no sand yet": { stage: 70, serum: 5, npc: "BETTY", items: () => [I().TRUTH_SERUM], picks: [HAND] },
  "Betty, the serum not tried": { stage: 80, serum: 6, npc: "BETTY", items: () => [I().TRUTH_SERUM], picks: [HAND] },
  "a lost serum": { stage: 80, serum: 6, npc: "BETTY", picks: [HAND, "I've lost it!"] },
  "Betty after the coffee": { stage: 100, serum: 6, npc: "BETTY", picks: [HAND] },
  "Zavistic asks after the serum": { stage: 80, bell: true, items: () => [I().MAGICAL_ORB] },
  "the herring": { stage: 80, npc: "SANDY", items: () => [I().TRUTH_SERUM], picks: ["There's a herd of huge mutant herring about to drop from the sky!"] },
  "the shrews, not believed": { stage: 80, npc: "SANDY", luck: 0.99, picks: ["But the pygmy shrews have eaten all the sand!"] },
  "the parrot": { stage: 80, npc: "SANDY", picks: ["A small parrot with a pink banana is sitting outside your window!"] },
  "the questions": { stage: 110, npc: "SANDY", items: () => [I().MAGICAL_ORB_A_], attributes: OPEN,
    picks: ["Why is Bert's rota different from the original?", "Why doesn't Bert remember the change in his hours?", "What happened to the wizard?"] },
  "the questions, given up": { stage: 110, npc: "SANDY", items: () => [I().MAGICAL_ORB_A_], attributes: OPEN, picks: ["Ok, I'm done with you."] },
  "the full orb": { stage: 120, bell: true, items: () => [I().MAGICAL_ORB_A_] },
  "the full orb lost": { stage: 120, bell: true },
  "the runes forgotten": { stage: 130, bell: true },
  "Mazion": { stage: 140, npc: "MAZION" },
  "Zavistic asks after Entrana": { stage: 140, bell: true },
  "Mazion, the head carried": { stage: 150, npc: "MAZION", items: () => [I().WIZARDS_HEAD] },
  "a lost head": { stage: 150, npc: "MAZION", picks: ["I've lost my head!"] },
  "the head": { stage: 150, bell: true, items: () => [I().WIZARDS_HEAD] },
  "Zavistic after the quest": { stage: 160, bell: true },
  "Betty's other matters": { stage: 70, npc: "BETTY", picks: ["Talk to Betty about other matters.", "I'm good, thanks."] },
};

/** The player at the talk's place with what it needs, and the talk opened. */
async function open(t, { stage, npc, bell, click, at, serum = 0, items = () => [], attributes = {}, picks, luck: roll = 0, thieving = 17, crafting = 49 }, { begin = true } = {}) {
  const place = PLACES[npc ?? at];
  const f = h.actor(t, { stage, at: bell ? AT_THE_BELL : place[0], done: [], items: items(), attributes: { "account:onboarded": true, [SERUM]: serum, ...attributes } });
  const { Skill, NpcIdentifiers } = h.core;
  for (const [skill, level] of [[Skill.THIEVING, thieving], [Skill.CRAFTING, crafting]]) f.player.getSkillManager().setMaxLevels(skill, level).setCurrentLevel(skill, level, false);
  h.ticks(f, 2);
  luck.roll = roll;
  if (npc) f.npc = h.spawn(f, NpcIdentifiers[npc], place[1]);
  if (!begin) return f;
  if (bell) await h.clickObject(f, BELL, BELL_AT);
  else if (click) await h.clickObject(f, ...click);
  else await h.talk(f, f.npc);
  return f;
}

module.exports = {
  h, PAGE, TALKS, PLACES, REGIONS, AT_THE_BELL, BELL, BELL_AT, DESK, DESK_AT, MUG, MUG_AT, COUNTER_LOC, COUNTER_AT, SERUM, COUNTER, TELEPORTED, QUESTIONS, OPEN, ASKED,
  SANDY_PROBLEM, HAND, luck, open,
};
