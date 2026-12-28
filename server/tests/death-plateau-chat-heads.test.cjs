// Run after `yarn build`: node --test tests/death-plateau-chat-heads.test.cjs
//
// The chat heads of Death Plateau, as five public rsprox.com recordings and two of rsprox.net's (3252 and 3250), all on normal
// worlds, show them (docs/quests/death-plateau/README.md). Ticks are 617bcca175814499a883d0959ff2959c's unless noted. Real packets, every plugin,
// the real transcripts; what is read is the animation each chat head is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
/** WIDGET_SET_ANIMATION (ServerPackets.ts): the component, then the animation. */
const SET_ANIMATION = 114;
const DICE = 99;
const DENULTH = [2898, 3529, 0], EOHRIC = [2900, 3566, 1], HAROLD = [2906, 3540, 1], SABA = [2271, 4760, 0], TENZING = [2819, 3556, 0],
  DUNSTAN = [2923, 3573, 0];
const SUPPLIES = ["SPIKED_BOOTS", ...Array(10).fill("BREAD"), ...Array(10).fill("TROUT")];

/** [talk, npc, its tile, stage, items, picks, the heads of its lines in order]. */
const TALKS = [
  ["the start, t2165-2236", "DENULTH", DENULTH, 0, [], ["Do you have any quests for me?", "Yes."],
    [567, 567, 588, 610, 613, 588, 610, 575, 567, 567, 589, 588, 588, 588, 588, 616, 588, 591, 575, 615, 588]],
  ["Eohric, t2273-2295", "EOHRIC", EOHRIC, 10, [], ["I'm looking for the guard that was on last night."], [567, 567, 588, 589, 588, 588, 588]],
  ["Harold, t2362-2380", "HAROLD", HAROLD, 20, [], ["You're the guard that was on duty last night?"], [567, 610, 588, 610, 589, 614]],
  ["Eohric again, t2430-2441", "EOHRIC", EOHRIC, 30, [], [], [567, 567, 588, 590, 567]],
  ["Harold's drinks, t2504-2559", "HAROLD", HAROLD, 40, ["ASGARNIAN_ALE", "BLURBERRY_SPECIAL"], ["Can I buy you a drink?"],
    [567, 614, 588, 567, 567, 588, 568, 575, 569, 600]],
  ["Saba, t2776-2824", "SABA", SABA, 65, [], ["Do you know of another way up Death Plateau?"],
    [567, 614, 588, 615, 617, 614, 592, 614, 590, 614, 575, 590, 590, 588, 615]],
  ["Tenzing, t2900-2949", "TENZING", TENZING, 70, [], ["OK, I'll get those for you."],
    [567, 567, 590, 588, 567, 605, 590, 589, 588, 590, 575, 590, 588, 567]],
  ["Dunstan, t3013-3048", "DUNSTAN", DUNSTAN, 72, ["CLIMBING_BOOTS"], [], [567, 567, 589, 615, 610, 588, 612, 588, 588, 588, 591, 568, 568]],
  ["Denulth's certificate, t3086-3123", "DENULTH", DENULTH, 73, ["CLIMBING_BOOTS"], [], [567, 589, 567, 567, 588, 575, 578, 588, 610, 590, 589, 567]],
  ["Dunstan's spikes, t3180-3202", "DUNSTAN", DUNSTAN, 73, ["CERTIFICATE_2", "CLIMBING_BOOTS", "IRON_BAR"], [], [567, 589, 567, 589, 567, 567]],
  ["Tenzing's map, t3434-3463", "TENZING", TENZING, 75, SUPPLIES, [], [567, 588, 568, 589, 568, 589, 589, 588]],
  ["the end, t3553-3589", "DENULTH", DENULTH, 78, ["SECRET_WAY_MAP", "COMBINATION"], [], [567, 589, 569, 568, 588, 588, 568, 569, 568]],
];

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2898, 3528], [2900, 3566], [2906, 3540], [2271, 4759], [2819, 3556], [2864, 3609]], { definitions: true });
});
after(h.teardown);

