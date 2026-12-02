/**
 * Frank, Darkmeyer's bloodveld pet (OSRS Wiki: Frank). RSProx 1757 tick 897 and 1140 tick 21111: Pet answers with
 * "You pet the bloodveld." and the league's "Pet Frank" completes on that tick. Only the one with a Pet option
 * (the other Frank, at Fremennik's shore, has none).
 */
function pet({ player, definition }) {
  if (!definition.getActions().includes("Pet")) return false;
  player.sendMessage("You pet the bloodveld.");
}

module.exports = {
  name: "DarkmeyerFrank",
  description: "Lets players pet Frank, the bloodveld of Darkmeyer.",
  members: true,
  register(api) {
    api.onNpcInteraction("Frank", { Pet: pet });
  },
};
