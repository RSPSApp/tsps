// Run after `yarn build`: node --test tests/troll-stronghold-chat-heads.test.cjs
//
// The chat heads of Troll Stronghold, as the talks in the public rsprox.com recordings on
// docs/quests/troll-stronghold/README.md show them (Denulth; Dad; Eadgar / Godric; Dunstan):
// ddea51bff7a64971af5b0ad9cd810bb4 t292-327; t506, t515, t611-619; t1090 / t1191; t1268-1277.
// eccb0e8991794333b2b680e655c7bfc1 t241-280; t467, t479, t601-613; t1196 / t1301; t1490-1499.
// 13e499ba511e42998cd4ae7c54da083c t7165-7203; t7426, t7433, t7476; t8203 / t8196; t8269-8278.
// 6246aaf50a0b49e09046af97d38ae021 t21696-21746; t22021, t22032, t22137; t22885 / t22878; t22954-22964.
// The other talks are in four rsprox.net recordings, revision 233, normal worlds, of players who have done the quest:
// 740 (Eadgar, Godric in their cells), 741 (Godric), 3250 (Denulth), 3252 (Dunstan, Tenzing); the ticks are beside the lines.
// Real packets, every plugin, the real transcripts; every head is read from the packet that sends it.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
let N, I;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([[2897, 3529], [2900, 3619], [2830, 10080], [2919, 3572]], { definitions: true });
  N = h.core.NpcIdentifiers;
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

function actor(t, options) {
  const f = h.actor(t, { done: ["death_plateau"], ...options });
  const { Skill } = h.core;
  // The levels the quest recommends: below them Denulth's talk has a warning as well.
  for (const skill of [Skill.AGILITY, Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 70);
    f.player.getSkillManager().setCurrentLevel(skill, 70, false);
  }
  f.heads = {};
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Reads the open talk to its end, or to a menu without a pick; every line as [head, speaker, text]. */
async function read(f, picks = []) {
  const lines = [];
  for (let idle = 0, i = 0; i < 80 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    lines.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.who, line.text]);
    await h.continueLine(f);
  }
  return lines;
}

test("Denulth's start", async (t) => {
  const f = actor(t, { stage: 0, at: [2897, 3528, 0] });
  await h.talk(f, h.spawn(f, N.DENULTH, [2897, 3529, 0]));
  assert.deepEqual(await read(f, ["How goes your fight with the trolls?", "Yes."]), [
    [567, "PLAYER", "Hello!"],
    [567, "Denulth", "Welcome back friend!"],
    [588, "PLAYER", "How goes your fight with the trolls?"],
    [611, "Denulth", "I'm afraid I have bad news. We made our attack as planned, but we met unexpected resistance."],
    [588, "PLAYER", "What happened?"],
    [613, "Denulth", "We were ambushed by trolls coming from the north. They captured Dunstan's son, Godric, who we enlisted at your request; we tried to follow but we were repelled at the foot of their stronghold."],
    [588, "PLAYER", "Is there anything I can do to help?"],
    [612, "Denulth", "The way to the stronghold is treacherous, friend. Even if you manage to climb your way up, there will be many trolls defending the stronghold."],
    [614, "PLAYER", "I'll get Godric back!"],
    [568, "Denulth", "God speed friend! I would send some of my men with you, but none of them are brave enough to follow."],
  ]);
});

test("Dad's challenge and surrender", async (t) => {
  const f = actor(t, { stage: 10, at: [2897, 3619, 0] });
  const dad = h.spawn(f, N.DAD, [2898, 3618, 0]);
  await h.talk(f, dad);
  const challenge = await read(f, ["I accept your challenge!"]);
  assert.deepEqual(challenge[0], [614, "Dad", "No human pass through arena without defeating Dad!"]);
  assert.deepEqual(challenge.at(-1), [567, "Dad", "Tiny human brave. Dad squish!"]);
  dad.getCombat().addDamage(f.player, 1);
  assert.equal(h.PM.emitNpcBeforeDeath({ npc: dad }), true, "he gives in instead of dying");
  assert.deepEqual(await read(f, ["I'll be going now."]), [
    [596, "Dad", "Stop! You win. Not hurt Dad."],
    [567, "PLAYER", "I'll be going now."],
  ]);
});

