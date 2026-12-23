"use strict";
/**
 * Tai Bwo Wannai Trio's quest journal. Sources, marked on each line below:
 *  - live recordings: the started page (rev 227) and the page once Tiadeche has asked for Tinsay's instructions, which has the
 *    whole of Lubufu's section (rev 243). Everything not marked is theirs;
 *  - QH: Quest Helper's own texts (TaiBwoWannaiTrio.java), which it compares with the live journal, "I have give him" included;
 *  - RS3: the RuneScape Wiki's "Transcript:Tai Bwo Wannai Trio/Journal", RuneScape 3's finished page of the same quest;
 *  - ours: the rest, the order of the sons' sections (as in the list above them) and the finished page's line breaks.
 */
const { page } = require("../JournalPage");

/** Paragraphs with a blank line between them, as the recorded sections have. */
const paragraphs = (...parts) => parts.filter(Boolean).flatMap((part, index) => (index ? ["", ...part] : part));
const section = (name, done, ...parts) => ["", done ? `~${name}:` : `[${name}:`, ...paragraphs(...parts)];
const either = (done, struck, open) => (done ? struck : open);

function tamayuSection(t, player, state) {
  const { TAMAYU, KEY } = t;
  if (state < TAMAYU.WATCHED) return [];
  const done = state >= TAMAYU.DONE;
  const agile = done || t.state(player, KEY.AGILITY) >= 4;
  const armed = done || Boolean(t.state(player, KEY.SPEAR) & 4);
  return section("Tamayu", done,
    [`${done ? "~" : "{"}He appears to be having difficulty in the hunt.`], // QH
    either(agile, ["~I have increased his agility to match the Shaikahan's."], // QH
      ["{He cannot match the [Shaikahan's agility{."]), // ours
    either(armed, ["~I have give him a stronger and Karambwan poisoned spear."], // QH
      ["{He needs a [stronger spear{, poisoned with [Karambwan{."]), // ours
    done ? ["~Tamayu has slain the Shaikahan!"] // QH
      : agile && armed && ["{I should go with him on his [next hunt{."]); // ours
}

function tinsaySection(t, state) {
  const { TINSAY } = t;
  if (state < TINSAY.BANANA) return [];
  if (state < TINSAY.SANDWICH) return section("Tinsay", false, ["{He requires [banana in Karamja rum{ to repair the tribal", "{statue."]); // QH, "statue." ours
  const rum = ["~I have given him sliced banana in Karamja rum."]; // QH
  if (state < TINSAY.BONES) return section("Tinsay", false, rum, ["{He requires a [seaweed in monkey skin sandwich{."]); // ours
  const sandwich = ["~I have given him a seaweed in monkey skin sandwich."]; // QH
  if (state < TINSAY.DONE) {
    return section("Tinsay", false, rum, sandwich, ["{He requires [burnt Jogre bones{ marinated in [Karambwanji{."]); // ours
  }
  return section("Tinsay", true, rum, sandwich, ["~I have given him a burnt Jogre bones marinated in", "~Karambwanji."]); // QH, "Karambwanji." ours
}

function tiadecheSection(t, state) {
  const { TIADECHE } = t;
  if (state < TIADECHE.WAITING) return [];
  if (state < TIADECHE.TRAPPED) {
    return section("Tiadeche", false, ["{He will only return to the village once he has caught a", "[Karambwan{."]); // QH, "Karambwan." ours
  }
  const caught = ["~He has successfully caught a Karambwan."];
  if (state < TIADECHE.ASKED_MANUAL) return section("Tiadeche", false, caught, ["{I should ask [Tiadeche{ to return to the village."]); // ours
  if (state < TIADECHE.HAS_MANUAL) {
    return section("Tiadeche", false, caught, ["{I must take a [Karambwan vessel{ to [Tinsay{ and retrieve", "[crafting instructions{ for [Tiadeche{."]);
  }
  const retrieved = ["~I have taken a Karambwan vessel to Tinsay and", "~retrieved crafting instructions for Tiadeche."]; // ours, then QH
  if (state < TIADECHE.DONE) return section("Tiadeche", false, caught, retrieved, ["{I must take the [crafting instructions{ to [Tiadeche{."]); // ours
  return section("Tiadeche", true, caught, retrieved);
}

