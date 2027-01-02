// Run after `yarn build`: node --test tests/temple-of-the-eye-recorded-talks.test.cjs
// Temple of the Eye: recorded talks that start outside the quest page or on another NPC than the scene's, and both "...". Both "..." of the quest's talks are sent with 13967 (chatneu_idle) in every
// recording of revision 242 and 243 read. Persten's: rsprox.com bf3f07c4 t6164, 11abcd97 t5878, 2a4e4f8b t4599, 8c36e41f t18743,
// 758e69e1 t3877, 82ff82a5 t26861, 236b05aa t21553, 41540016 t715. The player's: bf3f07c4 t5190, 11abcd97 t4553, 2a4e4f8b t3172,
// 8c36e41f t17338, 758e69e1 t2311, 82ff82a5 t25760. Only rsprox.net 1693 (revision 226) has 579.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const PAGE = "Temple of the Eye", PERSTEN = 11436, IDLE = 13967, HEADS = { PlayerDialogue: (217 << 16) | 2, NpcDialogue: (231 << 16) | 2 };
let variants;
before(async () => {
  h.key = "temple_of_the_eye";
  await h.setup([[3291, 3186], [3615, 9500]], { definitions: true });
  variants = h.QuestRuntime.loadTranscripts(h.PM.createApi("EyeTalks"))[PAGE].variants;
});
after(() => h.teardown());
const spoken = (steps) => (steps ?? []).flatMap((step) => [
  ...(typeof step.player === "string" || step.type === "line" ? [{ ...step, steps: undefined }] : []),
  ...spoken(step.steps), ...(step.options ?? []).flatMap((option) => spoken(option.steps)),
]);
for (const [who, kind, own] of [["the player", "PlayerDialogue", (step) => step.player === "..."], ["Persten", "NpcDialogue", (step) => step.text === "..." && step.speaker === "Wizard Persten"]]) {
  test(`${who} says "..." with live's head`, async (t) => {
    const found = Object.entries(variants).flatMap(([variant, steps]) => spoken(steps).filter(own).map((step) => [variant, step]));
    assert.ok(found.length, "the page has the line");
    for (const [variant, step] of found) {
      const f = h.actor(t, { at: [3291, 3186, 0], done: [] }), sender = f.player.getPacketSender(), heads = {};
      const animate = sender.sendInterfaceAnimation.bind(sender);
      sender.sendInterfaceAnimation = (widget, id) => { heads[widget] = id; return animate(widget, id); };
      h.PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: PERSTEN, variant: { page: PAGE, variant }, exact: true, select: () => [step], handled: false });
      assert.equal(h.shown(f)?.text, "...");
      assert.equal(heads[HEADS[kind]], IDLE, variant);
    }
  });
}

/** rsprox.com 82ff82a5 (revision 242, world 359) t24250-24330: Enter the Abyss just done, Temple of the Eye not begun (Persten's first talk is at t24633). */
const ABYSS = [
  ["Ah, you again.", 588], ["Can you tell me more about the Abyss?", 554], ["It is a hard place to describe.", 590], ["Right... And what does it", 575],
  ["In truth, nothing at all.", 590], ["For example, you can travel", 591], ["You can also enter the Abyss", 589], ["This is why the Abyss is so useful.", 591],
  ["Wait... So when I teleport,", 555], ["In some ways, I suppose you are.", 590], ["So did you discover the Abyss?", 554], ["No. Knowledge of the Abyss", 591],
  ["How did you manage it?", 554], ["By complete accident.", 591], ["Now, did you want something else?", 554],
];
test("by packets: before the quest the Mage of Zamorak tells of the Abyss with the heads recorded there", async (t) => {
  const MAGE = 2582, f = h.actor(t, { at: [3291, 3186, 0], done: ["enter_the_abyss"] }), sender = f.player.getPacketSender(), heads = {}, sent = [];
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, id) => { heads[widget] = id; return animate(widget, id); };
  await h.talk(f, h.spawn(f, MAGE, [3291, 3187, 0]));
  for (let i = 0; i < 40 && sent.length < ABYSS.length; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who === "menu") { await h.choose(f, "Can you tell me more about the Abyss?"); continue; }
    sent.push([line.text, heads[line.who === "PLAYER" ? HEADS.PlayerDialogue : HEADS.NpcDialogue]]);
    await h.continueLine(f);
  }
  assert.equal(sent.length, ABYSS.length, "the talk's fifteen lines");
  sent.forEach(([text], i) => assert.ok(text.startsWith(ABYSS[i][0]), text));
  assert.deepEqual(sent.map(([, head]) => head), ABYSS.map(([, head]) => head));
});

/** An actor with the last chat head sent to each side of the chatbox. */
function watched(t, options) {
  const f = h.actor(t, { at: [3291, 3186, 0], done: ["enter_the_abyss"], ...options }), sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (widget, id) => { f.heads[widget] = id; return animate(widget, id); };
  return f;
}

/** To Sedridor: 82ff82a5 t28283-28360, 758e69e1 t5745-5867, bf3f07c4 t7452-7517. The scene plays the same lines from the Great Guardian. */
const ENDING = [
  ["Sedridor! It all went wrong!", 571], ["Kind of, but not really.", 612], ["Long ago, a rift to the Abyss", 612], ["She was sucked into the Abyss", 611],
  ["It's okay again, for now.", 613], ["They're safe.", 611], ["I know. I'll help wherever", 610], ["Do you think she's still alive?", 610],
];
for (const stage of [120, 125]) {
  test(`by packets: the player's last lines to Sedridor himself at stage ${stage} have the recorded heads`, async (t) => {
    const f = watched(t, { stage, attributes: { "temple-of-the-eye:stage-schema": 2 } }), sent = [];
    await h.talk(f, h.spawn(f, 11433, [3291, 3187, 0]));
    for (let i = 0, quiet = 0; i < 60 && quiet < 8; i++) {
      const line = h.shown(f);
      if (!line) { quiet++; h.tick(f); continue; }
      quiet = 0;
      if (line.who === "menu") break;
      if (line.who === "PLAYER") sent.push([line.text, f.heads[HEADS.PlayerDialogue]]);
      await h.continueLine(f);
    }
    assert.equal(sent.length, ENDING.length);
    sent.forEach(([text], i) => assert.ok(text.startsWith(ENDING[i][0]), text));
    assert.deepEqual(sent.map(([, head]) => head), ENDING.map(([, head]) => head));
  });
}

test("by packets: a second weak cell refused in the tutorial has head 588 (rsprox.com 758e69e1 t4926-4927)", async (t) => {
  const f = watched(t, { at: [3613, 9496, 0], stage: 115, items: [h.core.ItemIdentifiers.WEAK_CELL], attributes: { "temple-of-the-eye:stage-schema": 2, "temple-of-the-eye:tutorial": 5 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const area = f.player.getPrivateArea();
  assert.equal(area?.getName(), "Temple of the Eye (tutorial)");
  f.player.setLocation(area.sourceTile(2466, 5711, 0));
  f.player.needsPlacement = false;
  const at = area.sourceTile(2466, 5710, 0);
  await h.clickObject(f, 43733, [at.getX(), at.getY()]);
  assert.equal(h.shown(f)?.text, "I don't think I need any more of these right now.");
  assert.equal(f.heads[HEADS.PlayerDialogue], 588);
});
