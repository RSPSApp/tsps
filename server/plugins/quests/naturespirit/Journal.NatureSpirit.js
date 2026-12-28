"use strict";
/**
 * Nature Spirit's quest journal, as a live recording of the whole quest sends it (rev 241), odd spots included: the second <str>
 * before "faith", the space after "a ghost.", "Fillimans", "pesuading". Pages no recording opened are marked "ours" below; they
 * are put together from the recorded lines before and after them.
 */
const { page } = require("../JournalPage");

const ASKED = [
  "~After talking to Drezel in the temple of Saradomin I've agreed",
  "~to look for a Druid called Filliman Tarlock.",
];
const FOUND = [
  "~I've found a spirit in the swamp which I think might be Filliman",
  "~Tarlock.",
];
const SPOKEN = [
  ...ASKED, ...FOUND,
  "~I've communicated with Filliman using the amulet of",
  "~ghostspeak.",
];
const CONVINCED = [
  ...SPOKEN,
  "~I managed to convince Filliman that he's a ghost. ",
  "~Filliman is looking for his journal to help him plan what his",
  "~next step is.",
];
const JOURNAL_GIVEN = [
  ...CONVINCED,
  "~I've given Filliman his journal. I wonder what he plans to do",
  "~now?",
];
const HELPING = [
  ...JOURNAL_GIVEN,
  "~I've agreed to help Filliman become a nature spirit.",
  "~I need to find 'something from nature', 'something of <str>faith'",
  "~and 'something of the spirit-to-become freely given'.",
];
const BLESSED = [
  ...HELPING,
  "~Filliman gave me a 'bloom' spell to cast in the swamp.",
  "~With the bloom spell I can collect 'Something of nature.'",
  "~I've been blessed at the temple by Drezel.",
];
const CAST = [...BLESSED, "~I've cast the bloom spell in the swamp."];
const PICKED = [...CAST, "~I collected a Mort Myre Fungi."];
const RITUAL = [
  ...PICKED,
  "~I managed to get all the required items that Filliman asked for.",
  "~He says that he can cast the spell now which will transform",
  "~him into a Nature Spirit.",
];
const TRANSFORMED = [
  ...RITUAL,
  "~I entered Fillimans grotto as he asked me to.",
  "~Filliman has turned into a nature spirit, it was an impressive",
  "~transformation!",
  "~Filliman says he can help me to defeat the ghasts.",
];
const SICKLE_BLESSED = [...TRANSFORMED, "~Filliman has blessed the silver sickle for me."];
const SICKLE_BLOOMED = [...SICKLE_BLESSED, "~I cast the bloom spell in the swamp."];
const COLLECTED = [...SICKLE_BLOOMED, "~I collected some bloomed items from the swamp."];
const POUCH_FILLED = [
  ...COLLECTED,
  "~I collected some bloomed items from the swamp and put them",
  "~into a druid pouch.",
];
const ONE_GHAST = [
  ...POUCH_FILLED,
  "~The druid pouch made a ghast appear which I attacked and",
  "~killed.",
];
const TWO_GHASTS = [...ONE_GHAST, "~I've killed two ghasts now."];

const COLLECT = "{I need to collect '[something of nature.{'";
const KILL = "[Filliman{ asked me to kill [three ghasts{.";
const COMPLETE = [
  "~Drezel, a priest of Saradomin, asked me to look for the druid",
  "~Filliman Tarlock in the swamps of Mort Myre. However Filliman",
  "~had been slain and appeared as a ghost. After pesuading",
  "~Filliman that he was in fact dead I helped him to make a",
  "~transformation into a Nature Spirit.",
  "",
  "~In return for this help Filliman blessed a silver sickle and",
  "~showed me how to defeat the ghasts of Mort Myre.",
  "~He also gave me some skill experience in crafting, hitpoints",
  "~and defence.",
  "<col=ff0000>QUEST COMPLETE!",
];

/** The three offerings: recorded with neither and with both on their stones. */
function offerings(fungus, spell) {
  return [
    ...PICKED,
    ...(fungus
      ? ["~The Mort Myre Fungi was absorbed into the nature stone.", "~I think I have collected 'something of nature'."]
      : ["{I have a [Mort Myre Fungi{, I hope this is what [Filliman{ wanted."]),
    "{I need to find '[Something with faith{'",
    ...(spell
      ? ["~The spell scroll was absorbed into the spirit stone I think I", "~have collected 'something of spirit-to-become freely given.'"]
      : ["{I need to find :", "{'[Something of the spirit-to-become freely given.{'"]),
  ];
}

function text({ stage, fungus, spell, sickle }) {
  if (stage >= 110) return COMPLETE;
  if (stage >= 105) return [...TWO_GHASTS, "~I've killed three ghasts now.", "{I should tell [Filliman{ that I've killed the [three ghasts{."];
  if (stage >= 100) return [...TWO_GHASTS, KILL, "{I've killed [two{ ghasts, I have [one{ more to kill."];
  if (stage >= 95) return [...ONE_GHAST, KILL, "{I've killed [one{ ghast, I have another [two{ to kill."];
  if (stage >= 90) return [...POUCH_FILLED, KILL];
  if (stage >= 85) return [...COLLECTED, "[Filliman{ said something about a '[druid pouch{' perhaps this will", "{help with the [ghasts{."];
  if (stage >= 80) return [...SICKLE_BLOOMED, "{I need to collect some [bloomed items{ from the swamp."]; // ours
  if (stage >= 75) return [...SICKLE_BLESSED, "{I need to use the [sickle{ to make the swamp bloom."];
  if (stage >= 70) {
    return sickle
      ? [...TRANSFORMED, "~I have the silver sickle that Filliman asked me to get.", "{I need to take this [silver sickle{ back to [Filliman{."]
      : [...TRANSFORMED, "[Filliman{ asked me to get a [silver sickle{."]; // ours
  }
  if (stage >= 60) {
    return [...RITUAL, ...(stage >= 65 ? ["~I entered Fillimans grotto as he asked me to."] : []), "[Filliman{ asked me to meet him in his [grotto{."];
  }
  if (stage >= 50) return offerings(fungus, spell);
  if (stage >= 45) return [...CAST, COLLECT]; // ours
  if (stage >= 40) return [...BLESSED, COLLECT];
  if (stage >= 35) {
    return [...HELPING,
      "[Filliman{ gave me a '[bloom'{ spell but I need to be [blessed{ at",
      "{the [temple{ before I can cast it. I am supposed to collect",
      "{'[something from nature{'."];
  }
  if (stage >= 30) return [...JOURNAL_GIVEN, "[Filliman{ might need [my help{ with his [plan{."];
  if (stage >= 25) return [...CONVINCED, "{Perhaps I should try to help [Filliman{ to find his [journal{?"];
  if (stage >= 20) return [...SPOKEN, "{I think I need to convince this poor fellow [Tarlock{ that he's", "{actually [dead{!"];
  if (stage >= 15) return [...ASKED, ...FOUND, "{I need a way to [communicate{ with him."]; // ours
  if (stage > 0) {
    return [...ASKED,
      "{I need to look for [Filliman Tarlock{ in the [Swamps {of Mort Myre{. I",
      "{should be wary of the [Ghasts{."];
  }
  return ["{I can start this quest by talking to [Drezel{ in the basement of the [Paterdomus Temple{."];
}

module.exports = { journalLines: (state) => page(text(state)) };
