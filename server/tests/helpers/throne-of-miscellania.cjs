// What the throne-of-miscellania-* capture tests share: Princess Astrid's route, each talk played with real packets by a real
// player on the real map with every plugin, and the state it could move on.
const assert = require("node:assert/strict");
const { h, AWAY, CLICKS, home, readyToTeleport, queuedLogout, each, box, send, widget } = require("./tears-of-guthix-interrupts.cjs");

h.key = "throne_of_miscellania";
const [FLOWERS, SHORTBOW, GOLD_RING, EMERALD_RING, IRON_BAR, LOBSTER, CAKE] = [2472, 841, 1635, 1639, 2351, 377, 1891];
const [AWFUL_ANTHEM, GOOD_ANTHEM, TREATY, NIB, PEN] = [3894, 3895, 3896, 3897, 3898];
const TRACKED = [FLOWERS, SHORTBOW, GOLD_RING, EMERALD_RING, IRON_BAR, LOBSTER, CAKE, AWFUL_ANTHEM, GOOD_ANTHEM, TREATY, NIB, PEN];
const BITS = "throne-of-miscellania:bits", AFFECTION = "throne-of-miscellania:affection";
const NATIVE_APPROVAL = "throne-of-miscellania:approval-native";
const APPROVAL = 72, AFFECTION_VARBIT = 73, AUDIENCE = 77, TRUSTED = 14606;
const QUEST_VARBITS = [APPROVAL, AFFECTION_VARBIT, AUDIENCE, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, TRUSTED];
/** The quest's saved bits: first set, flowers, formal, second set, bow, after the bow, third set, kiss, met, greeted, dance. */
const BIT = { S1: 7, FLOWERS: 1 << 3, FORMAL: 1 << 4, S2: 7 << 5, BOW: 1 << 8, AFTER_BOW: 1 << 9, S3: 7 << 10, KISS: 1 << 13, MET: 1 << 14, GREETED: 1 << 15, DANCE: 1 << 16 };
const UP_TO = {};
UP_TO.met = BIT.MET;
UP_TO.first = UP_TO.met | BIT.S1;
UP_TO.flowers = UP_TO.first | BIT.FLOWERS;
UP_TO.dance = UP_TO.flowers | BIT.DANCE;
UP_TO.formal = UP_TO.dance | BIT.FORMAL;
UP_TO.second = UP_TO.formal | BIT.S2;
UP_TO.bow = UP_TO.second | BIT.BOW;
UP_TO.afterBow = UP_TO.bow | BIT.AFTER_BOW;
UP_TO.third = UP_TO.afterBow | BIT.S3;
UP_TO.kiss = UP_TO.third | BIT.KISS;

const COURT = [2502, 3858, 1], HER_ROOM = [2502, 3866, 1], ETCETERIA = [2612, 3877, 1], HIS_ROOM = [2502, 3851, 1];
const VARGAS = { npc: 3668, by: [2501, 3860, 1], at: COURT }, ASTRID = { npc: 3667, by: [2502, 3868, 1], at: HER_ROOM };
const SIGRID = { npc: 765, by: [2613, 3878, 1], at: ETCETERIA }, BRAND = { npc: 3666, by: [2502, 3852, 1], at: HIS_ROOM };
const GHRIM = { npc: 3670, by: [2499, 3857, 1], at: [2499, 3858, 1] }, GUARD = { npc: 3669, by: [2505, 3856, 1], at: [2505, 3855, 1] };
const DERRIK = { npc: 3671, by: [2552, 3897, 0], at: [2552, 3896, 0] };
const HEIR = "I want to earn Princess Astrid's approval.";

