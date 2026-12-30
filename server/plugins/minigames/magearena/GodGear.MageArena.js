"use strict";

/**
 * A god staff and a god cape of different gods are never worn together, as rsprox captures
 * (rev 235, grid-master/forestry rsprox-3344-rev235.txt) show it:
 *
 * - Wield on a god staff while wearing another god's cape (tick 5674: the Guthix staff with the
 *   Saradomin cape on) is refused with one game message;
 * - Wear on a god cape while wielding another god's staff (ticks 4508, 5839 and 5842: the
 *   Saradomin cape with the Guthix staff, the Guthix cape with the Saradomin staff) likewise.
 *
 * A refusal changes nothing: no item moves and no equip sound plays. The same god's pair, or
 * other gear alongside (the Saradomin cape put on over a wielded Staff of the dead, tick 5672),
 * equips as usual.
 *
 * Ours: only the Mage Arena god staves and god capes pair up. No capture or Wiki page shows
 * whether the imbued god capes or the god max capes take part, so they are left free. Neither
 * line names an area, so the rule holds everywhere, as an item rule.
 */

const STAFF_REFUSAL = "You may not wield this staff whilst wearing the cape of another god.<br>"
  + "The conflicting powers of staff and cape drive them apart.";
const CAPE_REFUSAL = "You may not wear this cape whilst wielding the staff of another god.<br>"
  + "The conflicting powers of staff and cape drive them apart.";

/** Each god's staff and cape, by ItemIdentifiers name. */
const GOD_GEAR = Object.freeze([
  Object.freeze({ god: "Saradomin", staff: "SARADOMIN_STAFF", cape: "SARADOMIN_CAPE" }),
  Object.freeze({ god: "Guthix", staff: "GUTHIX_STAFF", cape: "GUTHIX_CAPE" }),
  Object.freeze({ god: "Zamorak", staff: "ZAMORAK_STAFF", cape: "ZAMORAK_CAPE" }),
]);

let api = null;
let godOfStaff = null;
let godOfCape = null;

function resolveGear() {
  if (godOfStaff) return;
  const Items = api.core.ItemIdentifiers;
  godOfStaff = new Map(GOD_GEAR.map((gear) => [Items[gear.staff], gear.god]));
  godOfCape = new Map(GOD_GEAR.map((gear) => [Items[gear.cape], gear.god]));
}

function wornId(event, slot) {
  return event.equipmentIds?.[slot] ?? Number(event.player.getEquipment().getItems()[slot]?.getId?.() ?? -1);
}

/** Refuses a god staff under another god's cape, or a god cape over another god's staff. */
function refuseOtherGod(event) {
  const { Equipment } = api.core;
  const id = Number(event.item?.getId?.());
  if (event.equipmentIds && event.equipmentIds[event.slot] !== id) return;
  resolveGear();
  let god;
  let worn;
  let message;
  if (event.slot === Equipment.WEAPON_SLOT && godOfStaff.has(id)) {
    god = godOfStaff.get(id);
    worn = godOfCape.get(wornId(event, Equipment.CAPE_SLOT));
    message = STAFF_REFUSAL;
  } else if (event.slot === Equipment.CAPE_SLOT && godOfCape.has(id)) {
    god = godOfCape.get(id);
    worn = godOfStaff.get(wornId(event, Equipment.WEAPON_SLOT));
    message = CAPE_REFUSAL;
  } else {
    return;
  }
  if (worn === undefined || worn === god) return;
  event.allow = false;
  if (!event.unprompted) event.player.sendMessage(message);
}

module.exports = function registerGodGear(pluginApi) {
  api = pluginApi;
  api.onCanEquip(refuseOtherGod);
};

Object.assign(module.exports, {
  _test: {
    STAFF_REFUSAL,
    CAPE_REFUSAL,
    GOD_GEAR,
    refuseOtherGod,
  },
});
