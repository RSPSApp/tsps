/**
 * Sand piles (loc name "Sand": sand1, sand2, sand3) on the Hobgoblin Peninsula and in Shilo Village.
 * Look tells the player the size of the pile (Wiki, Sand (pile): "Using the sand's 'Look' option will
 * give the player a message telling them the size of the pile", with the three lines in its
 * Transcript section).
 *
 * rsprox captures: sand1 (large) at 2848,2989 in Shilo Village, recording 3030 tick 650, and sand2
 * (medium) at 2906,3291 on the Hobgoblin Peninsula, recording 469 tick 90: the line as a normal game
 * message on the handler tick, one tick after the player's last step, with nothing else sent. The
 * small pile's line (sand3) is the Wiki's; no recording has it.
 *
 * Not covered: filling buckets and sacks from a pile, and its depletion (large to medium to small to
 * gone, back after 30 seconds per the Wiki). No source gives the messages or fills per stage.
 */

/** Look line per pile, by cache gameval (Wiki, Sand (pile), Transcript). */
const LOOK_LINES = {
  sand1: "This looks like a large pile of sand.",
  sand2: "This looks like a medium pile of sand.",
  sand3: "This looks like a small pile of sand.",
};

let cache = null;

function lookLine(objectId) {
  for (const [gameval, line] of Object.entries(LOOK_LINES)) {
    if (cache.getLocId(gameval) === objectId) return line;
  }
  return null;
}

function look(event) {
  const line = lookLine(event.objectId);
  if (!line) return false;
  event.player.sendMessage(line);
  return true;
}

module.exports = {
  name: "SandPiles",
  description: "Look on a sand pile says whether it is large, medium or small.",
  register(api) {
    cache = api.core.CacheDefinitions;
    api.onObjectInteraction("Sand", { Look: look });
  },
};
