// Run after `yarn build`: node --test tests/shadow-of-the-storm-timing.test.cjs
//
// Who goes where and when in the escort, after the first ritual, on the way to the second and at Denath's call, as two rev 243 normal-world
// recordings agree: 6fda120df59944eb819955286a075c63 (world 509) and db1de8c79abf40dcbc4a6e81251646b3 (world 312).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const X = require("./helpers/shadow-of-the-storm.cjs");
const { h, S, BIT, NPC, ROOM, UZER, HELPERS, DENATH_ORDER, tick, varbit, own, each, actor, talkTo, itemOption, speaks } = X;

let core, I, N;
before(async () => { ({ core, I, N } = await X.setup()); });
after(() => h.PM.emitServerShutdown({}));

const BLACK = () => [["CAPE_SLOT", I.BLACK_CAPE], ["BODY_SLOT", I.BLACK_DESERT_SHIRT], ["LEG_SLOT", I.BLACK_DESERT_ROBE]];
const helpers = (f) => Number(f.player.getAttribute(HELPERS)) || 0;
const there = (npc) => Boolean(npc) && npc.isRegistered() && !core.World.getRemoveNPCQueue().includes(npc);
const tile = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];
async function readTo(f, words, picks = []) {
  for (let i = 0; i < 90; i++) {
    const line = speaks(f);
    if (line?.who !== "menu" && line?.text.startsWith(words)) return;
    if (!line) tick(f);
    else if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.fail(`never "${words}": ${JSON.stringify(f.said.slice(-4))}`);
}
/** One of the room's, in its sigil form too. */
const member = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && [npc.getId(), npc.getRealId(), npc.__shadowId].includes(id));
async function firstRitual(t) {
  const f = actor(t, { stage: S.RITUAL, at: ROOM, items: () => [I.DEMONIC_SIGIL, I.SILVERLIGHT_2] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 10);
  await itemOption(f, I.DEMONIC_SIGIL, "Chant");
  return f;
}

test("6fda120d t2776-2786: the escort's Dave walks off south as Denath asks, and is gone 10 ticks later on whatever line", async () => {
  for (const reads of [true, false]) await each(async (t) => {
    const f = actor(t, { stage: S.INFILTRATE, at: X.DOWN, items: () => [I.SILVERLIGHT_2], worn: BLACK });
    await talkTo(NPC.DAVE_PORTAL)(f);
    await readTo(f, "So you wish to join us?", ["I want to join your group.", "I'm evil!"]);
    const dave = () => { const npc = own(f, N.EVIL_DAVE_2); return there(npc) ? npc : undefined; };
    const from = dave()?.getLocation().getY();
    assert.ok(from >= 4905, `control: he is at the circle, ${from}`);
    for (let i = 1; i <= 9; i++) {
      if (reads && i % 2) { await h.continueLine(f); } else { tick(f); }
      if (i === 5) assert.ok(dave()?.getLocation().getY() < from, "on his way");
      if (i < 5) assert.ok(dave(), `tick ${i}`);
    }
    tick(f, 2);
    assert.equal(dave(), undefined, `gone, reading on: ${reads}`);
  });
});

test("6fda t4186-4207, db1d t13845-13864: Matthew, Jennifer and Patrick step in as the talk after the first ritual goes on", async () => {
  await each(async (t) => {
    const f = await firstRitual(t);
    for (const [words, id, to] of [["Of course! How could we be so stupid?", "MATTHEW", [2719, 4902]], ["What was that?!", "JENNIFER_2", [2718, 4901]],
      ["Look! The portal's closing!", "PATRICK", [2717, 4901]]]) {
      await readTo(f, words, [...DENATH_ORDER].slice(f.said.filter((l) => l.who === "PLAYER").length));
      for (let i = 0; i < 7; i++) tick(f);
      assert.deepEqual(tile(own(f, N[id])), to, words);
    }
  });
});

test("6fda t4209-4222, db1d t13868-13881: Dave leaves on his line, Eric and Tanya on 'No, don't leave!', each gone 10 ticks later", async () => {
  await each(async (t) => {
    const f = await firstRitual(t);
    await readTo(f, "I'm getting out of here!", [...DENATH_ORDER]);
    const [dave, eric, tanya] = ["EVIL_DAVE_2", "ERIC", "TANYA"].map((id) => member(f, N[id]));
    const stood = [tile(eric), tile(tanya)], from = tile(dave)[1];
    for (let i = 0; i < 6; i++) tick(f);
    assert.ok(tile(dave)[1] <= from - 5, `Dave is on his way: ${tile(dave)}`);
    assert.deepEqual([tile(eric), tile(tanya)], stood, "the others wait for Matthew's line");
    await h.continueLine(f);
    assert.match(speaks(f).text, /^No, don't leave!/);
    // Read on at once to the end of the cutscene: they still walk out.
    let ticks = 0;
    for (; ticks < 5; ticks++) await h.continueLine(f);
    assert.equal(varbit(f, 542), 0, "control: the cutscene is over");
    assert.ok(!there(dave), "Dave is gone");
    assert.ok(there(eric) && there(tanya), "they outlast it");
    for (; ticks < 11; ticks++) tick(f);
    assert.ok(!there(eric) && !there(tanya), "and are gone");
  });
});

test("db1d t13743-13758, 6fda t3282-3298: Denath calls the ritual by himself 11 ticks after 'Thank goodness!'; asked again meanwhile he calls once", async () => {
  for (const again of [false, true]) await each(async (t) => {
    const f = actor(t, { stage: S.GOLEM, at: ROOM, items: () => [I.DEMONIC_TOME, I.SILVERLIGHT_2, I.DEMONIC_SIGIL] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await talkTo("MATTHEW")(f);
    await readTo(f, "Thank goodness! I think Denath is nearly ready");
    assert.equal(h.stage(f), S.BOOK);
    await h.continueLine(f);
    let ticks = 0;
    if (again) {
      await talkTo("MATTHEW")(f);
      assert.match(speaks(f)?.text ?? "", /^Are you prepared for the ritual\?/);
      await h.continueLine(f);
      // 6fda t3295-3298: he waits for "I'll get ready." and calls as it closes.
      assert.equal(speaks(f)?.text, "I'll get ready.");
      tick(f, 14);
      assert.equal(h.stage(f), S.BOOK, "not over an open line");
      await h.continueLine(f);
      tick(f);
      assert.equal(h.stage(f), S.RITUAL, "as it closes");
    }
    for (; ticks < 14 && h.stage(f) !== S.RITUAL; ticks++) tick(f);
    assert.equal(h.stage(f), S.RITUAL, `again ${again}`);
    if (!again) assert.ok(ticks >= 10 && ticks <= 12, `after ${ticks}`);
    tick(f, 2);
    assert.equal(speaks(f)?.text, "It is time for the ritual to commence!");
    await h.continueLine(f);
    tick(f, 14);
    assert.equal(f.said.filter((l) => l.text === "It is time for the ritual to commence!").length, 1, "once");
  });
});

/** Every other chat and window, how it opens, and whether it is still up. */
const others = () => Object.entries({ ...X.WINDOWS, ...Object.fromEntries(X.KINDS.map((kind) => [kind, [(f) => { f.other = X.replaceTalk(f, kind); },
  (f) => f.player.getPacketSender().getChatboxGroupId() === f.other.group]])) });
async function answer(f) {
  if (f.other) await X.send(f, { type: "dialogue_continue", ...f.other.answer });
  else { f.player.getPacketSender().sendInterfaceRemoval(); f.player.setEnteredAmountAction(null); }
}

test("Denath waits for any chat or window that is up to close, and then calls once", async () => {
  for (const [kind, [open, up]] of others()) for (const ticks of [0, 4, 7]) await each(async (t) => {
    const f = actor(t, { stage: S.BOOK, at: ROOM, items: () => [I.DEMONIC_TOME, I.SILVERLIGHT_2, I.DEMONIC_SIGIL] }), what = `${kind}, ${ticks} ticks in`;
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await talkTo("MATTHEW")(f);
    while (speaks(f)) await h.continueLine(f);
    tick(f, ticks);
    assert.equal(h.stage(f), S.BOOK, `control: ${what}, before the call`);
    open(f);
    const boxes = f.boxes.length, songs = f.calls.filter((c) => c.name === "sendSong").length;
    tick(f, 26);
    assert.ok(up(f), `${what}: still up`);
    assert.deepEqual([h.stage(f), f.boxes.slice(boxes)], [S.BOOK, []], what);
    assert.equal(f.calls.filter((c) => c.name === "sendSong").length, songs, `${what}: no track yet`);
    await answer(f);
    tick(f, 4);
    assert.equal(h.stage(f), S.RITUAL, `${what}: then he calls`);
    assert.equal(speaks(f)?.text, "It is time for the ritual to commence!", what);
    await h.continueLine(f);
    tick(f, 14);
    assert.equal(f.said.filter((l) => l.text === "It is time for the ritual to commence!").length, 1, `${what}: once`);
  });
});

test("Denath calls nobody who has left before the call, and an arrival opens nothing wherever the player is", async () => {
  const exits = { ...X.AWAY, "a logout": X.logout, "a shove": (f) => { X.force(f); f.shoved = true; } };
  for (const [exit, leave] of Object.entries(exits)) for (const ticks of [0, 5, 9]) await each(async (t) => {
    const f = actor(t, { stage: S.BOOK, at: ROOM, items: () => [I.DEMONIC_TOME, I.SILVERLIGHT_2, I.DEMONIC_SIGIL] }), what = `${exit} ${ticks} ticks in`;
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    await talkTo("MATTHEW")(f);
    while (speaks(f)) await h.continueLine(f);
    tick(f, ticks);
    assert.equal(h.stage(f), S.BOOK, what);
    const said = f.said.length;
    await leave(f);
    tick(f, 20);
    if (f.shoved) { assert.equal(h.stage(f), S.RITUAL, "a shove in the room keeps them in it"); return; }
    assert.equal(h.stage(f), S.BOOK, what);
    assert.equal(f.said.length, said, what);
    if (X.AWAY[exit]) X.free(f, what);
  });
  for (const [exit, leave] of Object.entries(X.AWAY)) await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at: UZER, items: () => [I.DEMONIC_SIGIL], helpers: BIT.DENATH | BIT.TANYA });
    await talkTo(NPC.BADDEN)(f);
    await readTo(f, "You'll need to hold this sigil");
    await h.continueLine(f);
    tick(f, 4);
    await leave(f);
    tick(f, 45);
    assert.equal(varbit(f, 1381), 3, exit);
    X.free(f, exit);
  });
});