/** Where a talk starts, with what, and what is picked at each menu. `use`: the item used on the NPC, by slot. */
const TALKS = {
  "the guard": { ...GUARD, picks: [] },
  "Vargas, the start": { ...VARGAS, picks: ["Yes.", HEIR] },
  "Astrid, the introduction": { ...ASTRID, stage: 10, bits: 0, picks: [] },
  "Astrid, archery": { ...ASTRID, stage: 10, bits: BIT.MET | 0b110, picks: ["Archery is a noble art!"] },
  "Astrid, the flowers": { ...ASTRID, stage: 10, bits: UP_TO.first, items: [FLOWERS], use: 0, picks: ["Yes"] },
  "Astrid, the formal introduction": { ...ASTRID, stage: 10, bits: UP_TO.dance, picks: [] },
  "Astrid, the bow": { ...ASTRID, stage: 10, bits: UP_TO.second, items: [SHORTBOW], use: 0, picks: ["Yes"] },
  "Astrid, after the bow": { ...ASTRID, stage: 10, bits: UP_TO.bow, picks: [] },
  "Astrid, the ring": { ...ASTRID, stage: 10, bits: UP_TO.kiss, items: [GOLD_RING], use: 0, picks: ["Yes", "Yes"] },
  "Ghrim, the anthem": { ...GHRIM, stage: 50, items: [AWFUL_ANTHEM], picks: ["How do I make peace with Etceteria?"] },
  "Sigrid, the good anthem": { ...SIGRID, stage: 60, items: [GOOD_ANTHEM], picks: [] },
  "Vargas, the treaty": { ...VARGAS, stage: 70, items: [TREATY], picks: ["Never mind."] },
  "Derrik, the nib": { ...DERRIK, stage: 80, items: [IRON_BAR], picks: ["I have a slightly strange request..."] },
  "Vargas, the pen": { ...VARGAS, stage: 80, items: [PEN], picks: ["Never mind."] },
  "Vargas, the ceremony": { ...VARGAS, stage: 90, attributes: { [NATIVE_APPROVAL]: 96 }, picks: [] },
};

const PRINCE = { "throne-of-miscellania:partner": 1 }, WON = { "throne-of-miscellania:trust": 1 }, MARRIED = { ...WON, "throne-of-miscellania:married": 1 };
const his = (bits, more = {}) => ({ ...BRAND, stage: 10, bits, picks: [], ...more, attributes: { ...PRINCE, ...more.attributes } });
const hers = (bits, more = {}) => ({ ...ASTRID, stage: 10, bits, picks: [], ...more });
const at = (place, stage, more = {}) => ({ ...place, stage, picks: [], ...more });
/** Her answers to the emotes: `emote` is the slot of the one that opens the talk. */
const [DANCE, BLOW_KISS] = [12, 17];

