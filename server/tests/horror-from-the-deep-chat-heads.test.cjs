// Horror from the Deep: the head of every line a public recording has, read off the packets of the talks as they are played.
// The table is this test's own, by recording and tick (the first one that has the line): rsprox.com 5d4f =
// 5d4fad13f5f447e281cab63cdba12507, 1a59 = 1a591ab3cbb643cba9f693cd25873639, c3e7 = c3e724855b63454b9477ec92b5ecc275.
// The other two whole runs, 062f9a696a544b7aaf2d622c1e1929ff and bddf481588aa420ea6249abd7f2f843b, have the same heads.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, play, npcFor, world, until, bosses, NPC, FLAG, BRIDGES, REPAIRED } = H;

before(H.setup);
after(() => h.teardown());

const RECORDED = [
  ["player", "Hello there.", 567, "5d4f 13605"],
  ["player", "With what?", 554, "5d4f 13616"],
  ["player", "Maybe he just went on holiday or something? Must be pretty boring living in a lighthouse.", 555, "5d4f 13635"],
  ["player", "But how can I help?", 554, "5d4f 13654"],
  ["player", "Okay, I'll help!", 588, "5d4f 13676"],
  ["player", "I'll see what I can do.", 588, "5d4f 13685"],
  ["player", "Hi, are you called Gunnjorn?", 554, "5d4f 14153"],
  ["player", "Yeah, that's great. Anyway, I understand you have a cousin named Larrissa who gave you a key...?", 589, "5d4f 14161"],
  ["player", "Well, something has happened at the lighthouse, and she has been locked out. I need you to give me her key.", 589, "5d4f 14171"],
  ["player", "I've got your key for you!", 567, "5d4f 14412"],
  ["player", "I don't think I'll get that back if I put it in there.", 575, "5d4f 14492"],
  ["player", "I guess you're Jossik then... What creatures are you talking about?", 576, "5d4f 14592"],
  ["player", "Don't worry, I'm here now. Larrissa was worried about you and asked for my help.", 589, "5d4f 14617"],
  ["player", "I'll go back upstairs and let her know that I've found you and that you're still alive, and then we can work out some way of getting you out of here, okay?", 590, "5d4f 14621"],
  ["player", "Okay, now that the creature's dead we can get you out of here.", 568, "5d4f 14743"],
  ["player", "Okay, it's dead! Let's get out of here!", 589, "5d4f 15127"],
  ["player", "I have it here. You said you might be able to tell me something about it...", 589, "c3e7 6313"],
  ["player", "I think it says... Zamorak...", 576, "c3e7 6320"],
  ["player", "Nope, it definitely says Zamorak.", 588, "c3e7 6326"],
  ["Larrissa", "Oh, thank Armadyl! I am in such a worry... please help me!", 611, "5d4f 13608"],
  ["Larrissa", "Oh... it is terrible... horrible... My boyfriend lives here in this lighthouse, but I haven't seen him the last few days! I think something terrible has happened!", 612, "5d4f 13619"],
  ["Larrissa", "Look, you can see for yourself that the light has gone out, and the front door is locked up tight! He would NEVER do that!", 612, "5d4f 13625"],
  ["Larrissa", "With the light off this coastline is terribly dangerous to ships! And to lock the front door so that nobody can turn the light back on?", 612, "5d4f 13630"],
  ["Larrissa", "That is terribly irresponsible! He is far too thoughtful for that! He would never leave it unattended! He would also never leave without telling me!", 612, "5d4f 13639"],
  ["Larrissa", "Please, I know something terrible has happened to him... I can sense it! Please... please help me adventurer!", 611, "5d4f 13645"],
  ["Larrissa", "Well, we have to do something to get the lighthouse working again! Also, as you may have noticed, the storm that knocked the bridge out", 590, "5d4f 13657"],
  ["Larrissa", "has trapped me on this causeway! You seem to have got here okay somehow, so if you could go and visit my cousin and get the spare key I left him,", 590, "5d4f 13663"],
  ["Larrissa", "as well as fix the bridge enough so that I can go and speak to my family in Rellekka and tell them whats happened, I will be eternally grateful!", 590, "5d4f 13668"],
  ["Larrissa", "OH! THANK YOU SO MUCH! I know my darling would never have left with the lighthouse lights off and without even telling me where he's gone!", 590, "5d4f 13679"],
  ["Larrissa", "Thank you so much!", 588, "5d4f 13688"],
  ["Larrissa", "Oh, thank you so much!", 567, "5d4f 14415"],
  ["Larrissa", "Quickly, we must go inside and find out what has happened to my beloved Jossik!", 611, "5d4f 14418"],
  ["Gunnjorn", "Haha welcome to my obstacle course. Have fun, but remember this isn't a child's playground. People have died here.", 569, "5d4f 14148"],
  ["Gunnjorn", "Why, indeed I am. I own this agility course, it can be very dangerous!", 589, "5d4f 14157"],
  ["Gunnjorn", "Yes, she did! How do you know of this? She said she probably wouldn't need it, but gave it to me for safe keeping just in case.", 590, "5d4f 14165"],
  ["Gunnjorn", "Sure. Here you go.", 588, "5d4f 14175"],
  ["Jossik", "*cough* Please... please help me... I think my leg is broken, and those creatures will be back any minute now!", 599, "5d4f 14587"],
  ["Jossik", "I... I do not know. I have never seen their like before!", 597, "5d4f 14596"],
  ["Jossik", "I was searching for information about my uncle Silas, who vanished mysteriously from this lighthouse many months ago. I found the secret of that strange wall, and discovered that I could use it as a door, but when I", 599, "5d4f 14599"],
  ["Jossik", "came down here I was attacked by...", 596, "5d4f 14605"],
  ["Jossik", "Well, I do not know what they are, but they are very strong! They hurt me badly enough to trap me here, and I have been fearing for my life ever since!", 598, "5d4f 14609"],
  ["Jossik", "NO! No, you can't leave me now! Look! They're coming again! Do something!", 597, "5d4f 14627"],
  ["Jossik", "No... you do not understand...", 596, "5d4f 14747"],
  ["Jossik", "That was not the creature that attacked me...", 596, "5d4f 14750"],
  ["Jossik", "That was one of its babies...", 596, "5d4f 14753"],
  ["Jossik", "Yes, quickly, the mother might be dead, but it's children are not!", 568, "1a59 1772"],
  ["Jossik", "Follow me upstairs, I might be able to help you with that casket you found.", 589, "1a59 1774"],
  ["Jossik", "Bring it to my library, it looks familiar somehow...", 588, "1a59 1776"],
  ["Jossik", "Ah yes, I wanted to talk to you about the casket you found on that monster's corpse...", 568, "c3e7 6311"],
  ["Jossik", "I can indeed! Here, let me have a closer look... Yes! There is something written on it!", 589, "c3e7 6314"],
  ["Jossik", "It is very faint, however... Can you read it?", 589, "c3e7 6315"],
  ["Jossik", "Are you sure? I mean, are you REALLY sure? Maybe you'd better look again...", 556, "c3e7 6322"],
  ["Jossik", "I think you're right! Hand it here, and let's see what's inside!", 589, "c3e7 6327"],
  ["Jossik", "Wow! It's an Unholy Book of Zamorak! I thought these things had all vanished! Well, it's all yours, I hope you appreciate it.", 569, "c3e7 6328"],
];

