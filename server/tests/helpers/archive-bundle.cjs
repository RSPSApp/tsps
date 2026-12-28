"use strict";

/** An event's archive bundle with its appended rows numbered after everything already loaded, as its scene installs it. */
function appended(core, bundle) {
  const counts = core.CacheDefinitions.getCounts(), next = { npc: counts.npcs, loc: counts.objects, obj: counts.items };
  return { ...bundle, definitions: bundle.definitions.map(row => (row.expectedCurrentCrc === undefined ? { ...row, id: next[row.kind]++ } : row)) };
}

module.exports = { appended };
