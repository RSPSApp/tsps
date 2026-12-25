"use strict";

/**
 * What the skill guide's "Check materials" lists for a boat's parts and facilities (docs/skill-guide.md). rsprox 934, 3461 and
 * 3467 (rev 235, world 367): a part has a line for each boat type that has one, "Teak base (raft)", "Teak hull (skiff)", "Teak
 * hull (sloop)"; a facility has one line. So have the flags and the trims, whose options differ in one material: the
 * "Mystery ingredient".
 */
const { PARTS, cosmeticOptions, partOptions, requirementsOf } = require("../../skills/sailing/BoatParts.Sailing");
const { facilityNamed, facilityRequirements } = require("../../skills/sailing/BoatFacilities.Sailing");

/** In the order live lists them. */
const BOAT_TYPES = ["raft", "skiff", "sloop"];
/** Has every part and every option; its parts are named as the guide names them. */
const FULL_TYPE = "sloop";
/** The guide's titles for the parts a boat has once -> the part. */
const COSMETIC_PARTS = { Flags: "flag", Trims: "trim", "Eternal brazier": "brazier" };
/** The guide's titles for facilities whose row has another name. */
const FACILITY_NAMES = { "Wooden cargo hold": "Cargo hold", "Recolour sails": "Recoloured sails" };
const MYSTERY_INGREDIENT = "sailing_skillguide_mystery_ingredient";

/** The Sailing guide's title for a display item, or undefined. */
function titleOf({ CacheDefinitions: cache }, itemId) {
  const table = cache.getDbTableId("skill_features");
  const display = cache.getDbColumn(table, "otherdata_sailing");
  return cache.getDbTableRows(table).find((row) => row.int(display, -1) === itemId)?.string(cache.getDbColumn(table, "text"));
}

/** A keel, hull, mast or helm: one entry for each boat type that has it. */
function partMaterials(title) {
  for (const part of PARTS) {
    const tier = partOptions(FULL_TYPE, part).findIndex((option) => requirementsOf(part, option).name === title);
    if (tier < 0) continue;
    return BOAT_TYPES.flatMap((type) => {
      const option = partOptions(type, part)[tier];
      if (option === undefined) return [];
      const { name, materials } = requirementsOf(part, option);
      return [{ name: `${name} (${type})`, materials }];
    });
  }
  return null;
}

/** What every option of a part takes, and a mystery ingredient where they differ. */
function cosmeticMaterials(core, title) {
  const part = COSMETIC_PARTS[title];
  if (!part) return null;
  const options = cosmeticOptions(FULL_TYPE, part).map((option) => requirementsOf(part, option).materials).filter((list) => list.length);
  const [first] = options;
  const same = ([id, amount], index) => options.every((list) => list[index]?.[0] === id && list[index][1] === amount);
  const mystery = [core.CacheDefinitions.getObjId(MYSTERY_INGREDIENT), 1];
  return [{ name: title, materials: first.map((material, index) => (same(material, index) ? material : mystery)) }];
}

function facilityMaterials(title) {
  const row = facilityNamed(FACILITY_NAMES[title] ?? title);
  return row === undefined ? null : [{ name: title, materials: facilityRequirements(row).materials }];
}

/** [{ name, materials: [[item, amount], ...] }] for a boat part's or facility's display item, or null. */
function boatMaterials(core, itemId) {
  const title = titleOf(core, itemId);
  if (!title) return null;
  return partMaterials(title) ?? cosmeticMaterials(core, title) ?? facilityMaterials(title);
}

module.exports = { boatMaterials };