function lubufuSection(t, state, betrayed) {
  const { LUBUFU } = t;
  if (state < LUBUFU.MET) return [];
  const helping = state >= LUBUFU.FETCH;
  const mark = helping ? "~" : "{";
  const given = state >= LUBUFU.GIVEN;
  const bait = given ? "~" : "{";
  const apprentice = state >= LUBUFU.APPRENTICE;
  return section("Lubufu", apprentice && betrayed,
    [`${mark}Lubufu is a crochety old fisherman just south of Brimhaven.`],
    [`${mark}He appears to have a local monopoly over the sale of`, `${mark}Karambwan.`],
    helping && ["~Lubufu has difficulty collecting bait, due to his age. I have", "~offered to help collect bait. Lubufu has accepted."],
    helping && [`${bait}Apparently the bait is Karambwanji, which shoal in a Holy Lake`, `${bait}south of Tai Bwo Wannai.`],
    helping && (given ? ["~I have given Lubufu 20 Karambwanji."] : ["{I must give [Lubufu{ 20 raw [Karambwanji{."]), // the second is ours
    state >= LUBUFU.REFUSED && ["~Lubufu has offered to train me as his apprentice."],
    apprentice && ["~I have accepted Lubufu's offer."],
    apprentice && betrayed && ["~I have betrayed the secret of the Karambwan to Tiadeche!"]);
}

/** RS3's finished page; what each son gives is said once he has given it. */
function finished(t, player) {
  const { KEY, TIADECHE, TINSAY, TAMAYU } = t;
  return paragraphs(
    ["~Trufitus communed with the gods to determine Tai Bwo", "~Wannai Village is safe. I delivered the news to Timfraku,",
      "~who requested that I seek out his sons and return them to", "~the village."],
    ["~I had to help a depressed fisherman, betray another, assist", "~in destroying an insurmountable beast and do unspeakable", "~things to Jogre bones."],
    ["~As a reward Timfraku gave me a stack of gold coins."],
    t.state(player, KEY.TAMAYU) >= TAMAYU.CLAIMED && ["~Tamayu has given me a Karambwan poisoned rune spear and", "~has trained me in combat technique."],
    t.state(player, KEY.TINSAY) >= TINSAY.CLAIMED && ["~Tinsay has done something to the tribal statue since his", "~return. I'm not sure quite what it is. He also trained me in", "~cooking technique."],
    t.state(player, KEY.TIADECHE) >= TIADECHE.CLAIMED && ["~Tiadeche has shown me how to properly cook Karambwan, is", "~willing to sell them at a low price and has trained me in", "~fishing technique."],
    ["<col=ff0000>QUEST COMPLETE!"],
  );
}

function text(t, player) {
  const { STAGE, KEY, TIADECHE, TINSAY, TAMAYU } = t;
  const stage = t.stage(player);
  if (stage < STAGE.STARTED) {
    return [
      "{I can start this quest by speaking to",
      "[Timfraku{ in [Tai Bwo Wannai{.",
      "",
      "{I must have completed [Jungle Potion{.",
      "{I will need 30 Cooking, 15 Agility and 5 Fishing.",
    ];
  }
  if (stage >= STAGE.COMPLETE) return finished(t, player);
  const over = stage >= STAGE.BROTHERS_DONE;
  const [tamayu, tinsay, tiadeche, lubufu] = [KEY.TAMAYU, KEY.TINSAY, KEY.TIADECHE, KEY.LUBUFU].map((key) => t.state(player, key));
  // Tiadeche is recorded struck out with his catch made and his instructions still to fetch.
  const son = (name, done) => `${over || done ? "~" : "["}${name}`;
  return [
    ...(over ? ["~I need to find the three sons of Timfraku:"] : ["{I need to find the three sons of [Timfraku:"]),
    son("Tamayu", tamayu >= TAMAYU.DONE),
    son("Tinsay", tinsay >= TINSAY.DONE),
    son("Tiadeche", tiadeche >= TIADECHE.TRAPPED),
    "",
    `${over ? "~" : "{"}I need to convince them to return to the village.`,
    ...(over ? ["", "{[Timfraku's{ sons have agreed to return. I should speak to him."] : []), // ours
    ...tamayuSection(t, player, tamayu),
    ...tinsaySection(t, tinsay),
    ...tiadecheSection(t, tiadeche),
    ...lubufuSection(t, lubufu, tiadeche >= TIADECHE.TRAPPED),
  ];
}

module.exports = { buildJournal: (t, player) => page(text(t, player)) };
