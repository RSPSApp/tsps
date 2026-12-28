// Run after `yarn build`: node --test tests/souls-bane-recorded.test.cjs
//
// A Soul's Bane's scenes, talks and scroll as rsprox.com 00053d5da5cb4fbdbfb6a77609269945 (ticks 336-3379, world 503) and
// ef167fcf0e574c6e8a2779b2f3f738b0 (ticks 1652-4241, world 524) have them, both revision 243 on normal worlds. The numbers below
// are read from the recordings, which agree on them; each scene's ticks count from its first packet, and from each continue.
// The rift after the quest is that of rsprox.net 3226 (revision 232, world 367).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, LOC, RIFT, at, near, inside, source, varbit, mounted, visitor, standing, climbDown, click, queueSwing, sent, tick, watch, watchTick, assertFree, each } = require("./helpers/souls-bane-scenes.cjs");
const songPackets = require("./helpers/song-packets.cjs");

before(setup);
after(h.teardown);

const LAUNA = 2009, TOLNA = 2010;
const VARBIT = { FEAR_HOLE: 2012, FEAR_KILLS: 2019, LAST_HOLE: 2027, REAPER_UP: 2035, EXIT_LIT: 2030, RACK: 2029, WATCHED: 2560, FOV: 4606 };
const free = (f) => !f.player.getMovementQueue().isMovementBlocked() && !h.shown(f);
const seen = (f) => varbit(f, VARBIT.WATCHED) === 1;
const stage = (value) => (f) => h.stage(f) === value;

/** Into the rift, and through a room's way out once its first line is read; returns the tick the scene starts on. */
const through = (loc, done) => async (f) => {
  await climbDown(f);
  await watch(f, () => free(f));
  await click(f, loc);
  await watch(f, () => f.player.getMovementQueue().isMovementBlocked());
  const from = f.tick;
  await watch(f, () => done(f) && free(f));
  tick(f, 4);
  return from;
};

const line = (npc, face, text, head, over = text) => [`you face ${face}`, `${npc} shout "${over}"`, `head ${head}`, `"${text}"`];
const VOICE = {
  anger: "Why should I, Tolna, be trapped in such a wretched place?", rage: "Arrghh, It's not fair! Feel my ANGER!",
  fear: "It's so quiet and dark. I FEAR I may never escape this horrid place.", help: "Mum, Dad, help me!",
  confusion: "Where am I? How long have I been here? Am I still the person I once was?", confused: "Oh why am I so CONFUSED?",
  hope: "What's the point? No-one will ever help me.", hopeless: "I'm not worth anything. Will anyone ever combat my HOPELESSNESS?",
};
const BRANA = "2979,5210";
const pleads = (text, head) => ({ 1: line(1056, BRANA, text, head) });