test("the prisoners' thanks", async (t) => {
  const f = actor(t, { stage: 40, at: [2832, 10083, 0], items: [I.CELL_KEY_1, I.CELL_KEY_2] });
  h.ticks(f, 6);
  await h.clickObject(f, h.core.ObjectIdentifiers.CELL_DOOR_4, [2832, 10082]);
  assert.deepEqual(await read(f), [[567, "Eadgar", "Thanks! I'm off back home!"]]);
  await h.clickObject(f, h.core.ObjectIdentifiers.CELL_DOOR_5, [2832, 10078]);
  assert.deepEqual(await read(f), [[567, "Godric", "Thank you, my friend."]]);
});

test("Dunstan's reward", async (t) => {
  const f = actor(t, { stage: 45, at: [2919, 3572, 0] });
  await h.talk(f, h.spawn(f, N.DUNSTAN, [2918, 3572, 0]));
  assert.deepEqual(await read(f), [
    [588, "PLAYER", "Has Godric returned home?"],
    [567, "Dunstan", "He is safe and sound, thanks to you my friend!"],
    [567, "PLAYER", "I'm glad to hear it."],
    [570, "Dunstan", "I have very little to offer you in way of thanks, but perhaps you will accept this family heirloom. It was found by my great-great-grandfather, but we still don't have any idea what it does."],
  ]);
});

/** Every line of a talk: "who: text" -> the heads sent with it. Each option of each menu is taken once. */
async function wholeTalk(f, npc) {
  const seen = new Map();
  const stage = h.stage(f), tile = f.player.getLocation().clone();
  const paths = [[]], taken = new Set();
  while (paths.length) {
    const path = paths.shift();
    assert.ok(taken.size < 80, "the talk ends");
    h.quest().setStage(f.player, stage);
    f.player.moveTo(tile);
    h.ticks(f, 2);
    await h.talk(f, npc);
    for (const [head, who, text] of await read(f, [...path])) {
      const line = `${who}: ${text}`;
      seen.set(line, (seen.get(line) ?? new Set()).add(head));
    }
    const menu = h.shown(f);
    if (menu?.who === "menu") {
      for (const option of menu.text.split("|")) {
        const key = `${menu.text} > ${option}`;
        if (!taken.has(key)) { taken.add(key); paths.push([...path, option]); }
      }
      f.player.getPacketSender().sendInterfaceRemoval();
    }
    h.ticks(f, 2);
  }
  return seen;
}

/** `who`'s whole talk at a quest stage, for a player who carries nothing. */
async function talkOf(t, who, stage) {
  const at = { EADGAR: [2832, 10083, 0], GODRIC: [2832, 10083, 0], DAD: [2905, 3612, 0] }[who] ?? [2897, 3528, 0];
  const f = actor(t, { stage, at });
  h.ticks(f, 5);
  const inCell = who === "EADGAR" || who === "GODRIC";
  return wholeTalk(f, h.spawn(f, N[who], inCell ? [at[0], at[1] + 1, 0] : [at[0] + 1, at[1], 0]));
}

