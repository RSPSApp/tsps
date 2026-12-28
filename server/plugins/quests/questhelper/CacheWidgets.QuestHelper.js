"use strict";
// Puzzle screens a helper knows are open by what the cache draws there: the server never sends it, so without it a guide stays on the
// step before the puzzle.

/** The groups (revision 243) whose cache text, model or window title a helper reads. */
const PUZZLE_GROUPS = new Set([
  147, // Icthlarin's Little Helper's door
  244, 247, 248, // Forgettable Tale's three track puzzles
  252, 253, // Olaf's Quest
  260, // Dream Mentor
  262, // Elemental Workshop II
  282, // Ratcatchers
  305, // Dragon Slayer II
  390, 588, // King's Ransom
  471, // Balloon Controls
  535, // Grim Tales
  554, 555, // Misthalin Mystery
  738, // Land of the Goblins
  739, // Hopespear's Will
  750, 751, // Beneath Cursed Sands
  838, // Desert Treasure II
]);
/** The child of a window's frame that the client's frame script writes the title in. */
const TITLE_CHILD = 1;
/** What a widget without a model answers. */
const NO_MODEL = -1;

/** The components of the open puzzle screens as the cache has them, without the ones in `sent`. `looksOf(group)`: CacheDefinitions.getInterfaceLooks. */
function cacheWidgets(groups, sent, looksOf) {
  const known = new Set(sent.map((widget) => widget.id));
  return [...groups].filter((group) => PUZZLE_GROUPS.has(group)).flatMap((group) => [...looksOf(group)].flatMap(([component, look]) => {
    const id = (group << 16) | component;
    if (known.has(id)) return [];
    return [{ id, originalX: look.x, originalY: look.y, modelId: look.model ?? NO_MODEL, ...(look.text && { text: look.text }),
      ...(look.title && { dynamicChildren: [{ id, index: TITLE_CHILD, text: look.title }] }) }];
  }));
}

module.exports = { NO_MODEL, PUZZLE_GROUPS, cacheWidgets };
