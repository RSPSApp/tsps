/**
 * Monkey Madness I's seven conversation varbits (varp 372, "mm_gnomes") and the line each one moves on.
 *
 * Source: rsprox capture local 1003132 (rev 243), every change of the seven over the whole quest. Live
 * moves them as the player continues past a line, so a conversation left half way keeps its place.
 * The lines are the transcript's, named by how they start.
 */
const GNOMES = Object.freeze({
  narnode: { varbit: 121, attribute: "monkey-madness-i:narnode-progress" },
  caranock: { varbit: 122, attribute: "monkey-madness-i:caranock-progress" },
  daero: { varbit: 123, attribute: "quest.monkey_madness_i.mm-daero" },
  waydar: { varbit: 124, attribute: "quest.monkey_madness_i.mm-waydar" },
  lumdo: { varbit: 125, attribute: "quest.monkey_madness_i.mm-lumdo" },
  garkor: { varbit: 126, attribute: "monkey-madness-i:garkor-progress" },
  zooknock: { varbit: 127, attribute: "monkey-madness-i:zooknock-progress" },
});

/** gnome -> [value, the line's start]. Values moved by an item, a trip or a cutscene are set where those happen. */
const LINES = Object.freeze({
  narnode: [
    [1, "Oh, I forced him to resign."],
    [2, "But I need to know what happened."],
    [4, "Hello. I investigated the shipyard."],
    [5, "The name sounds a little familiar"],
    [6, "Never mind that - did you find anything out"],
  ],
  caranock: [
    [1, "He was plotting to start a war"],
    [2, "They were to oversee the decommission"],
    [3, "Decommission the shipyard ..."],
  ],
  daero: [
    [1, "I am an adventurer. I am currently in the service"],
    [2, "Well hand them over here then."],
    [3, "Where to?"],
    [5, "Very well. Notify me when you have managed"],
    [7, "You are clearly a human of many talents."],
  ],
  waydar: [[1, "I am not sure. We appear to have landed"]],
  lumdo: [
    [1, "I might be. Do you have any way to prove"],
    [2, "Affirmative."],
  ],
  garkor: [
    [1, "Awowogei?"],
    [2, "Yes, but -"],
    [4, "And by happy coincidence you appear"],
    [6, "It is these sigils that identify us"],
  ],
  zooknock: [
    [1, "I am Zooknock, the 10th squad mage."],
    [2, "Waydar ordered him to leave his post"],
    [3, "We have considered this, but every entrance"],
    [4, "But why a human? Why me?"],
    [5, "Similarly, the transformation spell should be"],
  ],
});

module.exports = function createProgress(api, gnomeOf) {
  for (const { attribute } of Object.values(GNOMES)) api.persistAttribute(attribute, 0);

  function at(player, gnome) {
    return Number(player.getAttribute(GNOMES[gnome].attribute)) || 0;
  }

  /** Moves a gnome's varbit on; it never goes back. */
  function raise(player, gnome, value) {
    if (at(player, gnome) >= value) return;
    player.setAttribute(GNOMES[gnome].attribute, value);
    player.getPacketSender().sendVarbit(GNOMES[gnome].varbit, value);
  }

  function sync(player) {
    for (const gnome of Object.keys(GNOMES)) player.getPacketSender().sendVarbit(GNOMES[gnome].varbit, at(player, gnome));
  }

  /** Adds to what already runs when the player continues past this line. */
  function afterLine(event, step) {
    const earlier = event.after;
    event.after = () => {
      earlier?.();
      step();
    };
  }

  function line(event) {
    const gnome = gnomeOf(event.npcId);
    const found = LINES[gnome]?.find(([, start]) => event.text.startsWith(start));
    if (found) afterLine(event, () => raise(event.player, gnome, found[0]));
  }

  return { at, raise, sync, line, afterLine };
};

module.exports._test = { GNOMES, LINES };