/** Scene -> [stage, a memory still owed, how it is played, what is sent]. The parts are cut at the player's continues. */
const SCENES = {
  "the first climb, into the room of anger": [1, {}, async (f) => {
    const from = f.tick + 1;
    await climbDown(f, 1);
    await watch(f, () => h.stage(f) === 2 && free(f));
    tick(f, 4);
    return from;
  }, [
    { 0: ["you face 3310,3452", "camera at 3307,3444,450 100,100", "camera on 3310,3452,25 100,100"], 1: ["you play 3838"], 2: ["dark"],
      5: ["you play -1", '""', "1060 at 3025,5234", "1061 at 3014,5228"],
      7: ["jingle 180 13030ms", "camera at 3039,5237,425 232,100", "camera on 3034,5239,300 232,100", "light"],
      8: [`"${VOICE.anger}"`, "camera at 3032,5245,475 4,4", "camera on 3008,5219,300 4,4"], 13: [`"${VOICE.anger}"`, "may go on"] },
    { 0: [`"${VOICE.rage}"`, "sound 1776", "camera at 3017,5237,475 4,4", "camera on 3025,5216,300 4,4"],
      6: ["camera at 3029,5227,625 4,4", "camera on 3035,5228,300 4,4"], 11: [`"${VOICE.rage}"`, "may go on"] },
    { 0: ['""', "dark"], 4: ["light", "1060 at 3025,5234", "1061 at 3014,5228", "1062 at 3029,5222", "1065 at 3035,5237"] },
  ]],
  "Tolna leaves home": [3, { owed: true }, through(LOC.TUNNEL, seen), [
    { 0: ["you face 3038,5228", "dark"],
      5: ["1055 at 3248,3396", "1055 face 3258,3396", "1059 at 3249,3396", "1059 face 3239,3396", "camera at 3257,3392,650 232,100", "camera on 3248,3397,25 232,100"],
      6: ["light", "jingle 178 45250ms"], 8: line(1055, "3248,3396", "Where are you going?", 588), 9: ["1059 face 3248,3396"] },
    { 0: line(1059, "3250,3398", "I can't live with your rules any more, Mother.", 588, "I can't live with your rules any longer, Mother.") },
    { 0: line(1059, "3250,3398", "I'm tired of working hard for very little money. There's great wealth that's mine for the taking!", 589) },
    { 0: line(1055, "3248,3396", "But why? We're surviving perfectly fine on what we're earning.", 555) },
    { 0: line(1059, "3250,3398", "I'm tired of your pathetic outlook. Good bye.", 588) },
    { 3: [...line(1055, "3248,3396", "Tolna?", 610), "1055 face 3244,3407"] },
    { 0: line(1055, "3248,3396", "TOLNA !!!", 571) },
    { 0: ["dark"], 4: ["light"] },
  ]],
  "into the room of fear": [3, {}, through(LOC.TUNNEL, stage(4)), [
    { 0: ["you face 3038,5228", "dark"], 3: ['""'], 5: ["jingle 182 15808ms", "camera at 3047,5246,400 232,100", "camera on 3053,5218,200 232,100"],
      6: [`"${VOICE.fear}"`, "light", "camera at 3052,5226,375 4,4"], 14: ["camera at 3067,5235,375 100,100", "camera on 3069,5216,150 100,100"],
      18: [`"${VOICE.fear}"`, "may go on"] },
    { 0: [`"${VOICE.help}"`, "camera at 3051,5234,400 100,100", "camera on 3045,5236,100 100,100"],
      4: ["camera at 3058,5237,375 100,100", "camera on 3062,5241,100 100,100"], 9: [`"${VOICE.help}"`, "may go on"] },
    { 0: ['""', "dark"],
      5: ["light", "head 589", '"you: Hmmm, no light sources. So why can I still see down here? This can\'t be just a simple dungeon."'] },
    {},
  ]],
  "Tolna falls into the rift": [5, { owed: true }, through(LOC.LIT_HOLE, seen), [
    { 0: ["you face 3046,5235", "dark"], 5: ["1059 at 3304,3424", "jingle 180 13030ms", "camera at 3300,3428,950 232,100", "camera on 3299,3421,75 232,100"],
      8: ["light"], 14: ["1059 face 3300,3421"], 15: ["1059 face 3298,3422"], 16: ["1059 face 3297,3419"],
      19: ["1059 play 3836", "loc 13925 plays 3835", "sound 1777"], 25: ["dark"], 29: ["light"] },
  ]],
  "into the room of confusion": [5, {}, through(LOC.LIT_HOLE, stage(6)), [
    { 0: ["you face 3046,5235", "dark"], 3: ['""', "five beasts"], 5: ["jingle 181 24000ms", "camera at 3043,5195,650 232,100", "camera on 3057,5199,500 232,100"],
      6: [`"${VOICE.confusion}"`, "light", "camera at 3052,5212,825 4,4", "camera on 3057,5197,500 4,4"],
      14: ["camera at 3069,5204,825 4,4", "camera on 3057,5199,500 4,4"], 22: ["camera at 3058,5185,625 4,4"], 30: [`"${VOICE.confusion}"`, "may go on"] },
    { 0: [`"${VOICE.confused}"`, "camera at 3054,5201,250 4,4", "camera on 3054,5207,200 4,4"], 8: [`"${VOICE.confused}"`, "may go on"] },
    { 0: ['""', "dark"], 3: ["five beasts"], 4: ["light"] },
  ]],
  "Tolna in his own mind": [7, { owed: true }, through(LOC.LAST_DOOR, seen), [
    { 0: ["you face 3051,5200", "dark"],
      5: ["1059 at 3064,5187", "1059 face 3064,5197", "1059 play 3837", "jingle 182 15808ms", "camera at 3064,5199,350 232,232", "camera on 3064,5187,25 100,100"],
      6: ["light"], 8: ["camera at 3064,5191,350 5,5", ...line(1059, "3064,5187", "Leave me... But I don't want to... How can you say that...", 597)] },
    { 5: line(1059, "3064,5187", "I've done nothing wrong... Arrrghhh...", 571) },
    { 2: ["dark"], 7: ["light"] },
  ]],
  "into the room of hopelessness": [7, {}, through(LOC.LAST_DOOR, stage(8)), [
    { 0: ["you face 3051,5200", "you play 3071", "sound 1775", "dark"], 3: ['""'], 5: ["jingle 183 17454ms", "camera at 3095,5194,275 232,100", "camera on 3093,5194,25 232,100"],
      6: [`"${VOICE.hope}"`, "light", "camera at 3095,5194,925 4,4"], 10: ["camera on 3083,5194,25 4,4"], 13: ["camera at 3072,5206,925 4,4"], 21: [`"${VOICE.hope}"`, "may go on"] },
    { 0: [`"${VOICE.hopeless}"`, "camera on 3084,5207,25 4,4"], 8: [`"${VOICE.hopeless}"`, "may go on"] },
    { 0: ['""', "dark"], 4: ["light"],
      6: [...["3077,5203", "3088,5201", "3076,5197", "3085,5199", "3096,5199"].flatMap((tile) => [`1072 at ${tile}`, `1072 face ${tile.slice(0, 5)}${tile.slice(5) - 5}`]), "jingle 266 1000ms"] },
  ]],
  "Brana pleads with the heads": [9, {}, through(LOC.BRIDGE_EXIT, stage(10)), [
    { 0: ["you face 3020,5188", "dark"],
      3: ["1075 at 2986,5211", "1075 face 2986,5206", "1076 at 2983,5209", "1076 face 2983,5204", "1077 at 2983,5213", "1077 face 2983,5208", "1056 at 2979,5210", "1056 face 2981,5210"],
      5: ["jingle 184 76110ms", "camera at 2960,5219,600 232,100", "camera on 2982,5211,100 232,100"], 6: ["light"], 7: ["camera at 2977,5220,700 5,5"],
      17: line(1056, BRANA, "Son! Is that you?", 571) },
    pleads("Please speak to me! Tolna?", 571),
    { 1: ['"Why should I speak to you? Besides, I\'m no longer the boy you once knew."', "may go on"] },
    pleads("What do you mean?", 571),
    pleads("You'll always be my son!", 571),
    { 1: ['"No. Something evil in this dungeon has morphed my body and mind."', "may go on"] },
    pleads("There must be a way.", 588),
    pleads("Don't give up so easily!", 588),
    { 1: ['"Don\'t give up? You had your chance to help me, 25 years it\'s taken you!"', "may go on"] },
    pleads("Sorry but your mother and I...", 588),
    pleads("...tried so hard to find you!", 588),
    { 6: ['"Lies!"', "may go on"] },
    { 0: ['""'], 1: ["you face 2981,5212", '"Ah, we have a visitor!"', "may go on"] },
    { 1: ['you shout "Your father isn\'t lying."', "head 588", '"you: Your father isn\'t lying."'] },
    { 1: ['"Hah! If that\'s the way you think, then you shall both die!"', "may go on"] },
    { 0: ["dark"],
      5: ["light", "1056 at 2969,5210", "1056 face 2981,5210", "1075 at 2986,5211", "1075 face 2986,5206", "1076 at 2983,5209", "1076 face 2983,5204", "1077 at 2983,5213", "1077 face 2983,5208", "jingle 266 1000ms"] },
  ]],
};

