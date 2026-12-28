/**
 * Devious Minds' quest journal. The pages of a started quest are live's own lines, colours and wrapping (RSProx local
 * recording 1003239, revision 243, ticks 277-1345). Ours, not recorded: the unstarted page, the lines between the
 * theft and the High Priest's talk, and the finished page's last lines.
 */
const N = "@qj_normal@";
const H = "@qj_highlight@";

const WEAPON_DONE = [
  "<str>I spoke to a Monk outside Paterdomus. He asked me to make",
  "<str>him a Special Weapon by using a Mithril 2h Sword on a",
  "<str>Whetstone and then adding a Bow String.",
];
const ORB_DONE = [
  "<str>I made the Special Weapon as requested and gave it to the",
  "<str>Monk. He then asked me to deliver an Orb to Entrana and place",
  "<str>it on the Church Altar. He requested I do so using the Abyss",
  "<str>to ensure it was kept a secret. To do so, I stored the Orb in a",
  "<str>Pouch to keep it safe.",
];
const THEFT_DONE = [
  "<str>I took the Orb to Entrana and placed it on the Altar in the",
  "<str>Church. However, using the Orb, an Assassin teleported in",
  "<str>and stole a Relic. The High Priest asked me to return to",
  "<str>Paterdomus and find the Monk who gave me the Orb.",
];
const BODY_DONE = [
  "<str>I returned to Paterdomus, but in place of the Monk who gave",
  "<str>me the Orb, I instead found a Dead Body.",
];

const WEAPON = [
  `${N}I spoke to a ${H}Monk${N} outside ${H}Paterdomus${N}. He asked me to make`,
  `${N}him a ${H}Special Weapon${N} by using a ${H}Mithril 2h Sword${N} on a`,
  `${H}Whetstone${N} and then adding a ${H}Bow String${N}. He suggested I use`,
  `${H}Doric's Whetstone${N} north of ${H}Falador${N}.`,
];
const WEAPON_MADE = [
  WEAPON[0],
  WEAPON[1],
  `${H}Whetstone${N} and then adding a ${H}Bow String${N}, which I did. I should`,
  `${N}now take the ${H}Special Weapon${N} to him.`,
];
const ORB = [
  `${N}I made the ${H}Special Weapon${N} as requested and gave it to the`,
  `${H}Monk${N}. He then asked me to deliver an ${H}Orb${N} to ${H}Entrana${N} and place`,
  `${N}it on the ${H}Church Altar${N}. He requested I do so using the ${H}Abyss${N}`,
];
const ORB_LOOSE = [
  `${N}to ensure it is kept a secret. However, I'll first need to store`,
  `${N}the ${H}Orb${N} in either a ${H}Large Pouch${N} or a ${H}Colossal Pouch${N} to keep it`,
  `${N}safe.`,
];
const ORB_STORED = [
  `${N}to ensure it is kept a secret. To do so, I stored the ${H}Orb${N} in a`,
  `${H}Pouch${N} to keep it safe.`,
];
const THEFT = [
  `${N}I took the ${H}Orb${N} to ${H}Entrana${N} and placed it on the ${H}Altar${N} in the`,
  `${H}Church${N}. However, using the ${H}Orb${N}, an ${H}Assassin${N} teleported in`,
];
const THEFT_UNTOLD = [`${N}and stole a ${H}Relic${N}. I should speak to the ${H}High Priest${N}.`];
const THEFT_TOLD = [
  `${N}and stole a ${H}Relic${N}. The ${H}High Priest${N} asked me to return to`,
  `${H}Paterdomus${N} and find the ${H}Monk${N} who gave me the ${H}Orb${N}.`,
];
const BODY = [
  `${N}I returned to ${H}Paterdomus${N}, but in place of the ${H}Monk${N} who gave`,
  `${N}me the ${H}Orb${N}, I instead found a ${H}Dead Body${N}. I should report this`,
  `${N}to the ${H}High Priest${N} on ${H}Entrana${N}.`,
];
const REPORT = [
  `${N}I returned to the ${H}High Priest${N} on ${H}Entrana${N} and told him about the`,
  `${H}Dead Body${N}. He asked me to inform ${H}Sir Tiffy Cashien${N} in ${H}Falador`,
  `${H}Park${N}.`,
];
const REPORT_DONE = [
  "<str>I returned to the High Priest on Entrana and told him about the",
  "<str>Dead Body. He asked me to inform Sir Tiffy Cashien in Falador",
  "<str>Park, which I did.",
];
const COMPLETE = "<col=ff0000>QUEST COMPLETE!";

/** The unstarted page; `met(name)` says whether a listed requirement is done, crossed out as other journals do. */
function unstarted(requirements) {
  return [
    `${N}I can start this quest by talking to a ${H}Monk${N} outside`,
    `${H}Paterdomus${N}, east of ${H}Varrock${N}.`,
    "",
    `${N}To complete this quest I need:`,
    ...requirements.map(({ text, met }) => (met ? `<str>${text}` : `${H}${text}`)),
  ];
}

/** `page`: how far the player has got, one of the keys below. */
const PAGES = {
  started: WEAPON,
  weaponMade: WEAPON_MADE,
  orb: [...WEAPON_DONE, ...ORB, ...ORB_LOOSE],
  orbStored: [...WEAPON_DONE, ...ORB, ...ORB_STORED],
  theft: [...WEAPON_DONE, ...ORB_DONE, ...THEFT, ...THEFT_UNTOLD],
  priestTold: [...WEAPON_DONE, ...ORB_DONE, ...THEFT, ...THEFT_TOLD],
  bodyFound: [...WEAPON_DONE, ...ORB_DONE, ...THEFT_DONE, ...BODY],
  returned: [...WEAPON_DONE, ...ORB_DONE, ...THEFT_DONE, ...BODY_DONE, ...REPORT],
  complete: [...WEAPON_DONE, ...ORB_DONE, ...THEFT_DONE, ...BODY_DONE, ...REPORT_DONE, "", COMPLETE],
};

module.exports = { PAGES, unstarted };
