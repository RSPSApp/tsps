/**
 * A cat follower's Talk-to: its own words with a catspeak amulet worn (or Dragon Slayer II's cat speech), else its
 * greeting. The Interact option's menu is CatInteract's; what it says there with catspeak is `STROKE` and `SHOO` here.
 *
 * rsprox captures: with catspeak, Talk-to opens "Select an option" with the four topics and comes back to it after each
 * (232/3216 tick 3767 and a recording of revision 243, a cat; another of revision 243, a hellcat; 232/3219 ticks
 * 20687 and 22517-23252, kittens). Without it: "Hey kitty. What's new?" and "Meow!" (a recording of revision 242).
 * The words are the Wiki's transcripts (npc-dialogues.json); `RECORDED` has the captures' own wording and faces.
 *
 * Ours: a cat whose greeting without catspeak the Wiki lists as missing (overgrown, wily, lazy, every hellcat) uses the
 * cat's or the kitten's; the edges of "close to being overgrown" and of a wily or lazy cat's moods; the areas' borders.
 */
let api, services;
/** cat follower -> ends the talk it has open. */
const talks = new WeakMap();

const CATSPEAK = [4677, 6544]; // catspeak amulet, (e)
const WHERE = "Where do you want to go?", ANYWHERE = "Is there anywhere in particular that you would like to go?";
const CHORES_PAGE = "A Tail of Two Cats";
const CHAT_NEUTRAL_2 = 589, CHAT_NEUTRAL_3 = 590, CHAT_CONFUSED = 575, CHAT_LAUGH = 605;
const CHAT_SAD = 611, CHAT_ANGRY = 614;

/** stage -> its transcript page and the start of its catspeak variants; `moods` picks between a happy, content and unhappy cat. */
const TALK = {
  kitten: { page: "Kitten", variant: "standard-dialogue-with-a-catspeak-amulet" },
  cat: { page: "Cat", variant: "standard-dialogue-with-catspeak" },
  overgrown: { page: "Overgrown cat", variant: "standard-dialogue-with-catspeak" },
  wily: { page: "Wily cat", variant: "standard-dialogue-with-catspeak", moods: true },
  lazy: { page: "Lazy cat", variant: "standard-dialogue-with-catspeak", moods: true },
  hellkitten: { page: "Hellcat", variant: "standard-dialogue-with-catspeak-hell-kitten-talk-to" },
  hellcat: { page: "Hellcat", variant: "standard-dialogue-with-catspeak-normal-hellcat-talk-to" },
  overgrown_hellcat: { page: "Hellcat", variant: "standard-dialogue-with-catspeak-overgrown-hellcat-talk-to" },
  wily_hellcat: { page: "Hellcat", variant: "standard-dialogue-with-catspeak-wily-hellcat", moods: true },
  lazy_hellcat: { page: "Hellcat", variant: "standard-dialogue-with-catspeak-lazy-hellcat", moods: true },
};
const PAGES = new Set([...Object.values(TALK).map(({ page }) => page), CHORES_PAGE]);
const GREETING = {
  kitten: { page: "Kitten", variant: "standard-dialogue-without-a-catspeak-amulet" },
  cat: { page: "Cat", variant: "standard-dialogue-without-catspeak" },
};
/** What a cat says to its owner's cat ears; the Wiki has the same words on every cat's page. */
const EARS = { page: "Cat", variant: "standard-dialogue-with-a-catspeak-amulet-and-cat-ears" };

/** Transcript line -> the captures' wording and face, where either differs from the transcript's or from chatneu1. */
const RECORDED = new Map(Object.entries({
  "Good but could we go hunting again soon? One of my friends got a medal from Gertrude for catching lots of mice.":
    ["Good, but could we go hunting again soon? One of my friends got a medal from Gertrude for catching lots of mice.", CHAT_NEUTRAL_3],
  "I'm not too old, and not too young. In fact I think I'm just right.":
    ["I'm not too old, and not too young. In fact, I think I'm just right.", CHAT_NEUTRAL_2],
  "I want to go chase things kill them and then eat them, purrr.":
    ["I want to go chase things, kill them, and then eat them, purrr.", CHAT_NEUTRAL_2],
  "Let's go to the ratpits in Ardougne. I think I fancy a fight!":
    ["Let's go to the rat pits in Ardougne. I think I fancy a fight!", CHAT_NEUTRAL_2],
  "Practically perfect in every way. Ready for world domination.": [null, CHAT_NEUTRAL_2],
  "I fancy pointing and laughing at some demons. They always make me cackle.": [null, CHAT_NEUTRAL_2],
  "Why's that?": [null, CHAT_CONFUSED],
  "Well, have you never noticed how well ghouls and demons get on?": [null, CHAT_NEUTRAL_2],
  "No... Can't say I have.": ["No... can't say I have.", undefined],
  "Yeah... Demons are a ghoul's best friend.": [null, CHAT_LAUGH],
  "Hmm. I'm not sure I understand that. Is it some kind of joke?": ["Is that some kind of joke?", undefined],
}));

