// NPCs whose transcript says they give, sell or heal (DialogueHandouts.plugin.js): the condition answers and
// hand-outs, against the step ids in npc-dialogues.json.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const plugin = require("../plugins/npcs/DialogueHandouts.plugin.js");
const T = plugin._test;

const I = {
  POT_OF_FLOUR: 1933, SILK: 950, NEWSPAPER: 11169, TINDERBOX: 590, MIXED_FLOWERS: 2472, BUCKET: 1925, HUNTER_KIT: 11159,
  KEBAB: 1971, JUG_OF_WINE: 1993, CIDER: 5763, ELVEN_DAWN: 23948, BLOOD_PINT: 24774,
  COINS: 995, BEER: 1917, BEER_GLASS: 1919, WIZARDS_MIND_BOMB: 1907, ASGARNIAN_ALE: 1905, DWARVEN_STOUT: 1913,
  MEAT_PIE: 2327, STEW: 2003, MUSEUM_MAP: 11184, SECURITY_BOOK: 9003, KING_WORM: 2162,
};
class Item { constructor(id, amount) { this.id = id; this.amount = amount; } }
const HITPOINTS = { name: "hitpoints" };
T.setApi({ core: { Item, ItemIdentifiers: I, Skill: { HITPOINTS } } });

function player({ coins = 0, glasses = 0, hp = 10, maxHp = 50, items = [] } = {}) {
  const held = new Map();
  const add = (id, n) => held.set(id, (held.get(id) ?? 0) + n);
  if (coins) add(I.COINS, coins);
  if (glasses) add(I.BEER_GLASS, glasses);
  for (const id of items) add(id, 1);
  let current = hp;
  const messages = [];
  const attributes = new Map();
  return {
    held, messages,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (text) => messages.push(text),
    getInventory: () => ({
      getAmount: (id) => held.get(id) ?? 0,
      contains: (id) => (held.get(id) ?? 0) > 0,
      deleteNumber: (id, n) => held.set(id, Math.max(0, (held.get(id) ?? 0) - n)),
      forceAdd: (_p, item) => add(item.id, item.amount),
      getFreeSlots: () => 28 - [...held.values()].filter((n) => n > 0).length,
    }),
    getEquipment: () => ({ contains: () => false }),
    getBanks: () => [],
    getSkillManager: () => ({
      getMaxLevel: () => maxHp,
      getCurrentLevel: () => current,
      setCurrentLevel: (_s, level) => { current = level; },
    }),
    hp: () => current,
  };
}

const at = (page, variant = "standard-dialogue") => ({ playing: { page, variant } });
const condition = (p, page, text, stepId) => T.answerCondition({ player: p, text, stepId, ...at(page) });
const action = (p, page, step, kind) => {
  const event = { player: p, step, text: step.text, stepId: step.id, handled: false, ...at(page), ...(kind ? { kind } : {}) };
  T.onAction(event);
  return event;
};

test("every page, step id and condition named here is in the dialogue dump", () => {
  const dump = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-dialogues.json"), "utf8"));
  for (const page of [...T.PUBS.keys(), ...T.HEALS.keys(), ...T.SCRIPTED.keys(), "Information clerk", "Lumbridge Guide", "Gnome woman"]) {
    assert.ok(dump[page], page);
  }
  const pageText = (page) => JSON.stringify(dump[page]);
  for (const id of ["prJy2t", "SEVAB_"]) assert.ok(JSON.stringify(dump).includes(`"id":"${id}"`), id);
  for (const [page, id] of [["Information clerk", "bU8ZZL"], ["Information clerk", "XVrZwL"], ["Information clerk", "SBlG_X"],
    ["Lumbridge Guide", "LD-Lcq"], ["Lumbridge Guide", "LJLRfA"], ["Gnome woman", "cWfr94"]]) {
    assert.ok(pageText(page).includes(`"id":"${id}"`), `${page} ${id}`);
  }
  for (const [page, { conditions, steps }] of T.SCRIPTED) {
    for (const id of [...Object.keys(conditions), ...Object.keys(steps)]) assert.ok(pageText(page).includes(`"id":"${id}"`), `${page} ${id}`);
  }
});

