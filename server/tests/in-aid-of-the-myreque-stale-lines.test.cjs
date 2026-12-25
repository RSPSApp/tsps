// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-stale-lines.test.cjs
//
// Every talk, box and menu of In Aid of the Myreque left at each of its lines: moved far away, teleporting or dying, and
// then the line continued or the option picked. Nothing may follow. A walk, Escape, the run orb, an emote and a prayer close
// the chat, and a continue after them does nothing either. A forced move ends the talk as well, and so does another box, the
// bank, a window, a creation menu or a prompt, which stays and still works. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, home, varbit, send, answer, AWAY, CLICKS, OTHER_BOXES, WINDOWS, forcedMove, useBox, box, logout, each, free, STAGE, VARBIT, VARS } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");
const { TALKS, open, goOn } = require("./helpers/in-aid-of-the-myreque-talks.cjs");

let I;
before(async () => {
  await setup();
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const kept = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && ![I.LAW_RUNE, I.AIR_RUNE, I.EARTH_RUNE, I.LUMBRIDGE_TELEPORT].includes(item.getId()))
  .map((item) => `${item.getId()}x${item.getAmount()}`).sort().join(",");
const saved = (f) => ({ stage: h.stage(f), vars: { ...f.player.getAttribute(VARS) }, points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE) || 0 });

/** Plays the talk to its `depth`-th line: the actor, or null when the talk is shorter. */
async function toLine(t, talk, depth) {
  const f = await open(t, talk), left = [...talk[2]];
  for (let i = 0; i < depth; i++) if (!await goOn(f, left)) return null;
  const line = h.shown(f), pick = line.who === "menu" ? left.find((option) => line.text.split("|").includes(option)) : null;
  return line.who === "menu" && !pick ? null : { f, line, pick };
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: left at any line, it gives, moves on and opens nothing`, async () => {
    let depth = 0;
    for (let more = true; more; depth++) {
      for (const [exit, leave] of Object.entries({ ...AWAY, ...CLICKS })) await each(async (t) => {
        const reached = await toLine(t, talk, depth);
        if (!reached) { more = false; return; }
        const { f, line, pick } = reached, what = `${exit} at "${line.text}"`, away = exit in AWAY;
        const packet = answer(f, pick), was = saved(f), carried = kept(f), said = f.said.length, opened = [];
        await leave(f);
        const sender = f.player.getPacketSender(), openMain = sender.sendInterface.bind(sender);
        sender.sendInterface = (id) => { opened.push(id); return openMain(id); };
        // The client's answer to the box it had on screen.
        await send(f, packet);
        assert.deepEqual(saved(f), was, what);
        h.ticks(f, away ? 14 : 4);
        assert.deepEqual(saved(f), was, what);
        if (exit !== "a death") assert.equal(kept(f), carried, what);
        assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
        assert.deepEqual(opened, [], `${what}: an interface`);
        if (away) assert.ok(home(f), `${what}: at ${f.player.getLocation()}`);
        free(f, what);
      });
    }
    assert.ok(depth > 1, `${depth} lines`);
  });

  test(`${name}: a forced move at any line ends it`, async () => {
    for (let depth = 0, more = true; more; depth++) for (const wait of [0, 1]) await each(async (t) => {
      const reached = await toLine(t, talk, depth);
      if (!reached) { more = false; return; }
      const { f, line, pick } = reached, what = `${wait} ticks into the move at "${line.text}"`, packet = answer(f, pick), was = saved(f), carried = kept(f), said = f.said.length;
      forcedMove(f);
      h.ticks(f, wait);
      await send(f, packet);
      assert.deepEqual(saved(f), was, what);
      h.ticks(f, 6);
      assert.equal(f.player.getForceMovement(), null, what);
      assert.deepEqual([saved(f), kept(f), h.shown(f)], [was, carried, null], what);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
      assert.notEqual(f.player.getInterfaceId(), 53, what);
      free(f, what);
    });
  });

  // `stale`: the line the player still had on screen is answered on the tick the other box came.
  test(`${name}: another box at any line ends it and still works`, async () => {
    for (let depth = 0, more = true; more; depth++) for (const [exit, other] of Object.entries(OTHER_BOXES)) for (const stale of [true, false]) await each(async (t) => {
      const reached = await toLine(t, talk, depth);
      if (!reached) { more = false; return; }
      const { f, line, pick } = reached, what = `${exit} at "${line.text}"${stale ? ", answered at once" : ""}`, packet = answer(f, pick), was = saved(f), carried = kept(f);
      other(f);
      const now = box(f), own = stale && packet.widgetId >>> 16 === now[0];
      if (stale) await send(f, packet);
      assert.deepEqual([saved(f), kept(f)], [was, carried], what);
      if (own) return; // the same kind of box: the answer is the other one's own
      assert.deepEqual(box(f), now, `${what}: the other box`);
      h.ticks(f, 3);
      assert.deepEqual(box(f), now, `${what}: the other box, later`);
      await useBox(f, exit, what);
      h.ticks(f, 3);
      assert.deepEqual([saved(f), kept(f)], [was, carried], what);
      assert.notEqual(f.player.getInterfaceId(), 53, what);
    });
  });

  test(`${name}: a window or a prompt at any line ends it and stays`, async () => {
    for (let depth = 0, more = true; more; depth++) for (const [exit, other] of Object.entries(WINDOWS)) for (const stale of [true, false]) await each(async (t) => {
      const reached = await toLine(t, talk, depth);
      if (!reached) { more = false; return; }
      const { f, line, pick } = reached, what = `${exit} at "${line.text}"${stale ? ", answered at once" : ""}`, packet = answer(f, pick), was = saved(f), carried = kept(f), said = f.said.length;
      const there = other(f);
      if (stale) await send(f, packet);
      assert.deepEqual([saved(f), kept(f)], [was, carried], what);
      await there(false);
      h.ticks(f, 3);
      assert.equal(h.shown(f), null, `${what}: the talk's own box is gone`);
      await there(true);
      h.ticks(f, 3);
      assert.deepEqual([saved(f), kept(f)], [was, carried], what);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
    });
  });

  test(`${name}: a logout at any line leaves everything as it was`, async () => {
    for (let depth = 0, more = true; more; depth++) {
      for (const [exit, first] of Object.entries({ "a logout": () => {}, "a logout while dying": AWAY["a death"], "a logout while teleporting": AWAY["a teleport spell"] })) {
        await each(async (t) => {
          const reached = await toLine(t, talk, depth);
          if (!reached) { more = false; return; }
          const { f, line } = reached, what = `${exit} at "${line.text}"`, was = saved(f), carried = kept(f);
          await first(f);
          logout(f);
          h.ticks(f, 6);
          assert.deepEqual(saved(f), was, what);
          if (exit !== "a logout while dying") assert.equal(kept(f), carried, what);
        });
      }
    }
  });
}