const BOOTS_AND_ANVIL = [ // 3252
  [588, "PLAYER: Can you put some spikes on my Climbing boots?"], // t1997
  [567, "Dunstan: For you, no problem."], // t1998
  // t1999; live writes "no ones", the transcript "no one's".
  [591, "Dunstan: Do you realise that you can only use the Climbing boots right now? The Spiked boots can only be used in the Icelands but no one's been able to get there for years!"],
  [567, "PLAYER: Yes, but I still want them."], // t2015
  [588, "Dunstan: Sorry, I'll need an Iron bar to make the spikes."], // t2016
  [588, "Dunstan: Anything else before I get on with my work?"], // t2017
  [588, "PLAYER: Oh OK, I'll leave them thanks."], // t2050
  [588, "PLAYER: Is it OK if I use your anvil?"], // t2139
  [588, "Dunstan: So you're a smithy are you?"], // t2140
  [588, "PLAYER: I dabble."], // t2141
  [588, "Dunstan: A fellow smith is welcome to use my anvil!"], // t2142
  [567, "PLAYER: Thanks!"], // t2143
  [588, "PLAYER: Nothing, thanks."], // t2291
];
const TENZINGS_MENU = [ // 3252
  [588, "PLAYER: Can I buy some Climbing boots?"], // t6079
  [588, "Tenzing: Sure, I'll sell you some in your size for 12 gold."], // t6080
  [588, "PLAYER: No, thanks."], // t6332
  [588, "Tenzing: Was there anything else?"], // t6333
  [588, "PLAYER: OK, sounds good."], // t6366
  [588, "PLAYER: What does a Sherpa do?"], // t6576
  [589, "Tenzing: We are expert guides that take adventurers, such as yourself, on mountaineering expeditions."], // t6577
  [588, "PLAYER: How did you find out about the secret way?"], // t6635
  [590, "Tenzing: I used to take adventurers up Death Plateau and further north before the trolls came. I know these mountains well."], // t6636
  [588, "PLAYER: Nice place you have here."], // t6697
  [590, "Tenzing: Thanks, I built it myself! I'm usually self sufficient but I can't earn any money with the trolls camped on Death Plateau."], // t6698
  [589, "PLAYER: Now that the Imperial Guard know about the secret way they will be able to destroy the trolls!"], // t6699
  [567, "Tenzing: Let us hope so traveller!"], // t6701
  [567, "PLAYER: Nothing, thanks!"], // t6797
];
const DENULTHS_MENU = [ // 3250
  [567, "PLAYER: Hello!"], // t11572
  [567, "Denulth: Welcome back friend!"], // t11575
  [588, "PLAYER: How goes your fight with the trolls?"], // t11692
  [575, "PLAYER: I thought the White Knights controlled Asgarnia?"], // t11772
  [613, "Denulth: You are right citizen. The White Knights have taken advantage of the old and weak king, they control most of Asgarnia, including Falador. However they do not control Burthorpe!"], // t11773
  [615, "Denulth: We are the prince's elite troops! We keep Burthorpe secure!"], // t11774
  [613, "Denulth: The White Knights have overlooked us, until now! They are pouring money into their war against the Black Knights, they are looking for an excuse to stop our funding and I'm afraid they may have found it!"], // t11775
  [617, "Denulth: If we can not destroy the troll camp on Death Plateau then the Imperial Guard will be disbanded and Burthorpe will come under control of the White Knights. We can not let this happen!"], // t11776
  [567, "PLAYER: See you about Denulth!"], // t11965
  [567, "Denulth: God speed friend!"], // t11966
];
const RECORDED_TALKS = [
  ["Denulth's menu before the quest", "DENULTH", 0, DENULTHS_MENU],
  ["Dunstan during the quest", "DUNSTAN", 10, BOOTS_AND_ANVIL],
  ["Tenzing during the quest", "TENZING", 10, TENZINGS_MENU.slice(1)], // the transcript goes from the first option to his offer
  ["Eadgar in his cell", "EADGAR", 30, [[568, "Eadgar: Don't worry about me, I'll be out in a jiffy. Talk to me at my home."]]], // 740 t1789
  ["Godric in his cell", "GODRIC", 30, [[567, "Godric: Don't worry about me, I'll be out again soon enough."]]], // 740 t1851, 741 t68
  ["Denulth after the quest", "DENULTH", 50, [
    ...DENULTHS_MENU,
    [617, "Denulth: We are busy preparing for an attack by night. Godric knows of a secret entrance to the stronghold. Once we destroy the stronghold Burthorpe will be safe! Friend, we are indebted to you!"], // 3250 t11693
    [567, "PLAYER: Good luck!"], // t11694
  ]],
  ["Tenzing after the quest", "TENZING", 50, TENZINGS_MENU],
  ["Dunstan after the quest", "DUNSTAN", 50, [
    ...BOOTS_AND_ANVIL,
    [568, "Dunstan: Well, if it isn't our very own sledder! What can I do for you today?"], // 3252 t827
    [588, "PLAYER: Can I have another law talisman?"], // t1948
    [589, "Dunstan: Well, I've got one here you can have for 1,000 coins if you'd like it?"], // t1949
    [567, "PLAYER: Yes, I'll take it."], // t1952
    [588, "PLAYER: How is your son getting on?"], // t2061
    [588, "PLAYER: Can you make me another sled?"], // t2179
    [568, "Dunstan: Yeah sure, have you got the maple or yew logs, an iron bar and some rope?"], // t2180
    [588, "PLAYER: No, I haven't got everything yet."], // t2181
    [589, "Dunstan: Well, unfortunately I can't make the sled without all the materials."], // t2182
    [588, "PLAYER: What do I need for the sled wax again?"], // t2218
    [588, "Dunstan: You will need some wax and some swamp tar."], // t2219
    [588, "PLAYER: Where can I get wax from?"], // t2231
    [568, "Dunstan: I don't know. I'm a smith! But maybe you should look for some bees."], // t2233
    [588, "PLAYER: Where can I get swamp tar from?"], // t2247
    [567, "Dunstan: The swamp of course! It's south of Lumbridge."], // t2248
    [588, "PLAYER: What else do I need?"], // t2262
    [567, "Dunstan: You will also need a cake tin to store the wax in."], // t2263
    [588, "PLAYER: See you!"], // t2272
    [588, "Dunstan: Thank you, come again."], // t2273
  ]],
];
for (const [name, who, stage, lines] of RECORDED_TALKS) {
  test(name, async (t) => {
    const seen = await talkOf(t, who, stage);
    assert.deepEqual(lines.map(([, line]) => [[...(seen.get(line) ?? [])], line]), lines.map(([head, line]) => [[head], line]));
  });
}