/** The beasts' places are drawn anew each round, and the heads' turning after the walking player is tested on its own. */
function comparable(parts) {
  return parts.map((part) => Object.fromEntries(Object.entries(part).flatMap(([at, words]) => {
    const beasts = words.filter((word) => /^10(67|68|69|70|71) at /.test(word));
    const others = words.filter((word) => !beasts.includes(word) && !/^107[67] face 29[78]\d,5212$/.test(word));
    if (beasts.length === 5) others.push("five beasts");
    return others.length ? [[at, others]] : [];
  })));
}

for (const [scene, [from, options, play, expected]] of Object.entries(SCENES)) {
  test(`${scene}: every camera, box, head, jingle, sound and turn on its tick`, () => each(async (t) => {
    const f = visitor(t, from, { rope: true, ...options });
    const start = await play(f);
    assert.deepEqual(comparable(sent(f, start)), expected);
    assertFree(f, scene);
  }));
}

/** A song as another one gives way to it, one after silence, and the silence a jingle brings with it. */
const next = (id) => `song ${id} 0/60/60/0`, back = (id) => `song ${id} 0/0/0/0`, jingle = (id) => [back(147), `jingle ${id}`];
/** What each scene sends, the song of the room it begins in first: rsprox 243/923457 ticks 424-3161 and 243/970859 ticks 1744-4013. */
const SONGS = {
  "the first climb, into the room of anger": [next(565), ...jingle(180), back(565)],
  "Tolna leaves home": [next(565), ...jingle(178), back(565)],
  "into the room of fear": [next(565), next(602), ...jingle(182), back(602)],
  "Tolna falls into the rift": [next(602), ...jingle(180), back(602)],
  "into the room of confusion": [next(602), next(600), ...jingle(181), back(600)],
  "Tolna in his own mind": [next(600), ...jingle(182), back(600)],
  "into the room of hopelessness": [next(600), next(594), ...jingle(183), back(594), ...jingle(266)],
  "Brana pleads with the heads": [next(594), next(565), ...jingle(184), back(565), ...jingle(266)],
};