test("carried on without a break, each talk that changes something still does", async () => {
  const ends = {
    "Veliaf's job": [STAGE.STARTED], "Florin at the gate": [STAGE.FLORIN_TALKED], "Razvan after the chest": [STAGE.TOLD_INN], "Aurel's roof and walls": [STAGE.STORE_AGREED],
    "Aurel's stock": [STAGE.CRATE_GIVEN], "Aurel's full crate": [STAGE.STORE_STOCKED], "Razvan and the furnace": [STAGE.FURNACE_TOLD],
    "Gadderanks' tithe": [230, VARBIT.GADDERANKS_CHAT, 1], "a juvinate at the tithe": [230, VARBIT.JUVINATE_CHAT, 1], Wiskit: [230, VARBIT.VILLAGER_CHAT, 1],
    "Veliaf in the Hollows": [STAGE.HIDEOUT_TALK], "Radigad told": [STAGE.MEMBERS_TOLD], "Ivan ready": [STAGE.ESCORT], "a sickle for Ivan": [300, VARBIT.IVAN_SICKLE, 1],
    "food for Ivan": [300, VARBIT.IVAN_FOOD, 3], Drezel: [STAGE.LIBRARY_KEY], "the Rod of Ivandis": [STAGE.COMPLETE],
  };
  for (const [name, [stage, id, value]] of Object.entries(ends)) await each(async (t) => {
    const f = await open(t, TALKS[name]), left = [...TALKS[name][2]];
    while (await goOn(f, left));
    h.ticks(f, 3);
    assert.equal(h.stage(f), stage, name);
    if (id) assert.equal(varbit(f, id), value, `${name}: varbit ${id}`);
  });
});
