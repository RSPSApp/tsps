// Run after `yarn build`: node --test --test-concurrency=1 tests/legends-quest-talk-gujuo.test.cjs
// Legends' Quest: Gujuo's conversations, against the user's capture (rev 243) and, where it has none, the Wiki.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const L = require("./legends-quest-talk-harness.cjs");
const { h, STAGE, NPC, ITEM } = L;
const Gujuo = require("../plugins/quests/legendsquest/TalkGujuo.LegendsQuest");

const HERE = [2864, 2932, 0];
const BESIDE = [2864, 2931, 0];
const GONE = "Gujuo disappears into the Kharazi Jungle as swiftly as he appeared...";
const QUESTION = "Gujuo: Bwana! Have you found Ungadulu?";
const STAGE_MENU = "MENU: Ungadulu looks a little strange.|I'm not sure what to do.|I need some pure water to douse some magic flames.|Ungadulu called me a 'Vacu'|Okay, thanks for your help.";

before(async () => { await L.setup(); });
after(() => h.teardown());

function meet(t, options) {
  const f = L.actor(t, { at: HERE, ...options });
  const npc = L.npc(f, NPC.GUJUO, BESIDE);
  return { f, npc };
}
const talk = (f, npc, picks) => L.converse(f, () => h.talk(f, npc), picks);
const isParting = (line) => Gujuo.FAREWELLS.some((text) => line === `Gujuo: ${text}`);

test("first meeting: he opens without a greeting, the recorded menus, the handshake box, stage 5 on the recorded continue, then he leaves (t1289-1393)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.BULLROARER });
  const leaves = L.spy(t, "jungle", "gujuoLeaves");
  const said = await L.converse(f, async () => { L.talk.gujuo(f.player, npc, { firstMeeting: true }); h.tick(f); }, [
    "I was hoping to attract the attention of a Kharazi tribe member.", "I've been sent by the Legends' Guild.",
    "Can you get everyone together?", "Is there any way I could help?", "How do we make the totem pole?",
  ]);
  assert.equal(said[0], "Gujuo: Greetings, Bwana. Why do you make such strange sounds and disturb the peace of the jungle?");
  assert.equal(said[1], "MENU: I was hoping to attract the attention of a Kharazi tribe member.|Sorry, it was a mistake?");
  assert.ok(said.includes("MENU: I've been sent by the Legends' Guild.|I'm lost, can you show me the way out?"));
  assert.ok(said.includes("StatementDialogue: Gujuo smiles and shakes your hand warmly."));
  // The first meeting's game message and stage are the Jungle unit's.
  assert.ok(!L.messages(f).includes(Gujuo.TEXT.APPROACHES));
  assert.equal(said.at(-1), "MENU: I'll go find Ungadulu.|Oh well, sorry to hear about that.");
  await h.choose(f, "I'll go find Ungadulu.");
  await L.until(f, "They mark the secret entrance to the caves");
  assert.equal(L.stage(f), STAGE.MET_GUJUO, "not before the line is continued");
  await h.continueLine(f);
  assert.equal(L.stage(f), STAGE.AGREED);
  assert.equal(leaves.length, 1);
  assert.ok(Gujuo.FAREWELLS.includes(leaves[0][1].line));
});

test("he walks up again later: \"Gujuo approaches.\" and his line, no greeting (t3811); a click has \"Hello there.\" (t1411)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.AGREED });
  L.talk.gujuo(f.player, npc);
  h.tick(f);
  assert.ok(L.messages(f).includes("Gujuo approaches."));
  assert.equal(h.shown(f).text, "Bwana! Have you found Ungadulu?");
  const second = meet(t, { stage: STAGE.AGREED });
  const said = await talk(second.f, second.npc, ["I can't find the caves..."]);
  assert.deepEqual(said.slice(0, 3), ["PLAYER: Hello there.", QUESTION, "MENU: I can't find the caves...|Ok thanks for your help."]);
  // t1423: the directions end the chat and he stays.
  assert.ok(said.at(-1).startsWith("Gujuo: Walk past the covered pass"));
  assert.ok(!L.messages(second.f).includes(GONE));
});

