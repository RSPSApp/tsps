"use strict";
/**
 * The Heart of Darkness' quest journal, in the words of the OSRS Wiki's transcript of it (Transcript:The Heart of
 * Darkness/Journal, revid 14942280), live's own spelling included ("Ennuis", "impled", "interuppted"). No recording opens
 * it. Ours: the line breaks, which the transcript doesn't keep; which of our stages shows which of its pages; the
 * requirements on the not-started page, which it leaves out; and PLAN, its first page without the Queen's visit, for a
 * player who leaves Itzla before she arrives (it has no page for that).
 */
const { page } = require("../JournalPage");

const NOT_STARTED = [
  "{I can start this quest by talking to [Prince Itzla Arkan{ in",
  "{the [Teomat{ atop [Ralos' Rise{.",
  "",
  "{I need 55 [Mining{, 48 [Thieving{, 48 [Slayer{ and 46 [Agility{, and to",
  "{have completed [Twilight's Promise{.",
];

const PLAN = [
  "{I spoke to [Prince Itzla Arkan{ in the [Teomat{ atop [Ralos'",
  "[Rise{. He told me he had a plan for dealing with the [Twilight",
  "[Emissaries{. I should discuss this with [Itzla{.",
];
const QUEENS_VISIT = [
  "{I spoke to [Prince Itzla Arkan{ in the [Teomat{ atop [Ralos'",
  "[Rise{. He told me he had a plan for dealing with the [Twilight",
  "[Emissaries{. However, while explaining it to me, his mother,",
  "[Queen Zyanyi Arkan{, arrived and admonished him for failing",
  "{to stop the attack on the [Teomat{. I should discuss this with",
  "[Itzla{.",
];
const RENT_ROOM = [
  "{I spoke to [Prince Itzla Arkan{ in the [Teomat{ atop [Ralos'",
  "[Rise{. He told me he had a plan for dealing with the [Twilight",
  "[Emissaries{. However, while explaining it to me, his mother,",
  "[Queen Zyanyi Arkan{, arrived and admonished him for failing",
  "{to stop the attack on the [Teomat{. [Itzla{ then directed me to",
  "{rent the [Basement Room{ in the [Quetzacalli Gorge Pub{. A",
  "[Contact{ of his will meet me there.",
];
const PLAN_DONE = [
  "~I spoke to Prince Itzla Arkan in the Teomat atop Ralos'",
  "~Rise. He told me he had a plan for dealing with the Twilight",
  "~Emissaries. However, while explaining it to me, his mother,",
  "~Queen Zyanyi Arkan, arrived and admonished him for failing",
  "~to stop the attack on the Teomat. Itzla then directed me to",
  "~rent the Basement Room in the Quetzacalli Gorge Pub.",
];
const WAIT_FOR_CONTACT = [
  "{I travelled to the [Quetzacalli Gorge Pub{ and rented a room",
  "{there. I should wait in the room for [Itzla's Contact{ to",
  "{arrive.",
];
const MEET_CONTACT = [
  "{I travelled to the [Quetzacalli Gorge Pub{ and rented a room",
  "{there. I should meet with [Itzla's Contact{ in the room.",
];
const SHOPKEEPER = [
  "{I travelled to the [Quetzacalli Gorge Pub{ and rented a room",
  "{there. I met with [Itzla's Contact{, but they turned out to be",
  "[Itzla{ himself. He explained that his plan is for us to",
  "{infiltrate the [Twilight Emissaries{ by posing as new",
  "{recruits. He then told me that the [Quetzacalli Gorge",
  "[Shopkeeper{ is believed to be a member of the [Emissaries{. As",
  "{such, I should speak to him about joining.",
];
const TELL_ITZLA = [
  "{I travelled to the [Quetzacalli Gorge Pub{ and rented a room",
  "{there. I met with [Itzla's Contact{, but they turned out to be",
  "[Itzla{ himself. He explained that his plan is for us to",
  "{infiltrate the [Twilight Emissaries{ by posing as new",
  "{recruits. He then told me that the [Quetzacalli Gorge",
  "[Shopkeeper{ is believed to be a member of the [Emissaries{. As",
  "{such, I spoke to him about joining and he agreed to send",
  "{word to the [Emissaries{. I should let [Itzla{ know.",
];
const GORGE_DONE = [
  "~I travelled to the Quetzacalli Gorge Pub and rented a room",
  "~there. I met with Itzla's Contact, but they turned out to be",
  "~Itzla himself. He explained that his plan is for us to",
  "~infiltrate the Twilight Emissaries by posing as new",
  "~recruits. To do so, I spoke to the Quetzacalli Gorge",
  "~Shopkeeper, a member of the Emissaries, about joining. He",
  "~agreed to send word to them.",
];
const GO_TO_TEMPLE = [
  "{I returned [Itzla{ and let him know that the [Shopkeeper{ agreed",
  "{to contact the [Emissaries{ for us. [Itzla{ then asked me to",
  "{meet him at the [Twilight Temple{ where the [Emissaries{ are",
  "{based. I can find the [Temple{ east of [Quetzacalli Gorge{.",
];
const GORGE_AND_ITZLA_DONE = [
  "~I travelled to the Quetzacalli Gorge Pub and rented a room",
  "~there. I met with Itzla's Contact, but they turned out to be",
  "~Itzla himself. He explained that his plan is for us to",
  "~infiltrate the Twilight Emissaries by posing as new",
  "~recruits. To do so, I spoke to the Quetzacalli Gorge",
  "~Shopkeeper, a member of the Emissaries, about joining. He",
  "~agreed to send word to them. I returned to Itzla and let him",
  "~know that the Shopkeeper agreed to contact the Emissaries",
  "~for us. Itzla then asked me to meet him at the Twilight",
  "~Temple where the Emissaries are based.",
];
const RECRUITS = [
  "{I travelled to the [Twilight Temple{ east of [Quetzacalli Gorge",
  "{and met with [Itzla{ outside the [Tower of Ascension{. While we",
  "{wait to be called up to take our [Recruitment Tests{, [Itzla",
  "{suggested I speak to the other [Recruits{.",
];
const AUGUR = [
  "{I travelled to the [Twilight Temple{ east of [Quetzacalli Gorge",
  "{and met with [Itzla{ outside the [Tower of Ascension{. While we",
  "{waited to be called up to take our [Recruitment Tests{, I",
  "{spoke with the other [Recruits{. One of them told me the",
  "[Emissaries{ had a new leader called the [Augur{. I should",
  "{discuss this with [Itzla{.",
];
const RECRUITS_DONE = [
  "~I travelled to the Twilight Temple east of Quetzacalli Gorge",
  "~and met with Itzla outside of the Tower of Ascension. While",
  "~we waited to be called up to take our Recruitment Tests, I",
  "~spoke to the other Recruits. One of them told me the",
  "~Emissaries had a new leader called the Augur.",
];
const CALLED_IN = [
  "[Itzla{ and I were called into the [Tower of Ascension{ by",
  "[Forebearer Janus{. We should head inside and speak to him.",
];
const FIRST_TRIAL = [
  "[Itzla{ and I were called into the [Tower of Ascension{ by",
  "[Forebearer Janus{. He told us that to become [Emissaries{, we",
  "{need to overcome various [Trials{ within the [Tower{.",
];
const SECOND_TRIAL = [
  "[Itzla{ and I were called into the [Tower of Ascension{ by",
  "[Forebearer Janus{. He told us that to become [Emissaries{, we",
  "{need to overcome various [Trials{ within the [Tower{. We",
  "{successfully completed the first [Trial{, but three more",
  "{remain.",
];
const THIRD_TRIAL = [
  "[Itzla{ and I were called into the [Tower of Ascension{ by",
  "[Forebearer Janus{. He told us that to become [Emissaries{, we",
  "{need to overcome various [Trials{ within the [Tower{. We",
  "{successfully completed the two [Trials{, but two more remain.",
];
const FINAL_TRIAL = [
  "[Itzla{ and I were called into the [Tower of Ascension{ by",
  "[Forebearer Janus{. He told us that to become [Emissaries{, we",
  "{need to overcome various [Trials{ within the [Tower{. We",
  "{successfully completed the three [Trials{, but one more",
  "{remains.",
];
const TRIALS_PASSED = [
  "[Itzla{ and I were called into the [Tower of Ascension{ by",
  "[Forebearer Janus{. He tasked us with overcoming four [Trials",
  "{within the [Tower{, which we were successful in doing so. We",
  "{should speak to [Forebearer Janus{ about this.",
];
const TRIALS_DONE = [
  "~Itzla and I were called into the Tower of Ascension by",
  "~Forebearer Janus. He tasked us with overcoming four Trials",
  "~within the Tower, which we were successful in doing so. He",
  "~then invited us to attend an Initiation Ceremony in the",
  "~Temple.",
];
const CEREMONY = [
  "[Itzla{ and I should head to our [Initiation Ceremony{ in the",
  "[Temple{. We should wear our [Cultist Robes{ for the [Ceremony{.",
];
const DISCUSS_CEREMONY = [
  "[Itzla{ and I attended our [Initiation Ceremony{ in the [Temple{.",
  "{There, we discovered the [Augur{ to be [Metzli{. Not only that,",
  "{but [Metzli{ revealed [Ennuis{ and [Furia{ to be part of the",
  "[Emissaries{ as well, with her claiming them to be [Ralos{ and",
  "[Ranul{ reborn. I should discuss this with [Itzla{.",
];
const DUTIES = [
  "[Itzla{ and I attended our [Initiation Ceremony{ in the [Temple{.",
  "{There, we discovered the [Augur{ to be [Metzli{. Not only that,",
  "{but [Metzli{ revealed [Ennuis{ and [Furia{ to be part of the",
  "[Emissaries{ as well, with her claiming them to be [Ralos{ and",
  "[Ranul{ reborn. I discussed this with [Itzla{ and he suggested",
  "{we continue to investigate the [Emissaries{ to find out more",
  "{about their plans. To do so, we should talk to [Forebearer",
  "[Fides{ in the [Temple{ about our first duties.",
];
const CEREMONY_DONE = [
  "~Itzla and I attended our Initiation Ceremony in the Temple.",
  "~There, we discovered the Augur to be Metzli. Not only that,",
  "~but Metzli revealed Ennuis and Furia to be part of the",
  "~Emissaries as well, with her claiming them to be Ralos and",
  "~Ranul reborn. I discussed this with Itzla and he suggested",
  "~we continue to investigate the Emissaries to find out more",
  "~about their plans.",
];
const ENTER_RUINS = [
  "[Itzla{ and I spoke to [Forebearer Fides{ in the [Temple{ about",
  "{our first duties. She tasked us with helping to clear a path",
  "{into some [Old One Ruins{ known as [Tapoyauik{ beneath the",
  "[Temple{. We should head down into the [Ruins{ when we're ready.",
];
const BLOCKAGE = [
  "[Itzla{ and I spoke to [Forebearer Fides{ in the [Temple{ about",
  "{our first duties. She tasked us with helping to clear a path",
  "{into some [Old One Ruins{ known as [Tapoyauik{ beneath the",
  "[Temple{. To do so, I'll need to help mine through a [Blockage",
  "{in the [Ruins{.",
];
const DUTIES_DONE = [
  "~Itzla and I spoke to Forebearer Fides in the Temple about",
  "~our first duties. She tasked us with helping to clear a path",
  "~into some Old One Ruins known as Tapoyauik beneath the",
  "~Temple.",
];
const FIND_ITZLA = [
  "{I helped mine through a [Blockage{ in the [Ruins{. However, some",
  "[Nagua{ ambushed us on the other side, separating myself and",
  "[Itzla{. I'll need to progress through the [Ruins{ on my own and",
  "{meet up with [Itzla{ further ahead.",
];
const BLOCKAGE_DONE = [
  "~I helped mine through a Blockage in the Ruins. However, some",
  "~Nagua ambushed us on the other side, separating myself and",
  "~Itzla.",
];
const DOOR_OPENED = [
  "{I progressed through the [Ruins{ and met up with [Itzla{ again.",
  "{We managed to open a [Door{ that was blocking us from",
  "{progressing further. We should see where it leads.",
];
const AMOXLIATL_DONE = [
  "~I progressed through the Ruins and met up with Itzla again.",
  "~we managed to open a Door that was blocking us from",
  "~progressing further. On the other side we encountered a",
  "~Nagua called Amoxliatl. She impled that the Emissaries were",
  "~looking for something in the Tlati Rainforest, but didn't",
  "~share any more information. We were then interuppted by the",
  "~arrival of Metzli, Furia and Ennius, who captured Itzla.",
  "~Amoxliatl attacked, but the others fled, leaving me to deal",
  "~with her alone.",
];
const TELL_SERVIUS = [
  "{I fought [Amoxliatl{ off until she teleported me out of the",
  "[Ruins{. I should head for the [Sunrise Palace{ in [Civitas illa",
  "[Fortis{ to let them know what happened.",
];
const SERVIUS_DONE = [
  "~I fought Amoxliatl off until she teleported me out of the",
  "~Ruins. I then travelled to the Sunrise Palace in Civitas",
  "~illa Fortis where I encountered Servius. He prepared to pass",
  "~the news on to the Queen and assured me I'd be involved in",
  "~the plan to rescue Itzla.",
];

