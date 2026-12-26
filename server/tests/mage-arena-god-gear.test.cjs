// Run after `yarn build`: node --test tests/mage-arena-god-gear.test.cjs
// A god staff and a god cape of different gods refuse each other, as RSProx 235/3344
// (grid-master/forestry rsprox-3344-rev235.txt) shows: Wield on the Guthix staff under the
// Saradomin cape (tick 5674), Wear on the Guthix cape with the Saradomin staff wielded (ticks 5839
// and 5842, the second over an infernal max cape). Each click goes through the real equip path.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const GodGear = require("../plugins/minigames/magearena/GodGear.MageArena");

const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;
const { STAFF_REFUSAL, CAPE_REFUSAL, GOD_GEAR } = GodGear._test;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GodGear(PluginManager.createApi("MageArenaGodGearTest"));
});

/** A player with every skill at 99, wearing `weapon` and `cape`, holding `held` in slot 0. */
function player({ weapon = -1, cape = -1, held }) {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write() {} });
  p.messages = [];
  p.sendMessage = (message) => { p.messages.push(message); };
  for (const skill of Object.values(core.Skill).filter((value) => typeof value?.getIndex === "function")) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  if (weapon !== -1) p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  if (cape !== -1) p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(cape, 1));
  p.getInventory().setItem(0, new core.Item(held, 1));
  return p;
}

const click = (p) => core.EquipPacketListener.equip(p, p.getInventory().getItems()[0].getId(), 0, core.Inventory.INTERFACE_ID);
const worn = (p, slot) => p.getEquipment().getItems()[slot]?.getId() ?? -1;
const held = (p) => p.getInventory().getItems()[0]?.getId() ?? -1;

test("a god staff is refused under another god's cape, with one message and nothing moved", () => {
  for (const capeGod of GOD_GEAR) {
    for (const staffGod of GOD_GEAR.filter((gear) => gear !== capeGod)) {
      const label = `${staffGod.god} staff under the ${capeGod.god} cape`;
      const p = player({ weapon: I.STAFF_OF_THE_DEAD, cape: I[capeGod.cape], held: I[staffGod.staff] });
      click(p);
      assert.deepEqual(p.messages, [STAFF_REFUSAL], label);
      assert.equal(worn(p, core.Equipment.WEAPON_SLOT), I.STAFF_OF_THE_DEAD, `${label}: the weapon stays`);
      assert.equal(worn(p, core.Equipment.CAPE_SLOT), I[capeGod.cape], `${label}: the cape stays`);
      assert.equal(held(p), I[staffGod.staff], `${label}: the staff stays in the pack`);
    }
  }
});

test("a god cape is refused while another god's staff is wielded, whatever cape is worn", () => {
  for (const staffGod of GOD_GEAR) {
    for (const capeGod of GOD_GEAR.filter((gear) => gear !== staffGod)) {
      for (const wornCape of [-1, I.INFERNAL_MAX_CAPE_2]) {
        const label = `${capeGod.god} cape with the ${staffGod.god} staff, cape slot ${wornCape}`;
        const p = player({ weapon: I[staffGod.staff], cape: wornCape, held: I[capeGod.cape] });
        click(p);
        assert.deepEqual(p.messages, [CAPE_REFUSAL], label);
        assert.equal(worn(p, core.Equipment.CAPE_SLOT), wornCape, `${label}: the cape slot is unchanged`);
        assert.equal(worn(p, core.Equipment.WEAPON_SLOT), I[staffGod.staff], `${label}: the staff stays`);
        assert.equal(held(p), I[capeGod.cape], `${label}: the cape stays in the pack`);
      }
    }
  }
});

test("the same god's pair and other gear equip as usual, silently", () => {
  // Tick 5672: the Saradomin cape over a wielded Staff of the dead.
  const overDeadStaff = player({ weapon: I.STAFF_OF_THE_DEAD, held: I.SARADOMIN_CAPE });
  click(overDeadStaff);
  assert.equal(worn(overDeadStaff, core.Equipment.CAPE_SLOT), I.SARADOMIN_CAPE);
  assert.deepEqual(overDeadStaff.messages, []);

  // Ticks 5844-5845: the Guthix staff under an infernal max cape, then the Guthix cape.
  for (const gear of GOD_GEAR) {
    const p = player({ cape: I.INFERNAL_MAX_CAPE_2, held: I[gear.staff] });
    click(p);
    assert.equal(worn(p, core.Equipment.WEAPON_SLOT), I[gear.staff], `${gear.god} staff under a max cape`);
    p.getInventory().setItem(0, new core.Item(I[gear.cape], 1));
    click(p);
    assert.equal(worn(p, core.Equipment.CAPE_SLOT), I[gear.cape], `${gear.god} cape with its own staff`);
    assert.deepEqual(p.messages, [], `${gear.god}'s pair says nothing`);
  }
});