test("without the Jungle unit a farewell sends the message, removes him and shows one of his parting lines (t1764)", async (t) => {
  L.without(t, "jungle", "gujuoLeaves");
  const f = L.actor(t, { at: HERE, stage: STAGE.AGREED });
  const npc = L.common.spawn(f.player, NPC.GUJUO, BESIDE);
  const said = await talk(f, npc, ["Ok thanks for your help."]);
  assert.deepEqual(said.slice(3, 5), ["PLAYER: Okay, thanks for your help.", "Gujuo: You're more than welcome, Bwana."]);
  assert.ok(isParting(said.at(-1)), said.at(-1));
  assert.ok(L.messages(f).includes(GONE));
  assert.equal(L.common.findSpawn(f.player, NPC.GUJUO) ?? null, null);
});

test("with the Jungle unit the parting line is the Jungle unit's to show: this unit hands it the line and shows none", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.AGREED });
  const leaves = L.spy(t, "jungle", "gujuoLeaves", (player) => { L.common.closeChat(player); player.getDialogueManager().reset(); });
  const said = await talk(f, npc, ["Ok thanks for your help."]);
  assert.equal(said.at(-1), "Gujuo: You're more than welcome, Bwana.");
  assert.equal(leaves.length, 1);
  assert.ok(Gujuo.FAREWELLS.includes(leaves[0][1].line));
  assert.ok(!L.messages(f).includes(GONE));
});

test("\"Goodbye.\" has him wish the player luck and stay (t1725)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.MET_UNGADULU });
  const leaves = L.spy(t, "jungle", "gujuoLeaves");
  const said = await talk(f, npc, ["I'm not sure what to do.", "Goodbye."]);
  assert.equal(said.at(-1), "Gujuo: Farewell Bwana, good luck.");
  assert.equal(leaves.length, 0);
});

test("pure water: stage 8 on the recorded continue, the sketch's box, the sketch a line later, and no second sketch (t1774-1838)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.MET_UNGADULU });
  const said = await talk(f, npc, []);
  assert.deepEqual(said, ["PLAYER: Hello there.", QUESTION, STAGE_MENU]);
  await h.choose(f, "I need some pure water to douse some magic flames.");
  await L.until(f, "The water contains special properties");
  assert.equal(L.stage(f), STAGE.MET_UNGADULU);
  await h.continueLine(f);
  assert.equal(L.stage(f), STAGE.VESSEL);
  assert.deepEqual(L.menu(f), ["Sorry for bothering you.", "I'm not sure what to do.", "Goodbye.", "Metal of the sun... what is that?", "What kind of vessel?"]);
  await h.choose(f, "What kind of vessel?");
  await L.until(f, "Gujuo takes out a small scroll");
  assert.deepEqual(L.box(f).items, [ITEM.SKETCH]);
  assert.equal(L.count(f, ITEM.SKETCH), 0, "t1825: not with the box");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Here, this is what the vessel should look like... I hope that helps.");
  assert.equal(L.count(f, ITEM.SKETCH), 0);
  await h.continueLine(f);
  assert.equal(L.count(f, ITEM.SKETCH), 1, "t1827");
  assert.deepEqual(L.menu(f), ["How do I bless the vessel?", "Okay, thanks for your help."], `t1827: the menu follows at once, not ${JSON.stringify(h.shown(f))}`);
  await h.choose(f, "How do I bless the vessel?");
  assert.deepEqual(await nextMenu(f), ["What kind of vessel?", "Okay, thanks for your help."]);
  await h.choose(f, "What kind of vessel?");
  await L.until(f, "A bowl would hold plenty of water.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Similar to the one in the picture I have already given you.");
  assert.equal(L.count(f, ITEM.SKETCH), 1);
});
/** Continues to the next menu and returns its options. */
async function nextMenu(f) {
  for (let i = 0; i < 40 && !L.menu(f); i++) {
    if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  return L.menu(f) ?? [];
}

test("the gold bowl: the offer, the player's line, the chant on the capture's clock, both item boxes, the bowl blessed in its slot, then his question (t3170-3212)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.VESSEL, items: [ITEM.GOLD_BOWL] });
  const slot = f.player.getInventory().getSlotForItemId(ITEM.GOLD_BOWL);
  const said = await talk(f, npc, ["Yes please!"]);
  assert.deepEqual(said.slice(0, 5), [
    "PLAYER: Hello there.",
    "Gujuo: Greetings, Bwana. Ah, I see you have the golden bowl! Would you like me to bless it for you?",
    "MENU: Yes please!|No thanks, I need help with something else.",
    "PLAYER: Yes, I'd like you to bless my gold bowl.",
    "Gujuo: Very well, Bwana...",
  ]);
  const start = f.messages.find((m) => m.text === "Gujuo places the bowl on the floor in front of you, and leads you into a deep meditation...").tick;
  assert.deepEqual(f.says.map((s) => [s.tick - start, s.who, s.text]), [
    [3, NPC.GUJUO, "Ohhhhhmmmmmm"], [6, "player", "Oooooommmmmmmmmm"], [9, NPC.GUJUO, "Ohhhhhmmmmmm"],
    [12, "player", "Oooooohhhhmmmmmmmmmm"], [15, NPC.GUJUO, "Ohhhhhmmmmmm"],
  ]);
  const trance = f.said.find((s) => s.text.startsWith("You fall into a deep trance."));
  assert.equal(trance.tick - start, 18);
  assert.equal(trance.who, "ItemStatementDialogue");
  assert.deepEqual(said.slice(6), ["ItemStatementDialogue: The bowl is blessed!", QUESTION, STAGE_MENU]);
  assert.equal(f.player.getInventory().getItems()[slot].getId(), ITEM.BLESSED_BOWL);
  assert.equal(L.count(f, ITEM.GOLD_BOWL), 0);
});

