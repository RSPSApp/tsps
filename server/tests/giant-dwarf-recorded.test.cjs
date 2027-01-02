// Run after `yarn build`: node --test tests/giant-dwarf-recorded.test.cjs
// The Giant Dwarf from Blasidar's commission to the scroll, against rsprox.com 8017ab2242fd47ef8478bff7deebbb86 (rev 243)
// and 598f5cc8f41148bda65c723b8fa1995b (its last scene). The heads are looked up in data/giant-dwarf-recorded-heads.json,
// taken from the recordings and not from the quest's data.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, BY, CLOTHES_AGAIN, stage, count, attr, held, actor, talkTo, go } = require("./giant-dwarf-harness.cjs");
const HEADS = require("./data/giant-dwarf-recorded-heads.json");

before(h.boot);
after(h.shutdown);

const HELP_OPTION = "Is there anything I can help you with?", ANOTHER = "Do you have another task for me?", TAKE = "I'll take it.";

async function deliver(f, npc, ...picks) {
  const id = attr(f, "task-item"), amount = attr(f, "task-amount"), coins = count(f, ITEM.COINS);
  f.player.getInventory().adds(id, amount);
  await h.talk(f, npc);
  const paid = [id, amount, count(f, ITEM.COINS) - coins];
  await go(f, ...picks);
  return paid;
}

/** Live's coins for the deliveries, by item: its value, and 10% (ore) or 15% (bars) over it, rounded down. */
const VALUE = { 434: 1, 436: 3, 438: 3, 440: 17, 442: 75, 444: 150, 447: 162, 453: 45, 2349: 8, 2351: 28, 2353: 100, 2355: 150, 2357: 300, 2359: 300 };