/**
 * What the player and the cat say after a stroke (chathap1), with catspeak: 3219 ticks 23691-23695, 3216 tick 5492 and,
 * for the hellcat, a recording of revision 243.
 */
const STROKE = {
  kitten: [["player", "Who's Gielinor's most ferocious kitten?"], ["cat", "Me! Me! <col=0000ff>~ Roar!"], ["player", "Aww! So squeaky!"]],
  cat: [["player", "Who's a good cat then?"], ["cat", "Me! Me! Scratch me behind the ears."]],
  overgrown: [["player", "Hey there fatty! Fancy a tummy rub?"], ["cat", "Purr, nice master."]],
  hellkitten: [["player", "Who's a good little evil cat then?"], ["cat", "Me! Me! Find me some fish heads to crunch! Yum yum."]],
  hellcat: [["player", "Who's an evil little kitty then?"], ["cat", "Hiss Hiss! Me! Do it again!"]],
  overgrown_hellcat: [["player", "Hey there fat cat! Fancy a stroke?"], ["cat", "Only because I know it amuses you. I couldn't care less... mmmmmmmm."]],
  wily: [], lazy: [], wily_hellcat: [], lazy_hellcat: [], // the purr alone (Wiki)
};

/** What they say before "Shoo cat!", with catspeak: the kitten's as recorded (3219 ticks 23995-24005), the others the Wiki's. */
const SHOO = {
  kitten: [
    ["player", "I'm just fed up with you, you're just so needy! Can't you just look after yourself for a bit?", CHAT_NEUTRAL_2],
    ["cat", "Meeeeow, don't leave me master! I'm sorry, I'll be a good kitty from now on, meoooww.", CHAT_SAD],
    ["player", "No! I've really had it with you, now scat!", CHAT_ANGRY],
  ],
  cat: [
    ["player", "Go on, get lost."],
    ["cat", "I was going anyway, hiss. You're probably the worst adventurer ever, I bet you'll be killed by a chicken before too long, hisss!"],
  ],
  overgrown: [
    ["player", "I've had enough of you and your whining, all you do is mope around all day. Just go away and don't come back."],
    ["cat", "I'm getting tired of your company anyway! You must be the most boring adventurer ever. You couldn't find your way to Lumbridge without me."],
  ],
  wily: [
    ["player", "Hit the road cat. I've had enough of you. All you ever want to do is go hunting rats. Gah!"],
    ["cat", "Pah! You were no fun anyway."],
  ],
  lazy: [
    ["player", "That's it, scram, go away and don't come back, you big sack of laziness."],
    ["cat", "Hiss! I can't believe I wasted so much of my time with you. Pah! Next time I'll find a proper adventurer as a companion."],
  ],
  hellkitten: [
    ["player", "I've had enough of your whiny attitude cat. Now get lost!"],
    ["cat", "Me? Whiny? Well, if that isn't the demon calling the imp red! I'll hunt you down when I'm bigger and you'll be sorry!"],
    ["player", "I'm sorry... all is forgiven!"],
    ["cat", "It's too late for you, no-fur. I hope you get your sword stuck and a dragon falls on your head. Now shoo!"],
  ],
  hellcat: [
    ["player", "Go on, get lost."],
    ["cat", "Thank Zamorak for that. Finally some freedom from your ugly face!"],
  ],
  overgrown_hellcat: [
    ["player", "I've had just about all I can take from you and your bad attitude. Now scat, cat!"],
    ["cat", "You bore me. I had my things packed weeks ago anyway, I was just hanging about to see how many little presents I could leave in your Bank."],
    ["player", "If I find you've messed things up in there I'll..."],
    ["cat", "You'll what? Come on now, let's be honest. You couldn't fight your way out of a cow field. I'm off!!"],
  ],
  wily_hellcat: [
    ["player", "You're too old. I'm upgrading to a newer model!"],
    ["cat", "Yes, me too. Have fun with whatever rock you crawl under."],
  ],
  lazy_hellcat: [
    ["player", "Hit the road cat. And don't you come back no more no more no more no more!"],
    ["cat", "You're the meanest old adventurer I've ever met - and your singing is terrible!"],
  ],
};