test("the gold bowl refused: \"No thanks...\" goes straight to his question (t3175); with the blessed bowl there is no offer", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.VESSEL, items: [ITEM.GOLD_BOWL] });
  const said = await talk(f, npc, ["No thanks, I need help with something else."]);
  assert.deepEqual(said.slice(3), [QUESTION, STAGE_MENU]);
  const blessed = meet(t, { stage: STAGE.VESSEL, items: [ITEM.BLESSED_BOWL] });
  assert.deepEqual(await talk(blessed.f, blessed.npc, []), ["PLAYER: Hello there.", QUESTION, STAGE_MENU]);
});

test("Wiki: under 42 Prayer he refuses to bless the bowl and it stays gold", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.VESSEL, items: [ITEM.GOLD_BOWL], prayer: 41 });
  const said = await talk(f, npc, ["Yes please!"]);
  assert.equal(said[4], "Gujuo: Bwana... your faith is not strong enough to bless this vessel.");
  assert.ok(L.messages(f).includes("You need a Prayer level of at least 42 to complete this task."));
  assert.equal(L.count(f, ITEM.GOLD_BOWL), 1);
  assert.equal(f.says.length, 0);
});

test("items used on him: the bowl is offered the blessing (Wiki); anything else is \"Nothing interesting happens.\" and his line (t6258)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.VESSEL, items: [ITEM.GOLD_BOWL, ITEM.SKETCH] });
  let said = await L.converse(f, () => L.useOn(f, ITEM.SKETCH, npc), []);
  assert.deepEqual(said, ["Gujuo: Sorry, but I don't need that, Bwana."]);
  assert.ok(L.messages(f).includes("Nothing interesting happens."));
  said = await L.converse(f, () => L.useOn(f, ITEM.GOLD_BOWL, npc), ["Yes, I'd like to bless my golden bowl."]);
  assert.equal(said[0], "Gujuo: Well done, Bwana! This is a fine vessel for the sacred water. Shall I show you how to bless it?");
  assert.ok(said.includes("ItemStatementDialogue: The bowl is blessed!"));
  assert.equal(L.count(f, ITEM.BLESSED_BOWL), 1);
});