/** Every other talk of the quest before it is complete, and the other ways through those above. "*" picks a menu's first option. */
const MORE_TALKS = {
  "the guard, again": { ...GUARD, bits: BIT.GREETED, picks: [] },
  "the guard, to a stranger": { ...GUARD, done: ["fremennik_trials"], picks: [] },
  "Vargas, turned down": { ...VARGAS, picks: ["No."] },
  "Vargas, too early": { ...VARGAS, done: [], picks: ["Yes.", HEIR] },
  "Vargas, again": at(VARGAS, 10, { picks: ["Never mind."] }),
  "Vargas, another heir": at(VARGAS, 10, { bits: UP_TO.met, picks: ["I want to earn Prince Brand's approval instead.", "Yes, Your Majesty."] }),
  "Sigrid, before the quest": at(SIGRID, 0),
  "Brand, before the quest": at(BRAND, 0),
  "Astrid, before the quest": at(ASTRID, 0),
  "Ghrim, before the quest": at(GHRIM, 0),
  "Ghrim, the courtship": at(GHRIM, 10, { picks: ["What am I meant to be doing again?"] }),
  "Brand, the introduction": his(0),
  "Brand, a topic": his(BIT.MET | 0b110, { picks: ["*"] }),
  "Brand, another topic": his(BIT.MET | 0b110, { picks: ["[Random option]", "*"] }),
  "Brand, before the flowers": his(UP_TO.first),
  "Brand, the flowers": his(UP_TO.first, { items: [FLOWERS], use: 0, picks: ["Yes"] }),
  "Brand, more flowers": his(UP_TO.flowers, { items: [FLOWERS], use: 0 }),
  "Brand, the formal introduction": his(UP_TO.dance),
  "Brand, the cake": his(UP_TO.second, { items: [CAKE], use: 0, picks: ["Yes"] }),
  "Brand, more cake": his(UP_TO.bow, { items: [CAKE], use: 0 }),
  "Brand, after the cake": his(UP_TO.bow),
  "Brand, a ring too early": his(UP_TO.third, { items: [GOLD_RING], use: 0 }),
  "Brand, the ring": his(UP_TO.kiss, { items: [GOLD_RING], use: 0, picks: ["Yes", "Yes"] }),
  "Brand, a ring without a proposal": his(UP_TO.kiss, { items: [GOLD_RING], use: 0, picks: ["Yes", "No"] }),
  "Brand, the ring kept": his(UP_TO.kiss, { items: [GOLD_RING], use: 0, picks: ["Goodbye."] }),
  "Brand, something else": his(UP_TO.met, { items: [IRON_BAR], use: 0 }),
  "Brand, won": his(UP_TO.kiss, { stage: 20, attributes: WON, picks: ["*"] }),
  "Brand, engaged": his(UP_TO.kiss, { stage: 20, attributes: MARRIED, picks: ["*"] }),
  "Brand, not courted": at(BRAND, 10),
  "Brand, a gift though not courted": at(BRAND, 10, { items: [FLOWERS], use: 0 }),
  "Brand, a new anthem": at(BRAND, 50, { attributes: WON }),
  "Brand, the anthem lost": at(BRAND, 60, { attributes: WON }),
  "Astrid, a wrong answer": hers(BIT.MET | 0b110, { picks: ["*"] }),
  "Astrid, before the flowers": hers(UP_TO.first),
  "Astrid, the flowers kept": hers(UP_TO.first, { items: [FLOWERS], use: 0, picks: ["No"] }),
  "Astrid, more flowers": hers(UP_TO.flowers, { items: [FLOWERS], use: 0 }),
  "Astrid, another bow": hers(UP_TO.bow, { items: [SHORTBOW], use: 0 }),
  "Astrid, a ring too early": hers(UP_TO.third, { items: [GOLD_RING], use: 0 }),
  "Astrid, a ring without a proposal": hers(UP_TO.kiss, { items: [GOLD_RING], use: 0, picks: ["Yes", "No"] }),
  "Astrid, something else": hers(UP_TO.met, { items: [IRON_BAR], use: 0 }),
  "Astrid, the dance": hers(UP_TO.flowers, { emote: DANCE }),
  "Astrid, the kiss": hers(UP_TO.third, { emote: BLOW_KISS }),
  "Astrid, won": hers(UP_TO.kiss, { stage: 20, attributes: WON, picks: ["*"] }),
  "Astrid, engaged": hers(UP_TO.kiss, { stage: 20, attributes: MARRIED, picks: ["*"] }),
  "Astrid, not courted": at(ASTRID, 10, { attributes: PRINCE }),
  "Astrid, a gift though not courted": at(ASTRID, 10, { items: [FLOWERS], use: 0, attributes: PRINCE }),
  "Sigrid, for peace": at(SIGRID, 20),
  "Sigrid, waiting for the king": at(SIGRID, 30),
  "Sigrid, the old anthem": at(SIGRID, 40),
  "Sigrid, waiting for the anthem": at(SIGRID, 50),
  "Sigrid, the awful anthem": at(SIGRID, 50, { items: [AWFUL_ANTHEM] }),
  "Sigrid, after the treaty": at(SIGRID, 70, { items: [TREATY] }),
  "Ghrim, a new anthem": at(GHRIM, 50, { picks: ["*"] }),
  "Ghrim, the good anthem": at(GHRIM, 60, { items: [GOOD_ANTHEM], picks: ["*"] }),
  "Ghrim, the anthem lost": at(GHRIM, 60, { picks: ["*"] }),
  "Ghrim, after the treaty": at(GHRIM, 70, { picks: ["*"] }),
  "Ghrim, the pen": at(GHRIM, 80, { picks: ["*"] }),
  "Ghrim, support": at(GHRIM, 90, { picks: ["*"] }),
  "Vargas, the heir won": at(VARGAS, 20, { attributes: WON, picks: ["Never mind."] }),
  "Vargas, her terms": at(VARGAS, 30, { attributes: WON, picks: ["I think Prince Brand would make the best heir."] }),
  "Vargas, her terms again": at(VARGAS, 40, { attributes: WON, picks: ["Never mind."] }),
  "Vargas, no pen yet": at(VARGAS, 80, { attributes: WON, picks: ["Never mind."] }),
  "Vargas, the treaty signed": at(VARGAS, 90, { attributes: WON, picks: ["Never mind."] }),
  "Derrik, without a bar": at(DERRIK, 80, { picks: ["I have a slightly strange request..."] }),
};

