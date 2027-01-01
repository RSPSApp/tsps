// Run after `yarn build`: node --test tests/gridmaster-perks.test.cjs
// Grid Master's perks apply the league relic effects of the same names.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");
const GridCommon = require("../plugins/modes/gridmaster/Common.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const Relics = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
const ArcaneGrimoire = require("../plugins/modes/leaguerelics/ArcaneGrimoire.LeagueRelics");

const SPELLBOOKS = { NORMAL: "NORMAL", ANCIENT: "ANCIENT", LUNAR: "LUNAR", ARCEUUS: "ARCEUUS" };
const handlers = new Map();
const itemActions = new Map();
const prompts = new WeakMap();
const api = {
  core: {
    CacheDefinitions,
    MagicSpellbook: {
      ...SPELLBOOKS,
      changeSpellbook(player, book, _bypass, message) {
        player.setSpellbook(book);
        player.sendMessage(message);
        return true;
      },
    },
    SpellbookLocks: { spellbookLockedRefusal: () => null },
  },
  getPluginConfig: (key, fallback) => (key === "GridMaster:enabled" ? true : fallback),
  setWorldProfile: () => {},
  onCustomEvent: (name, handler) => handlers.set(name, handler),
  emitCustomEvent: (name, payload) => handlers.get(name)?.(payload),
  onItemAction: (name, actions) => itemActions.set(name, actions),
  persistAttribute: () => {},
  sendMultiChatboxPrompt: (player, title, ...pairs) => {
    const options = [];
    for (let index = 0; index < pairs.length; index += 2) options.push({ text: pairs[index], callback: pairs[index + 1] });
    prompts.set(player, { title, options });
    return true;
  },
};

let grid;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GridCommon.init(api);
  Relics.init(api);
  api.onCustomEvent("gridmaster:relics", Grid.relicsQuery);
  ArcaneGrimoire(api);
  grid = Data.load(CacheDefinitions);
});

/** A Grid Master character that has claimed the rewards of these names. */
function claimed(...names) {
  const slots = {};
  for (const name of names) {
    const slot = grid.slots.findIndex((rewards, index) => !(index in slots) && rewards.some((reward) => reward.name === name));
    assert.notEqual(slot, -1, name);
    slots[slot] = grid.slots[slot].findIndex((reward) => reward.name === name) + 1;
  }
  const attributes = new Map([[Grid.STATE_ATTRIBUTE, { claimed: slots, progress: {} }]]);
  let spellbook = SPELLBOOKS.NORMAL;
  const messages = [];
  return {
    messages,
    isPlayer: () => true,
    getProfile: () => "gridmaster",
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSpellbook: () => spellbook,
    setSpellbook: (book) => { spellbook = book; },
    sendMessage: (message) => messages.push(message),
  };
}

/** Perks with no league relic effect to take (docs/gridmaster.md would list them as not built). */
const NOT_BUILT = [];
/** The five Perks.GridMaster builds itself. */
const OWN = ["bottomless-brew", "exposure", "minimum-potential", "rune-saviour", "spiky-aura"];

test("every perk reward is a league relic's effect, but those listed as not built", () => {
  const effects = Object.values(Relics.data.effects).flatMap((effect) => [effect?.key, ...(effect?.aliases ?? [])]);
  const perks = [...new Set(grid.slots.flat().filter((reward) => reward.relic).map((reward) => Grid.relicKey(reward.name)))];
  assert.equal(perks.length, 23);
  assert.deepEqual(perks.filter((key) => !effects.includes(key) && !OWN.includes(key)).sort(), NOT_BUILT);
});

test("a claimed perk's effect is on, whichever league lists it; others are off", () => {
  const player = claimed("Golden God", "Farmer's Fortune");
  const effect = (name) => Relics.data.effects[name];
  assert.equal(Relics.effectActive(player, effect("goldenGod")), true);
  assert.equal(Relics.effectActive(player, effect("farmersFortune")), true, "Trailblazer Reloaded's");
  assert.equal(Relics.effectActive(player, effect("dodgyDeals")), false);
  assert.equal(Relics.hasRelic(player, "golden-god"), true);
  assert.equal(Relics.effectLeague(player), 5);
});

test("before claiming, and for a main character, no perk applies", () => {
  const fresh = claimed();
  assert.equal(Relics.effectActive(fresh, Relics.data.effects.goldenGod), false);
  const main = { isPlayer: () => true, getProfile: () => "main", getAttribute: () => undefined };
  assert.equal(Relics.gridPerks(main), null);
  assert.equal(Relics.effectLeague(main), null);
});

test("the perks that hand out items name them in their relic", () => {
  for (const [key, count] of [["power-miner", 1], ["lumberjack", 1], ["animal-wrangler", 1], ["bank-heist", 1], ["total-recall", 1], ["grimoire", 1], ["friendly-forager", 1], ["fairys-flight", 1], ["bankers-note", 1]]) {
    const relic = Relics.catalog(5).tiers.flatMap((tier) => tier.relics).find((entry) => entry.key === key);
    assert.equal(relic?.grants?.length, count, key);
  }
});

const Perks = require("../plugins/modes/gridmaster/Perks.GridMaster");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");

function perkApi(reflectable = true) {
  GridCommon.init({ ...api, core: {
    CacheDefinitions, ItemDefinition,
    HitDamage: class { constructor(damage) { this.damage = damage; } markReflected() { return this; } setSource() { return this; } },
    HitMask: { RED: 1 },
    CombatFactory: { canReceiveRecoil: () => reflectable },
  } });
}

