"use strict";

/**
 * Which deaths count against a Hardcore Ironman group and on a Hardcore World: the Wiki gives both the same rules
 * (Hardcore Worlds, Group Ironman Mode). A dangerous death does, and so does one in an activity that is safe for
 * others but not for them (modes/data/hardcore-group-deaths.json).
 */
const DATA = require("../data/hardcore-group-deaths.json");

/** Whether `area`, the one the death began in, is an activity that is safe only for others. */
function unsafeArea(area) {
  return !!area && DATA.plugins.includes(area.pluginName);
}

/** A "player:died" or "player:died-away" { itemsLost, groupDangerous, area }: `groupDangerous` is the content's own answer. */
function counts({ itemsLost, groupDangerous = itemsLost, area }) {
  return groupDangerous === true || unsafeArea(area);
}

module.exports = { counts, unsafeArea };
