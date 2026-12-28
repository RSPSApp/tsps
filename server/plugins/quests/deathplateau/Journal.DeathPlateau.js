"use strict";
/**
 * Death Plateau's quest journal.
 *
 * No recording opens it and the OSRS Wiki has no transcript of it (RuneScape 3's quest was rewritten, so its journal tells
 * another story). Quest Helper's texts (DeathPlateau.java) are used letter for letter: "Saba says that there is a sherpa living",
 * "I found the sherpa's house", "Dunstan will help me if I get his son signed up for the Imperial", "I have given Dunstan the
 * certificate to prove that his son has" and "I should go and tell Denulth I've completed my mission.". Everything else is ours:
 * live may word it differently until a recording shows it.
 */
const { page } = require("../JournalPage");

const TASK = ["~Denulth asked me to find another way up Death Plateau and to", "~open the equipment room in Burthorpe Castle."];
const ROOM = ["~I won the combination from Harold, the guard who lost it, and", "~unlocked the equipment room."];
const SABA = ["~Saba says that there is a sherpa living", "~nearby who may know another way up Death Plateau."];
const SHERPA = ["~I found the sherpa's house. Tenzing will show me a secret way", "~if I have spikes put on his climbing boots."];
const SON = ["~Dunstan will help me if I get his son signed up for the Imperial", "~Guard."];
const CERTIFICATE = ["~I have given Dunstan the certificate to prove that his son has", "~joined the Imperial Guard."];

/** The way to the combination, by saved stage: each part-step's open lines. */
const ROOM_STEPS = [
  [10, () => ["{The [guard{ on duty last night lost the [combination{ to the",
    "{equipment room. I should ask [Eohric{ upstairs in the castle."]],
  [20, () => ["{Eohric says that [Harold{ was the guard on duty. He is staying",
    "{at the [Toad and Chicken{ in Burthorpe."]],
  [30, () => ["{[Harold{ won't talk to me about last night. I should ask", "{[Eohric{ how to make him talk."]],
  [40, () => ["{Eohric says that Harold likes a drink. I should buy [Harold{ an", "{[Asgarnian ale{."]],
  [50, (s) => [
    ...(s.haroldDrunk ? ["{Harold has drunk a [Blurberry special{ and can hardly see."]
      : ["{Harold likes to [gamble{, and he would like a [Blurberry special{."]),
    "{I should [gamble{ with him until he runs out of money."]],
  [55, () => ["{Harold couldn't pay me, so he gave me an [IOU{. I should", "{read it."]],
  [60, () => ["{The [IOU{ is written on the back of the [combination{. I should",
    "{place the [stone balls{ by the equipment room in that order."]],
];

function open(s) {
  if (s.stage >= 78) return [ROOM, "", SABA, "", SHERPA, "", SON, CERTIFICATE, "",
    "~I had Dunstan put spikes on the boots, and Tenzing gave me a", "~map of the secret way.", "",
    "{I have checked that the secret way is safe.", "{I should go and tell [Denulth{ I've completed my mission."].flat();
  if (s.stage >= 77 || s.mapReceived) return [ROOM, "", SABA, "", SHERPA, "", SON, CERTIFICATE, "",
    "{Tenzing has given me a [map{ of the secret way. I should follow it", "{from the back of his house to see that it is safe."].flat();
  if (s.stage >= 75) return [ROOM, "", SABA, "", SHERPA, "", SON, CERTIFICATE, "",
    "{Dunstan has made the [spiked boots{. I should take them to",
    "{[Tenzing{, with [ten loaves of bread{ and [ten trout{."].flat();
  if (s.stage >= 73) {
    if (s.certificateDelivered) return [ROOM, "", SABA, "", SHERPA, "", SON, CERTIFICATE, "",
      "{[Dunstan{ will put spikes on the [climbing boots{ if I bring them", "{to him with an [iron bar{."].flat();
    return [ROOM, "", SABA, "", SHERPA, "",
      "{[Dunstan{ will help me if I get his [son signed up{ for the [Imperial",
      "{[Guard{.",
      ...(s.certificate ? ["{Denulth has given me a [certificate{ to show to him."] : ["{I should speak to [Denulth{ about it."])].flat();
  }
  if (s.stage >= 72) return [ROOM, "", SABA, "",
    "{I found the sherpa's house. [Tenzing{ will show me a secret way",
    "{if I have [spikes{ put on his [climbing boots{. I should ask",
    "{[Dunstan{, the smith in Burthorpe."].flat();
  if (s.stage >= 70) return [ROOM, "",
    "{[Saba{ says that there is a [sherpa{ living",
    "{nearby who may know another way up [Death Plateau{."].flat();
  if (s.stage >= 65) return [ROOM, "",
    "{I still need to find another way up [Death Plateau{. [Saba{, who",
    "{lives in a cave near the path to it, may know of one."].flat();
  return ROOM_STEPS.findLast(([from]) => s.stage >= from)[1](s);
}

/** The page for the player's facts, read by DeathPlateau.Quest.js. Stages are the saved ones, 0 to 80. */
function journalLines(s) {
  if (s.stage < 10) return page("{I can start this quest by speaking to [Denulth{ in the", "{[Burthorpe{ training camp.");
  if (s.stage >= 80) return [
    ...page(TASK, "", ROOM, "", SABA, "", SHERPA, "", SON, CERTIFICATE, "",
      "~I followed the secret way and told Denulth that it is safe for", "~the Imperial Guard."),
    "",
    "<col=ff0000>QUEST COMPLETE!</col>",
  ];
  return page(
    "{[Denulth{ has asked me to find another way up [Death Plateau{ and",
    "{to open the [equipment room{ in Burthorpe Castle.", "", open(s));
}

module.exports = { journalLines };