test("coin conditions read the transcripts' wordings", () => {
  const read = (text, amount) => T.coinTest(text)(amount);
  assert.equal(read("If the player does not have two coins:", 1), true);
  assert.equal(read("If the player does not have two coins:", 2), false);
  assert.equal(read("If the player has 3 or more coins:", 3), true);
  assert.equal(read("If the player has at least 16 coins:", 15), false);
  assert.equal(read("If the player doesn't have two coins in their inventory:", 5), false);
  assert.equal(read("If the player does have at least 10 coins:", 10), true);
  assert.equal(read("If the player has less than 6 coins:", 5), true);
  assert.equal(read("If the player has more than 2,000 coins in their inventory:", 2001), true);
  assert.equal(read("If the player has 2,000 coins or fewer in their inventory:", 2001), false);
  assert.equal(read("With 2 gp:", 2), true);
  assert.equal(read("Without 1 coin:", 0), true);
  assert.equal(T.coinTest("If the player has completed Goblin Diplomacy"), null);
});

test("the Jolly Boar sells a beer for two coins, and refuses only players without them", () => {
  const page = "Bartender (Jolly Boar Inn)";
  const rich = player({ coins: 10 });
  assert.equal(condition(rich, page, "If the player does not have two coins:", "byW9Fc"), false);
  const event = action(rich, page, { type: "action", action: "receive", text: "beer", id: "vJemoi" });
  assert.equal(event.handled, true);
  assert.equal(rich.held.get(I.BEER), 1);
  assert.equal(rich.held.get(I.COINS), 8);
  assert.equal(condition(player({ coins: 1 }), page, "If the player does not have two coins:", "byW9Fc"), true);
});

test("pub conditions are left alone outside the default talk (the barcrawl's are the quest's)", () => {
  assert.equal(T.answerCondition({ player: player({ coins: 10 }), text: "If the player has 2 coins:", ...at("Bartender (Rusty Anchor Inn)", "treasure-trails-easy") }), null);
  assert.equal(condition(player({ coins: 10 }), "Some other page", "If the player has 2 coins:"), null);
});

test("the Rising Sun barmaids sell at 3 coins and buy back empty glasses at 2 each", () => {
  const p = player({ coins: 5, glasses: 3 });
  assert.equal(condition(p, "Emily", "If the player does not have any empty beer glasses in their inventory:"), false);
  assert.equal(condition(p, "Emily", "If the player has two or more empty beer glasses in their inventory:"), true);
  action(p, "Kaylee", { type: "action", action: "receive", text: "a Wizard's mind bomb", id: "HdmZhe" });
  assert.equal(p.held.get(I.WIZARDS_MIND_BOMB), 1);
  assert.equal(p.held.get(I.COINS), 2);
  action(p, "Kaylee", { type: "action", text: "All empty beer glasses are removed from the player's inventory.", id: "wJMf6s" });
  action(p, "Kaylee", { type: "action", action: "receive", text: "2 coins per empty beer glass", id: "0Iu3I4" });
  assert.equal(p.held.get(I.BEER_GLASS), 0);
  assert.equal(p.held.get(I.COINS), 8);
  // A second "2 coins" with no glass handed over pays nothing.
  action(p, "Kaylee", { type: "action", action: "receive", text: "2 coins", id: "6Al77j" });
  assert.equal(p.held.get(I.COINS), 8);
});

test("Megan pours once though her transcript says it twice; the Khazard barman's message sells it", () => {
  const megan = player({ coins: 5 });
  action(megan, "Megan", { type: "message", text: "Megan has given you a beer.", id: "nj__7s" }, "message");
  action(megan, "Megan", { type: "action", action: "receive", text: "beer", id: "RMp8aC" });
  assert.equal(megan.held.get(I.BEER), 1);
  assert.equal(megan.held.get(I.COINS), 3);
  const khazard = player({ coins: 5 });
  action(khazard, "Khazard Barman", { type: "message", text: "The barman gives you a beer in exchange for two coins.", id: "rrtfiM" }, "message");
  assert.equal(khazard.held.get(I.BEER), 1);
});

test("monks heal 2 + 20% and Abbot Langley 4 + 12%, never above the maximum", () => {
  const p = player({ hp: 10, maxHp: 50 });
  action(p, "Monk", { type: "action", action: "heal", text: "Player is healed.", id: "prJy2t" });
  assert.equal(p.hp(), 22);
  action(p, "Abbot Langley", { type: "message", text: "...", id: "SEVAB_" }, "message");
  assert.equal(p.hp(), 32);
  const nearlyFull = player({ hp: 49, maxHp: 50 });
  action(nearlyFull, "Monk", { type: "action", action: "heal", text: "Player is healed.", id: "prJy2t" });
  assert.equal(nearlyFull.hp(), 50);
});

