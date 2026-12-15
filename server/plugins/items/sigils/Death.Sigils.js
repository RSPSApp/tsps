"use strict";

/** An attuned sigil stays with its owner on any death, beyond the kept count. An unattuned one is an ordinary item. */
const Common = require("./Common.Sigils");

function keepAttuned(event) {
  if (Common.lookup(event.item?.getId?.())?.attuned) event.keep = true;
}

module.exports = function attachSigilDeath(api) {
  api.onShouldKeepItemOnDeath(keepAttuned);
};
Object.assign(module.exports, { keepAttuned });
