// Run after `yarn build`: node --test tests/shipyard-new-hull-repairs.test.cjs
// Wiki (Boat): "When a hull or keel is upgraded, a boat will be restored to its maximum health." Recorded for both
// (plugins/skills/sailing/Shipyard.Sailing.js, REPAIRING_PARTS). A damaged boat is taken to the shipyard and built on with
// the clicks a client sends, with every plugin loaded.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { dispatchClientMessages } = require("../dist/net/NetworkBuilder");

const JUNIOR_JIM = { id: 14972, at: [3058, 2979] };
const SHIPWRIGHT_SEB = { id: 15352, at: [2082, 2722] };
const SCHEMATICS = { id: 59718, at: [2082, 2724] };
const BOAT_SELECTION = 934, CUSTOMISATION = 939;
const VARBIT = { max: 19177, hp: 19181, storedHp: 19458, storedMax: 19463 };

const parts = () => require("../plugins/skills/sailing/BoatParts.Sailing");
const send = (s, ...packets) => assert.equal(dispatchClientMessages(s.player, packets), true);
const varbit = (s, id) => s.player.getPacketSender().getVarbit(id);
/** The cache rows the schematics offer for one of the boat's parts, by tier (wooden first). */
const optionsOf = (s, part) => {
  const rows = [];
  for (let row = 8200; row < 8400; row++) {
    const option = parts().optionFor(s.boat, row);
    if (option?.part === part) rows[option.tier] = row;
  }
  return rows;
};

function click(s, npc, option) {
  const clickType = npc.getCurrentDefinition(s.player).getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} is among the options`);
  send(s, { type: "npc_option", index: npc.getIndex(), clickType });
}
function place(t, s, { id, at }) {
  const npc = s.core.NPC.create(id, new s.core.Location(...at, 0));
  s.core.World.getNpcs().add(npc);
  t.after(() => s.core.World.getNpcs().remove(npc));
  return npc;
}

/** In the shipyard with a boat that is `damage` down, by way of the shipwright's Customise-boat. */
async function shipyard(t, { type = "sloop", damage, built = {} }) {
  const s = await scenario(t, {
    at: [3059, 2980], skills: { sailing: 99, construction: 99, hitpoints: 99 }, quests: { all: "complete" },
  });
  s.boat = s.core.Sailing.giveBoat(s.player, type, "the_pandemonium");
  s.boat.parts = { ...s.boat.parts, ...built };
  s.boat.damage = damage;
  s.seb = place(t, s, SHIPWRIGHT_SEB);
  const jim = place(t, s, JUNIOR_JIM);
  await s.ticks(2);
  click(s, jim, "Customise-boat");
  for (let i = 0; i < 6 && s.player.getInterfaceId() !== BOAT_SELECTION; i++) await s.ticks(1);
  assert.equal(s.player.getInterfaceId(), BOAT_SELECTION, "the list of boats");
  send(s, { type: "dialogue_continue", widgetId: (BOAT_SELECTION << 16) | 5, childIndex: s.boat.slot + 1 });
  for (let i = 0; i < 8 && s.player.getLocation().getX() > 2200; i++) await s.ticks(1);
  assert.ok(s.player.getLocation().getX() < 2200, "in the shipyard");
  await s.ticks(4);
  s.max = () => parts().boatStats(s.boat).hitpoints;
  return s;
}

async function schematics(s) {
  send(s, { type: "object_option", id: SCHEMATICS.id, x: SCHEMATICS.at[0], y: SCHEMATICS.at[1], action: "Modify" });
  for (let i = 0; i < 20 && s.player.getInterfaceId() !== CUSTOMISATION; i++) await s.ticks(1);
  assert.equal(s.player.getInterfaceId(), CUSTOMISATION, "the boat schematics");
}
/** The Build button, as the interface's own script sends it. */
const buildPacket = (row) => {
  const bytes = [];
  for (let value = row << 1; ; value >>>= 7) {
    if (value < 0x80) { bytes.push(value); break; }
    bytes.push((value & 0x7f) | 0x80);
  }
  return { type: "local_trigger", widgetId: (CUSTOMISATION << 16) | 17, childIndex: -1, itemId: -1, opcodeParam: 0, argsData: Buffer.from(bytes) };
};
function giveMaterials(s, row) {
  const option = parts().optionFor(s.boat, row);
  for (const [item, count] of parts().requirementsOf(option.part, row).materials) s.player.getInventory().adds(item, count);
}
async function build(s, row, { materials = true } = {}) {
  if (materials) giveMaterials(s, row);
  await schematics(s);
  send(s, buildPacket(row));
}
/** What the panel, the health orb and the dock's list of boats read. */
const shown = (s) => ({ hp: varbit(s, VARBIT.hp), max: varbit(s, VARBIT.max),
  storedHp: varbit(s, VARBIT.storedHp + s.boat.slot), storedMax: varbit(s, VARBIT.storedMax + s.boat.slot) });
const full = (max) => ({ hp: max, max, storedHp: max, storedMax: max });
const saved = (s) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  return JSON.parse(JSON.stringify(PlayerSave.fromPlayer(s.player))).sailing.boats[s.boat.slot];
};

/** What Shipwright Seb asks for the repair, or null when he finds nothing to repair. */
async function sebsPrice(s) {
  const said = [];
  const manager = s.player.getDialogueManager();
  s.player.closeInterruptibleInterfaces();
  s.player.moveTo(new s.core.Location(SHIPWRIGHT_SEB.at[0] + 1, SHIPWRIGHT_SEB.at[1], 0));
  await s.ticks(1);
  click(s, s.seb, "Repair-boat");
  for (let i = 0; i < 12; i++) {
    await s.ticks(1);
    const current = manager.getCurrent();
    if (current?.getText) said.push(current.getText().replace(/\s+/g, " "));
    const price = said.join(" ").match(/([\d,]+) coins/);
    if (price) return Number(price[1].replace(",", ""));
    const group = s.player.getPacketSender().getChatboxGroupId();
    if (current) send(s, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
  }
  assert.ok(said.length > 0, "Seb answered");
  return null;
}

for (const [name, type, part, tier, damage] of [
  ["a better hull", "sloop", "hull", 1, 25],
  ["a better keel", "skiff", "keel", 1, 10],
  ["a cheaper hull", "sloop", "hull", 0, 40],
]) {
  test(`${name} leaves a damaged boat undamaged: on the panel, in Seb's price and in the save`, async (t) => {
    const s = await shipyard(t, { type, damage, built: tier === 0 ? { hull: 2 } : {} });
    const before = s.max();
    assert.deepEqual(shown(s), { ...full(before), hp: before - damage, storedHp: before - damage });
    assert.equal(await sebsPrice(s), damage * 50, "Seb's price before");
    const row = optionsOf(s, part)[tier];
    await build(s, row);
    await s.ticks(1);
    assert.equal(saved(s).damage, 0, "a save on the tick of the build");
    assert.equal(saved(s).parts[part], tier);
    await s.ticks(1);
    // The sidepanel has the new maximum a tick before the boat's hitpoints; the dock's list has both.
    const old = Math.min(before - damage, s.max());
    assert.deepEqual(shown(s), { ...full(s.max()), hp: old }, "the new maximum first");
    await s.ticks(1);
    assert.deepEqual(shown(s), full(s.max()), "shown with the rebuilt boat");
    if (part === "hull") assert.notEqual(s.max(), before);
    await s.ticks(6);
    assert.equal(await sebsPrice(s), null, "nothing left for Seb to repair");
  });
}