test("each room's song reaches the client as it opens, and again after the scene's jingle", async (t) => {
  assert.deepEqual(Object.keys(SONGS), Object.keys(SCENES));
  for (const [scene, [from, options, play]] of Object.entries(SCENES)) {
    await each(async (scope) => {
      const f = visitor(scope, from, { rope: true, ...options });
      const songs = songPackets(f.player.getSession(), () => f.tick);
      await play(f);
      assert.deepEqual(songs.map((words) => words.replace(/^\d+ /, "")), SONGS[scene], scene);
    });
  }
});
test("in Single and Shuffle mode the player's own song goes with a scene's jingle and plays on", async (t) => {
  const [from, options, play] = SCENES["the first climb, into the room of anger"], OWN = 76;
  const { Music } = require("../dist/game/Music");
  for (const mode of [Music.SINGLE_MODE, Music.SHUFFLE_MODE]) {
    await each(async (scope) => {
      const f = visitor(scope, from, { rope: true, ...options }), session = f.player.getSession();
      f.player.getAudioSettings()[Music.MODE_VARP] = mode;
      session.setCurrentMusicTrack(OWN);
      const songs = songPackets(session, () => f.tick);
      await play(f);
      assert.deepEqual(songs.map((words) => words.replace(/^\d+ /, "")), [back(OWN), "jingle 180"], `mode ${mode}`);
      assert.equal(session.getCurrentMusicTrack(), OWN, `mode ${mode}`);
    });
  }
});

/** Every line of speech in the two recordings and the head it is spoken with; the player's start with "you: ". */
const HEADS = {
  "you: Hi there.": 567,
  "Hello.": 610,
  "you: What's this big hole in the ground all about?": 554,
  "Oh I wish I knew for sure... All I do know is that it opened seemingly by itself a few months ago. It was first discovered by the students over at the digsite, a few of which have gone down there but never returned.": 613,
  "They told me about it straight away.": 610,
  "you: So why is it important to you?": 554,
  "A few reasons, but I think the situation is beyond help now.": 611,
  "you: What situation? Maybe I can help.": 554,
  "I suppose it wouldn't hurt to tell you. I'm waiting to see my son Tolna. Don't suppose you've seen him?": 611,
  "you: Your son, Tolna? I don't know, what does he look like?": 554,
  "I don't really know.": 610,
  "you: You don't know what your own son looks like?": 554,
  "No. You see, I haven't seen him for... for... 25 years now. He just ran away one day and never returned. I'm hoping he's down this rift as I know he headed in this direction. My husband went to look, but he hasn't": 613,
  "returned for days.": 610,
  "you: Would you like me to go down to look for your husband and son?": 555,
  "You would do that? Oh thank you so much!": 571,
  "you: Don't worry. I'll investigate.": 588,
  "Thank you. You can use a rope to get into the rift, just attach it at the edge.": 611,
  "you: No problem.": 588,
  "Be careful.": 610,
  "you: Wow! How did I do that? There's something truly mental about this place!": 572,
  "Where are you going?": 588,
  "I can't live with your rules any more, Mother.": 588,
  "I'm tired of working hard for very little money. There's great wealth that's mine for the taking!": 589,
  "But why? We're surviving perfectly fine on what we're earning.": 555,
  "I'm tired of your pathetic outlook. Good bye.": 588,
  "Tolna?": 610,
  "TOLNA !!!": 571,
  "you: Hmmm, no light sources. So why can I still see down here? This can't be just a simple dungeon.": 589,
  "you: Phew, I don't feel so scared now. This feels like the figment of someone's imagination!": 589,
  "you: Aha! The exit is now clear! This Tolna's mind really is a mess.": 589,
  "Leave me... But I don't want to... How can you say that...": 597,
  "I've done nothing wrong... Arrrghhh...": 571,
  "you: A bridge of hope! Tolna should feel that help is at hand by now!": 589,
  "Son! Is that you?": 571,
  "Please speak to me! Tolna?": 571,
  "What do you mean?": 571,
  "You'll always be my son!": 571,
  "There must be a way.": 588,
  "Don't give up so easily!": 588,
  "Sorry but your mother and I...": 588,
  "...tried so hard to find you!": 588,
  "you: Your father isn't lying.": 588,
  "you: Tolna?": 554,
  "Sorry? What happened?": 588,
  "you: You've been trapped down here for years. I've come to rescue you on behalf of your parents.": 555,
  "Oh yeah. I was looking for the legacy of a civilisation that used to live down here.": 589,
  "Son!": 588,
  "Father? Oh, I'm so sorry, can you ever forgive me?": 588,
  "Don't worry, I'm just glad you're back to yourself. Are you OK?": 589,
  "I'm fine, my memories are slowly returning. How's mother?": 589,
  "She misses you dearly!": 588,
  "Where is she?": 588,
  "you: She's up at the surface waiting for you.": 588,
  "Thank you traveller, I'm glad my wife and I never gave up hope. We should return to her and tell her the good news.": 590,
  "Thank you so much. I truly owe you for your help.": 588,
  "you: I'm just glad I could help.": 588,
  "you: Hello Tolna.": 588,
  "Hi. Thanks again for saving me, I'm so glad to be out of that horrible place. I was foolish to ignore my parents' warnings when I ran away that day. Luckily I've been able to patch things up with them so they've": 591,
  "returned home with peace of mind.": 588,
  "you: What exactly happened to you down there?": 588,
  "I managed to find the remnants of the ancient civilisation that the stories talked about. It seems people used to worship a god there years ago in numbers far greater than a simple cult following. Sadly there is little": 591,
  "remaining so I have nothing else to tell. As soon as I entered this area the ground swallowed me whole. I felt there was something watching, waiting. It's like there is some evil power under the ground that wanted me to": 591,
  "suffer. As if it got some sort of empowerment from it. At least whatever it is, it doesn't want to reveal itself to the world yet...": 590,
  "you: At least we have a warning. Did you manage to retrieve anything?": 589,
  "Not really, just a few coins, which you're welcome to have.": 589,
  "you: Thanks. So what are you going to do now?": 588,
  "I've decided to keep open the rift. There is a part of it that is perfectly laid out for combat training and remnants of my subconscious remain in there. I want to show people the problems I have faced, so that they": 591,
  "may learn from them. You're welcome to go down there and practice fighting any time.": 589,
  "you: Thanks.": 588,
};

