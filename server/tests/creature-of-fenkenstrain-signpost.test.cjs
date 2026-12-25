// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-signpost.test.cjs
//
// Starting at the Canifis signpost, against rsprox.com 062f9a696a544b7aaf2d622c1e1929ff ticks 6572-6741 (revision 243, a
// normal world): Yes puts the quest on the list (varbit 203, varbit 13715 = 1) and leaves varp 399 at 0; Dr Fenkenstrain
// still holds his interview, without "What job?", and that moves the quest on.
const { before, after, test } = require("node:test");
const { h, assert, STAGE, VARP_QUEST, VARP_STATE, VARBIT, setup, enter, beside, varbitsSent, play, send, said, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const SIGNPOST = [3488, 3485];
const NOTE = "The signpost has a note pinned onto it. The note says:<br>'----Braindead Butler Wanted----<br>Gravedigging skills essential - Hunchback advantageous<br>See Dr Fenkenstrain at the castle NE of Canifis'";
const JOB = ["Yes.", "Braindead", "Grave-digging"];
const STARTED = /^You've started a new quest: .*Creature of Fenkenstrain/;

before(setup);
after(h.teardown);

const readSignpost = (f) => h.clickObject(f, locId("fenk_signpost"), SIGNPOST);
const box = (f) => f.player.getDialogueManager().getCurrent().getText();
const varp = (f, id) => f.player.getPacketSender().getVarp(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);

test("Yes: the start message and the note on one tick, varbits 203 and 13715 at 1, varp 399 still 0 (6572-6576)", async (t) => {
  const f = enter(t, { place: "signpost" });
  await readSignpost(f);
  assert.equal(h.shown(f).title, "Start the Creature of Fenkenstrain quest?");
  await h.choose(f, "Yes.");
  assert.equal(box(f), NOTE);
  assert.equal(said(f).filter((text) => STARTED.test(text)).length, 1, "with the note, not after it");
  assert.deepEqual([varbit(f, VARBIT.READ_SIGNPOST), varbit(f, VARBIT.QUEST_LIST), varp(f, VARP_QUEST)], [1, 1, 0]);
  assert.equal(h.stage(f), STAGE.NOT_STARTED, "the interview is still to come");
  assert.equal(h.quest().isStarted(f.player), true);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.equal(said(f).filter((text) => STARTED.test(text)).length, 1, "said once");
  assert.ok(h.quest().buildJournal(f.player, h.quest()).length > 0, "the journal has something to show");
  // Read again: the note alone.
  await readSignpost(f);
  assert.equal(box(f), NOTE);
});

test("No: nothing starts", async (t) => {
  const f = enter(t, { place: "signpost" });
  await readSignpost(f);
  await h.choose(f, "No.");
  h.ticks(f, 3);
  assert.equal(h.quest().isStarted(f.player), false);
  assert.deepEqual([varbit(f, VARBIT.READ_SIGNPOST), varbit(f, VARBIT.QUEST_LIST)], [0, 0]);
  assert.equal(said(f).some((text) => STARTED.test(text)), false);
});

test("the interview after the note offers Yes and No alone and starts the search (6709-6741)", async (t) => {
  const f = enter(t, { place: "signpost" });
  await readSignpost(f);
  await h.choose(f, "Yes.");
  await play(f);
  const from = f.tick;
  await h.talk(f, beside(f, "fenk_fenkenstrain"));
  const lines = await play(f, JOB);
  assert.equal(lines[0].text, "Have you come to apply for the job?");
  assert.equal(lines.menus[0], "Yes.|No.");
  assert.equal(h.stage(f), STAGE.PARTS);
  assert.equal(varp(f, VARP_QUEST), 1);
  assert.deepEqual(varbitsSent(f, VARBIT.QUEST_LIST, from).map(([, value]) => value).at(-1), 2);
  assert.equal(varbit(f, VARBIT.READ_SIGNPOST), 1, "kept until the quest is complete");
  assert.equal(said(f, from).some((text) => STARTED.test(text)), false, "started already");
});

test("without the note he is also asked \"What job?\" (f7b90a48 713, 90c11a14 611)", async (t) => {
  const f = enter(t);
  await h.talk(f, beside(f, "fenk_fenkenstrain"));
  assert.equal((await play(f, JOB)).menus[0], "Yes.|No.|What job?");
  assert.equal(h.stage(f), STAGE.PARTS);
});

test("a login keeps it, and so does a save from before with the search already on", async (t) => {
  const f = enter(t, { place: "signpost" });
  await readSignpost(f);
  await h.choose(f, "Yes.");
  await play(f);
  f.player.getPacketSender().sendVarbit(VARBIT.QUEST_LIST, 0);
  f.player.getPacketSender().sendConfig(VARP_STATE, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([varbit(f, VARBIT.READ_SIGNPOST), varbit(f, VARBIT.QUEST_LIST)], [1, 1]);
  const old = enter(t, { stage: STAGE.PARTS });
  h.PM.emitPlayerLogin({ player: old.player, username: old.player.getUsername() });
  assert.deepEqual([varbit(old, VARBIT.READ_SIGNPOST), varbit(old, VARBIT.QUEST_LIST), varp(old, VARP_QUEST)], [0, 2, 1]);
});