test("Bottomless Brew keeps a dose, but not of the Wiki's exceptions or without the perk", () => {
  perkApi();
  const ask = (player, name) => { const dose = { player, name, keep: false }; Perks.keepDose(dose); return dose.keep; };
  assert.equal(ask(claimed("Bottomless Brew"), "Saradomin brew"), true);
  assert.equal(ask(claimed("Bottomless Brew"), "Guthix rest"), false);
  // Beverages (registerDrink: ales, tea, rum) are not kept: the brew keeps only the potions (Wiki: Bottomless Brew).
  const drink = { player: claimed("Bottomless Brew"), name: "Asgarnian ale", sipped: false, beverage: true, keep: false };
  Perks.keepDose(drink);
  assert.equal(drink.keep, false, "a beverage keeps no dose");
  // A potion kept to one area is still a potion: it is not sipped for tracking, but the brew keeps its dose.
  const areaPotion = { player: claimed("Bottomless Brew"), name: "Super restore", sipped: false, beverage: false, keep: false };
  Perks.keepDose(areaPotion);
  assert.equal(areaPotion.keep, true, "a potion with an area keeps its dose");
  assert.equal(ask(claimed(), "Saradomin brew"), false);
  const dose = { player: claimed("Bottomless Brew"), name: "Super restore", keep: false };
  Perks.keepDose(dose);
  assert.equal(dose.keptLine, "Bottomless Brew prevents your potion from being consumed.", "as recorded");
});

test("Minimum Potential lifts a hit of 0-4 to 5 and leaves others; Exposure adds half to a special", () => {
  perkApi();
  const hit = (perk, damage, special = false, maximum = 40) => {
    const event = { attacker: { ...claimed(perk), isSpecialActivated: () => special }, damage, maximum };
    Perks.rolled(event);
    return event.damage;
  };
  assert.equal(hit("Minimum Potential", 0), 5);
  assert.equal(hit("Minimum Potential", 4), 5);
  assert.equal(hit("Minimum Potential", 12), 12);
  assert.equal(hit("Minimum Potential", 0, false, 0), 0, "nothing to roll");
  const random = Math.random;
  try {
    Math.random = () => 0.1;
    assert.equal(hit("Exposure", 21, true), 31);
    assert.equal(hit("Exposure", 21, false), 21);
    Math.random = () => 0.9;
    assert.equal(hit("Exposure", 21, true), 21);
  } finally {
    Math.random = random;
  }
});

test("Rune Saviour: runes are not needed, magic charges are kept, other items and charges are not", () => {
  perkApi();
  const player = claimed("Rune Saviour");
  const bypass = (name) => { const event = { player, runeId: CacheDefinitions.getObjId(name), bypass: null }; Perks.noRunes(event); return event.bypass; };
  assert.equal(bypass("firerune"), true);
  assert.equal(bypass("bronze_arrow"), null);
  const charge = (magic) => { const request = { player, magic, skip: false }; Perks.keepCharge(request); return request.skip; };
  assert.equal(charge(true), true);
  assert.equal(charge(undefined), false);
});

test("Spiky Aura reflects a quarter of the damage taken, rounded up, unless the attacker is immune", () => {
  const taken = (damage, reflectable = true) => {
    perkApi(reflectable);
    const reflected = [];
    const attacker = { getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => reflected.push(hit.damage) }) }) };
    Perks.reflect({ attacker, target: claimed("Spiky Aura"), hit: { getTotalDamage: () => damage } });
    return reflected;
  };
  assert.deepEqual(taken(21), [6]);
  assert.deepEqual(taken(0), []);
  assert.deepEqual(taken(21, false), []);
});

test("the Arcane grimoire works for a Grid Master character; a main character is refused", () => {
  const actions = itemActions.get(Relics.data.effects.arcaneGrimoire.item);
  assert.ok(actions);
  const player = claimed("Grimoire");
  assert.equal(actions["Change Spellbook"]({ player }), true);
  const prompt = prompts.get(player);
  assert.equal(prompt.title, "Choose a spellbook");
  assert.deepEqual(prompt.options.map((option) => option.text), ["Ancient", "Lunar", "Arceuus", "Cancel"]);
  prompt.options[0].callback(player, 0, "Ancient");
  assert.equal(player.getSpellbook(), SPELLBOOKS.ANCIENT);
  assert.equal(player.messages.at(-1), "The <col=20c2fe>Arcane grimoire</col> refreshes your memory of the <col=20c2fe>Ancient</col> spellbook.");
  assert.equal(player.getAttribute("league:grimoire-previous-spellbook"), "NORMAL");
  assert.equal(actions["Check Previous"]({ player }), true);
  assert.equal(player.messages.at(-1), "Your previous spellbook was the Standard spellbook.");
  assert.equal(actions["Previous Spellbook"]({ player }), true);
  assert.equal(player.getSpellbook(), SPELLBOOKS.NORMAL);
  assert.equal(player.messages.at(-1), "The <col=20c2fe>Arcane grimoire</col> refreshes your memory of the <col=20c2fe>standard</col> spellbook.");

  const main = { isPlayer: () => true, getProfile: () => "main", messages: [], sendMessage(text) { this.messages.push(text); } };
  assert.equal(actions["Change Spellbook"]({ player: main }), true);
  assert.equal(main.messages.at(-1), "Only a league character can use the grimoire.");
  assert.equal(prompts.get(main), undefined);
});
