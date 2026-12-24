/**
 * Heroes' Quest's journal, from the user's revision 243 captures (HeroesQuest-PhoenixGangPt1 / Pt2): every line of a
 * Phoenix Gang run at stages 1, 2, 3, 5 and 6, with each proof carried or not, and the page with all three proofs.
 * The three proof lines follow the inventory, not the stage (live showed the armband's hint again at stage 6 once the
 * armband was banked), and the gang's progress lines follow them. With all three proofs carried live drops the
 * progress lines for its "Now that I have all required items" pair.
 *
 * Ours (no capture): the Phoenix stage 4 lines, the raw lava eel line, every Black Arm line and the completed page.
 * They are written in the captured lines' manner, the Black Arm ones from the Wiki's walkthrough.
 *
 * Live colours its text with the client macros @qj_normal@ (navy) and @qj_highlight@ (dark red); they are sent as the
 * colours they stand for, and the lines are sent as written (the quest sets journalAsSent).
 */
const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const colours = (line) => String(line).replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);

/** Ours: the quest list's overview reads this sentence (plain journal form, highlights closed with </col>). */
const NOT_STARTED = [
  `I can start this quest by speaking to ${DARK_RED}Achietties</col> outside the`,
  `${DARK_RED}Heroes' Guild</col>, south of ${DARK_RED}Burthorpe</col>.`,
];

const HEADER = "@qj_highlight@Achietties@qj_normal@ will let me into the @qj_highlight@Heroes' Guild@qj_normal@ if I can get:";

const FEATHER_HELD = "<str>An Entranan Firebird feather - I now have one on me!";
const FEATHER_HINT = "@qj_normal@An @qj_highlight@Entranan Firebird Feather@qj_normal@ - I should check on @qj_highlight@Entrana";

const EEL_HELD = "<str>A cooked lava eel - I now have one on me!";
/** Ours: a raw lava eel carried. */
const EEL_RAW = "@qj_normal@I have caught a @qj_highlight@lava eel@qj_normal@, now I need to @qj_highlight@cook@qj_normal@ it";
const EEL_ROD = "@qj_normal@I can catch a @qj_highlight@lava eel@qj_normal@ with my @qj_highlight@lava proof fishing rod";
const EEL_SLIME = "@qj_normal@I can make @qj_highlight@lava proof fishing line@qj_normal@ with Gerrant's @qj_highlight@slime";
const EEL_HINT = "@qj_normal@A @qj_highlight@cooked lava eel@qj_normal@ - I should speak to a @qj_highlight@fishing expert";

const ARMBAND_HELD = "<str>A Master Thieves Armband - I now have one on me!";
const armbandHint = (gang) => [
  `@qj_normal@A @qj_highlight@Master Thieves Armband@qj_normal@ - I worked with the @qj_highlight@${gang}@qj_normal@`,
  "@qj_highlight@@qj_normal@when I was searching for the @qj_highlight@Shield of Arrav@qj_normal@. I should visit",
  "@qj_highlight@@qj_normal@their hideout, maybe they can help me.",
];

const ALL_ITEMS = [
  "@qj_normal@Now that I have @qj_highlight@all required items@qj_normal@, I should go and speak to",
  "@qj_normal@@qj_highlight@@qj_highlight@Achietties@qj_normal@ and give them to her.",
];

/** Phoenix Gang progress, by stage (2 to 6). Stage 4 is ours. */
function phoenixProgress(stage) {
  const lines = [];
  if (stage < 2) return lines;
  lines.push("<str>I spoke to Straven about the Master Thieves Armband.");
  if (stage === 2) {
    lines.push("@qj_normal@He told me I can get one by stealing @qj_highlight@Pete's Candlestick");
    lines.push("@qj_normal@I should use the password he gave me at @qj_highlight@Brimhaven");
    return lines;
  }
  lines.push("<str>Then I told Alfonse the password 'Gherkin'.");
  if (stage === 3) {
    lines.push("@qj_normal@He said I should speak to @qj_highlight@Charlie@qj_normal@ round the back");
    return lines;
  }
  if (stage === 4) {
    lines.push("@qj_normal@Charlie told me about a secret door into @qj_highlight@Scarface Pete's");
    lines.push("@qj_highlight@@qj_normal@hideout, but he couldn't find a way of getting through it.");
    lines.push("@qj_normal@I should @qj_highlight@kill Grip@qj_normal@ and get the @qj_highlight@Treasure Room key@qj_normal@.");
    return lines;
  }
  lines.push("<str>Charlie told me about a secret door into Scarface Pete's");
  lines.push("<str><str>hideout, but he couldn't find a way of getting through it.");
  lines.push("<str>A rival gang member collected a candlestick for me after <str>I");
  lines.push("<str>killed Grip and got the Treasure Room key for them.");
  if (stage === 5) {
    lines.push("@qj_normal@As soon as they have given me my @qj_highlight@candlestick@qj_normal@ I should @qj_normal@head");
    lines.push("@qj_highlight@@qj_normal@back to @qj_highlight@Varrock@qj_normal@ and give it to @qj_highlight@Straven@qj_normal@ for my @qj_highlight@reward");
    return lines;
  }
  lines.push("<str>I gave Straven Scarface Pete's candlestick, and in reward <str>he");
  lines.push("<str>gave me a Master Thieves Armband to prove my skills.");
  return lines;
}

