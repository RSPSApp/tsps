// Run after `yarn build`: node --test tests/tears-of-guthix-chat-heads.test.cjs
//
// The chat heads of the talks with Juna as public recordings show them (docs/quests/tears-of-guthix/README.md lists
// them). Real packets, every plugin, the real transcripts; the expected heads are written out here, not read from the data.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, LUMBRIDGE, BESIDE_JUNA, JUNA } = require("./helpers/tears-of-guthix-interrupts.cjs");
const CHATHEADS = require("../plugins/quests/data/tears-of-guthix-chatheads.json");

const INTRO = "tears-of-guthix:heard-intro";
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2, DEFAULT = 589;
const P = "player", J = "npc";
const heard = new Set();
let I, story;

before(async () => {
  h.key = "tears_of_guthix";
  await h.setup([[3225, 9517], [3252, 9516], LUMBRIDGE], { definitions: true });
  I = h.core.ItemIdentifiers;
  // Which of the finished quests' stories is told is drawn; these talks tell the one they name.
  h.PM.createApi("TearsOfGuthixHeadsTest").onCustomEvent("npc-dialogue:random", (draw) => {
    if (story) draw.index = draw.options.findIndex((option) => JSON.stringify(option.steps).includes(JSON.stringify(story)));
    if (draw.index < 0) assert.fail(`no story "${story}"`);
  });
});
after(h.teardown);

const ADMITTED = [568, J, "Your stories have entertained me. I will let you into the cave for a short time."];
const BLUE = [591, J, "Collect as much as you can from the blue streams. If you let in water from the green streams, it will take away from the blue. For Guthix is god of balance, and balance lies in the juxtaposition of opposites."];
/** A story told on a visit (told also in the quest's start): the quest completed, and the lines it adds. */
const visit = (key, ...story) => [{ stage: 2, done: [key] }, ["Okay..."], [[588, J, "Tell me... a story..."], [588, P, "Okay..."], ...story, ADMITTED, BLUE]];

/** Talk -> how it starts, the menus' picks, and every line live said with its head. */
const TALKS = {
  // 100229f78e154250b51397f255f5b133 ticks 378-433
  "the first meeting": [{ stage: 0, intro: false, done: ["tribal_totem"] }, ["Okay...", "Yes."], [
    [588, J, "Tell me... a story..."],
    [554, P, "A story?"],
    [564, J, "I have been waiting here three thousand years, guarding the Tears of Guthix. I serve my master faithfully, but I am bored."],
    [590, J, "An adventurer such as yourself must have many tales to tell. If you can entertain me, I will let you into the cave for a time."],
    [589, J, "The more I enjoy your story, the more time I will give you in the cave."],
    [568, J, "Then you can drink of the power of balance, which will make you stronger in whatever area you are weakest."],
    [588, P, "Okay..."],
    [589, P, "... So I returned the totem, and the Rantuki tribe rewarded me for my help."],
    [568, J, "Your stories have entertained me. I will let you into the cave for a short time."],
    [589, J, "But first you will need to make a bowl in which to collect the tears."],
    [591, J, "There is a cave on the south side of the chasm that is similarly infused with the power of Guthix. The stone in that cave is the only substance that can catch the Tears of Guthix."],
    [590, J, "Mine some stone from that cave, make it into a bowl, and bring it to me, and then I will let you catch the Tears."],
  ]],
  // effb000732a746e581cd5cf6c8002369 ticks 20343-20392
  "the way to the cave": [{ stage: 1 }, ["But I don't know how to reach the cave!"], [
    [590, J, "Before you can collect the Tears of Guthix you must make a bowl out of the stone in the cave on the south of the chasm."],
    [575, P, "But I don't know how to reach the cave!"],
    [588, J, "I will tell you the story of the light-creatures."],
    [570, J, "Myriad and beautiful were the creatures and civilizations of the early ages of the world. Gielinor was a work of art, shaped lovingly over the millennia by the creative mind of Guthix."],
    [565, J, /^Only the sturdiest races survived the Godwars/],
    [568, J, "One such race had bodies as fragile as snowflakes, yet they built crystal cities that stood for a thousand years."],
    [570, J, /^The wind would whisper through the spires/],
    [570, J, /^Indeed, so marvellous was this light-show/],
    [591, J, "The creatures you see floating in this chasm are the last sorry remnants of that age. I do not know how they made their way here and survived to this time, but I am grateful for their company."],
  ]],
  // 100229f78e154250b51397f255f5b133 ticks 547-559, effb000732a746e581cd5cf6c8002369 ticks 20581-20594
  "the bowl": [{ stage: 1, items: () => [I.STONE_BOWL] }, [], [
    [590, J, "Before you can collect the Tears of Guthix you must make a bowl out of the stone in the cave on the south of the chasm."],
    [588, P, "I have a bowl."],
    [589, J, "I will keep your bowl for you, so that you may collect the tears many times in the future."],
    [568, J, "Now... tell me another story, and I will let you collect the tears for the first time."],
  ]],
  // 133b499ae8044347901765b0006857f2 ticks 14-37
  "a visit, X Marks the Spot": visit("x_marks_the_spot", [568, P, "... and in the end I managed to solve the clues and find the treasure for Veos."]),
  // 303ae32728ca472ebd5fcc4aed6c9c02 ticks 18-45
  "a visit, Witch's Potion": visit("witchs_potion", [568, P, "... and once I got her all the ingredients, Hetty's potion increased my magical power!"], [589, J, "I see you are on your way to becoming strong in the magical arts."]),
  // 8d9706716df346d59a2fd57bc9c27b09 ticks 16-40
  "a visit, Troll Romance": visit("troll_romance", [567, P, "... So Ug and Aga lived happily ever after."]),
  // rsprox.net 960 ticks 1701-1705
  "a visit, Rum Deal": visit("rum_deal", [568, P, "... So that was how I helped keep the zombie pirates drunk!"], [562, J, "Drunken zombie pirates? What is the world coming to?"]),
  // 97d9f5be173a4026a085bbd28ea1b14d tick 530; the five below were told in the quest's start too
  "Troll Stronghold": visit("troll_stronghold", [568, P, "... and after I had rescued Godric, Dunstan gave me the Law Talisman as a reward!"]),
  // 55eb951085de40f1bdfe8a34ded7649e ticks 5728-5731
  "Desert Treasure I": visit("desert_treasure_i", [568, P, "... In the pyramid I discovered a whole new set of magic spells!"], [589, J, "I suggest you think about the origin of those spells. Ancient magics are not to be toyed with."]),
  // 162a4e1eb2d446bd91eed60a3a507608 tick 19420
  "Lost City": visit("lost_city", [569, P, "... and when I entered the door carrying the Dramen Staff, I was transported to a whole new world -- a world populated by magical fairies!"]),
  // 38b2f7d246ef488aa4ae2ad3e9bb6ade ticks 4192-4197
  "The Restless Ghost": visit("the_restless_ghost", [606, P, "... and once I returned the skull, the ghost was able to rest."], [555, J, "A strange attachment to an item that has no use after one's death."]),
  // e03768d8c98049e08c10b6a57633a017 ticks 13090-13094
  "Biohazard": visit("biohazard", [571, P, "... So it turned out there was no plague after all!"], [589, J, "Deception of the people by their rulers is a terrible thing."]),
  // 117ff6dde52a4f38976fa5920a44c288 tick 15983
  "Eagles' Peak": visit("eagles_peak", [568, P, "... so Nickolaus taught me how to catch a new ferret for the zoo."]),
};