const KEYED = BRIDGES | FLAG.KEY_GIVEN;
const talk = async (t, npc, options, picks = [], click = 1) => {
  const f = enter(t, options);
  await h.talk(f, npcFor(f, npc), click);
  return [await play(f, picks), f];
};
const killed = async (f, lines) => {
  const [boss] = bosses(f);
  boss.getCombat().addDamage(f.player, boss.getHitpoints());
  boss.setHitpoints(0);
  until(f, () => bosses(f).length === 0, 14, world);
  if (!h.shown(f)) await f.connection.dispatch([{ type: "interface_close" }]); // the scroll, before Jossik's last talk
  lines.push(...await play(f));
};

test("every recorded line has its recorded head", async (t) => {
  const lines = [];
  const add = async (...args) => { const [said, f] = await talk(t, ...args); lines.push(...said); return f; };
  await add(NPC.LARRISSA, {}, ["With what?", "But how can I help?", "Yes.", "I'll see what I can do"]);
  await add(NPC.GUNNJORN, { stage: 1, at: H.OUTPOST });
  await add(NPC.LARRISSA, { stage: 1, flags: KEYED, items: ["LIGHTHOUSE_KEY"] });
  const wall = enter(t, { stage: 4, flags: REPAIRED, items: ["AIR_RUNE"], at: H.CAVE });
  await H.useOnLoc(wall, "AIR_RUNE", 4543, [2514, 4627]);
  lines.push(...await play(wall, ["No"]));
  const cave = await add(NPC.JOSSIK_HURT, { stage: 4, flags: REPAIRED | FLAG.WALL, at: H.JOSSIK });
  world(cave, 10);
  await killed(cave, lines); // his talk goes on, and calls the mother
  world(cave, 12);
  await killed(cave, lines);
  await add(NPC.JOSSIK, { stage: 10, items: ["RUSTY_CASKET"], at: H.UPSTAIRS }, ["Zamorak", "Zamorak"]);
  await add(NPC.JOSSIK, { stage: 10, items: ["RUSTY_CASKET"], at: H.UPSTAIRS }, ["Zamorak", "Zamorak"], 4);
  const said = new Map();
  for (const { who, text, head } of lines) if (who !== "menu") said.set(`${who === "PLAYER" ? "player" : who}|${text}`, head);
  assert.deepEqual(RECORDED.map(([who, text, , at]) => [who, text, said.get(`${who}|${text}`), at]), RECORDED);
});

test("the table holds these lines and no others", () => {
  const { $comment, ...table } = require("../plugins/quests/data/horror-from-the-deep-chatheads.json");
  const entries = Object.entries(table).flatMap(([who, heads]) => Object.entries(heads).map(([text, head]) => [who, text, head]));
  assert.deepEqual(entries, RECORDED.map(([who, text, head]) => [who, text, head]));
});

test("Larrissa's first talk opens on the player's greeting", async (t) => {
  const [lines] = await talk(t, NPC.LARRISSA, {}, []);
  assert.deepEqual(lines.slice(0, 3).map(({ who, text }) => [who, text]), [["PLAYER", "Hello there."],
    ["Larrissa", "Oh, thank Armadyl! I am in such a worry... please help me!"], ["menu", "With what?|Sorry, just passing through"]]);
});