test("the dried pool: stage 15 on the recorded continue and the three menus as recorded (t3811-3930)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.POOL_DRIED });
  await L.converse(f, () => h.talk(f, npc), []);
  const first = L.menu(f);
  const option = first.find((o) => /dried up/.test(o));
  assert.ok(option);
  await h.choose(f, option);
  // 189a3dd8 t4931/4935 and 827919fb t5572/5576.
  L.checkHead(f, "Player", "The water pool has dried up, but I need more pure water.", 589);
  await h.continueLine(f);
  L.checkHead(f, "Gujuo", "This is indeed a bad omen, Bwana. I've never known the sacred pool to dry up before...", 589);
  await L.until(f, "Oh, Bwana, it is a terrible place.", ["Where's the source of the pure water?"]);
  assert.equal(L.stage(f), STAGE.POOL_DRIED);
  await h.continueLine(f);
  assert.equal(L.stage(f), STAGE.SOURCE);
  const tail = ["Where's the source of the pure water?", "If I looked for the source, could you help me?"];
  const potion = "Will I really need this Potion? I'm already pretty brave.";
  await reach(f, "Where can I find Snake Weed?");
  await L.until(f, "There's some marsh to the south of Tai Bwo Wannai village");
  await h.continueLine(f);
  assert.deepEqual(L.menu(f), ["Where can I find Ardrigal?", ...tail, potion, "Okay, thanks for your help."]);
  await h.choose(f, "Where can I find Ardrigal?");
  await L.until(f, "The herb grows in the shade of the palm, so check carefully.");
  await h.continueLine(f);
  assert.deepEqual(L.menu(f), ["Where can I find Snake Weed?", ...tail, potion, "Okay, thanks for your help."]);
});
/** Answers menus (first option unless `option` is offered) until `option` can be chosen, and chooses it. */
async function reach(f, option) {
  const tried = new Set();
  for (let i = 0; i < 60; i++) {
    const menu = await nextMenu(f);
    if (menu.includes(option)) return h.choose(f, option);
    const next = menu.find((o) => !tried.has(o) && !/thanks|Goodbye|won't go/i.test(o));
    assert.ok(next, `"${option}" not reachable from ${JSON.stringify(menu)}`);
    tried.add(next);
    await h.choose(f, next);
  }
  assert.fail(`"${option}" never offered`);
}

test("every stage from 4 to 75 opens his own conversation for that stage, and each ends in words", async (t) => {
  const openings = new Map([
    [STAGE.MET_GUJUO, "Greetings, Bwana. Why do you make such strange sounds"], [STAGE.AGREED, "Bwana! Have you found Ungadulu?"],
    [STAGE.FOUND_CAVE, "Bwana! Have you found Ungadulu?"], [STAGE.MET_UNGADULU, "Bwana! Have you found Ungadulu?"],
    [STAGE.VESSEL, "Bwana! Have you found Ungadulu?"], [STAGE.SACRED_WATER, "How goes your quest to release Ungadulu, Bwana?"],
    [STAGE.BOOK_USED, "How goes your quest to release Ungadulu, Bwana?"], [STAGE.DEMON_FIRE, "How goes your quest to free Ungadulu?"],
    [STAGE.GERMINATED, "Thank you for releasing Ungadulu!"], [STAGE.POOL_DRIED, null], [STAGE.SOURCE, null], [STAGE.LOWER_CAVES, null],
    [STAGE.DAGGER, null], [STAGE.DEMON_SPRING, null], [STAGE.SOURCE_WATER, null], [STAGE.TOTEM, "Bwana! You're alive! I'm pleased to see you."],
    [STAGE.DEMON_FINAL, "Bwana! You're alive! I'm pleased to see you."], [STAGE.GILDED, "Good day, Bwana."], [STAGE.COMPLETE, "Good day, Bwana."],
  ]);
  const seen = new Map();
  for (const [stage, opening] of openings) {
    const { f, npc } = meet(t, { stage });
    const said = await talk(f, npc, []);
    assert.equal(said[0], "PLAYER: Hello there.", `stage ${stage}`);
    assert.ok(said[1].startsWith("Gujuo: "), `stage ${stage}: ${said[1]}`);
    if (opening) assert.ok(said[1].startsWith(`Gujuo: ${opening}`), `stage ${stage}: ${said[1]}`);
    seen.set(stage, said[1]);
    const menu = L.menu(f);
    assert.ok(menu?.length >= 2, `stage ${stage}: ${JSON.stringify(said)}`);
    // Every option answers with a line of its own.
    for (const option of menu) {
      const again = meet(t, { stage });
      const lines = await talk(again.f, again.npc, [option]);
      const answer = lines.slice(lines.indexOf(`MENU: ${menu.join("|")}`) + 1);
      assert.ok(answer.length >= 2 && answer[0].startsWith("PLAYER: "), `stage ${stage} "${option}": ${JSON.stringify(answer)}`);
      assert.ok(answer.some((line) => line.startsWith("Gujuo: ")), `stage ${stage} "${option}": ${JSON.stringify(answer)}`);
      L.common.despawn(again.f.player);
    }
  }
  assert.notEqual(seen.get(STAGE.POOL_DRIED), seen.get(STAGE.GERMINATED));
  assert.notEqual(seen.get(STAGE.SOURCE_WATER), seen.get(STAGE.DAGGER));
});

test("after the source: the messagebox for his thinking (t6127)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.DAGGER });
  const said = await talk(f, npc, ["I have found the source of the sacred water!", "Do you know the name 'Viyeldi'?"]);
  assert.ok(said[1].startsWith("Gujuo: I have visited Ungadulu in the caves."));
  const at = said.indexOf("PLAYER: Do you know the name 'Viyeldi'?");
  assert.deepEqual(said.slice(at + 1, at + 3), ["StatementDialogue: Gujuo scratches his head for a moment.", "Gujuo: It seems familiar. Maybe I heard it from the Elders...?"]);
});