const setup = () => h.setup([[2502, 3859], [2612, 3875], [2550, 3897], [2514, 3865], [2576, 3852], [3222, 3218]], { definitions: true });

/** A player as `talk` has them, without the talk begun. */
function actor(t, { at, stage = 0, items = [], bits = 0, done = ["fremennik_trials", "heroes_quest"], attributes = {} }) {
  const f = h.actor(t, { at, stage, items, done, attributes: { "account:onboarded": true, [BITS]: bits, ...attributes } });
  h.tick(f);
  return f;
}

const useOn = (f, npc, itemId, slot) => h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });

/** Starts the talk `talk` describes with an actor already there. */
async function start(f, talk) {
  const npc = h.spawn(f, talk.npc, talk.by);
  f.picks = [...talk.picks];
  if (talk.emote !== undefined) await send(f, widget(216, 2, { slot: talk.emote }));
  else if (talk.use === undefined) await h.talk(f, npc);
  else {
    await useOn(f, npc, talk.items[talk.use], talk.use);
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  }
  assert.ok(h.shown(f), "the talk opened");
  return npc;
}

async function begin(t, talk) {
  const f = actor(t, talk);
  readyToTeleport(f);
  await start(f, talk);
  return f;
}

/** The talk's next pick, as the open menu has it. */
const nextPick = (f, options) => (f.picks[0] === "*" ? options[0] : f.picks[0]);

/** The client's answer to what is on screen: the menu's next pick, or the box's continue. */
function answer(f) {
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  if (menu) return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: menu.options.indexOf(nextPick(f, menu.options)) + 1 };
  return { type: "dialogue_continue", widgetId: box(f)[0] << 16, childIndex: -1 };
}

/** Continues the box, or answers the menu with the next pick. False once the talk is over. */
async function step(f) {
  const shown = h.shown(f);
  if (!shown) return false;
  if (shown.who !== "menu") await h.continueLine(f);
  else if (f.picks.length) {
    const pick = nextPick(f, shown.text.split("|"));
    f.picks.shift();
    await h.choose(f, pick);
  }
  else return false;
  return h.shown(f) !== null;
}

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const slots = (f) => f.player.getInventory().getItems().map((item) => item?.getId() ?? -1);
const items = (f) => TRACKED.map((id) => f.player.getInventory().getAmount(id));
/** What the quest's talks could have moved on. */
const progress = (f) => ({ stage: h.stage(f), bits: f.player.getAttribute(BITS), varbits: QUEST_VARBITS.map((id) => varbit(f, id)) });

/** The stage the client was last sent (varp 359). */
const shownStage = (f) => f.player.getPacketSender().getVarp(359);

/** Plays the open talk to its end: each box's words and menu, with `look(f)` as it was shown. */
async function play(f, look = progress) {
  const shown = [];
  do shown.push({ ...h.shown(f), saw: look(f) }); while (await step(f));
  return shown;
}

module.exports = {
  h, AWAY, CLICKS, home, readyToTeleport, queuedLogout, each, box, send, widget, setup, actor, start, begin, answer, step, play, useOn, varbit, slots, items, progress, shownStage,
  TALKS, MORE_TALKS, NATIVE_APPROVAL, BIT, BITS, UP_TO, AFFECTION, APPROVAL, AFFECTION_VARBIT, AUDIENCE, TRUSTED, HEIR, VARGAS, ASTRID, SIGRID, BRAND, GHRIM, GUARD, DERRIK, COURT, HER_ROOM,
  FLOWERS, SHORTBOW, GOLD_RING, EMERALD_RING, IRON_BAR, LOBSTER, AWFUL_ANTHEM, GOOD_ANTHEM, TREATY, NIB, PEN,
};
