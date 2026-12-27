// Run after `yarn build`: node --test tests/shadow-of-the-storm-words.test.cjs
//
// Lines as rev 243 normal-world recordings 6fda120df59944eb819955286a075c63 and db1de8c79abf40dcbc4a6e81251646b3 send them.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const X = require("./helpers/shadow-of-the-storm.cjs");
const { h, S, BIT, ALL_ARRIVED, NPC, ROOM, tick, each, actor, talkTo, speaks } = X;

let I;
before(async () => { ({ I } = await X.setup()); });
after(() => h.PM.emitServerShutdown({}));

const SIGIL = () => [I.DEMONIC_SIGIL, I.SILVERLIGHT_2];

test("6fda t3277, t4331: with the dyed sword the demon line and the sword's are one, and Badden says 'Alright!'", async () => {
  for (const [who, npc, expected, old] of [
    [{ stage: S.GOLEM, at: ROOM, items: () => [I.DEMONIC_TOME, I.SILVERLIGHT_2] }, "MATTHEW",
      "Don't worry. I'm here to kill the demon! This is the demon-slaying sword Silverlight, the only weapon that can kill Agrith-Naar!", /^This is the demon-slaying sword/],
    [{ stage: S.PREPARE, items: SIGIL, helpers: BIT.DENATH | BIT.TANYA }, NPC.BADDEN, "Alright!", /^All right!/],
  ]) await each(async (t) => {
    const f = actor(t, who), asked = {};
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await talkTo(npc)(f);
    for (let i = 0; i < 40 && speaks(f); i++) {
      const line = speaks(f), least = line.who === "menu" && line.text.split("|").reduce((a, b) => ((asked[b] ?? 0) < (asked[a] ?? 0) ? b : a));
      if (!least) { await h.continueLine(f); continue; }
      asked[least] = (asked[least] ?? 0) + 1;
      await h.choose(f, least);
    }
    const said = f.said.map((l) => l.text);
    assert.equal(said.filter((text) => text === expected).length > 0, true, said.join("\n"));
    assert.ok(!said.some((text) => old.test(text)), "not as the transcript has it");
  });
});

test("6fda t3277: without the dyed sword the demon line stands alone, and Matthew stalls", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: S.GOLEM, at: ROOM, items: () => [I.DEMONIC_TOME] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await talkTo("MATTHEW")(f);
    for (let i = 0; i < 40 && speaks(f); i++) await h.continueLine(f);
    const said = f.said.map((l) => l.text);
    assert.ok(said.includes("Don't worry. I'm here to kill the demon!"), said.join("\n"));
    assert.ok(!said.some((text) => /This is the demon-slaying sword/.test(text)));
  });
});

test("db1d t14256: an empty row between Matthew's '*gulp*' and 'Okay, here we go...'", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at: ROOM, items: SIGIL, helpers: ALL_ARRIVED });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await talkTo("MATTHEW")(f);
    for (let i = 0; i < 12 && speaks(f) && !speaks(f).text.startsWith("*gulp*"); i++) {
      if (speaks(f).who === "menu") await h.choose(f, "Yes."); else await h.continueLine(f);
    }
    assert.equal(f.player.getDialogueManager().getCurrent().getText(), "*gulp*<br><br>Okay, here we go...");
  });
});