/** Where the cats' answers differ by place: [min x, max x, min y, max y]. The pits are RatPits' boundaries. */
const PLACES = {
  "varrock sewers": [3136, 3327, 9856, 9919],
  "sewers of varrock": [3136, 3327, 9856, 9919],
  "port sarim rat pits": [2948, 3002, 9618, 9662],
  "ardougne ratpits": [2638, 2672, 9615, 9652],
  lumbridge: [3200, 3263, 3200, 3263],
  ardougne: [2432, 2687, 3264, 3343],
};

function attach(pluginApi, petServices) {
  api = pluginApi;
  services = petServices;
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:line", line);
  api.onCustomEvent("npc-dialogue:action", ageBox);
  api.onCustomEvent("npc-dialogue:choice", choice);
}

const worn = (player, slot) => player.getEquipment?.()?.get?.(slot)?.getId?.() ?? -1;

function understands(player) {
  if (CATSPEAK.includes(worn(player, api.core.Equipment.AMULET_SLOT))) return true;
  const ability = { player, understands: false };
  api.emitCustomEvent("catspeak:can-understand", ability);
  return ability.understands;
}

function wearsEars(player) {
  const { ItemIdentifiers, Equipment } = api.core;
  return [ItemIdentifiers.CAT_EARS, ItemIdentifiers.CAT_EARS_2, ItemIdentifiers.HELL_CAT_EARS].includes(worn(player, Equipment.HEAD_SLOT));
}

/** The stage of the player's own cat, if `npc` is that follower. */
function ownStage(player, npc) {
  if (!npc || player?.getAttribute?.(services.currentAttribute) !== npc) return null;
  return services.catInfoOf(services.getPetByNpcId(npc.getId()))?.stage ?? null;
}

const followedBy = (option, step) => ({ ...option, steps: [...option.steps, step] });

/**
 * The four topics as one menu, where the dump lost the Wiki's layout: the happy lazy cat's list is split in two by its
 * first answer's last line, two of a hell-kitten's ages leave out the player's question, and a wily cat's "Is there
 * anywhere in particular that you would like to go?" goes on to what it says to "Where do you want to go?".
 */
function arrange(steps) {
  if (steps[0]?.type !== "choice") return steps;
  const options = [];
  for (const step of steps) {
    if (step.type === "choice") options.push(...step.options);
    else options.push(followedBy(options.pop(), step));
  }
  const where = options.find((option) => option.text === WHERE)?.steps.slice(1) ?? [];
  const asked = (option) => {
    const answers = option.steps.map((step) => (step.type !== "condition" ? step
      : { ...step, steps: step.steps.filter((entry) => entry.player !== option.text) }));
    if (answers[0]?.player !== option.text) answers.unshift({ player: option.text });
    const anywhere = answers.findIndex((step) => step.player === ANYWHERE);
    return { ...option, steps: anywhere < 0 ? answers : [...answers.slice(0, anywhere + 1), ...where] };
  };
  return [{ ...steps[0], options: options.map(asked) }];
}