test("a new helm, new sails and a build that is refused repair nothing", async (t) => {
  const s = await shipyard(t, { damage: 25 });
  const max = s.max();
  for (const part of ["helm", "sails"]) {
    await build(s, optionsOf(s, part)[1]);
    await s.ticks(6);
    assert.equal(s.boat.parts[part], 1, `the new ${part}`);
    assert.equal(s.boat.damage, 25, part);
    assert.equal(shown(s).hp, max - 25, part);
  }
  s.player.getInventory().resetItems();
  await build(s, optionsOf(s, "hull")[1], { materials: false });
  await s.ticks(6);
  assert.equal(s.boat.damage, 25, "without the materials");
  send(s, buildPacket(optionsOf(s, "hull")[0]));
  await s.ticks(6);
  assert.equal(s.boat.damage, 25, "the hull it already has");
  assert.equal(shown(s).hp, max - 25);
});

test("two Builds sent in one tick make one part for one payment, and logging out before the boat is shown again keeps the repair", async (t) => {
  const s = await shipyard(t, { type: "skiff", damage: 25 });
  const keel = optionsOf(s, "keel")[1], hull = optionsOf(s, "hull")[1];
  giveMaterials(s, hull);
  giveMaterials(s, keel);
  await schematics(s);
  send(s, buildPacket(keel), buildPacket(hull));
  await s.ticks(1);
  assert.deepEqual([s.boat.parts.keel, s.boat.parts.hull], [1, 0], "the first of the two");
  for (const [item] of parts().requirementsOf("keel", keel).materials) assert.equal(s.player.getInventory().getAmount(item), 0, "the keel is paid for");
  for (const [item, count] of parts().requirementsOf("hull", hull).materials) assert.equal(s.player.getInventory().getAmount(item), count, "the hull isn't");
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  PM.emitPlayerLogout({ player: s.player, username: s.player.getUsername() });
  assert.equal(saved(s).damage, 0);
  assert.equal(saved(s).parts.keel, 1);
});