/** Plays a talk to its end. */
async function talk(f, npc, pick) {
  await h.talk(f, npc);
  assert.ok(h.shown(f), `${npc.getId()} answers`);
  for (let i = 0; i < 200 && h.shown(f); i++) {
    if (h.shown(f).who === "menu") await h.choose(f, pick);
    else await watchTick(f);
  }
}

const spokenBy = (f) => f.trace.flatMap(([, words], index) => words.startsWith("head ")
  ? [[f.trace.slice(index).find(([, next]) => next.startsWith('"'))[1].slice(1, -1), Number(words.slice(5))]] : []);

test("Tolna after the quest: his five lines and their heads", () => each(async (scope) => {
  const f = visitor(scope, 13);
  await talk(f, h.spawn(f, TOLNA, [3309, 3453, 0]));
  assert.deepEqual(spokenBy(f), [ // rsprox.net 3226 (revision 232, world 367) ticks 9406-9410
    ["you: Hello again. Can you tell me about this training area?", 588],
    ["Of course, if you enter the rift next to me, you'll find a large dungeon filled with four kinds of beasts. You will recognise them from the gauntlet in which you helped me.", 591],
    ["you: OK, I didn't have too many problems beating them before.", 589],
    ["You might find it harder now! At least one is bound to cause you some sort of threat. Be careful! There isn't much in the way of items or treasure down there, it's purely for practicing your combat!", 591],
    ["you: Thanks.", 588],
  ]);
}));

test("the rift after the quest: its other edges, the climb down and up, and the sign", () => each(async (scope) => {
  // rsprox.net 3226 (revision 232, world 367) ticks 8886-8891, 10001-10006, 10126-10128 and 13639.
  const f = visitor(scope, 13);
  const use = (id, x, y) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  const said = (from) => f.messages.filter(({ tick: when }) => when >= from).map(({ text, type }) => [text, type]);
  for (const [id, x, y] of [[13978, 3312, 3452], [13974, 3308, 3451]]) {
    f.player.moveTo(new h.core.Location(x, y + 1, 0));
    tick(f, 2);
    const from = f.tick;
    await use(id, x, y);
    tick(f, 3);
    assert.deepEqual(said(from), [["You need to climb down at the rope.", undefined]]);
    assert.deepEqual(at(f), [x, y + 1]);
  }
  f.player.moveTo(new h.core.Location(...RIFT, 0));
  tick(f, 2);
  const from = f.tick + 1;
  f.trace.length = 0;
  await climbDown(f, 8);
  const [climb] = sent(f, from);
  assert.deepEqual(climb, { 0: ["you face 3310,3452", "camera at 3307,3444,450 100,100", "camera on 3310,3452,25 100,100"], 1: ["you play 3838"], 5: ["you play -1"] });
  assert.deepEqual([at(f), inside(f)], [[3105, 5280], false]);
  const up = f.tick;
  await use(13999, 3105, 5279);
  tick(f, 4);
  assert.deepEqual([at(f), said(up)], [[3312, 3450], [["You've returned to the entrance.", undefined]]]);
  await use(14001, 3311, 3450);
  tick(f, 2);
  assert.equal(f.trace.findLast(([, words]) => words.startsWith('"'))[1], "\"The sign has some rough text carved into it: 'Here lies the Dungeon of Tolna! Since the rescue of Tolna from this rift, the monsters"
    + " below have improved their combat strengths - so beware! Just because you found the monsters easy to kill last time, doesn't mean they will be easy this time!'\"");
}));

/** Fills the rage bar by hits with the right weapon, as the engine reports them. */
function enrage(f) {
  const unicorn = standing(f, 1061)[0];
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(7806, 1));
  for (let i = 0; i < 60 && varbit(f, 2036) < 1500; i++) {
    queueSwing(f, unicorn);
  }
}

const slay = (npc) => npc.setHitpoints(0);

