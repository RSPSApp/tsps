// Run after `yarn build`: node --test tests/pvp-drops-victim-area.test.cjs
// What a PvP death leaves on the floor lies where the victim died, in the area they died in, for a killer who has gone
// into an instance before the death ends (five ticks after the killing blow). One case per plugin that drops something
// of its own there (Deadman Mode's: deadman-blood-money-area.test.cjs).
const { start, kill, lies } = require("./helpers/pvp-death-instance.cjs");
const { before, test } = require("node:test");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Boundary } = require("../dist/game/model/Boundary");
const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const Presets = require("../plugins/modes/pvp/Presets.PvpMode");
const LootingBag = require("../plugins/items/LootingBag.plugin")._test;
const Webweaver = require("../plugins/items/WebweaverBow.plugin")._test;
const RevenantWeapons = require("../plugins/items/RevenantWeapons.plugin")._test;
const Sceptre = require("../plugins/items/AccursedSceptre.plugin")._test;

const core = PM.getCoreApi();
const COINS = I.COINS;

before(() => start());

const worn = (player, slot, item) => player.getEquipment().setItem(slot, item);
const charged = (id, Weapon, charges = 50) => {
  const item = new core.Item(id, 1);
  item.setMetaValue(Weapon.CHARGES_META ?? Weapon.CHARGES_KEY, charges);
  return item;
};

const QUIVER_ATTRIBUTE = "dizanas-quiver";
const DROPS = {
  "a looting bag's contents": { load(player) {
    const bag = new core.Item(I.LOOTING_BAG, 1);
    LootingBag.store(bag, new core.Item(I.RUNE_FULL_HELM, 1));
    LootingBag.store(bag, new core.Item(I.DEATH_RUNE, 500));
    player.getInventory().setItem(0, bag);
  }, drops: [[I.RUNE_FULL_HELM, 1], [I.DEATH_RUNE, 500]] },
  "the repair coins of a broken fire cape": { load: (player) => player.getInventory().adds(I.FIRE_CAPE, 1), drops: [[COINS, 150000]] },
  "a mysterious emblem": { load: (player) => player.getInventory().adds(12748, 1), drops: [[12746, 1]] },
  "the coins of barrows gloves": { load: (player) => player.getInventory().adds(I.BARROWS_GLOVES, 1), drops: [[COINS, 78000]] },
  "Dizana's quiver's repair coins and ammo": { load(player) {
    worn(player, core.Equipment.CAPE_SLOT, new core.Item(I.DIZANAS_QUIVER, 1));
    player.setAttribute(QUIVER_ATTRIBUTE, { id: I.DRAGON_ARROW, amount: 500 });
  }, drops: [[COINS, 270000], [I.DRAGON_ARROW, 500]] },
  "Dizana's max cape's repair coins and ammo": { load(player) {
    worn(player, core.Equipment.CAPE_SLOT, new core.Item(I.DIZANAS_MAX_CAPE, 1));
    player.setAttribute(QUIVER_ATTRIBUTE, { id: I.DRAGON_ARROW, amount: 500 });
  }, drops: [[COINS, 400000], [I.DRAGON_ARROW, 500]] },
  "a Webweaver bow's ether": { load: (player) => player.getInventory().setItem(0, charged(I.WEBWEAVER_BOW, Webweaver)),
    drops: [[I.REVENANT_ETHER, 50], [I.WEBWEAVER_BOW_U_, 1]] },
  "a Craw's bow's ether": { load: (player) => player.getInventory().setItem(0, charged(I.CRAWS_BOW, RevenantWeapons)),
    drops: [[I.REVENANT_ETHER, 50], [I.CRAWS_BOW_U_, 1]] },
  "an Accursed sceptre's ether": { load: (player) => player.getInventory().setItem(0, charged(I.ACCURSED_SCEPTRE, Sceptre)),
    drops: [[I.REVENANT_ETHER, 50], [I.ACCURSED_SCEPTRE_U_, 1]] },
  "a bracelet of ethereum and its ether": { load(player) {
    const bracelet = new core.Item(I.BRACELET_OF_ETHEREUM, 1);
    bracelet.setMetaValue("charges", 100);
    player.getInventory().setItem(0, bracelet);
  }, drops: [[I.BRACELET_OF_ETHEREUM_UNCHARGED_, 1], [I.REVENANT_ETHER, 100]] },
  "the Revenant Caves' entry fee": { load: (player) => player.setAttribute("revenant-caves:fee-paid", true), drops: [[COINS, 100000]] },
  "a Wilderness boss lair's fee": { load(player) {
    player.setAttribute("wilderness-bosses:fee-paid", true);
    player.setAttribute("wilderness-bosses:visited", true);
    player.setAttribute("wilderness-bosses:fee-amount", 50000);
  }, drops: [[COINS, 50000]] },
};

for (const [name, { load, drops }] of Object.entries(DROPS)) {
  test(`${name}: where the victim died, for a killer who went into an instance`, (t) => {
    const { floor, killer } = kill(t, { load });
    lies(floor, killer, drops);
  });
}

test("blood money that has no room: where the victim died, for a killer who went into an instance (PvP world)", (t) => {
  const all = [0, 1, 2, 3].map((z) => new Boundary(0, 0x3fff, 0, 0x3fff, z));
  WORLD_ZONE_BOUNDARIES.pvp.push(...all);
  t.after(() => WORLD_ZONE_BOUNDARIES.pvp.splice(-all.length, all.length));
  t.mock.method(Presets, "isEnabled", () => true);
  const { floor, killer } = kill(t, { load() {}, prepare(player) {
    for (let i = 0; i < 28; i++) player.getInventory().setItem(i, new core.Item(I.RAKE, 1));
  } });
  lies(floor, killer, [[I.BLOOD_MONEY, 150]]);
});

test("the ether of a revenant weapon or sceptre: the victim's own, for an Ironman killer", (t) => {
  for (const [id, uncharged, Weapon] of [[I.WEBWEAVER_BOW, I.WEBWEAVER_BOW_U_, Webweaver],
    [I.CRAWS_BOW, I.CRAWS_BOW_U_, RevenantWeapons], [I.ACCURSED_SCEPTRE, I.ACCURSED_SCEPTRE_U_, Sceptre]]) {
    const { floor, victim } = kill(t, {
      load: (player) => player.getInventory().setItem(0, charged(id, Weapon)),
      prepare: (player) => player.setAttribute("ironman:mode", "ironman"),
    });
    lies(floor, victim, [[I.REVENANT_ETHER, 50], [uncharged, 1]]);
  }
});
