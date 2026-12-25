// What the current-affairs-* tests share: the quest's talks, each from its first box to its last, played with real packets
// by a real player on the real map with every plugin, and the state they could move on.
const assert = require("node:assert/strict");
const { h, AWAY, CLICKS, home, readyToTeleport, logout, each, box } = require("./tears-of-guthix-interrupts.cjs");

h.key = "current_affairs";
const [ARHEIN, HARRY, CATHERINE, HANS] = [3200, 3213, 14952, 3105];
const [COINS, CHARCOAL, TINY_NET, FORM, FORM2, SIGNED, BOWL, MAYOR, DUCK, COUPON] = [995, 973, 6674, 31327, 31328, 31329, 31330, 31331, 31805, 32085];
const TRACKED = [COINS, CHARCOAL, TINY_NET, FORM, FORM2, SIGNED, BOWL, MAYOR, DUCK, COUPON];
const CABINET = 58193, AQUARIUM = 10091;
const DOCKS = [2803, 3430, 0], OFFICE = [2826, 3454, 0], SHOP = [2831, 3444, 0], TANK = [2831, 3443];
const LUMBRIDGE = [3222, 3218];
const STAGE_VARP = 4956, ANSWER_VARP = 4957;

const ANSWERED = { "current-affairs:form-answers": "00200201" }, BOUGHT = { "current-affairs:kit-bought": true };
const CHAINED = { ...ANSWERED, ...BOUGHT, "current-affairs:mayor-chained": true };
const CHARTED = { ...CHAINED, "current-affairs:currents-charted": true };
/** The option of each question that `ANSWERED` holds. */
const ANSWERS = ["Pleasure.", "0", "Both.", "No.", "Partial.", "No.", "Less than a month.", "Falador."];

/** A click on an item in the pack, by its option. */
const use = (f, itemId, option) => h.dispatch(f, { type: "inventory_action", itemId, slot: slotOf(f, itemId), widgetId: 3214, option });
const slotOf = (f, itemId) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);

/** The quest's talks: where they start, with what, and what is picked at each menu. */
const TALKS = {
  "Arhein, the start": { npc: ARHEIN, at: DOCKS, stage: 0, picks: ["What's with the duck?", "Yes."] },
  "Arhein, the start turned down": { npc: ARHEIN, at: DOCKS, stage: 0, picks: ["What's with the duck?", "No."] },
  "Catherine, the form": { npc: CATHERINE, at: OFFICE, stage: 5, picks: [] },
  "the form filled in": { at: OFFICE, stage: 10, items: [FORM, CHARCOAL], start: (f) => use(f, FORM, "Fill-in"), picks: ANSWERS },
  "Catherine, the form handed in": { npc: CATHERINE, at: OFFICE, stage: 10, items: [FORM], attributes: ANSWERED, picks: ["Yes, I have it here."] },
  "Arhein, the mayor": { npc: ARHEIN, at: DOCKS, stage: 15, attributes: ANSWERED, picks: ["I need to find the Mayor of Catherby."] },
  "Harry, the kit": { npc: HARRY, at: SHOP, stage: 20, coins: 100, attributes: ANSWERED, picks: ["I'm here about the mayor.", "Yes."] },
  "Harry, the kit lost": { npc: HARRY, at: SHOP, stage: 20, attributes: { ...ANSWERED, ...BOUGHT }, picks: ["I'm here about the mayor."] },
  "Arhein, the chain": { npc: ARHEIN, at: DOCKS, stage: 20, items: [TINY_NET, MAYOR], attributes: { ...ANSWERED, ...BOUGHT }, picks: ["About the mayor..."] },
  "Catherine, the audit": { npc: CATHERINE, at: OFFICE, stage: 25, items: [TINY_NET, MAYOR], attributes: CHAINED, picks: ANSWERS },
  "Catherine, form 7r4-5h lost": { npc: CATHERINE, at: OFFICE, stage: 30, items: [TINY_NET, MAYOR], attributes: CHAINED, picks: [] },
  "Catherine, the signed form": { npc: CATHERINE, at: OFFICE, stage: 30, items: [TINY_NET, MAYOR, SIGNED], attributes: CHAINED, picks: [] },
  "Catherine, the by-law changed": { npc: CATHERINE, at: OFFICE, stage: 35, items: [TINY_NET, MAYOR], attributes: CHAINED, picks: [] },
  "Arhein, the duck": { npc: ARHEIN, at: DOCKS, stage: 35, items: [TINY_NET, MAYOR], attributes: CHAINED, picks: ["The by-law has been changed!"] },
  "Arhein, the duck lost": { npc: ARHEIN, at: DOCKS, stage: 40, items: [TINY_NET, MAYOR], attributes: CHAINED, picks: ["About that duck..."] },
  "Arhein, the end": { npc: ARHEIN, at: DOCKS, stage: 40, items: [TINY_NET, MAYOR, DUCK], attributes: CHARTED, picks: ["I've charted the currents!"] },
  "Arhein, the end without the mayor": { npc: ARHEIN, at: DOCKS, stage: 40, items: [TINY_NET, DUCK], attributes: CHARTED, picks: ["I've charted the currents!"] },
  "Arhein, after the quest": { otherPage: true, npc: ARHEIN, at: DOCKS, stage: 45, items: [DUCK], attributes: CHARTED, picks: ["I'm sorry, but I've lost the mayor."] },
};