test("the whole quest: every line has its recorded head, and no other line is spoken", () => each(async (scope) => {
  const f = visitor(scope, 0, { rope: false, items: [954] });
  const launa = h.spawn(f, LAUNA, [3309, 3453, 0]);
  await talk(f, launa, "Yes.");
  assert.equal(h.stage(f), 1);
  // rsprox 00053d5d tick 395 and ef167fcf tick 1714: with the line, and with varbit 2011.
  const promise = f.trace.find(([, words]) => words === '"you: Don\'t worry. I\'ll investigate."')[0];
  assert.deepEqual(f.messages.filter(({ text }) => text.includes("started a new quest")).map(({ tick: when, text }) => [when, text]),
    [[promise, `You've started a new quest: ${h.QuestRuntime.questLink(f.player, "A Soul's Bane")}`]]);
  const rope = f.player.getInventory().getItems().findIndex((item) => item?.getId() === 954);
  await f.connection.dispatch([{ type: "item_on_object", objectId: 13968, x: 3310, y: 3452, itemId: 954, slot: rope, widgetId: 149 << 16 }]);
  tick(f, 4);
  await climbDown(f);
  await watch(f, () => h.stage(f) === 2 && free(f));
  enrage(f);
  await watch(f, () => h.stage(f) === 3 && seen(f) && free(f));
  await click(f, LOC.TUNNEL);
  await watch(f, () => h.stage(f) === 4 && free(f));
  for (let kill = 0; kill < 5; kill++) {
    await click(f, LOC.HOLE + varbit(f, VARBIT.FEAR_HOLE));
    await watch(f, () => standing(f, 1066).length === 1 && !f.player.getMovementQueue().isMovementBlocked());
    slay(standing(f, 1066)[0]);
    tick(f, 2);
  }
  await watch(f, () => h.stage(f) === 5 && seen(f) && free(f));
  await click(f, LOC.LIT_HOLE);
  await watch(f, () => h.stage(f) === 6 && free(f));
  for (let kill = 0; kill < 5; kill++) {
    slay(standing(f, 1067)[0]);
    tick(f, 2);
  }
  await watch(f, () => h.stage(f) === 7 && seen(f) && free(f));
  await click(f, LOC.LAST_DOOR);
  await watch(f, () => h.stage(f) === 8 && free(f));
  await watch(f, () => standing(f, 1072).length === 5);
  for (let form = 0; form < 3; form++) {
    for (const npc of standing(f, 1072 + form)) slay(npc);
    tick(f, 2);
  }
  await watch(f, () => h.stage(f) === 9 && free(f));
  await click(f, LOC.BRIDGE_EXIT);
  await watch(f, () => h.stage(f) === 10 && free(f));
  for (const id of [1076, 1077, 1075]) {
    slay(standing(f, id)[0]);
    tick(f, 2);
  }
  await watch(f, () => standing(f, 1057).length === 1);
  tick(f, 14);
  await talk(f, standing(f, 1057)[0]);
  assert.equal(h.stage(f), 12);
  assert.deepEqual(at(f), RIFT);
  tick(f, 2);
  await talk(f, h.spawn(f, TOLNA, [3309, 3453, 0]));
  tick(f, 2);
  assert.equal(h.stage(f), 13);
  assert.deepEqual(Object.fromEntries(spokenBy(f)), HEADS);

  // The scroll: rsprox 00053d5d tick 3379 and ef167fcf tick 4241.
  const scroll = (child) => (153 << 16) | child;
  const drawn = (name, uid) => f.calls.findLast((call) => call.name === name && call.args.includes(uid))?.args;
  assert.deepEqual(drawn("sendItemOnInterfaces", scroll(5)), [scroll(5), 7806, 400]);
  assert.deepEqual(drawn("sendInterfacePosition", scroll(5)), [scroll(5), 78, 128]);
  assert.equal(drawn("sendString", scroll(4))[0], "You have completed A Soul's Bane!");
  assert.deepEqual([9, 10, 11, 12, 13, 14, 15].map((child) => drawn("sendString", scroll(child))[0]),
    ["1 Quest Point", "Access to Tolna's Rift", "500 Defence XP", "500 Hitpoints XP", "500 Coins", "", ""]);
  assert.equal(f.trace.findLast(([, words]) => words.startsWith("jingle"))[1], "jingle 152 6325ms");
  assert.equal(f.player.getInventory().getAmount(995), 500);
  for (const id of [2012, 2014, 2015, 2016, 2017, 2018, 2019, 2021, 2022, 2023, 2024]) assert.equal(varbit(f, id), 0, `varbit ${id} is cleared`);
  assert.equal(varbit(f, 2034), 1);
}));