test("the new totem: the gilded totem's box, the totem and stage 45 on the recorded continue, the extra germinated seeds taken a line later (t8163-8176)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.REPLACED, items: [[ITEM.YOMMI_SEEDS_GERMINATED, 2]] });
  const leaves = L.spy(t, "jungle", "gujuoLeaves");
  await h.talk(f, npc);
  assert.equal(h.shown(f).text, "Hello there.");
  await L.until(f, "Gujuo offers you an awe inspiring totem pole.");
  assert.deepEqual(L.box(f).items, [ITEM.GILDED_TOTEM]);
  assert.equal(L.count(f, ITEM.GILDED_TOTEM), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Please accept this token of our friendship.");
  assert.equal(L.stage(f), STAGE.REPLACED);
  await h.continueLine(f);
  assert.equal(L.stage(f), STAGE.GILDED);
  assert.equal(L.count(f, ITEM.GILDED_TOTEM), 1);
  assert.equal(L.count(f, ITEM.YOMMI_SEEDS_GERMINATED), 2);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "I'll take those extra germinated Yommi tree seeds to Ungadulu. We can't let them fall into the wrong hands.");
  assert.equal(L.count(f, ITEM.YOMMI_SEEDS_GERMINATED), 0);
  await h.continueLine(f);
  h.tick(f);
  assert.equal(leaves.length, 1);
});

test("the new totem without spare seeds has no seeds line; gujuoTotem opens the same conversation", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.REPLACED });
  const said = await L.converse(f, async () => { L.talk.gujuoTotem(f.player, npc); h.tick(f); }, []);
  assert.ok(said[1].startsWith("Gujuo: Greetings, Bwana! I can tell you've already placed the totem."));
  assert.ok(!said.some((line) => /extra germinated/.test(line)));
  assert.ok(!said.some((line) => /You remove the corrupted totem pole/.test(line)), "the pole's own box is not his");
  assert.equal(L.stage(f), STAGE.GILDED);
});

