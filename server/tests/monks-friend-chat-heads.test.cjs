// Run after `yarn build`: node --test tests/monks-friend-chat-heads.test.cjs
//
// The chat heads of Monk's Friend, as six public rsprox.com recordings on normal worlds show them: all agree on every
// line (e.g. 29dea3267cbf4eecba1aada91edf2acd ticks 521-983). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const RECORDED = {
  "Brother Omad": [
    [611, "*yawn*...oh, hello...*yawn* I'm sorry! I'm just so tired! I haven't slept in a week!"],
    [612, "It's brother Androe's son! With his constant: Waaaaaah! Waaaaaaaaah! Androe said it's natural, but it's so annoying!"],
    [611, "He was fine, up until last week! Thieves broke in! They stole his favourite sleeping blanket!"],
    [611, "Now he won't rest until it's returned... ...and that means neither can I!"],
    [589, "Please do. We won't be able to help you as we are peaceful men but we would be grateful for your help!"],
    [589, "They hide in a secret cave in the forest. It's hidden under a ring of stones. Please, bring back the blanket!"],
    [610, "*yawn*...oh, hello again...*yawn*"],
    [610, "Please tell me you have the blanket."],
    [568, "Really, that's excellent, well done! Maybe now I will be able to get some rest."],
    [588, "*yawn*..I'm off to bed! Farewell brave traveller!"],
    [568, "Much better now I'm sleeping well! Now I can organise the party."],
    [568, "The son of Brother Androe's birthday party. He's going to be one year old!"],
    [567, "It's also a great excuse for a drink!"],
    [588, "We just need Brother Cedric to return with the wine."],
    [589, "Cedric is a member of the order too. We sent him out three days ago to collect wine. But he didn't return!"],
    [614, "He most probably got drunk and lost in the forest!"],
    [554, "I don't suppose you could look for him?"],
    [567, "Oh, he won't be far. Probably out in the forest."],
    [567, "Good! Good! Now we can party!"],
    [568, "I have little to repay you with but please, take these runes."],
    [567, "OK, let's party!"],
  ],
  "Brother Cedric": [
    [600, "Yeesshhh, I'm very, very drunk..hic..up.."],
    [610, "Oh dear, oh dear, I knew I had to do something!"],
    [611, "Pleashhh, find me a jug of water. Once I'm sober I'll 'elp you take the wine back."],
    [600, "Hic up! Oh my head! I need a jug of water."],
    [600, "Good stuff, my head's spinning!"],
    [567, "Aah! That's better!"],
    [588, "Now I just need to fix this cart and we can go party."],
    [554, "Could you help?"],
    [568, "Excellent, I just need some wood. Some plain logs, or maybe a basic plank."],
    [554, "Did you manage to get some wood?"],
    [568, "Well done! Now I'll fix this cart. You head back to Brother Omad and tell him I'll be there soon."],
  ],
  "player": [
    [554, "Hello there, What's wrong?"],
    [554, "Why can't you sleep, what's wrong?"],
    [567, "I suppose that's what kids do."],
    [554, "Can I help at all?"],
    [588, "Where are they?"],
    [588, "Hello."],
    [568, "Yes! I've recovered it from the clutches of the evil thieves!"],
    [588, "Hello, how are you?"],
    [567, "Ooh! What party?"],
    [567, "That's sweet!"],
    [554, "Who's Brother Cedric?"],
    [554, "Where should I look?"],
    [588, "Ok, I'll go and find him."],
    [554, "Brother Cedric are you okay?"],
    [588, "Brother Omad needs the wine for the party."],
    [554, "Are you okay?"],
    [588, "Cedric! Here, drink! I have some water."],
    [567, "Yes, I'd be happy to!"],
    [567, "OK, I'll see what I can find."],
    [567, "Here you go!"],
    [567, "Hi Omad, Brother Cedric is on his way!"],
    [567, "Thanks Brother Omad!"],
    [567, "Ok! I'll see you later!"],
  ],
};

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2606, 3210], [2614, 3260]], { definitions: true });
});
after(h.teardown);

/** Plays a talk; adds [head, line] for every line to `seen`, by speaker. */
async function talk(t, seen, who, stage, items = [], picks = []) {
  const { NpcIdentifiers: N } = h.core;
  const [x, y] = who === "Brother Omad" ? [2606, 3211] : [2614, 3260];
  const f = h.actor(t, { stage, items, at: [x, y + 1, 0], done: [] });
  const npc = h.spawn(f, who === "Brother Omad" ? N.BROTHER_OMAD : N.BROTHER_CEDRIC, [x, y, 0]);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  const heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  await h.talk(f, npc);
  for (let idle = 0, i = 0; i < 80 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (line.who === "PLAYER") seen.player.push([heads[PLAYER_HEAD], line.text]);
    else if (seen[line.who]) seen[line.who].push([heads[NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
}

test("every recorded line has its recorded head", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const seen = { "Brother Omad": [], "Brother Cedric": [], player: [] };
  await talk(t, seen, "Brother Omad", 0, [], ["Why can't you sleep, what's wrong?", "Yes."]);
  await talk(t, seen, "Brother Omad", 10, [I.CHILDS_BLANKET]);
  await talk(t, seen, "Brother Omad", 20, [], ["Who's Brother Cedric?", "Where should I look?"]);
  await talk(t, seen, "Brother Cedric", 30);
  await talk(t, seen, "Brother Cedric", 40, [I.JUG_OF_WATER], ["Yes, I'd be happy to!"]);
  await talk(t, seen, "Brother Cedric", 60, [I.LOGS]);
  await talk(t, seen, "Brother Omad", 70);
  const sorted = (lines) => [...new Map(lines.map(([head, text]) => [text, head]))].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const who of Object.keys(RECORDED)) assert.deepEqual(sorted(seen[who]), sorted(RECORDED[who]), who);
});

test("a line no recording shows keeps the default head", async (t) => {
  const seen = { "Brother Omad": [], "Brother Cedric": [], player: [] };
  await talk(t, seen, "Brother Cedric", 60);
  assert.deepEqual(seen.player, [[DEFAULT_HEAD, "Not yet, I'm afraid."]]);
});

test("the shared lines' heads are set for Omad and Cedric only", (t) => {
  const { NpcIdentifiers: N } = h.core;
  const { player } = h.actor(t, { at: [2606, 3212, 0], done: [] });
  const head = (npcId) => {
    const request = { player, npcId, step: { player: "Are you okay?" }, text: "Are you okay?", definition: h.core.NpcDefinition.forId(npcId) };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.deepEqual([head(N.BROTHER_CEDRIC), head(N.BROTHER_OMAD), head(N.MONK_13)], [554, 554, undefined]);
});