test("the player is walked to the heads a tile a tick, running or not, and the two side heads follow", () => each(async (scope) => {
  const f = visitor(scope, 9);
  f.player.setRunning(true);
  await climbDown(f);
  await click(f, LOC.BRIDGE_EXIT);
  await watch(f, () => f.trace.some(([, words]) => words.includes("tried so hard")));
  await watch(f, () => source(f)[0] > 2971);
  const steps = [source(f)];
  while (steps.length < 9) {
    tick(f);
    steps.push(source(f));
  }
  assert.deepEqual(steps.map(([x]) => x), [2972, 2973, 2974, 2975, 2976, 2977, 2978, 2979, 2979]);
  for (const head of [1076, 1077]) assert.ok(f.trace.some(([, words]) => words === `${head} face 2978,5212`), `${head} looks after them`);
  await watch(f, () => h.stage(f) === 10 && free(f));
  assert.equal(f.player.isWalkOnly(), false);
}));

test("a line clicked away in a room leads on: Tolna's memory comes all the same", async () => {
  // rsprox 00053d5d tick 1947 and ef167fcf tick 2608.
  await each(async (scope) => {
    const f = visitor(scope, 4);
    await climbDown(f);
    await watch(f, () => free(f));
    for (let kill = 0; kill < 5; kill++) {
      tick(f);
      await click(f, LOC.HOLE + varbit(f, VARBIT.FEAR_HOLE));
      await watch(f, () => standing(f, 1066).length === 1 && !f.player.getMovementQueue().isMovementBlocked());
      slay(standing(f, 1066)[0]);
      tick(f, 2);
    }
    for (let i = 0; i < 6 && !h.shown(f); i++) tick(f);
    assert.match(h.shown(f).text, /^Phew/);
    await f.connection.dispatch([{ type: "move", worldX: at(f)[0], worldY: at(f)[1] - 3, modifierFlags: 0 }]);
    tick(f, 2);
    assert.equal(h.shown(f), null);
    await watch(f, () => seen(f) && free(f), 80);
    tick(f, 4);
    assert.ok(f.trace.some(([, words]) => words === "1059 play 3836"), "he falls");
    assertFree(f, "after it");
  });
});

test("the dark holes: the tick after the player's look, the word, and the reaper that strikes at once", () => each(async (scope) => {
  const f = visitor(scope, 4);
  await climbDown(f);
  await watch(f, () => free(f));
  const hole = varbit(f, VARBIT.FEAR_HOLE);
  const looked = async (id) => {
    await click(f, id);
    await watch(f, () => f.player.getMovementQueue().isMovementBlocked());
    return f.tick;
  };
  const events = (from) => f.calls.filter(({ tick: when, name, args }) => when >= from && (name === "sendVarbit" && [6719, 2035].includes(args[0]) || name === "mountSubInterface" && args[1] === 168))
    .map(({ tick: when, name, args }) => [when - from, name === "sendVarbit" ? `${args[0]}=${args[1]}` : `overlay ${args[1]}`]);
  // rsprox ef167fcf ticks 2402-2411.
  let from = await looked(LOC.HOLE + ((hole + 1) % 6));
  tick(f, 12);
  assert.deepEqual(events(from), [[1, "6719=2"], [9, "6719=0"]]);
  assert.equal(f.overhead.at(-1).tick - from, 4);
  assert.equal(standing(f, 1066).length, 0);
  // rsprox ef167fcf ticks 2359-2368.
  from = await looked(LOC.HOLE + hole);
  tick(f, 12);
  assert.deepEqual(events(from), [[1, "6719=2"], [7, "2035=1"], [7, "overlay 168"], [9, "6719=0"]]);
  assertFree(f, "after the look");
}));

test("another overlay that has come in the place of the dark or of the reaper's faces stays, also when the player is moved out", async () => {
  const OTHER = 171, FADE = 174, FACES = 168, SLOT = (161 << 16) | 1;
  for (const [what, hole, group, moved] of [["the faces", 0, FACES], ["an empty hole's dark", 1, FADE], ["the dark, and a move", 1, FADE, true]]) await each(async (scope) => {
    const f = visitor(scope, 4), sender = f.player.getPacketSender();
    await climbDown(f);
    await watch(f, () => free(f));
    await click(f, LOC.HOLE + ((varbit(f, VARBIT.FEAR_HOLE) + hole) % 6));
    await watch(f, () => mounted(f, group));
    const other = sender.mountSubInterface(SLOT, OTHER, 1);
    if (moved) f.player.moveTo(new h.core.Location(3222, 3218, 0));
    tick(f, 12);
    assert.equal(sender.getSubInterfaceAt(SLOT), other, what);
    sender.closeSubInterfaceMount(other);
    assertFree(f, what);
  });
});

test("the burst of rage sends its six loose shots where the recordings do", () => each(async (scope) => {
  const f = visitor(scope, 2);
  await climbDown(f);
  await watch(f, () => free(f));
  const beasts = standing(f, 1060, 1061, 1062, 1065).length;
  enrage(f);
  await watch(f, () => f.calls.some(({ name, args }) => name === "sendProjectile" && args[4] === 631));
  const shots = f.calls.filter(({ name, args }) => name === "sendProjectile" && args[4] === 631);
  assert.equal(shots.length, 6 + beasts);
  // rsprox 00053d5d tick 858 and ef167fcf tick 2226. How long each flies is ours, and not checked.
  assert.deepEqual(shots.slice(0, 6).map(({ args }) => f.tileOf(args[1])), ["3015,5230", "3024,5230", "3024,5221", "3015,5221", "3015,5221", "3015,5221"]);
}));

