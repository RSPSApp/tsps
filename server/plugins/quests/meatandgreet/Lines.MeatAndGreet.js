/**
 * What the Meat and Greet talks need beside the transcript, from rsprox.com d53c688b24434f6e8f477502f0e8de91 (revision 242),
 * 8b105f45c5924287a09411ccef9d1f0d and c610ddfe5d614d4bb1d40b25b10f4007 (revision 243), which agree on every line here.
 */

/** Transcript words -> the words live has now. rsprox.net 1695 (revision 226) still had the transcript's. */
const WORDS = {
  "Well as an easterner, I've no doubt you're all too familiar with the wonder that is the kabit!":
    "Well, as an easterner, I've no doubt you're all too familiar with the wonder that is the kabit!",
  "Believe it or not, I never used to be keen on opening the Kingdom to outsiders. In fact, I even spent some time as part of the Varlaless movement.":
    "Believe it or not, I never used to be keen on opening the kingdom to outsiders. In fact, I even spent some time as part of the Varlaless movement.",
  "Well in that case, why don't you take this kebab to one of our connoisseurs outside and see what they reckon.":
    "Well, in that case, why don't you take this kebab to one of our connoisseurs outside and see what they reckon.",
  "Well I suppose I am.": "Well, I suppose I am.",
  "Well he seems very confident about this one.": "Well, he seems very confident about this one.",
  "Well I did run into a slight complication, but apart from that, it went very well.": "Well, I did run into a slight complication, but apart from that, it went very well.",
  "Well the good news is that his spices arrived this morning. The bad news is that I can't get the box open.":
    "Well, the good news is that his spices arrived this morning. The bad news is that I can't get the box open.",
  "Well this is the first time I've ever had to order in spices from the east, so I needed to find a reputable supplier. I ended up going with a guy called Ali Morrisane who seemed like he knew his stuff.":
    "Well, this is the first time I've ever had to order in spices from the east, so I needed to find a reputable supplier. I ended up going with a guy called Ali Morrisane who seemed like he knew his stuff.",
  "Well we'd never say no to some extra help, and it would mean we'd be able to get working on Emelio's order faster.":
    "Well, we'd never say no to some extra help, and it would mean we'd be able to get working on Emelio's order faster.",
  "Well I suppose they did impress me, and we do have a young minotaur spare from that promoter who had to pull out. Very well, you can make use of him.":
    "Well, I suppose they did impress me, and we do have a young minotaur spare from that promoter who had to pull out. Very well, you can make use of him.",
};

/**
 * Head animations of player lines that other quests have too, where data/chathead-animations.json would reach them all. The
 * rest of the quest's lines are in that file.
 */
const PLAYER_HEADS = {
  "That's right!": 567,
  "Don't mention it.": 567,
  "Perfect! Thank you for sorting that.": 567,
  "If you're sure.": 575,
  "I'll get right on it.": 567,
  "Sounds good to me.": 567,
  "What do you make of this?": 567,
  "How do we do that?": 554,
  "So you'll help?": 554,
  "Oh boy...": 596,
  "But...": 575,
  "Fine.": 610,
  "Right...": 575,
  "I think so.": 567,
};

/** The player's lines that Lelia hears with another head. */
const LELIA_HEADS = { "I think so.": 588 };

/** Emelio's and the player's lines with the portions filled in. */
const HEADS = { summary: 569, portions: 588 };

module.exports = { WORDS, PLAYER_HEADS, LELIA_HEADS, HEADS };
