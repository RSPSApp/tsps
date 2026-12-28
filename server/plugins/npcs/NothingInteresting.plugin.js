// NPCs that answer an item they have no use for on the game's channel. Core answers for every other NPC, on the engine's.
//
// Live sends the same words, "Nothing interesting happens.", as a game line for some NPCs and as an engine line for
// others. These are the ones recorded with the game's:
// - a beaver, with magic logs: rsprox 2783 tick 190 (revision 229, normal world 367)
// - Watson, with a scroll box: rsprox 3929 tick 25 (revision 236, normal world 367)
// - Falo the Bard, with a spade: rsprox 3941 tick 1481 (revision 236, normal world 367)
// - Kragen, with a kwuarm seed: rsprox.com 33ae00e66f4a40f696a87619821b63fe tick 5177 (revision 242, normal world 516)
// - Marisi, with a compost bucket: rsprox.com b9f599fd1ba84c08aa71321726722fef tick 1467 (revision 242, normal world 412)
// - only on Leagues worlds (V: revision 227, VI: revision 237):
//   - Duke Sucellus, with his poison: dead in rsprox 1751 ticks 4995, 4999, 5154, 5333, 7135 and 1827 ticks 1693, 2504, 2506,
//     awake in 1751 tick 7934 (V)
//   - Apprentice Felix, with an abyssal lantern: rsprox 1840 tick 9605 (V)
//   - a ghast, with purple sweets: rsprox 1858 tick 11069 (V), 1149 tick 2130 (VI)
//   - Weave, with an araxyte venom sac: rsprox 4088 tick 1281 (VI, world 626)
//
// Ours: every NPC with one of these names answers so, for any item, and a gardener with no recording stays on the engine's channel.
const ON_THE_GAME_CHANNEL = new Set([
  "Beaver", "Watson", "Falo the Bard", "Kragen", "Marisi", "Duke Sucellus", "Apprentice Felix", "Ghast", "Weave",
]);

function nothingInteresting(event) {
  if (!ON_THE_GAME_CHANNEL.has(event.definition?.getName?.())) return;
  event.handled = true;
  event.player.sendMessage("Nothing interesting happens.");
}

module.exports = {
  name: "NothingInteresting",
  description: "Some NPCs answer an item they have no use for on the game's chat channel instead of the engine's.",
  register(api) {
    api.onItemOnNpc(nothingInteresting, { fallback: true });
  },
};