test("with no chat open a helper arrives when the only recording that shows their own time has them: Dave 15, Badden 32, Reen 22 and the golem 20 ticks on", async () => {
  const LEFT = BIT.DENATH | BIT.TANYA;
  for (const [who, line, bit, ticks, at = UZER, items = () => [I.DEMONIC_SIGIL]] of [
    [NPC.DAVE_PASSAGE, "You'd better take this then.", 1380, 15, X.DOWN, () => []], [NPC.BADDEN, "You'll need to hold this sigil", 1381, 32],
    [NPC.REEN_UZER, "Now take this demonic sigil", 1382, 22], [NPC.GOLEM, "Take this demonic sigil and go", 348, 20]]) await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at, items, helpers: LEFT | (who === NPC.GOLEM ? BIT.REFUSED | BIT.REPROGRAMMED : 0) });
    const [walking, arrived] = bit === 348 ? [5, 6] : [2, 3], asked = {};
    await talkTo(who)(f);
    for (let i = 0; i < 90 && varbit(f, bit) !== walking; i++) {
      const talk = speaks(f);
      if (!talk) tick(f);
      else if (talk.who !== "menu") await h.continueLine(f);
      else {
        const pick = talk.text.split("|").reduce((least, o) => ((asked[o] ?? 0) < (asked[least] ?? 0) ? o : least));
        asked[pick] = (asked[pick] ?? 0) + 1;
        await h.choose(f, pick);
      }
    }
    assert.equal(varbit(f, bit), walking, `control: ${line}`);
    if (speaks(f)) await X.CLICKS.Escape(f);
    let took = 0;
    while (varbit(f, bit) !== arrived && took < 60) { tick(f); took++; }
    assert.ok(Math.abs(took - ticks) <= 1, `${line} ${took} ticks, not ${ticks}`);
  });
});

