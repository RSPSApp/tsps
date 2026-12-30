// Run after `yarn build`: node --test tests/giant-dwarf-exits.test.cjs
// Every talk and hand-over of The Giant Dwarf, left in every way: what the quest keeps for the player does not change, and what
// was opened over it stays. Ours: no public recording leaves one.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, BY, CLOTHES_AGAIN, count, held, actor, go, sender, send, at, kept, LEAVES, OPENS, CLICKS } = require("./giant-dwarf-harness.cjs");

before(h.boot);
after(h.shutdown);

const AXE_TALK = ["Yes, I'm looking for a particular battleaxe.", "Blasidar the sculptor needs it for his statue.", "Perhaps I can repair the axe?"];
const SKIP = ["I'm ready.", "I do NOT want to attend, I don't have time to waste.", "I just have a lot of smithing to do today, I can't attend."];
const HELP = "Is there anything I can help you with?", TASK = "Do you have any more tasks for me?", TAKE = "I'll take it.";
const WORKER = { stage: 30, at: BY.consortium, attributes: { company: 3, points: 104 } };
/** Every talk that changes something: the player, whom they talk to, the picks. Each of its lines and menus is left. */
const TALKS = {
  "Veldaban's request": [{ stage: 5, at: BY.veldaban }, NPC.VELDABAN, ["Yes, I will do this."]],
  "Blasidar's commission": [{ stage: 10, at: BY.blasidar }, NPC.BLASIDAR, ["Yes, I will do this."]],
  "Blasidar refused": [{ stage: 10, at: BY.blasidar }, NPC.BLASIDAR, ["No, I can't be bothered."]],
  "Vermundi asked": [{ at: BY.vermundi }, NPC.VERMUNDI, ["Yes, I'm looking for some special clothes."]],
  "Hugi asked": [{ at: [2859, 10225, 0], attributes: { clothes: 1 } }, NPC.LIBRARIAN, ["Do you know anything about King Alvis' clothes?"]],
  "Hugi on the Imcando": [{ at: [2859, 10225, 0], knightsSword: false, attributes: { "axe-started": true } }, NPC.LIBRARIAN, ["Can you help me find an Imcando dwarf?"]],
  "the book handed over": [{ at: BY.vermundi, items: [ITEM.BOOK], attributes: { clothes: 1, librarian: true } }, NPC.VERMUNDI, [CLOTHES_AGAIN]],
  "the book remembered": [{ at: BY.vermundi, attributes: { clothes: 1, librarian: true, "book-given": true } }, NPC.VERMUNDI, [CLOTHES_AGAIN]],
  "the clothes bought": [{ at: BY.vermundi, items: [[ITEM.COINS, 500]], attributes: { clothes: 2, machine: 2, "book-given": true } }, NPC.VERMUNDI, [CLOTHES_AGAIN, "I'll pay."]],
  "Saro asked": [{ at: [2826, 10199, 0] }, 2358, ["Yes, I'm looking for a pair of special boots."]],
  "Dromund asked": [{ at: [2836, 10221, 0], attributes: { boots: 1 } }, NPC.DROMUND, []],
  "Santiri's axe": [{ at: BY.santiri }, NPC.SANTIRI, AXE_TALK],
  "Santiri's axe again": [{ at: BY.santiri, attributes: { "axe-started": true } }, NPC.SANTIRI, AXE_TALK.slice(0, 1)],
  "Reldo on the Imcando": [{ at: [3210, 3495, 0], knightsSword: false, attributes: { "axe-started": true, "axe-librarian": true } }, 4243, ["What do you know about the Imcando dwarves?"]],
  "Thurgo's pie and repair": [{ at: BY.thurgo, items: [ITEM.AXE, ITEM.PIE, ITEM.IRON_BAR], attributes: { "axe-started": true } }, NPC.THURGO,
    ["Would you like a redberry pie?", "Can you help me with this ancient axe?", "Explore the area before returning."]],
  "Thurgo's axe again": [{ at: BY.thurgo, attributes: { "axe-started": true, "axe-repaired": true, pie: true } }, NPC.THURGO, ["I've lost that axe you repaired for me."]],
  "Riki's three items": [{ at: BY.blasidar, items: [ITEM.BOOTS, ITEM.CLOTHES, ITEM.AXE_RESTORED] }, NPC.RIKI, []],
  "Riki's clothes": [{ at: BY.blasidar, items: [ITEM.CLOTHES] }, NPC.RIKI, []],
  "Blasidar's statue": [{ at: BY.blasidar, attributes: { model: 7 } }, NPC.BLASIDAR, []],
  "a secretary's task": [{ stage: 30, at: BY.consortium }, NPC.SECRETARY, [HELP, TAKE]],
  "a secretary's task refused": [{ stage: 30, at: BY.consortium }, NPC.SECRETARY, [HELP, "No thanks."]],
  "ore handed in": [{ ...WORKER, attributes: { company: 3, points: 20, "task-kind": "ore", "task-item": 440, "task-amount": 3, "task-active": true }, items: [[440, 3]] }, NPC.SECRETARY,
    ["Do you have another task for me?", TAKE]],
  "a director's task": [{ ...WORKER, attributes: { company: 3, points: 80 } }, NPC.DIRECTOR, [TASK, TAKE]],
  "a company joined and supported": [WORKER, NPC.DIRECTOR, ["I'd like to officially join your company.", "Blasidar the sculptor has sent me.", "I would support you.", "Yes! Long live the Blue Opal!"]],
  "the meeting left out": [{ stage: 40, at: BY.veldaban, attributes: { company: 3, joined: true, points: 104 } }, NPC.VELDABAN, SKIP],
};