/** Plays a talk; each spoken line with the head its box is sent. */
async function play(t, { stage, intro = true, items = () => [], done = [] }, picks) {
  const known = done.map((key) => h.QuestRuntime.getRegisteredQuests().find((quest) => quest.key === key)?.key ?? assert.fail(`no quest ${key}`));
  const f = h.actor(t, { stage, at: BESIDE_JUNA, done: known, items: items(), attributes: { [INTRO]: intro, "account:onboarded": true } });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 50);
  h.ticks(f, 2);
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender), heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  await h.clickObject(f, JUNA, [3252, 9516]);
  const seen = [], left = [...picks];
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    const said = line.who === "PLAYER" ? [heads[PLAYER_HEAD], P, line.text] : line.npcId !== undefined ? [heads[NPC_HEAD], J, line.text] : null;
    if (said) seen.push(said);
    await h.continueLine(f);
  }
  return seen;
}

/** Joins the pages of one line. */
function lines(seen) {
  const whole = [];
  const texts = [...Object.keys(CHATHEADS.npc), ...Object.keys(CHATHEADS.player)].map((text) => text.replace(/\s+/g, " ").trim());
  for (const [head, who, text] of seen) {
    const last = whole.at(-1);
    if (last && last[1] === who && !texts.includes(last[2]) && texts.some((full) => full.startsWith(`${last[2]} ${text}`))) {
      assert.equal(head, last[0], `the head of the next page of "${last[2]}"`);
      last[2] = `${last[2]} ${text}`;
    } else whole.push([head, who, text]);
  }
  return whole;
}

for (const [name, [start, picks, recorded]] of Object.entries(TALKS)) {
  test(`${name}: every recorded line has its head`, async (t) => {
    story = recorded.find(([, who, text]) => who === P && /^\.\.\. /.test(text))?.[2];
    const seen = lines(await play(t, start, picks));
    assert.equal(seen.length, recorded.length, JSON.stringify(seen, null, 1));
    recorded.forEach(([head, who, text], i) => {
      assert.deepEqual(seen[i].slice(0, 2), [head, who], seen[i][2]);
      if (typeof text === "string") assert.equal(seen[i][2], text);
      else assert.match(seen[i][2], text);
      heard.add(`${who}|${seen[i][2]}`);
    });
  });
}

test("every line in the data is one of those above", () => {
  const data = [J, P].flatMap((who) => Object.keys(CHATHEADS[who]).map((text) => `${who}|${text.replace(/\s+/g, " ").trim()}`));
  assert.equal(data.length, 40);
  assert.deepEqual(data.filter((line) => !heard.has(line)), []);
});

test("a line no recording shows keeps the head it had", async (t) => {
  story = "... so you said you'd look after my bowl for me, and let me access the Tears if I kept telling you stories.";
  const seen = lines(await play(t, { stage: 2 }, ["Okay..."]));
  const unrecorded = seen.filter(([, , text]) => /my bowl for me|^I knew that story already/.test(text));
  assert.deepEqual(unrecorded.map(([head, who]) => [head, who]), [[DEFAULT, P], [DEFAULT, J]]);
});