test("the museum clerk has no Kudos reward to give, and hands over his map", () => {
  const p = player();
  assert.equal(condition(p, "Information clerk", "If the information clerk has rewards for the player:", "bU8ZZL"), false);
  assert.equal(condition(p, "Information clerk", "If the information clerk does not have any rewards for the player:", "XVrZwL"), true);
  action(p, "Information clerk", { type: "action", action: "receive", text: "museum map", id: "SBlG_X" });
  assert.equal(p.held.get(I.MUSEUM_MAP), 1);
});

test("the Lumbridge Guide gives a security book once; a gnome woman's worm is a king worm", () => {
  const p = player();
  assert.equal(condition(p, "Lumbridge Guide", "If the player doesn't have a security book yet:", "LD-Lcq"), true);
  action(p, "Lumbridge Guide", { type: "action", action: "receive", text: "security book", id: "LJLRfA" });
  assert.equal(p.held.get(I.SECURITY_BOOK), 1);
  assert.equal(condition(p, "Lumbridge Guide", "If the player doesn't have a security book yet:", "LD-Lcq"), false);
  const event = action(p, "Gnome woman", { type: "message", text: "The gnome gives you a worm", id: "cWfr94" }, "message");
  assert.equal(p.held.get(I.KING_WORM), 1);
  assert.deepEqual(event.box, { items: [I.KING_WORM] });
});

test("Aggie fines an insult 5 or 20 coins, or a pot of flour, by what you carry", () => {
  const cond = (p, id) => condition(p, "Aggie", "", id);
  const fifty = player({ coins: 50 });
  assert.equal(cond(fifty, "2FpbvQ"), true);
  assert.equal(cond(fifty, "b-i7IK"), false);
  action(fifty, "Aggie", { type: "message", text: "...", id: "ZgmmGS" }, "message");
  assert.equal(fifty.held.get(I.COINS), 45);
  const broke = player({ coins: 3, items: [I.POT_OF_FLOUR] });
  assert.equal(cond(broke, "2FpbvQ"), false);
  assert.equal(cond(broke, "N62aqF"), true);
  action(broke, "Aggie", { type: "message", text: "...", id: "KCH5mX" }, "message");
  assert.equal(broke.held.get(I.POT_OF_FLOUR), 0);
});

test("the silk trader and the Flower Girl charge their prices", () => {
  const p = player({ coins: 20 });
  action(p, "Silk trader", { type: "action", action: "receive", text: "Silk", id: "NirMRI" });
  action(p, "Flower Girl", { type: "action", action: "receive", text: "mixed flowers", id: "3BZDDw" });
  assert.equal(p.held.get(I.SILK), 1);
  assert.equal(p.held.get(I.MIXED_FLOWERS), 1);
  assert.equal(p.held.get(I.COINS), 3);
  // Without the coins nothing changes hands.
  action(p, "Flower Girl", { type: "action", action: "receive", text: "mixed flowers", id: "3BZDDw" });
  assert.equal(p.held.get(I.MIXED_FLOWERS), 1);
});

test("one Hunter kit per player, from either expert; Fritz's bucket moves him on to his later talk", () => {
  const p = player();
  assert.equal(condition(p, "Hunting expert", "", "MlYQUf"), true);
  action(p, "Hunting expert", { type: "message", text: "...", id: "CWHR-2" }, "message");
  assert.equal(p.held.get(I.HUNTER_KIT), 1);
  assert.equal(condition(p, "Hunting expert (Rellekka Hunter area)", "", "wGdCQE"), false);
  assert.equal(condition(p, "Hunting expert (Rellekka Hunter area)", "", "O57vBG"), true);
  const pages = [{ page: "Fritz the Glassblower" }];
  assert.equal(T.selectVariant({ player: p, pages }), null);
  action(p, "Fritz the Glassblower", { type: "action", action: "receive", text: "bucket", id: "sC8-cm" });
  assert.equal(p.held.get(I.BUCKET), 1);
  assert.deepEqual(T.selectVariant({ player: p, pages }), { page: "Fritz the Glassblower", variant: "subsequent-dialogue-after-discussing-glassmaking" });
});

test("Keldagrim's 'With 2 gp' pubs and Eira's menu sell at their prices", () => {
  const p = player({ coins: 30 });
  assert.equal(condition(p, "Barmaid", "With 20 gp:"), true);
  action(p, "Barmaid", { type: "action", action: "receive", text: "stew", id: "XTQqay" });
  action(p, "Eira", { type: "action", action: "receive", text: "a glass of Elven dawn", id: "H0CA94" });
  assert.equal(p.held.get(I.STEW), 1);
  assert.equal(p.held.get(I.ELVEN_DAWN), 1);
  assert.equal(p.held.get(I.COINS), 4);
});
