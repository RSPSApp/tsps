// Run after `yarn build`: node --test tests/a-ruff-situation-talks.test.cjs
//
// Every talk of the quest, left at its lines and menus by a death, a teleport, a move or another chat, with the client's answer to
// what is still shown sent after it: nothing more comes of it. And the clicks around the talks: the den, the dog who follows, the
// goblins' puppy, the stuffed dog and the shelter.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const { h, each, actor, own, owned, spot, at, tick, click, clickLoc, combine, choose, until, says, goOn, pack, varbit, text, go, AWAY, CHATS, WINDOWS, BUSY } = X;
let I, core;

before(async () => { ({ I, core } = await X.setup()); });
after(h.teardown);

const npc = (id) => (f) => click(f, id);
const near = (id) => async (f) => { await click(f, h.spawn(f, id, [at(f)[0], at(f)[1] + 1, 0])); };
const DOGS = () => X.PUPPIES();
/** Talk -> [the player, how it opens, the menus' picks]. */
const TALKS = {
  Talia: [{}, npc(16486), ["Yes."]],
  "Talia, turned down": [{}, npc(16486), ["No."]],
  "Talia, too low a level": [{ crafting: 14 }, npc(16486), []],
  "Talia, told already": [{ attributes: { "quest.a_ruff_situation.talia-offered": true } }, npc(16486), ["Yes."]],
  "Chase, before": [{}, npc(16487), []],
  "Chase, since": [{ stage: 10 }, npc(16487), []],
  "Talia, since": [{ stage: 10 }, npc(16486), []],
  Gertrude: [{ stage: 10, at: X.GERTRUDE }, near(3500), ["Ask about lost dogs."]],
  "Gertrude again": [{ stage: 15, at: X.GERTRUDE }, near(3500), ["Ask about lost dogs."]],
  "Talia, after Gertrude": [{ stage: 15 }, npc(16486), []],
  "the guard and the dog": [{ stage: 15, at: X.BANK }, npc(16504), []],
  "the dog on her way": [{ stage: 20, at: X.BANK }, npc(16504), []],
  "the dog in her den": [{ stage: 25, at: X.DEN }, npc(16504), []],
  "the den, seen": [{ stage: 30, at: X.DEN }, npc(16504), []],
  "after the first puppy": [{ stage: 50, at: X.COOKS, items: () => [DOGS()[0]] }, npc(16504), []],
  "the dog who follows": [{ stage: 55, at: X.COOKS }, npc(16505), []],
  goblins: [{ stage: 55, at: X.GOBLINS }, npc(16523), []],
  "the goblins, empty-handed": [{ stage: 60, at: X.GOBLINS }, npc(16524), []],
  "the goblins' trade": [{ stage: 65, at: X.GOBLINS, items: () => [I.STUFFED_DOG] }, npc(16523), []],
  "the second puppy": [{ stage: 70, at: X.GOBLINS }, npc(16516), []],
  "the dog, after two": [{ stage: 75, at: X.GOBLINS, items: () => DOGS().slice(0, 2) }, npc(16504), []],
  "Talia, after two": [{ stage: 75 }, npc(16486), []],
  "after the third": [{ stage: 105, at: X.RESCUE, items: () => DOGS() }, npc(16504), []],
  "after the third, one short": [{ stage: 105, at: X.RESCUE, items: () => DOGS().slice(1) }, npc(16504), []],
  "Talia, long after": [{ stage: 60 }, npc(16486), []],
  "Talia, after the quest": [{ stage: 120 }, npc(16486), []],
};
const start = async (t, [who, open]) => {
  const f = actor(t, { ...who, items: [995, ...(who.items?.() ?? [])] });
  await open(f);
  assert.ok(h.shown(f), "it opens");
  return f;
};
const state = (f) => JSON.stringify([h.stage(f), [...DOGS(), I.STUFFED_DOG].map((id) => pack(f, id)), f.player.getAttribute("quest.a_ruff_situation.talia-offered") === true]);
/** The answer to what is on screen: its Continue, or the first of the picks it has. */
const answerFor = (f, picks) => {
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  if (menu) return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: Math.max(0, menu.options.findIndex((option) => picks.includes(option))) + 1 };
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
};
const goOnWith = async (f, picks) => { await X.send(f, answerFor(f, picks)); tick(f); };

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: taken away at any line, its answer does nothing`, async () => {
    let lines = 0;
    await each(async (t) => {
      const f = await start(t, talk);
      while (h.shown(f) && varbit(f, X.BUSY) !== 1 && lines < 60) { lines++; await goOnWith(f, talk[2]); }
    });
    assert.ok(lines > 0);
    const ways = { ...AWAY, "another chat": CHATS["another dialogue"][0], "a lone item box": CHATS["a lone item box"][0], "a bank": WINDOWS.bank[0] };
    // Every line for a move, and the ends of the talk for the slower ways.
    for (const [way, leave] of Object.entries(ways)) for (let line = 0; line < lines; line++) {
      if (way !== "a move by the server" && line > 1 && line < lines - 2) continue;
      await each(async (t) => {
        const f = await start(t, talk);
        for (let i = 0; i < line; i++) await goOnWith(f, talk[2]);
        const answer = answerFor(f, talk[2]), before = state(f), what = `${way} at ${line}`;
        await leave(f);
        const boxes = f.boxes.length;
        await X.send(f, answer);
        tick(f, 6);
        assert.equal(state(f), before, what);
        // A walk of hers that has begun goes on; no line of the talk does.
        assert.deepEqual(f.boxes.slice(boxes).filter(([, , , , words]) => words && !/^Something else/.test(words) && words !== "Oh dear, you are dead!"), [], what);
        if (way === "a bank") assert.equal(f.player.getInterfaceId(), 12, what);
        assert.equal(varbit(f, BUSY), way === "a bank" ? 1 : 0, what);
      });
    }
  });
}

test("a click elsewhere at a talk's first two lines either leaves it up, to go on, or closes it for good; a logout ends it", async () => {
  const closes = {};
  for (const [name, talk] of Object.entries(TALKS)) for (const [way, press] of Object.entries({ ...X.CLICKS, "a logout": X.logout })) for (const line of [0, 1]) await each(async (t) => {
    const f = await start(t, talk), what = `${name}, ${way} at ${line}`;
    if (line) await goOnWith(f, talk[2]);
    if (!h.shown(f) || varbit(f, BUSY) === 1) return;
    const answer = answerFor(f, talk[2]), before = state(f), words = text(f);
    await press(f);
    tick(f, 2);
    const up = h.shown(f) !== null;
    assert.equal(closes[way] ??= !up, !up, `${what}: as at every other line`);
    if (up) assert.equal(text(f), words, what);
    else {
      const boxes = f.boxes.length;
      if (way !== "a logout") await X.send(f, answer);
      tick(f, 4);
      assert.deepEqual([state(f), f.boxes.length], [before, boxes], what);
    }
    X.free(f, what);
  });
  assert.deepEqual(closes, { "a one-tile walk": true, Escape: true, "the run orb": true, "an emote": true, "Inventory tab": false, "coin action": true, "a logout": true });
});

test("each thing in the den is a box, and marked as the second box shows", async (t) => {
  const f = actor(t, { stage: 25, at: X.DEN });
  for (const [id, tile, flag, first, second] of [
    [62489, [3195, 3413], 15893, "You inspect the crate...", "You notice some chew marks on the corner."],
    [62486, [3197, 3413], 15891, "You inspect the scraps on the floor...", "They've been ripped up by something with small teeth."],
    [62483, [3195, 3416], 15890, "You inspect the bed...", "You notice a large indentation and three smaller ones."],
  ]) {
    await clickLoc(f, id, tile);
    assert.equal(text(f), first);
    tick(f, 10);
    assert.deepEqual([text(f), varbit(f, flag)], [first, 0], "it waits for its Continue");
    await goOn(f);
    assert.deepEqual([text(f), varbit(f, flag)], [second, 1]);
    assert.equal(h.stage(f), 25);
    await goOn(f);
  }
  assert.equal(h.stage(f), 30);
  assert.equal(text(f), "I think I'm starting to understand what's got you so upset.");
});

test("she barks at the bank every six ticks and mutters in her den every ten", async (t) => {
  for (const [stage, at_, words, every] of [[15, X.BANK, "Bark bark", 6], [25, X.DEN, "Mrrph", 10]]) {
    const f = actor(t, { stage, at: at_ });
    tick(f, 45);
    const barks = f.log.filter(([, kind, id, said]) => kind === "say" && id === 16504 && said === words).map(([when]) => when);
    assert.ok(barks.length >= 3);
    assert.deepEqual(barks.slice(1).map((when, i) => when - barks[i]), Array(barks.length - 1).fill(every));
  }
});

test("the dog who follows: the client's follower and its item until the goblins go, and neither den flag", async (t) => {
  const f = actor(t, { stage: 50, at: X.COOKS, items: [I.STRAY_PUPPY] });
  await click(f, 16504);
  await until(f, says("The stray dog barks in the direction"));
  const varp = (id) => f.player.getPacketSender().getVarp(id);
  const dog = own(f, 16505);
  assert.deepEqual([h.stage(f), varp(447), varp(448)], [55, (16505 << 16) | dog.getIndex(), 34601]);
  assert.deepEqual([varbit(f, 15897), varbit(f, 15898)], [0, 0]);
  for (const stage of [60, 65, 66]) {
    h.quest().setStage(f.player, stage);
    assert.equal(varp(448), 34601, `stage ${stage}`);
  }
  await until(f, (it) => !h.shown(it));
  await click(f, 16505, 5);
  assert.equal(text(f), "I need to do something else. Can you wait for me at your den?");
  assert.deepEqual([varp(447), varp(448), varbit(f, 15897)], [-1, -1, 1]);
  assert.deepEqual(spot(own(f, 16504)), [3197, 3414]);
});

for (const [when, stage] of [["before the craft", 60], ["while the dog follows with the stuffed dog made", 65]]) {
  test(`a pet put down ${when} keeps its menu through the trade and after`, async (t) => {
    const f = actor(t, { stage, at: X.GOBLINS, items: [I.OLMLET, ...(stage === 65 ? [I.STUFFED_DOG] : [I.GRAIN, I.BEAR_FUR, I.NEEDLE, I.THREAD])] });
    const varp = (id) => f.player.getPacketSender().getVarp(id), pet = () => f.player.getAttribute("pets:current");
    assert.deepEqual([varp(447), varp(448)], [(16505 << 16) | own(f, 16505).getIndex(), 34601], "without a pet they name the dog");
    await X.send(f, { type: "inventory_action", itemId: I.OLMLET, slot: f.player.getInventory().getSlotForItemId(I.OLMLET), widgetId: 149 << 16, option: "Drop", optionIndex: 5 });
    tick(f);
    const npc = pet();
    assert.ok(npc?.isRegistered(), "the pet is out");
    const from = f.log.length, named = [(npc.getId() << 16) | npc.getIndex(), I.OLMLET];
    const kept = (what) => assert.deepEqual([varp(447), varp(448)], named, `${what}, stage ${h.stage(f)}`);
    const petOption = (name) => npc.getCurrentDefinition(f.player).getActions().indexOf(name) + 1;
    const talkToPet = async () => {
      await click(f, npc, petOption("Talk-to"));
      assert.equal(text(f), "Hee hee! What shall we talk about, human?");
      await X.CLICKS.Escape(f);
      tick(f);
    };
    kept("put down");
    if (stage === 60) {
      await combine(f, I.GRAIN, I.BEAR_FUR);
      await until(f, (it) => h.stage(it) === 65 && !h.shown(it), ["Yes."]);
      kept("the craft");
    }
    await talkToPet();
    await click(f, 16505);
    assert.equal(text(f), "Do you remember which way the goblins went?", "the dog still answers her own click");
    await until(f, (it) => !h.shown(it));
    await click(f, 16523);
    await until(f, (it) => { kept("the trade"); return h.stage(it) === 75; });
    await talkToPet();
    await click(f, 16504);
    await until(f, (it) => { kept("the dog's talk"); return h.stage(it) === 80 && !h.shown(it); });
    assert.deepEqual(f.log.slice(from).filter(([, kind, id, value]) => kind === "varp" && [447, 448].includes(id) && value !== named[id - 447]), [], "nothing else was sent");
    await click(f, npc, petOption("Pick-up"), 5);
    assert.deepEqual([pack(f, I.OLMLET), pet(), varp(447), varp(448)], [1, null, -1, -1]);
  });
}

test("the goblins' puppy: a click opens the recorded line, down with its Continue and in the pack a tick later", async (t) => {
  const f = actor(t, { stage: 70, at: X.GOBLINS });
  await click(f, 16516);
  assert.equal(text(f), "They're finally gone. Come with us, little guy. We'll keep you safe.");
  await goOn(f);
  const from = f.tick;
  assert.deepEqual([f.animations.at(-1), f.log.findLast(([, kind]) => kind === "say").slice(2)], [{ tick: from, id: 827 }, [16516, "Yop yop!"]]);
  assert.equal(pack(f, I.STRAY_PUPPY_2), 0);
  tick(f);
  assert.deepEqual([h.stage(f), pack(f, I.STRAY_PUPPY_2)], [75, 1]);
});

test("the goblins' puppy with a full pack, and moved off as it is picked up: not taken, and there to be taken later", async (t) => {
  const f = actor(t, { stage: 70, at: X.GOBLINS, items: Array(28).fill(I.BRONZE_DAGGER) });
  await click(f, 16516);
  await goOn(f);
  assert.equal(text(f), "You don't have enough inventory space to pick up the stray puppy.");
  assert.deepEqual([h.stage(f), pack(f, I.STRAY_PUPPY_2)], [70, 0]);
  await goOn(f);
  f.player.getInventory().deleteNumber(I.BRONZE_DAGGER, 5);
  await click(f, 16516);
  await goOn(f);
  await AWAY["a move by the server"](f);
  tick(f, 4);
  assert.deepEqual([h.stage(f), pack(f, I.STRAY_PUPPY_2)], [70, 0]);
  go(f, X.GOBLINS);
  await click(f, 16516);
  await until(f, (it) => h.stage(it) === 75);
});

test("the stuffed dog is made with its recorded sound, and the needle and thread are kept", async (t) => {
  const f = actor(t, { stage: 60, at: X.GOBLINS, items: [I.GRAIN, I.BEAR_FUR, I.NEEDLE, I.THREAD] });
  await combine(f, I.GRAIN, I.BEAR_FUR);
  await choose(f, "Yes.");
  assert.deepEqual([h.stage(f), ...[I.STUFFED_DOG, I.NEEDLE, I.THREAD, I.GRAIN, I.BEAR_FUR].map((id) => pack(f, id))], [65, 1, 1, 1, 0, 0]);
  assert.ok(f.log.some(([, kind, id]) => kind === "synth" && id === 2592));
});

test("the dog after the third puppy tells it again, and asks to be off only once the others were fetched", async (t) => {
  const f = actor(t, { stage: 105, at: X.RESCUE, items: DOGS().slice(1) });
  await click(f, 16504);
  assert.equal(text(f), "Is that all of them?");
  await until(f, says("Oh right, we should bring all the puppies"));
  await until(f, (it) => !h.shown(it));
  assert.equal(h.stage(f), 105);
  go(f, X.SHELTER);
  await click(f, 16486);
  await until(f, says("Of course! Please, bring them over."));
  await until(f, (it) => !h.shown(it));
  assert.equal(h.stage(f), 105, "Talia waits for all three");
  go(f, X.DEN);
  await click(f, 16515, 1, 6);
  assert.equal(pack(f, I.STRAY_PUPPY), 1);
  go(f, X.RESCUE);
  await click(f, 16504);
  assert.equal(text(f), "Right, should we head over to the shelter?");
  await until(f, (it) => h.stage(it) === 110);
});

test("the shelter has its people and dogs, and the three puppies for one who brought them", (t) => {
  const f = actor(t);
  const there = new Map([...core.World.getNpcs()].filter((it) => it && !it.getOwner?.()).map((it) => [it.getRealId?.() ?? it.getId(), it]));
  for (const id of [16486, 16487, 16490, 16512, 16513, 16514]) assert.ok(there.has(id), `npc ${id}`);
  assert.deepEqual(owned(f).map((it) => it.getId()).filter((id) => id >= 16486 && id <= 16490), [], "none of a player's own");
  for (const id of [16486, 16487, 16490, 16512, 16513, 16514]) {
    const { x, y } = { x: there.get(id).getLocation().getX(), y: there.get(id).getLocation().getY() };
    assert.equal(core.RegionManager.blocked(new core.Location(x, y, 0), null), false, `npc ${id} stands on open ground`);
  }
});

test("Sky can be petted, and answers", async (t) => {
  const f = actor(t), sky = [...core.World.getNpcs()].find((it) => it?.getId() === 16490), said = [];
  for (const [who, them] of [["player", f.player], ["Sky", sky]]) {
    const real = them.forceChat;
    them.forceChat = function (words) { said.push([who, words]); return real.call(this, words); };
    t.after(() => { them.forceChat = real; });
  }
  f.player.getLocalNpcs().push(sky); // in the player's view, which these ticks do not build
  await click(f, sky, 1, 0);
  tick(f, 12);
  assert.deepEqual(said, [["player", "Who's a beautiful girl?"], ["Sky", "Woof woof!"]]);
});

test("the guard: at the bank until she leads off from her den, then about the bank until the third puppy is safe", (t) => {
  for (const [stage, x, y, about] of [[10], [15, 3179, 3425, 0], [30, 3179, 3425, 0], [35, 3180, 3426, 3], [100, 3180, 3426, 3], [105]]) {
    const f = actor(t, { stage, at: X.LUMBRIDGE });
    const guard = own(f, 16493);
    assert.equal(Boolean(guard), x !== undefined, `stage ${stage}`);
    if (!guard) continue;
    const [gx, gy] = spot(guard);
    assert.ok(Math.max(Math.abs(gx - x), Math.abs(gy - y)) <= about, `stage ${stage}: at ${gx},${gy}`);
  }
});

/** At the menu of a craft: grain on this fur, with whatever else is carried. */
const craft = async (t, fur, more = []) => {
  const f = actor(t, { stage: 60, at: X.GOBLINS, items: [I.GRAIN, fur, I.NEEDLE, I.THREAD, ...more] });
  await combine(f, I.GRAIN, fur);
  assert.ok(h.MultiChatboxPrompt.getPending(f.player), "its menu");
  return f;
};
const items = (f) => f.player.getInventory().getItems().map((item) => item?.getId() ?? -1).join();

async function foxMenu(t) {
  const f = actor(t, { stage: 60, at: X.GOBLINS, items: [I.GRAIN, ...Array(5).fill(I.FOX_FUR), I.NEEDLE, I.THREAD] });
  await X.send(f, { type: "inventory_use_on", slot: 0, itemId: I.GRAIN, target: { kind: "inventory", slot: 5, itemId: I.FOX_FUR } });
  tick(f);
  return f;
}

test("the fifth fox fur can start sewing and four furs pay for the pouch", async (t) => {
  const f = await foxMenu(t);
  await choose(f, "Small meat pouch.");
  assert.ok(f.animations.some(({ id }) => id === 1249));
  tick(f, 4);
  assert.deepEqual([pack(f, I.FOX_FUR), pack(f, I.SMALL_MEAT_POUCH)], [1, 1]);
});

test("a walk already queued carries both crafting menus to its end, but a fresh click dismisses them", async () => {
  for (const run of [false, true]) for (const fur of [I.BEAR_FUR, I.FOX_FUR]) for (const interrupt of [false, true]) await each(async (t) => {
    const f = actor(t, { stage: 60, at: X.GOBLINS, items: [I.GRAIN, fur, I.NEEDLE, I.THREAD] });
    f.player.setRunning(run);
    await X.send(f, { type: "move", worldX: 3123, worldY: 3438, modifierFlags: 0, run });
    h.worldTick(f);
    await X.send(f, { type: "inventory_use_on", slot: 0, itemId: I.GRAIN, target: { kind: "inventory", slot: 1, itemId: fur } });
    h.worldTick(f);
    const menu = () => h.MultiChatboxPrompt.getPending(f.player);
    assert.ok(menu());
    assert.ok(f.player.getMovementQueue().hasPendingWork());
    if (!interrupt) {
      for (let i = 0; i < 10; i++) {
        h.worldTick(f);
        assert.ok(menu(), String(at(f)));
      }
      assert.deepEqual(at(f), [3123, 3438]);
    }
    await X.CLICKS["a one-tile walk"](f);
    h.worldTick(f);
    h.worldTick(f);
    assert.ok(!menu());
  });
});

test("outside the crafting stages grain on each fur reaches the ordinary item fallback", async () => {
  for (const stage of [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120]) await each(async (t) => {
    const furs = [I.FUR, I.BEAR_FUR, I.FOX_FUR, I.GREY_WOLF_FUR, I.JAGUAR_FUR];
    const f = actor(t, { login: false, items: [I.GRAIN, ...furs, I.NEEDLE, I.THREAD] });
    h.quest().setStage(f.player, stage);
    for (const fur of furs) {
      const before = f.messages.length;
      await combine(f, I.GRAIN, fur);
      assert.ok(f.messages.slice(before).some(({ text }) => text === "Nothing interesting happens."), stage + "/" + fur);
      assert.equal(h.stage(f), stage);
    }
  });
});

const SNIFF = "The stray dog sniffs the air...";
const sniffing = async (t) => {
  const f = actor(t, { stage: 75, at: X.GOBLINS });
  await click(f, 16504);
  await until(f, (it) => text(it) === SNIFF);
  return f;
};

test("the sniff is an ordinary box: it waits for its Continue, and stage 80 comes with that", async (t) => {
  const f = actor(t, { stage: 75, at: X.GOBLINS }), strings = [], sender = f.player.getPacketSender(), send = sender.sendString;
  sender.sendString = function (words, uid) { strings.push([words, uid]); return send.apply(this, arguments); };
  await click(f, 16504);
  await until(f, (it) => text(it) === SNIFF);
  assert.deepEqual(strings.slice(strings.findLastIndex(([words]) => words === SNIFF)), [[SNIFF, (229 << 16) | 3], ["Click here to continue", (229 << 16) | 4]]);
  tick(f, 12);
  assert.deepEqual([text(f), h.stage(f)], [SNIFF, 75], "no time closes it");
  await goOn(f);
  assert.deepEqual([h.shown(f), h.stage(f)], [null, 80]);
});

test("a Continue sent once the sniff's talk is over advances nothing, and the dog can be asked again", async () => {
  for (const [way, leave] of Object.entries({ ...AWAY, ...WINDOWS, ...CHATS, logout: X.logout, stage: (f) => h.quest().setStage(f.player, 70) })) for (const wait of [0, 4]) await each(async (t) => {
    const f = await sniffing(t), stale = answerFor(f, []), what = `${way}, ${wait} ticks on`;
    (Array.isArray(leave) ? leave[0] : leave)(f);
    tick(f, wait);
    if (WINDOWS[way]) assert.ok(WINDOWS[way][1](f), what);
    if (CHATS[way]) assert.equal(f.player.getPacketSender().getChatboxGroupId(), leave[1], what);
    await X.send(f, stale);
    tick(f, 4);
    assert.equal(h.stage(f), way === "stage" ? 70 : 75, what);
    if (WINDOWS[way]) assert.ok(WINDOWS[way][1](f), `${what}: still open`);
    if (["a death", "a spell", "a teleport tab", "logout", "stage"].includes(way)) return;
    f.player.getPacketSender().sendInterfaceRemoval();
    go(f, X.GOBLINS);
    await click(f, 16504);
    await until(f, (it) => h.stage(it) === 80);
  });
});

test("a craft's menu that is over makes nothing: both menus, each pick, whatever ended it", async () => {
  const menus = [["FOX_FUR", ["Small meat pouch.", "Stuffed dog."]], ["BEAR_FUR", ["Yes.", "No."]]];
  const ways = { ...AWAY, ...Object.fromEntries([...Object.entries(CHATS), ...Object.entries(WINDOWS)].map(([kind, [show]]) => [kind, show])) };
  for (const [fur, picks] of menus) for (const pick of picks) for (const [way, leave] of Object.entries(ways)) for (const wait of [0, 4]) await each(async (t) => {
    const f = fur === "FOX_FUR" ? await foxMenu(t) : await craft(t, I[fur]);
    const animations = f.animations.length, stale = answerFor(f, [pick]), what = `${fur} "${pick}" ${way}, ${wait} ticks on`;
    await leave(f);
    tick(f, wait); // 4: a forced move has landed. A death takes some of the pack
    const before = items(f);
    await X.send(f, stale);
    tick(f, 4);
    if (way !== "a death") assert.equal(items(f), before, what);
    assert.ok(!f.animations.slice(animations).some(({ id }) => id === 1249), what);
    assert.deepEqual([I.STUFFED_DOG, I.SMALL_MEAT_POUCH].map((id) => pack(f, id)), [0, 0], what);
    assert.equal(h.stage(f), 60, what);
  });
});

test("a craft uses the very grain and fur that were clicked, or nothing", async () => {
  // The bear's fur went while its menu was up; an ordinary one is carried too.
  for (const gone of ["BEAR_FUR", "GRAIN"]) await each(async (t) => {
    const f = await craft(t, I.BEAR_FUR, [I.FUR, I.GRAIN]);
    f.player.getInventory().deleteAtSlot(gone === "GRAIN" ? 0 : 1, 1);
    const before = items(f);
    await choose(f, "Yes.");
    assert.equal(items(f), before, gone);
    assert.equal(h.stage(f), 60);
  });
  await each(async (t) => {
    const f = await craft(t, I.BEAR_FUR, [I.FUR, I.GRAIN]);
    await choose(f, "Yes.");
    assert.deepEqual([I.STUFFED_DOG, I.BEAR_FUR, I.FUR, I.GRAIN].map((id) => pack(f, id)), [1, 0, 1, 1]);
  });
});

test("the goblins' puppy is not taken by a pick-up that something has come over since its Continue", async () => {
  const ways = Object.fromEntries([...Object.entries(CHATS), ...Object.entries(WINDOWS)].map(([kind, [show]]) => [kind, show]));
  for (const [way, over] of Object.entries({ ...ways, "a step": (f) => f.player.moveTo(new core.Location(at(f)[0], at(f)[1] + 1, 0)) })) for (const down of [0, 1]) await each(async (t) => {
    const f = actor(t, { stage: 70, at: X.GOBLINS });
    await click(f, 16516);
    await X.proceed(f);
    tick(f, down); // 1: the player is down already, and the puppy comes on the next tick
    if (down) assert.equal(f.animations.at(-1)?.id, 827);
    over(f);
    tick(f, 5);
    assert.deepEqual([h.stage(f), pack(f, I.STRAY_PUPPY_2)], [70, 0], `${way}, ${down} ticks after`);
    if (WINDOWS[way]) assert.ok(WINDOWS[way][1](f), way);
  });
});

test("the fox menu checks the selected copy before handing off to Crafting or making the dog", async () => {
  for (const pick of ["Small meat pouch.", "Stuffed dog."]) for (const change of ["gone", "substitute", "grain", "control"]) await each(async (t) => {
    const f = await foxMenu(t), inv = f.player.getInventory();
    if (change === "gone") inv.deleteAtSlot(5);
    if (change === "substitute") inv.swap(1, 5);
    if (change === "grain") inv.deleteAtSlot(0);
    const before = items(f);
    await choose(f, pick);
    tick(f, 4);
    if (change === "control") {
      assert.equal(pack(f, pick === "Stuffed dog." ? I.STUFFED_DOG : I.SMALL_MEAT_POUCH), 1);
    } else {
      assert.equal(items(f), before, change);
      assert.equal(h.stage(f), 60);
      assert.ok(!f.messages.some(({ text }) => /You make a small meat pouch/.test(text)));
    }
  });
});
