// The talks, boxes and menus of In Aid of the Myreque as a player starts them: what the stale-lines and chat-heads tests share.
const assert = require("node:assert/strict");
const { h, actor, send, VARBIT } = require("./in-aid-of-the-myreque-interrupts.cjs");

const I = new Proxy({}, { get: (_, name) => h.core.ItemIdentifiers[name] });
const GATE = [3484, 3242, 0], STORE = [3516, 3241, 0], HOLLOWS = [3512, 9841, 0], CELLAR = [3493, 9630, 0], TEMPLE = [3440, 9896, 0];
const TITHE = { [VARBIT.BLOOD_TITHE]: 1 };
/** NPC ids are the world's (multinpcs), placed beside the player. */
const npc = (id, clickType = 1) => ({ npc: id, clickType });
const loc = (id, x, y, clickType = 1) => ({ loc: id, x, y, clickType });
const use = (item, id) => ({ use: item, npc: id });

/** Talk -> the player, what they click, the menus' picks, and the line it is left alone from on (a held scene has its own tests). */
const TALKS = {
  "Veliaf's job": [{ stage: 0, at: HOLLOWS }, npc(9620), ["Yes."]],
  "Veliaf's job, turned down": [{ stage: 0, at: HOLLOWS }, npc(9620), ["No."]],
  "Veliaf, asked again": [{ stage: 20, at: HOLLOWS }, npc(9620), []],
  "Radigad, before": [{ stage: 20, at: HOLLOWS }, npc(9626), []],
  "Ivan, before": [{ stage: 20, at: HOLLOWS }, npc(9630), []],
  "Florin at the gate": [{ stage: 20, at: GATE }, npc(4454), ["What is this place?", "Why would I want your food?", "Okay, goodbye."]],
  "Florin after the chest": [{ stage: 40, at: GATE }, npc(4454), ["Are there any 'out of the way' places here?", "I'd best be off."]],
  "Razvan after the chest": [{ stage: 50, at: GATE }, npc(4468), ["Are there any 'out of the way' places here?", "What do you do here?"]],
  "Vasile, clearing the inn": [{ stage: 100, at: GATE }, npc(4467), ["What do you do here?", "I'd best be off."]],
  "Aurel's refusal to trade": [{ stage: 60, at: STORE }, npc(4445, "Trade"), []],
  "Aurel's roof and walls": [{ stage: 110, at: STORE }, npc(4445), ["I'd like to help fix up the town.", "I'd best be off."]],
  "Aurel's stock": [{ stage: 160, at: STORE }, npc(4445), ["What should I do now?", "What do you think of your town?"]],
  "Aurel's full crate": [{ stage: 165, at: STORE, items: () => [I.CRATE], vars: { [VARBIT.CRATE_AXES]: 10, [VARBIT.CRATE_FOOD]: 10, [VARBIT.CRATE_TINDERBOXES]: 3 } }, npc(4445), []],
  "a lost crate": [{ stage: 165, at: STORE }, npc(4445), ["What should I do now?"]],
  "Cornelius' answer": [{ stage: 170, at: GATE }, npc(6214), ["What should I do now?", "I'd best be off."]],
  "Cornelius' new job": [{ stage: 190, at: GATE }, npc(6214), ["What should I do now?"], /gets changed into/],
  "Razvan and the furnace": [{ stage: 200, at: GATE }, npc(4468), ["What should I do now?", "Why does everyone stay in this town?"]],
  "a townsperson after the fire": [{ stage: 230, at: GATE, vars: TITHE }, npc(4468), ["Who's Gadderanks?", "What should I do now?"]],
  "Gadderanks' tithe": [{ stage: 230, at: STORE, vars: TITHE }, npc(6218), []],
  "a juvinate at the tithe": [{ stage: 230, at: STORE, vars: TITHE }, npc(6216), []],
  "Wiskit": [{ stage: 230, at: STORE, vars: TITHE }, npc(4479), []],
  "the store's Veliaf": [{ stage: 280, at: STORE, vars: { [VARBIT.BLOOD_TITHE]: 2 } }, npc(4479), [], /heads back to the Hollows/],
  "a lost Gadderhammer": [{ stage: 280, at: STORE, vars: { [VARBIT.WARHAMMER_GIVEN]: 1, [VARBIT.BLOOD_TITHE]: 3 }, items: () => [[I.COINS, 3000]] }, npc(4445), ["I've lost Gadderanks' Warhammer.", "Okay, I'll pay 3000 coins for the hammer."]],
  "a waiting Gadderhammer": [{ stage: 280, at: STORE, vars: { [VARBIT.WARHAMMER_GIVEN]: 0, [VARBIT.BLOOD_TITHE]: 3 } }, npc(4445), []],
  "Veliaf in the Hollows": [{ stage: 280, at: HOLLOWS, vars: { [VARBIT.BLOOD_TITHE]: 3 } }, npc(9620), ["Tell me more about Ivandis.", "What do I need to do now?"]],
  "Radigad told": [{ stage: 290, at: HOLLOWS, vars: { [VARBIT.BLOOD_TITHE]: 3 } }, npc(9626), []],
  "Polmafi told": [{ stage: 290, at: HOLLOWS, vars: { [VARBIT.BLOOD_TITHE]: 3 } }, npc(9628), []],
  "Ivan not ready": [{ stage: 290, at: HOLLOWS, vars: { [VARBIT.BLOOD_TITHE]: 3 } }, npc(9630), []],
  "Ivan ready": [{ stage: 300, at: HOLLOWS, vars: { [VARBIT.BLOOD_TITHE]: 3 } }, npc(9630), []],
  "a sickle for Ivan": [{ stage: 300, at: HOLLOWS, items: () => [I.SILVER_SICKLE], vars: { [VARBIT.BLOOD_TITHE]: 3 } }, () => use(I.SILVER_SICKLE, 9630), []],
  "food for Ivan": [{ stage: 300, at: HOLLOWS, items: () => [[I.SALMON, 3]], vars: { [VARBIT.BLOOD_TITHE]: 3 } }, () => use(I.SALMON, 9630), ["Yes, I'll offer all of this food item in my inventory to Ivan."]],
  "Drezel": [{ stage: 315, at: TEMPLE }, npc(9805), ["Veliaf told me about Ivandis.", "Is there somewhere that I might get more information on Ivandis?", "The lives of those pitiful few left in Morytania could rest on this!"]],
  "Drezel again": [{ stage: 340, at: TEMPLE }, npc(9805), ["Veliaf told me about Ivandis.", "Is there somewhere that I might get more information on Ivandis?", "The lives of those pitiful few left in Morytania could rest on this!"]],
  "a lost library key": [{ stage: 350, at: TEMPLE }, npc(9805), []],
  "Veliaf in Burgh, before the tomb": [{ stage: 360, at: CELLAR }, npc(8277), ["Do you know where Ivandis' tomb could be?"]],
  "Veliaf in Burgh, the tomb": [{ stage: 380, at: CELLAR }, npc(8277), ["I think I've found Ivandis' tomb."]],
  "Veliaf in Burgh, the mould": [{ stage: 390, at: CELLAR }, npc(8277), ["Do you know what the rod does?"]],
  "Veliaf in Burgh, the silvthrill rod": [{ stage: 400, at: CELLAR, items: () => [I.SILVTHRILL_ROD_2] }, npc(8277), []],
  "the silvthrill rod on Veliaf": [{ stage: 400, at: CELLAR, items: () => [I.SILVTHRILL_ROD_2] }, () => use(I.SILVTHRILL_ROD_2, 8277), []],
  "the Rod of Ivandis": [{ stage: 420, at: CELLAR, items: () => [I.ROD_OF_IVANDIS_10_] }, npc(8277), []],
  "Radigad in Burgh": [{ stage: 360, at: CELLAR }, npc(8283), []],
  "Polmafi in Burgh": [{ stage: 360, at: CELLAR }, npc(8286), []],
  "the roof": [{ stage: 140, at: [3515, 3239, 2], items: () => [I.HAMMER, [I.PLANK, 3], [I.STEEL_NAILS, 12]] }, loc(12751, 3515, 3240), []],
  "the pile outside": [{ stage: 110, at: [3490, 3226, 0], items: () => [I.BUCKET_OF_RUBBLE] }, loc(12749, 3489, 3227, 2), []],
};

