/**
 * Frank, Darkmeyer's bloodveld pet (OSRS Wiki: Frank (Bloodveld)). RSProx 3053 tick 1203 sends on one tick the message
 * "You pet the bloodveld.", the player's overhead "Who's a good boy?", human_pickupfloor and synth 312 (delay 15);
 * 1757 tick 897 shows the league's "Pet Frank" completing on that tick. Only Darkmeyer's Frank (9749) has a Pet
 * option (the other Frank, Frank Sinclair of the Sinclair Mansion, has Talk-to), and the handler runs for a Pet click only.
 */
const PET_SOUND = 312;
const PET_SOUND_DELAY = 15;

module.exports = {
  name: "DarkmeyerFrank",
  description: "Lets players pet Frank, the bloodveld of Darkmeyer.",
  members: true,
  register(api) {
    const { core } = api;
    api.onNpcInteraction("Frank", {
      Pet({ player }) {
        player.forceChat("Who's a good boy?");
        player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickupfloor")));
        player.getPacketSender().sendSoundEffect(PET_SOUND, 1, PET_SOUND_DELAY);
        player.sendMessage("You pet the bloodveld.");
      },
    });
  },
};