const setup = () => h.setup([[2803, 3430], [2826, 3454], [2831, 3444], LUMBRIDGE], { definitions: true });

/** A player as `talk` has them, without the talk begun. */
function actor(t, talk) {
  const f = h.actor(t, {
    at: talk.at, stage: talk.stage, items: talk.items ?? [], done: ["pandemonium"],
    attributes: { "account:onboarded": true, "current-affairs:stage-v2": true, ...talk.attributes },
  });
  const { Item, Skill } = h.core, skills = f.player.getSkillManager();
  for (const [skill, level] of [[Skill.SAILING, 22], [Skill.FISHING, 10]]) skills.setMaxLevels(skill, level, false).setCurrentLevel(skill, level, false);
  if (talk.coins) f.player.getInventory().add(new Item(COINS, talk.coins), false);
  return f;
}

async function begin(t, talk) {
  const f = actor(t, talk);
  readyToTeleport(f);
  h.tick(f);
  f.picks = [...talk.picks];
  if (talk.start) await talk.start(f);
  else await h.talk(f, h.spawn(f, talk.npc, [talk.at[0] - 1, talk.at[1], talk.at[2]]));
  assert.ok(h.shown(f), "the talk opened");
  return f;
}

/** The client's answer to what is on screen: the menu's next pick, or the box's continue. */
function answer(f) {
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  if (menu) return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: menu.options.indexOf(f.picks[0]) + 1 };
  return { type: "dialogue_continue", widgetId: box(f)[0] << 16, childIndex: -1 };
}

/** Continues the box, or answers the menu with the talk's next pick. False once the talk is over. */
async function step(f) {
  const shown = h.shown(f);
  if (!shown) return false;
  if (shown.who !== "menu") await h.continueLine(f);
  else if (f.picks.length) await h.choose(f, f.picks.shift());
  else return false;
  return h.shown(f) !== null;
}

/** How many boxes and menus the talk has. */
const counts = new Map();
async function boxes(talk) {
  if (!counts.has(talk)) {
    counts.set(talk, await each(async (t) => {
      const f = await begin(t, talk);
      let count = 1;
      while (await step(f)) count++;
      return count;
    }));
  }
  return counts.get(talk);
}

/** The talk at its box `index`. */
async function atBox(t, talk, index) {
  const f = await begin(t, talk);
  for (let i = 0; i < index; i++) assert.ok(await step(f));
  return f;
}

/** How many of each of the quest's items the player has, in the pack or on the ground. */
const items = (f) => TRACKED.map((id) => f.player.getInventory().getAmount(id)
  + h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === id).reduce((sum, ground) => sum + ground.getItem().getAmount(), 0));
/** What the quest's talks could have moved on. */
function progress(f) {
  const { Skill } = h.core, sender = f.player.getPacketSender(), skills = f.player.getSkillManager();
  return {
    stage: h.stage(f), flags: sender.getVarp(STAGE_VARP), answers: sender.getVarp(ANSWER_VARP), saved: f.player.getAttribute("current-affairs:form-answers"),
    chained: f.player.getAttribute("current-affairs:mayor-chained"), asked: f.player.getAttribute("current-affairs:mayors-asked"),
    points: f.player.getAttribute("quest.points") ?? 0, xp: [Skill.SAILING, Skill.FISHING].map((skill) => skills.getExperience(skill)),
  };
}

module.exports = {
  h, AWAY, CLICKS, home, readyToTeleport, logout, each, box, setup, actor, begin, answer, step, boxes, atBox, items, progress, use, slotOf, TALKS, ANSWERS,
  ANSWERED, BOUGHT, CHAINED, CHARTED, ARHEIN, HARRY, CATHERINE, HANS, COINS, CHARCOAL, TINY_NET, FORM, FORM2, SIGNED, BOWL, MAYOR, DUCK, COUPON,
  TRACKED, CABINET, AQUARIUM, DOCKS, OFFICE, SHOP, TANK, LUMBRIDGE,
};