/** `watch` sees the player before the talk starts. */
async function open(t, [config, what, , until], watch = null) {
  const target = typeof what === "function" ? what() : what;
  const f = actor(t, { ...config, items: config.items?.() ?? [] });
  watch?.(f.player);
  if (target.npc !== undefined) {
    const here = f.player.getLocation();
    f.talker = h.spawn(f, target.npc, [here.getX() + 1, here.getY(), here.getZ()]);
    f.talker.getMovementQueue().setBlockMovement?.(true);
    if (target.use) {
      const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === target.use);
      await send(f, { type: "item_on_npc", targetIndex: f.talker.getIndex(), itemId: target.use, slot, widgetId: 149 << 16 });
    } else {
      const actions = (f.talker.getCurrentDefinition?.(f.player) ?? f.talker.getDefinition()).getActions();
      const clickType = typeof target.clickType === "string" ? actions.indexOf(target.clickType) + 1 : target.clickType;
      await send(f, { type: "npc_option", index: f.talker.getIndex(), clickType });
    }
  } else await send(f, { type: "object_option", id: target.loc, x: target.x, y: target.y, clickType: target.clickType });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f), `nothing opened: ${JSON.stringify(f.messages.slice(-3))}`);
  f.until = until;
  return f;
}

/** Continues the line on screen, or picks the menu's next option; false when the talk is over. */
async function goOn(f, picks) {
  const line = h.shown(f);
  if (!line) return false;
  if (line.who !== "menu") await h.continueLine(f);
  else {
    const at = picks.findIndex((pick) => line.text.split("|").includes(pick));
    if (at < 0) return false;
    await h.choose(f, picks.splice(at, 1)[0]);
  }
  const now = h.shown(f);
  return !!now && !(f.until?.test(now.text));
}

module.exports = { TALKS, open, goOn };