function actor(t, stage, items, at) {
  const f = h.actor(t, { stage, items: items.map((name) => h.core.ItemIdentifiers[name]), at, done: [] });
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.heads = {};
  session.sendClientPacket = (frame) => {
    if (frame[0] === SET_ANIMATION) f.heads[frame.readInt32BE(1)] = frame.readUInt16BE(5);
    return send(frame);
  };
  return f;
}
function meet(t, npcId, [x, y, z], stage, items = []) {
  const f = actor(t, stage, items, [x, y - 1, z]);
  return { f, npc: h.spawn(f, h.core.NpcIdentifiers[npcId], [x, y, z]) };
}

/** Plays what `start` opens; the head sent with each spoken line, and its words. Harold's drinking closes the chat for ten ticks. */
async function heads(f, start, picks = []) {
  const seen = [];
  const queue = [...picks];
  await start();
  for (let i = 0, idle = 0; i < 120 && idle < 12; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (line.text && (line.npcId !== undefined || line.who === "PLAYER")) seen.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
  return seen;
}
const animations = (seen) => seen.map(([head]) => head);

for (const [name, npcId, at, stage, items, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const { f, npc } = meet(t, npcId, at, stage, items);
    const seen = await heads(f, () => h.talk(f, npc), picks);
    assert.deepEqual(animations(seen), expected, JSON.stringify(seen));
  });
}

// rsprox.net 3252 ticks 4483-4486, 4582-4584 and 4625-4629, as the maintainers read them.
for (const [pick, expected] of [
  ["What is this castle?", [[588, "What is this castle?"], [590, "Welcome to Burthorpe Castle! Home to his Royal Highness the Prince of Burthorpe, Heir to the Throne of Asgarnia!"],
    [571, "Wow!"], [588, "Anything else I can help you with?"]]],
  ["Where is the prince?", [[588, "Where is the prince?"], [588, "We do not disclose his majesty's business."], [588, "Anything else I can help you with?"]]],
  ["Do you have any quests for me?", [[588, "Do you have any quests for me?"], [588, "Yes actually I do, we need another servant."], [588, "Does this noble quest have a name?"],
    [592, "Yes, it's the... er... Empty the Cesspit Quest!"], [614, "I'll give it a miss!"], [588, "Anything else I can help you with?"]]],
]) {
  test(`Eohric once the equipment room is open, "${pick}": every line has its recorded head`, async (t) => {
    const { f, npc } = meet(t, "EOHRIC", EOHRIC, 65);
    const seen = await heads(f, () => h.talk(f, npc), [pick]);
    assert.deepEqual(seen, [[567, "Hi!"], [567, "Hi, can I help?"], ...expected]);
  });
}

// rsprox.net 3252 tick 5393, as the maintainers read it. The other lines of the talk are not in what they read.
for (const stage of [40, 70]) {
  test(`Saba outside his first talk, at stage ${stage}: his question has its recorded head`, async (t) => {
    const { f, npc } = meet(t, "SABA", SABA, stage);
    const seen = await heads(f, () => h.talk(f, npc));
    assert.deepEqual([seen.length, seen[1]], [4, [588, "Have you got rid of those pesky trolls yet?"]], JSON.stringify(seen));
  });
}

// rsprox.net 3250 ticks 11772-11776, as the maintainers read them.
for (const stage of [10, 65]) {
  test(`Denulth on the White Knights, at stage ${stage}: every line has its recorded head`, async (t) => {
    const { f, npc } = meet(t, "DENULTH", DENULTH, stage);
    const seen = await heads(f, () => h.talk(f, npc), ["I thought the White Knights controlled Asgarnia?"]);
    assert.deepEqual(seen.slice(2, 7), [
      [575, "I thought the White Knights controlled Asgarnia?"],
      [613, "You are right citizen. The White Knights have taken advantage of the old and weak king, they control most of Asgarnia, including Falador. However they do not control Burthorpe!"],
      [615, "We are the prince's elite troops! We keep Burthorpe secure!"],
      [613, "The White Knights have overlooked us, until now! They are pouring money into their war against the Black Knights, they are looking for an excuse to stop our funding and I'm afraid they may have found it!"],
      [617, "If we can not destroy the troll camp on Death Plateau then the Imperial Guard will be disbanded and Burthorpe will come under control of the White Knights. We can not let this happen!"],
    ], JSON.stringify(seen));
  });
}