function play(player, npc, variant, select) {
  const start = { player, npc, npcId: npc.getId(), variant, select, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", start);
  if (start.cancel) talks.set(npc, start.cancel);
  return start.handled;
}

/** The cat goes, or is swapped for its next stage: its talk closes, as nothing would answer for it any more. */
function stop(npc) {
  const cancel = talks.get(npc);
  talks.delete(npc);
  cancel?.();
}

/** The cat's everyday talk, its owner's worn amulet and ears in mind. */
function everyday(player, npc, stage) {
  if (!understands(player)) return play(player, npc, GREETING[stage === "kitten" || stage === "hellkitten" ? "kitten" : "cat"]);
  if (wearsEars(player)) return play(player, npc, EARS);
  const { page, variant, moods } = TALK[stage];
  return play(player, npc, { page, variant: moods ? `${variant}-${services.catMood(player)}` : variant }, arrange);
}

/** Talk-to. "pets:cat-talk" { player, npc, variant } lets a quest give a cat that can be understood something else to say. */
function talk(player, npc) {
  const stage = ownStage(player, npc);
  if (!stage) return;
  const request = { player, npc, variant: null };
  if (understands(player)) api.emitCustomEvent("pets:cat-talk", request);
  if (request.variant && play(player, npc, request.variant)) return;
  everyday(player, npc, stage);
}

/** Whether this dialogue event is the player's own cat speaking one of its pages. */
const mine = (event) => (PAGES.has(event.playing?.page) ? ownStage(event.player, event.npc) : null);

/** "Ask about something else." after a quest's question: the everyday talk (the transcript leaves the option empty). */
function choice(event) {
  if (event.playing?.page !== CHORES_PAGE || event.option !== "Ask about something else.") return;
  const stage = ownStage(event.player, event.npc);
  if (stage) event.end = everyday(event.player, event.npc, stage);
}

function line(event) {
  const stage = mine(event);
  if (!stage) return;
  // The chores' lines name one cat of all; it is this one that talks.
  if (typeof event.step?.speaker === "string") {
    event.speakerId = event.npc.getId();
    event.speakerName = event.definition?.getName?.();
  }
  const [words, face] = RECORDED.get(event.text) ?? [];
  if (words) event.text = words;
  if (face !== undefined) event.expression = face;
  if (event.text.startsWith("I'm [x] months old.")) event.text = `I'm ${Math.floor(services.kittenAge(event.player).age / 15)} months old.`;
}

/** The kitten's age box after its answer (3219 tick 22698). */
function ageBox(event) {
  if (event.kind !== "message" || !String(event.text).startsWith("Age of your kitten: [x]") || !mine(event)) return;
  const { age, left } = services.kittenAge(event.player);
  event.text = `Age of your kitten: ${services.duration(age)}. Approximate time until fully adult: ${services.duration(left)}, assuming you look after it.`;
  event.box = { statement: true };
}

const inPlace = (player, [minX, maxX, minY, maxY]) => {
  const at = player.getLocation();
  return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
};

/** The transcripts' conditions, by their words: null for any that is not a cat's. */
function condition({ player, npc, text }) {
  const stage = ownStage(player, npc);
  if (!stage) return null;
  const words = String(text ?? "").trim().replace(/:$/, "").toLowerCase();
  const { hungry, lonely, growingFat } = services.catNeeds(player);
  switch (words) {
    case "if not very hungry and doesn't need attention": return !hungry && !lonely;
    case "if very hungry": return hungry;
    case "if it really needs attention": return lonely && !hungry;
    case "before earning the cat training medal": return !services.ownsMedal(player);
    case "after earning the cat training medal": return services.ownsMedal(player);
    case "standard dialogue": case "normal dialogue": return !growingFat;
    case "when getting close to being overgrown": return growingFat;
    case "if wearing a dragon chainbody": return wearsDragonChain(player);
    case "if wearing anything else": return !wearsDragonChain(player);
  }
  const place = /^(?:when|if the player is) (not )?in (?:the )?(.+)$/.exec(words);
  if (place && PLACES[place[2]]) return inPlace(player, PLACES[place[2]]) !== Boolean(place[1]);
  // "If the player is elsewhere" stays unanswered: the engine takes it when none of its own list's places holds.
  if (!/kitten/.test(words)) return null;
  const { age, left } = services.kittenAge(player);
  if (/less than 15 minutes old/.test(words)) return age < 15;
  if (/15-29 minute/.test(words)) return age >= 15 && age < 30;
  if (/more than \d+ minutes until fully adult/.test(words)) return age >= 30 && left >= 15;
  if (/less than 15 minutes until fully adult/.test(words)) return age >= 30 && left < 15;
  return null;
}

function wearsDragonChain(player) {
  const { ItemDefinition, Equipment } = api.core;
  return (ItemDefinition.forId(worn(player, Equipment.BODY_SLOT))?.getName?.() ?? "").toLowerCase().startsWith("dragon chainbody");
}

module.exports = { attach, talk, stop, understands, STROKE, SHOO };