/** The one NPC in the way of a talk: they are opened hundreds of times, so the last one makes room. */
let person = null;
async function open(f, id) {
  const [x, y, z] = at(f), npcs = h.core.World.getNpcs();
  if (person) npcs.remove(person);
  npcs.releaseHeldSlots();
  person = h.core.NPC.create(id, new h.core.Location(x + 1, y, z));
  npcs.add(person);
  await h.talk(f, person);
}

/** The clicks the player can still make on what they see: Continue, or the option wanted. */
function click(f, wanted) {
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  if (menu) return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: Math.max(0, menu.options.indexOf(wanted)) + 1 };
  const group = sender(f).getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
}

/** Goes on `steps` clicks into the talk; null once it is over before that. */
async function into(t, [setup, id, picks], steps) {
  const f = actor(t, setup), left = [...picks];
  await open(f, id);
  for (let done = 0, idle = 0; done < steps;) {
    if (!h.shown(f)) {
      if (++idle > 20) return null;
      h.tick(f);
      continue;
    }
    idle = 0;
    const menu = h.shown(f).who === "menu";
    if (menu && !left.length) return null;
    await send(f, click(f, menu ? left.shift() : undefined));
    done++;
  }
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  if (!h.shown(f) || (h.shown(f).who === "menu" && !left.length)) return null;
  return { f, wanted: left[0] };
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: left at each line and menu`, async (t) => {
    t.mock.method(Math, "random", () => 0.4); // the same greetings and task every time
    const plain = await into(t, talk, 0);
    assert.ok(plain, "it opens");
    let steps = 0;
    for (; steps < 90; steps++) {
      const here = await into(t, talk, steps);
      if (!here) break;
      // The ways out take turns over the talk's lines, and each is tried at a menu and near the end below.
      const exits = Object.entries(LEAVES);
      for (const [how, [leave, ticks]] of [exits[steps % exits.length]]) {
        const { f, wanted } = here, was = kept(f), what = `${how}, after ${steps} clicks`;
        await leave(f);
        if (!f.player.isTeleportingReturn() && h.shown(f)) await send(f, click(f, wanted));
        h.ticks(f, ticks);
        assert.equal(kept(f), was, what);
      }
      const { f, wanted } = await into(t, talk, steps);
      const [what, [opens, isUp]] = Object.entries(OPENS)[steps % Object.keys(OPENS).length];
      const was = kept(f), stale = click(f, wanted);
      opens(f);
      // A click on a box of the same kind is that box's own by now.
      const itsOwn = stale.widgetId >>> 16 === sender(f).getChatboxGroupId();
      await send(f, stale);
      h.ticks(f, 2);
      assert.equal(kept(f), was, `${what}, after ${steps} clicks`);
      if (!itsOwn) assert.equal(isUp(f), true, `${what}, after ${steps} clicks: stays`);
    }
    assert.ok(steps > 0 && steps < 90);
    // The last thing to click, left in every way there is.
    for (const back of [1, 2]) {
      if (steps - back < 0) continue;
      for (const [how, [leave, ticks]] of Object.entries(LEAVES)) {
        const { f, wanted } = await into(t, talk, steps - back), was = kept(f);
        await leave(f);
        if (h.shown(f)) await send(f, click(f, wanted));
        h.ticks(f, ticks + 8);
        assert.equal(kept(f), was, `${how}, ${back} from the end`);
        if (how !== "a death" && how !== "a logout") assert.equal(held(f), false, `${how}: free`);
      }
      for (const [what, [opens, isUp]] of Object.entries(OPENS)) {
        const { f } = await into(t, talk, steps - back), was = kept(f);
        opens(f);
        h.ticks(f, 8);
        assert.equal(kept(f), was, `${what}, ${back} from the end`);
        assert.equal(isUp(f), true, `${what}: stays`);
      }
      for (const [what, packet] of Object.entries(CLICKS)) {
        const { f } = await into(t, talk, steps - back), was = kept(f);
        await send(f, packet(f));
        h.ticks(f, 8);
        assert.equal(kept(f), was, `${what}, ${back} from the end`);
      }
    }
  });
}

test("two players at the same place: one leaves, the other's talk goes on", async (t) => {
  const [setup, id, picks] = TALKS["the clothes bought"];
  const one = await into(t, [setup, id, picks], 3), two = await into(t, [setup, id, picks], 3);
  one.f.player.moveTo(new h.core.Location(3222, 3218, 0));
  await go(two.f, ...picks.slice(picks.indexOf(two.wanted)));
  h.ticks(two.f, 16); // the machine spins
  await h.finishChat(two.f);
  assert.equal(count(two.f, ITEM.CLOTHES), 1);
  await go(one.f);
  assert.equal(count(one.f, ITEM.CLOTHES), 0);
});

/** What a player may do as on main: the guard stops none of it. */
const load = (x, y) => h.core.RegionManager.loadMapFiles(x, y);
/** A tile `far` tiles in a straight, open line from `tile`. */
function away([x, y, z], far) {
  load(x, y);
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    const to = [x + dx * far, y + dy * far];
    if (h.core.RegionManager.canMove(x, y, ...to, z, 1, 1, null)) return [...to, z];
  }
  return null;
}

test("walk first, then use the item: its box stays while that walk goes on, and a new walk shuts it", async (t) => {
  const f = actor(t, { at: BY.thurgo, items: [ITEM.LEFT_BOOT] });
  const [x, y] = away(BY.thurgo, 6);
  await f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
  h.ticks(f, 1);
  await h.itemOption(f, ITEM.LEFT_BOOT, "Wear");
  assert.equal(h.shown(f)?.text, "What, wear just one boot? Besides, the boot is too precious for that.");
  const opened = at(f);
  h.ticks(f, 8);
  assert.notDeepEqual(at(f), opened, "the walk went on");
  assert.deepEqual(at(f).slice(0, 2), [x, y]);
  assert.ok(h.shown(f), "and the box is still up");
  await send(f, CLICKS["a one-tile walk"](f));
  h.ticks(f, 2);
  assert.equal(h.shown(f), null);
});

test("from two, three and five tiles away: each click walks there first and then does what it says", async (t) => {
  let walked = 0;
  for (const far of [2, 3, 5]) {
    for (const [place, id, line] of [[BY.thurgo, NPC.THURGO, "axe"], [BY.vermundi, NPC.VERMUNDI, "clothes"], [BY.santiri, NPC.SANTIRI, "Quality"], [BY.blasidar, NPC.BLASIDAR, "sculptor"]]) {
      const from = away(place, far);
      if (!from) continue;
      const f = actor(t, { at: from, items: [ITEM.AXE] });
      await h.talk(f, h.spawn(f, id, place));
      assert.ok(h.shown(f), `${line}, ${far} away`);
      walked++;
      assert.ok(Math.abs(at(f)[0] - place[0]) + Math.abs(at(f)[1] - place[1]) <= 1, `${line}, ${far} away: beside them`);
    }
    const [lx, ly] = BY.ladder;
    const book = actor(t, { at: [lx, ly - far + 1, 0], attributes: { librarian: true, clothes: 1 } });
    await h.objectOption(book, 6092, [2859, 10228]);
    for (let i = 0; i < 20 && !count(book, ITEM.BOOK); i++) h.tick(book);
    assert.equal(count(book, ITEM.BOOK), 1, `the bookcase, ${far} away`);
    const stand = far === 2 ? BY.vermundi : away(BY.vermundi, far - 2);
    const fuel = actor(t, { at: stand, items: [ITEM.COAL, ITEM.LOGS], attributes: { clothes: 2 } });
    await h.useOnObject(fuel, ITEM.COAL, 6080, [2885, 10188]);
    h.ticks(fuel, 8);
    assert.equal(count(fuel, ITEM.COAL), 0, `the machine, ${far} away`);
  }
  assert.ok(walked >= 6, `${walked} talks from a distance`);
});

test("Talk-to over another open box, and over the quest's own line, is answered at once", async (t) => {
  for (const [what, opens] of [
    ["another dialogue", OPENS["another dialogue"][0]], ["a lone message box", OPENS["a lone message box"][0]], ["a menu", OPENS["a menu"][0]],
    ["the quest's own line", (f) => h.itemOption(f, ITEM.LEFT_BOOT, "Wear")],
  ]) {
    const f = actor(t, { at: BY.thurgo, items: [ITEM.AXE, ITEM.LEFT_BOOT] }), [x, y, z] = at(f), thurgo = h.spawn(f, NPC.THURGO, [x + 1, y, z]);
    await opens(f);
    const before = h.shown(f)?.text;
    await f.connection.dispatch([{ type: "npc_option", index: thurgo.getIndex(), clickType: 1 }]);
    h.ticks(f, 3);
    assert.ok(h.shown(f), what);
    assert.notEqual(h.shown(f).text, before, what);
    assert.match(h.shown(f).text, /axe|pie/, `${what}: Thurgo's own talk`);
    h.ticks(f, 3);
    assert.ok(h.shown(f), `${what}: and it stays`);
  }
});