test("from Blasidar's list to the scroll, and every recorded line has its recorded head", async (t) => {
  const f = actor(t, { stage: 10, at: BY.blasidar, items: [[ITEM.COINS, 1000], ITEM.COAL, ITEM.LOGS, ITEM.TINDERBOX, [ITEM.SAPPHIRE, 3], ITEM.IRON_BAR, ITEM.PIE] });
  const { player } = f, move = (to) => { player.moveTo(new h.core.Location(...to)); h.tick(f); };
  await talkTo(f, NPC.BLASIDAR);
  await go(f, "Yes, I will do this.");
  assert.equal(stage(f), 20);
  move(BY.vermundi);
  await talkTo(f, NPC.VERMUNDI);
  await go(f, "Yes, I'm looking for some special clothes.");
  move([2859, 10225, 0]);
  await talkTo(f, NPC.LIBRARIAN);
  await go(f, "Do you know anything about King Alvis' clothes?");
  move(BY.ladder);
  await h.objectOption(f, 6092, [2859, 10228]);
  await h.until(f, "You dust off the book");
  await go(f);
  assert.equal(count(f, ITEM.BOOK), 1);
  move(BY.vermundi);
  await talkTo(f, NPC.VERMUNDI);
  await go(f, CLOTHES_AGAIN);
  await h.until(f, "Oh, I see, I see!");
  await go(f);
  assert.equal(count(f, ITEM.BOOK), 0);
  await h.useOnObject(f, ITEM.COAL, 6080, [2885, 10188]);
  h.ticks(f, 4);
  assert.equal(attr(f, "machine"), 1);
  player.setAttribute("quest.giant_dwarf.machine", 2);
  await talkTo(f, NPC.VERMUNDI);
  await go(f, CLOTHES_AGAIN, "I'll pay.");
  await h.until(f, "There we go!");
  assert.equal(count(f, ITEM.COINS), 1000, "paid as she hands them over");
  await go(f);
  assert.deepEqual([count(f, ITEM.CLOTHES), count(f, ITEM.COINS)], [1, 800]);
  player.getInventory().adds(ITEM.BOOTS, 1);
  move(BY.santiri);
  await talkTo(f, NPC.SANTIRI);
  await go(f, "Yes, I'm looking for a particular battleaxe.", "Blasidar the sculptor needs it for his statue.", "Perhaps I can repair the axe?");
  assert.equal(count(f, ITEM.AXE), 1);
  const slot = (id) => player.getInventory().getSlotForItemId(id), item = (id) => player.getInventory().get(slot(id));
  h.PM.emitItemOnItem({
    player, usedItem: item(ITEM.SAPPHIRE), usedItemId: ITEM.SAPPHIRE, usedItemSlot: slot(ITEM.SAPPHIRE),
    usedWithItem: item(ITEM.AXE), usedWithItemId: ITEM.AXE, usedWithItemSlot: slot(ITEM.AXE), handled: false,
  });
  assert.equal(f.animations.at(-1).id, 2144, "keldagrim_crafting_sapphires_blunt (t1638)");
  assert.ok(h.callsNamed(f, "sendSound").some(({ args }) => args[0] === 2586));
  move(BY.thurgo);
  await talkTo(f, NPC.THURGO);
  await go(f, "Would you like a redberry pie?");
  await h.until(f, "By Guthix!");
  await go(f, "Can you help me with this ancient axe?");
  await h.until(f, "Here you go");
  await go(f, "Return to Keldagrim immediately.");
  h.ticks(f, 8);
  assert.equal(count(f, ITEM.AXE_RESTORED), 1);
  assert.deepEqual(h.xy(player.getLocation()), [2906, 10202, 0]);
  await talkTo(f, NPC.RIKI);
  await go(f);
  assert.equal(attr(f, "model"), 7);
  await talkTo(f, NPC.BLASIDAR);
  await go(f);
  h.ticks(f, 24);
  assert.equal(stage(f), 30);

  move(BY.consortium);
  const secretary = h.spawn(f, NPC.SECRETARY, [2869, 10205, 1]), director = h.spawn(f, NPC.DIRECTOR, [2871, 10205, 1]);
  await h.talk(f, secretary);
  await go(f, HELP_OPTION, TAKE);
  const paid = [];
  for (let i = 0; i < 3; i++) paid.push([1.1, ...await deliver(f, secretary, ANOTHER, TAKE)]);
  paid.push([1.1, ...await deliver(f, secretary, ANOTHER)]);
  assert.ok(h.MultiChatboxPrompt.getPending(player).options.includes(HELP_OPTION), "her menu comes back once she sends the player to the director (t3251)");
  await h.choose(f, "I have to go!");
  await h.finishChat(f);
  await h.talk(f, director);
  await go(f, "Do you have any more tasks for me?", TAKE);
  paid.push([1.15, ...await deliver(f, director, "Do you have any more tasks for me?", TAKE)]);
  paid.push([1.15, ...await deliver(f, director, "I'd like to officially join your company.")]);
  for (const [over, id, amount, coins] of paid) assert.equal(coins, Math.floor(VALUE[id] * amount * over + 1e-9), `${amount} of ${id}`);
  assert.equal(attr(f, "joined"), true, "a hundred points: 4 x 20 and 2 x 12");
  assert.ok(!h.MultiChatboxPrompt.getPending(player).options.includes("I'd like to officially join your company."), "not once joined (t3801)");
  await go(f, "Blasidar the sculptor has sent me.", "I would support you.", "Yes! Long live the Blue Opal!");
  assert.equal(stage(f), 40);

  move(BY.veldaban);
  await talkTo(f, NPC.VELDABAN);
  await go(f, "I'm ready.", "I do NOT want to attend, I don't have time to waste.", "I just have a lot of smithing to do today, I can't attend.");
  h.ticks(f, 8);
  assert.equal(stage(f), 50);
  assert.equal(count(f, ITEM.NOTES), 1);
  assert.equal(held(f), false);
  // The scroll (598f5cc8 t9076).
  const last = (name) => h.callsNamed(f, name).at(-1).args;
  assert.deepEqual(last("sendJingle"), [152, 6325]);
  assert.deepEqual(last("sendInterfacePosition"), [(153 << 16) | 5, 74, 128]);
  const lines = h.callsNamed(f, "sendString").filter(({ args: [, uid] }) => uid >>> 16 === 153 && (uid & 0xffff) >= 9).map(({ args }) => args[0]);
  assert.deepEqual(lines.filter(Boolean), ["2 Quest Points", "2,500 Mining XP", "2,500 Smithing XP", "2,500 Crafting XP", "1,500 Magic XP", "1,500 Thieving XP", "1,500 Firemaking XP"]);

  // A tick can contain several boxes. Match the actual name, animation and text in packet order.
  const speakers = new Set();
  let checked = 0, box;
  for (const { name, args } of f.calls) {
    if (name === "sendChatboxInterface") {
      box = [231, 217].includes(args[0]) ? { group: args[0] } : null;
      continue;
    }
    if (!box) continue;
    const uid = box.group << 16;
    if (name === "sendInterfaceAnimation" && args[0] === (uid | 2)) box.animation = args[1];
    if (name !== "sendString") continue;
    if (args[1] === (uid | 4)) box.speaker = args[0] === player.getDisplayName() ? "player" : args[0];
    if (args[1] !== (uid | 6)) continue;
    assert.ok(box.speaker, "the line has a speaker");
    assert.ok(Number.isInteger(box.animation), "the line has a head animation");
    const said = String(args[0]).replace(/<br>/g, " ").replaceAll(player.getDisplayName(), "[player name]");
    const recorded = HEADS[box.speaker + "|" + said];
    if (recorded !== undefined) {
      // Named lines store the recorded animation and row count. A different name can wrap differently.
      const expected = Array.isArray(recorded)
        ? recorded[0] - recorded[1] + h.core.ChatTextLayout.wrap(String(args[0]).replace(/<br>/g, " ")).length
        : recorded;
      assert.equal(box.animation, expected, box.speaker + " | " + said);
      speakers.add(box.speaker);
      checked++;
    }
    box = null;
  }
  for (const name of ["player", "Blasidar the sculptor", "Vermundi", "Thurgo", "Blue Opal Secretary", "Blue Opal Director"]) {
    assert.ok(speakers.has(name), name);
  }
  assert.ok(checked > 120, `${checked} recorded lines`);
});