const GORGE = [PLAN_DONE];
const TOWER = [PLAN_DONE, GORGE_AND_ITZLA_DONE];
const TRIALS = [...TOWER, RECRUITS_DONE];
const TEMPLE = [...TRIALS, TRIALS_DONE];
const RUINS = [...TEMPLE, CEREMONY_DONE];
const CHASM = [...RUINS, DUTIES_DONE];
const DOOR = [...CHASM, BLOCKAGE_DONE];
const BANISHED = [...DOOR, AMOXLIATL_DONE];

/** The page shown from each stage until the next, latest first; `S` is the quest's stages. */
const pages = (S) => [
  [S.COMPLETE, [...BANISHED, SERVIUS_DONE, ["", "<col=ff0000>QUEST COMPLETE!"]]],
  [S.BANISHED, [...BANISHED, TELL_SERVIUS]],
  [S.DOOR_OPEN, [...DOOR, DOOR_OPENED]],
  [S.CHASM, [...CHASM, FIND_ITZLA]],
  [S.RUINS, [...RUINS, BLOCKAGE]],
  [S.BELOW, [...RUINS, ENTER_RUINS]],
  [S.THOUGHTS, [...TEMPLE, DUTIES]],
  [S.INITIATED, [...TEMPLE, DISCUSS_CEREMONY]],
  [S.ROBES, [...TEMPLE, CEREMONY]],
  [S.YIELDED, [...TRIALS, TRIALS_PASSED]],
  [S.TRAITOR, [...TRIALS, FINAL_TRIAL]],
  [S.SURVIVED, [...TRIALS, THIRD_TRIAL]],
  [S.PASSPHRASE, [...TRIALS, SECOND_TRIAL]],
  [S.TRIALS_EXPLAINED, [...TRIALS, FIRST_TRIAL]],
  [S.CALLED, [...TRIALS, CALLED_IN]],
  [S.MINGLED, [...TOWER, AUGUR]],
  [S.TOWER, [...TOWER, RECRUITS]],
  [S.ITZLA_LEFT, [PLAN_DONE, GORGE_DONE, GO_TO_TEMPLE]],
  [S.SHOP_AGREED, [...GORGE, TELL_ITZLA]],
  [S.TO_SHOP, [...GORGE, SHOPKEEPER]],
  [S.WOKE, [...GORGE, MEET_CONTACT]],
  [S.PAID, [...GORGE, WAIT_FOR_CONTACT]],
  [S.TO_GORGE, [RENT_ROOM]],
  [S.QUEEN_LEFT, [QUEENS_VISIT]],
  [S.STARTED, [PLAN]],
  [0, [NOT_STARTED]],
].map(([stage, parts]) => [stage, page(...parts)]);

module.exports = { pages };