// 3252 t1954. The talk ends here before the coins change hands, so the line itself is not sent yet.
test("the player's thanks for the law talisman has its head ready", (t) => {
  const { player } = actor(t, { stage: 50, at: [2897, 3528, 0] });
  const request = { player, npcId: N.DUNSTAN, step: { player: "Thanks." }, text: "Thanks.", playing: { page: "Dunstan" } };
  h.PM.emitCustomEvent("npc-dialogue:line", request);
  assert.equal(request.expression, 588);
});

// Both sites were searched for each of these by its exact text, and every line these speakers say in a public recording was listed.
const NOT_RECORDED = [
  "PLAYER: I'm sorry to hear that.",
  "PLAYER: I've found my way into the prison.", "Denulth: ...and?", "PLAYER: That's all.", "Denulth: Hurry, friend. Find a way to free Godric!",
  "PLAYER: I have freed Godric!", "Denulth: Oh, what great news! You should hurry to tell Dunstan, he will be overjoyed!",
  "Dunstan: Have you managed to rescue Godric yet?",
  "Dunstan: Please hurry! Who knows what they will do to him? Is there anything I can do in the meantime?",
  "PLAYER: Hello Tenzing!", "Tenzing: Hello again traveller. What can I do for you?", "PLAYER: I don't have the money on me.",
  "Dad: What tiny human do in troll arena? Dad challenge human to fight!", "PLAYER: Why are you called Dad?", "Dad: Troll named after first thing try to eat!",
  "PLAYER: I accept your challenge!", "PLAYER: Eek! No thanks.", "Dad: Coward. Dad wait for braver fighter.",
  "PLAYER: No thanks...", "Dunstan: Looks like you don't have enough money to afford it just now, come back when you do.",
  "Dunstan: He was captured by those blasted trolls! I don't know what to do. Even the imperial guard are too afraid to go rescue him.",
  "Dunstan: Talk to Denulth, he can tell you all about it. Anything else before I get on with my work?",
];
test("only the lines no public recording shows keep the default head", async (t) => {
  const recordedDefaults = new Set(RECORDED_TALKS.flatMap(([, , , lines]) => lines).filter(([head]) => head === DEFAULT_HEAD).map(([, line]) => line));
  const left = new Set();
  for (const [who, stages] of [["DENULTH", [0, 10, 45, 50]], ["DUNSTAN", [10, 45, 50]], ["TENZING", [0, 10, 50]], ["DAD", [10, 50]], ["EADGAR", [30]], ["GODRIC", [30]]]) {
    for (const stage of stages) {
      for (const [line, heads] of await talkOf(t, who, stage)) if (heads.has(DEFAULT_HEAD) && !recordedDefaults.has(line)) left.add(line);
    }
  }
  assert.deepEqual([...left].sort(), [...NOT_RECORDED].sort());
});

test("the shared line \"Hello!\" keeps its head on other pages", (t) => {
  const { player } = actor(t, { at: [2897, 3528, 0] });
  const head = (page) => {
    const request = { player, npcId: N.DENULTH, definition: h.core.NpcDefinition.forId(N.DENULTH), step: { player: "Hello!" }, text: "Hello!", playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.deepEqual([head("Troll Stronghold"), head("Denulth")], [567, 588]);
});