test("an arrival waits for any chat, window or shove, and comes once it is over", async () => {
  for (const [kind, [open, up]] of others()) await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at: UZER, items: () => [I.DEMONIC_SIGIL], helpers: BIT.DENATH | BIT.TANYA });
    await talkTo(NPC.BADDEN)(f);
    await readTo(f, "You'll need to hold this sigil");
    await h.continueLine(f);
    if (speaks(f)) await X.CLICKS.Escape(f);
    open(f);
    tick(f, 45);
    assert.ok(up(f), `${kind}: still up`);
    assert.equal(varbit(f, 1381), 2, `${kind}: not under it`);
    await answer(f);
    tick(f, 3);
    assert.equal(varbit(f, 1381), 3, kind);
  });
});

test("6fda t4338-4418, db1d t14064-14151: a helper's arrival waits for the talk that is open to close", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at: UZER, items: () => [I.DEMONIC_SIGIL, I.DEMONIC_SIGIL, I.DEMONIC_SIGIL], helpers: BIT.DENATH | BIT.TANYA | BIT.DAVE | (1 << 8) });
    await talkTo(NPC.BADDEN)(f);
    await readTo(f, "You'll need to hold this sigil");
    await h.continueLine(f);
    assert.equal(varbit(f, 1381), 2);
    await talkTo(NPC.GOLEM)(f);
    assert.ok(speaks(f), "control: another talk");
    tick(f, 40);
    assert.equal(varbit(f, 1381), 2, "not while it is open");
    await X.CLICKS.Escape(f);
    tick(f, 2);
    assert.equal(varbit(f, 1381), 3, "as it closes");
  });
});

test("6fda t4338-4468, db1d t14064-14203: a helper's walking copy is gone 3 ticks after the stairs, from wherever it set off", async () => {
  for (const x of [3482, 3488]) await each(async (t) => {
    const f = actor(t, { stage: S.PREPARE, at: [x, 3089, 0], items: () => [I.DEMONIC_SIGIL], helpers: BIT.DENATH | BIT.TANYA });
    await talkTo(NPC.BADDEN)(f); // spawned a tile north of the player
    await readTo(f, "You'll need to hold this sigil");
    await h.continueLine(f);
    const copy = own(f, 915), steps = 3491 - x;
    assert.ok(there(copy), "control: the copy");
    for (let i = 1; i < steps + 2; i++) tick(f);
    assert.ok(there(copy), `${steps} steps: still there`);
    for (let i = 0; i < 3; i++) tick(f);
    assert.ok(!there(copy), `${steps} steps: gone`);
  });
});