test("the player says the recorded words as each of the first four hopeless creatures stays down", () => each(async (scope) => {
  const f = visitor(scope, 8);
  await climbDown(f);
  await watch(f, () => free(f));
  const creatures = standing(f, 1072);
  for (const creature of creatures.slice(0, 4)) for (let form = 0; form < 3; form++) {
    slay(creature);
    tick(f, 2);
  }
  assert.deepEqual(f.overhead.map(({ text }) => text), // rsprox 00053d5d ticks 2722-3052 and ef167fcf ticks 3557-3892
    ["Is there any end to killing these monsters?", "This is hard work!", "I've almost killed them all now.", "Maybe if I kill one more?"]);
}));

test("the lit hole goes dark behind the player, and every kill draws the next hole", () => each(async (scope) => {
  const f = visitor(scope, 5);
  await climbDown(f);
  assert.equal(varbit(f, VARBIT.EXIT_LIT), 1);
  await click(f, LOC.LIT_HOLE);
  await watch(f, () => f.player.getMovementQueue().isMovementBlocked());
  assert.equal(varbit(f, VARBIT.EXIT_LIT), 0); // rsprox ef167fcf tick 2660
}));

test("the rack takes its weapon back and asks a tick after the player reaches it", () => each(async (scope) => {
  const f = visitor(scope, 2);
  await climbDown(f);
  await click(f, LOC.RACK);
  await watch(f, () => h.shown(f)?.who === "menu");
  await h.choose(f, "The Spear");
  assert.equal(varbit(f, VARBIT.RACK), 2);
  tick(f, 2);
  await click(f, LOC.RACK);
  tick(f); // rsprox ef167fcf ticks 1894-1895: beside it, then the menu with nothing in hand
  assert.equal(varbit(f, VARBIT.RACK), 2);
  await watch(f, () => h.shown(f)?.who === "menu", 3);
  assert.equal(varbit(f, VARBIT.RACK), 0);
  assert.equal(f.player.getInventory().getAmount(7809), 0);
  assert.deepEqual(h.shown(f).text, "The Sword|The Spear|The Mace|The Battleaxe|None");
}));

test("cut scenes send the recorded field of view", () => each(async (scope) => {
  const f = visitor(scope, 1, { rope: true });
  await climbDown(f);
  assert.equal(varbit(f, VARBIT.FOV), 1);
}));

test("the last head fades as the player walks up to where Tolna will be, and Tolna looks at them", () => each(async (scope) => {
  const f = visitor(scope, 10);
  await climbDown(f);
  f.player.setRunning(true);
  const area = f.player.getPrivateArea();
  f.player.moveTo(area.sourceTile(2976, 5212, 0));
  tick(f);
  for (const id of [1076, 1077]) slay(standing(f, id)[0]);
  tick(f, 2);
  slay(standing(f, 1075)[0]);
  const from = f.tick, steps = [];
  for (let i = 0; i < 7; i++) {
    tick(f);
    steps.push(source(f)[0]);
  }
  // rsprox 00053d5d ticks 3264-3269 and ef167fcf ticks 4120-4125: the hit, then a step a tick and Tolna on the fifth.
  assert.deepEqual(steps, [2977, 2978, 2979, 2980, 2980, 2980, 2980]);
  const human = f.trace.filter(([, words]) => words.startsWith("1057")).map(([when, words]) => [when - from, words]);
  assert.deepEqual(human, [[5, "1057 at 2984,5211"], [5, "1057 face 2980,5212"], [5, "1057 play 3807"]]);
  assert.equal(f.player.isWalkOnly(), false);
  assert.equal(h.stage(f), 11);
}));

test("off the middle of the path the player walks up to Tolna all the way too, running or not", () => each(async (scope) => {
  const f = visitor(scope, 10);
  await climbDown(f);
  f.player.setRunning(true);
  f.player.moveTo(f.player.getPrivateArea().sourceTile(2979, 5209, 0));
  tick(f);
  for (const id of [1076, 1077]) slay(standing(f, id)[0]);
  tick(f, 2);
  slay(standing(f, 1075)[0]);
  const steps = [source(f)];
  for (let i = 0; i < 5; i++) {
    tick(f);
    steps.push(source(f));
  }
  assert.deepEqual(steps.at(-1), [2980, 5212]);
  const lengths = steps.slice(1).map(([x, y], i) => Math.max(Math.abs(x - steps[i][0]), Math.abs(y - steps[i][1])));
  assert.deepEqual(lengths, [1, 1, 1, 0, 0]);
  assert.equal(f.player.isWalkOnly(), false);
  assertFree(f, "beside Tolna");
}));