test("Harold behind his door says \"Come in!\" with 588 (t2354)", async (t) => {
  const f = actor(t, 20, [], [2907, 3543, 1]);
  const seen = await heads(f, () => h.clickObject(f, h.core.ObjectIdentifiers.DOOR_115, [2906, 3543]));
  assert.deepEqual(seen, [[588, "Come in!"]]);
});

test("Tenzing behind his door, after Saba (t2882-2886)", async (t) => {
  const f = actor(t, 70, [], [2823, 3555, 0]);
  const seen = await heads(f, () => h.clickObject(f, h.core.ObjectIdentifiers.DOOR_113, [2822, 3555]));
  assert.deepEqual(animations(seen), [614, 588, 588], JSON.stringify(seen));
});

// The three of Harold's four remarks that the recordings show; "*hic*" is in none of them and keeps the default.
for (const [random, remark] of [[0, "Shixteen! How am I shupposhed to beat that!"], [0.3, "I didn't know you could ushe four dishe. Oh well."],
  [0.99, "I sheemed to have rolled a one."]]) {
  test(`the drunk gamble and the IOU, t2571-2650: "${remark}"`, async (t) => {
    const { f, npc } = meet(t, "HAROLD", HAROLD, 50);
    f.player.setAttribute("death-plateau:harold-drunk", true);
    f.player.getInventory().adds(h.core.ItemIdentifiers.COINS, 1000);
    const bet = await heads(f, () => h.talk(f, npc), ["Would you like to gamble?"]);
    assert.deepEqual(animations(bet), [567, 600, 588, 600, 600, 600], JSON.stringify(bet));
    t.mock.method(Math, "random", () => random);
    const go = await heads(f, async () => { await f.connection.dispatch([{ type: "dialogue_amount", amount: 200 }]); h.tick(f); });
    assert.deepEqual(go, [[600, "Right...er...here goes..."]]);
    assert.equal(f.player.getInterfaceId(), DICE);
    const component = (name) => h.core.CacheDefinitions.getComponentId(`death_dice:death_gamble_${name}`);
    h.ticks(f, 9);
    await f.connection.dispatch([{ type: "widget_action", widgetId: component("roll_button"), groupId: DICE, childId: component("roll_button") & 0xffff, buttonNum: 1 }]);
    h.ticks(f, 7);
    const paid = await heads(f, async () => {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: component("continue_button"), childIndex: -1 }]);
      h.tick(f);
    });
    assert.deepEqual([animations(paid), paid[0][1]], [[600, 600, 600, 600], remark], JSON.stringify(paid));
    const inventory = f.player.getInventory();
    const iou = h.core.ItemIdentifiers.IOU;
    const slot = inventory.getItems().findIndex((item) => item?.getId() === iou);
    assert.ok(slot >= 0, "the IOU is in the pack");
    const read = await heads(f, async () => {
      await f.connection.dispatch([{ type: "inventory_action", slot, itemId: iou, widgetId: 149 << 16, option: "Read" }]);
      h.tick(f);
    });
    assert.deepEqual(animations(read), [588, 571, 606], JSON.stringify(read));
  });
}

test("the player's line on the secret path has 590 (t3522)", async (t) => {
  const f = actor(t, 77, ["SECRET_WAY_MAP"], [2863, 3609, 0]);
  const seen = await heads(f, () => h.dispatch(f, { type: "move", worldX: 2864, worldY: 3609, modifierFlags: 0 }));
  assert.deepEqual(animations(seen), [590], JSON.stringify(seen));
});

test("lines none of the recordings shows keep the default heads", async (t) => {
  const { f, npc } = meet(t, "EOHRIC", EOHRIC, 40);
  const seen = await heads(f, () => h.talk(f, npc));
  // "Hi!" and "Hi, can I help?" are recorded lines in a talk that is not (inferred); the rest are not recorded.
  assert.deepEqual(animations(seen), [567, 567, DEFAULT_HEAD, DEFAULT_HEAD, DEFAULT_HEAD], JSON.stringify(seen));
});

// ddea51bff7a64971af5b0ad9cd810bb4 t292: the talk after this quest is the opening of the next one.
test("Denulth's talk after the quest opens Troll Stronghold: \"Hello!\" has the head from that quest's own list", async (t) => {
  const { f, npc } = meet(t, "DENULTH", DENULTH, 80);
  const seen = await heads(f, () => h.talk(f, npc));
  assert.deepEqual(seen[0], [567, "Hello!"]);
});
