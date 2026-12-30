/**
 * Jonny the Beard won't talk to you while Shield of Arrav varp 145 is 3.
 *
 * Recorded (rsprox 1663, rev 226: click tick 7537, refusal tick 7540): Talk-to on Jonny
 * the beard (5213) at 3221,3396,0 is refused with the game message "Jonny the Beard is
 * not interested in talking." and no dialogue opens. That player's varp 145 is 3 (set at
 * login and unchanged), with varp 146 (Black Arm Gang) at 4. TSPS's own Shield sync sends
 * those client values from its internal state (syncGangProgress in
 * ShieldOfArrav.Quest.js: varp 145 is the Phoenix-progress value, 3 when the player has
 * Reldo's directions and is not on the Phoenix gang task; internal stage 3 on the Phoenix
 * task sends 8), so the guard is on the client varp exactly as recorded, not on the
 * internal quest stage. At other varp 145 values his standard dialogue plays instead
 * (Wiki Transcript:Jonny the Beard: "Whatever you want, I'm not interested!").
 * Shield of Arrav is free-to-play, so this plugin carries no members flag.
 */
const JONNY_NPC_IDS = new Set([5213, 14138, 14139]);
const REFUSAL = "Jonny the Beard is not interested in talking.";
const SHIELD_VARP = 145;

function talkRefusal(event) {
  if (!JONNY_NPC_IDS.has(event.npcId)) return false;
  if (event.player.getPacketSender().getVarp(SHIELD_VARP) !== 3) return false;
  event.handled = true;
  event.player.sendMessage(REFUSAL);
  return true;
}

module.exports = {
  name: "JonnyTheBeard",
  description: "Jonny the Beard refuses Talk-to with a game message while Shield of Arrav varp 145 is 3.",
  register(api) {
    api.onNpcInteraction("Jonny the Beard", { "Talk-to": talkRefusal });
  },
};