/** Black Arm Gang progress, by stage (7 to 13): all ours, after the Wiki's walkthrough and the Phoenix lines. */
function blackArmProgress(stage) {
  const lines = [];
  if (stage < 7) return lines;
  lines.push("<str>I spoke to Katrine about the Master Thieves Armband.");
  if (stage === 7) {
    lines.push("@qj_normal@She told me I can get one by stealing @qj_highlight@Pete's Candlestick");
    lines.push("@qj_normal@I should give the password @qj_highlight@'Four leaved clover'@qj_normal@ to @qj_highlight@Grubor");
    lines.push("@qj_highlight@@qj_normal@in @qj_highlight@Brimhaven");
    return lines;
  }
  lines.push("<str>Grubor let me into the Black Arm Gang's Brimhaven hideout.");
  if (stage === 8) {
    lines.push("@qj_normal@I should speak to @qj_highlight@Trobert@qj_normal@, who is in charge there.");
    return lines;
  }
  lines.push("<str>Trobert gave me Hartigen the Black Knight's I.D. papers.");
  if (stage === 9) {
    lines.push("@qj_normal@I should wear @qj_highlight@black armour@qj_normal@ and show the @qj_highlight@I.D. papers");
    lines.push("@qj_highlight@@qj_normal@to @qj_highlight@Garv@qj_normal@ outside @qj_highlight@Scarface Pete's@qj_normal@ mansion.");
    return lines;
  }
  lines.push("<str>Garv let me into Scarface Pete's mansion as Hartigen.");
  if (stage === 10) {
    lines.push("@qj_normal@I should report for duty to the head guard, @qj_highlight@Grip@qj_normal@.");
    return lines;
  }
  lines.push("<str>I reported to Grip as his new deputy.");
  if (stage === 11) {
    lines.push("@qj_normal@I need @qj_highlight@Grip's keyring@qj_normal@ to open the @qj_highlight@Treasure Room");
    lines.push("@qj_highlight@@qj_normal@and get the @qj_highlight@candlestick@qj_normal@.");
    return lines;
  }
  lines.push("<str>I found Scarface Pete's candlesticks in the Treasure Room.");
  if (stage === 12) {
    lines.push("@qj_normal@I should take the @qj_highlight@candlestick@qj_normal@ back to @qj_highlight@Varrock@qj_normal@ and give it");
    lines.push("@qj_highlight@@qj_normal@to @qj_highlight@Katrine@qj_normal@ for my @qj_highlight@reward");
    return lines;
  }
  lines.push("<str>I gave Katrine Scarface Pete's candlestick, and in reward <str>she");
  lines.push("<str>gave me a Master Thieves Armband to prove my skills.");
  return lines;
}

/**
 * @param stage the quest's stage (varp 188)
 * @param held { feather, cookedEel, rawEel, oilyRod, slime, armband }: what the player carries
 * @param blackArm the player's Shield of Arrav gang is the Black Arm Gang
 */
function buildJournal(stage, held, blackArm) {
  if (stage <= 0) return NOT_STARTED;
  if (stage >= 15) {
    // Ours: no capture opened the journal after the quest.
    return [
      "<str>Achietties let me into the Heroes' Guild once I brought her",
      "<str>an Entranan Firebird feather, a cooked lava eel and a",
      "<str>Master Thieves Armband.",
      "",
      "<col=ff0000>QUEST COMPLETE!",
    ];
  }
  const lines = [HEADER];
  lines.push(held.feather ? FEATHER_HELD : FEATHER_HINT);
  if (held.cookedEel) lines.push(EEL_HELD);
  else if (held.rawEel) lines.push(EEL_RAW);
  else if (held.oilyRod) lines.push(EEL_ROD);
  else if (held.slime) lines.push(EEL_SLIME);
  else lines.push(EEL_HINT);
  if (held.armband) lines.push(ARMBAND_HELD);
  else lines.push(...armbandHint(blackArm ? "Black Arm Gang" : "Phoenix Gang"));
  if (held.feather && held.cookedEel && held.armband) lines.push(...ALL_ITEMS);
  else if (stage >= 7) lines.push(...blackArmProgress(stage));
  else lines.push(...phoenixProgress(stage));
  return lines.map(colours);
}

module.exports = { buildJournal, NOT_STARTED };