test("Reldo's Imcando menu leaves another dialogue and its Continue alone", async (t) => {
  const [setup, id, picks] = TALKS["Reldo on the Imcando"];
  const f = actor(t, setup);
  await open(f, id);
  await h.until(f, picks[0]);
  assert.equal(sender(f).getChatboxGroupId(), 219);
  OPENS["another dialogue"][0](f);
  h.ticks(f, 2);
  assert.equal(sender(f).getChatboxGroupId(), 229);
  assert.equal(h.shown(f).text, "Something else.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.ok(!f.player.getAttribute("quest.giant_dwarf.axe-reldo"));
  await open(f, id);
  await go(f, ...picks);
  assert.equal(f.player.getAttribute("quest.giant_dwarf.axe-reldo"), true);
});

async function purchase(f) {
  const [, id, picks] = TALKS["the clothes bought"];
  await open(f, id);
  for (const pick of picks) {
    await h.until(f, pick);
    await h.choose(f, pick);
  }
  await h.until(f, "There we go!");
}

const buyer = (t) => actor(t, { ...TALKS["the clothes bought"][0], items: [[ITEM.COINS, 200]] });

test("Inventory with coins in slot zero leaves Vermundi's Continue usable", async (t) => {
  const f = buyer(t);
  await purchase(f);
  assert.equal(f.player.getInventory().getSlotForItemId(ITEM.COINS), 0);
  await send(f, { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: 0 });
  assert.match(h.shown(f).text, /^There we go!/);
  await h.continueLine(f);
  assert.deepEqual([count(f, ITEM.COINS), count(f, ITEM.CLOTHES)], [0, 1]);
});

for (const held of [false, true]) for (const amount of [true, false]) {
  test(`${amount ? "Amount" : "Text"} answered ${held ? "after a tick" : "immediately"} retires the purchase`, async (t) => {
    const f = buyer(t), replies = [];
    await purchase(f);
    const stale = click(f), action = { execute: (value) => replies.push(value) };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      sender(f).sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender(f).sendEnterInputPrompt("Who?");
    }
    if (held) h.tick(f);
    await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "test" });
    assert.deepEqual(replies, [amount ? 7 : "test"]);
    await send(f, stale);
    assert.deepEqual([count(f, ITEM.COINS), count(f, ITEM.CLOTHES)], [200, 0]);
    await purchase(f);
    await h.continueLine(f);
    assert.deepEqual([count(f, ITEM.COINS), count(f, ITEM.CLOTHES)], [0, 1]);
  });
}