test("the gold bowl used on him, \"No thanks, I'll wait.\": he goes on to his stage's question (Wiki)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.VESSEL, items: [ITEM.GOLD_BOWL] });
  const said = await L.converse(f, () => L.useOn(f, ITEM.GOLD_BOWL, npc), ["No thanks, I'll wait."]);
  assert.ok(said.includes("Gujuo: Very well, let me know when you want to try."), JSON.stringify(said));
  assert.ok(L.menu(f).length > 1, "his usual menu");
});

test("a lost gilded totem: offered at stage 45 whether or not it is lost; he hands over another (Wiki)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.GILDED });
  const said = await talk(f, npc, ["I've lost the totem pole you gave me."]);
  assert.ok(said.includes("ItemStatementDialogue: Gujuo hands over another totem pole."));
  assert.equal(L.count(f, ITEM.GILDED_TOTEM), 1);
  assert.ok(L.menu(f).includes("I've lost the totem pole you gave me."), "it appears regardless (Wiki)");
  const done = meet(t, { stage: STAGE.COMPLETE });
  await talk(done.f, done.npc, []);
  assert.deepEqual(L.menu(done.f), ["Do you have any news?", "Where are all your people?", "Okay, thanks for your help."]);
});

test("led out of the jungle (Wiki): the box, then the player is beside the foresters and he is gone without his parting line", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.MET_GUJUO });
  const leaves = L.spy(t, "jungle", "gujuoLeaves");
  const said = await talk(f, npc, ["Sorry, it was a mistake?", "I'm lost, can you show me the way out?", "Yes please..."]);
  assert.deepEqual(said.slice(-2), ["Gujuo: Follow me...", "StatementDialogue: Gujuo takes you out of the jungle..."]);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], Gujuo.OUT_OF_JUNGLE);
  assert.deepEqual(leaves.map((call) => call[1]), [{ silent: true }]);
});

test("before the bullroarer he has nothing to say, and another quest's Talk-to is left alone", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.MAPPED });
  await h.talk(f, npc);
  assert.equal(h.shown(f), null);
  assert.equal(L.stage(f), STAGE.MAPPED);
});

test("the heads of the lines the first recording lacks (827919fb t5210-5250), and of his parting lines (e3c9417b t2796)", async (t) => {
  const { f, npc } = meet(t, { stage: STAGE.DEMON_FIRE });
  const heads = [], note = () => { const line = h.shown(f); if (line && line.who !== "menu") heads.push([line.text, Number(L.expression(f)?.getAnimation?.() ?? L.expression(f))]); };
  L.talk.gujuo(f.player, npc, { firstMeeting: true });
  h.tick(f);
  const picks = ["Ungadulu is free! He was possessed by a demon and I killed it.", "What do I do now?"];
  for (let i = 0; i < 20 && h.shown(f); i++) {
    note();
    if (h.shown(f).who !== "menu") await h.continueLine(f);
    else if (picks.length) await h.choose(f, picks.shift());
    else break;
  }
  assert.deepEqual(heads, [
    ["How goes your quest to free Ungadulu?", 588], ["Ungadulu is free! He was possessed by a demon and I killed it.", 589],
    ["A demon? You are truly brave, Bwana. Well done, and thank you for freeing our shaman.", 589], ["What do I do now?", 588],
    ["If you have the Yommi tree seeds, you will need to germinate them.", 589],
    ["Place the seeds into pure water, and they will begin to sprout tiny shoots. You can then plant them in fertile soil.", 590],
  ]);
  for (const [line, head] of [
    ["I must check in on my people... these are dangerous times.", 589], // 827919fb t961
    ["I have work to do Bwana, best of luck on your quest...", 588], // 827919fb t5664
    ["I must go and hunt now, Bwana...", 588], // private t1838
    ["I am tired, Bwana, I must go and rest...", 588], ["I have to collect herbs now, Bwana...", 588], ["Ouch! The mosquitoes are biting! I'm going for a swim...", 589]]) {
    L.common.units.jungle.gujuoLeaves(f.player, { line });
    L.checkHead(f, "Gujuo", line, head);
  }
});
