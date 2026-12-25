// From server/, after `yarn build`: node --test tests/tourist-trap-boxes.test.cjs
// rsprox.com, rev 243, 8292afa5a81342a999bd711229848baf, ticks 5616 and 5687: the bookcase and Captain Siad's ramble are boxes, not chat lines.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BOOKCASE = 2678;
const RAMBLE = "The captain starts rambling on about his days as a salty sea dog. He<br>looks quite distracted...";

let I;
let N;
before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // keeps the shared save file out of it
  h.key = "the_tourist_trap";
  await h.setup([[3285, 3032]]);
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

test("the bookcase opens an item box with the sailing book, the captain's ramble a message box", async (t) => {
  const f = h.actor(t, { done: [], at: [3285, 3032, 1], stage: 11 });
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id: BOOKCASE, x: 3284, y: 3032, clickType: 2 }]);
  h.ticks(f, 10);
  const box = f.player.getDialogueManager().getCurrent();
  assert.ok(box instanceof h.core.ItemStatementDialogue, `an item box: ${box?.constructor?.name}`);
  assert.deepEqual([box.getItemId(), box.getText()], [I.SAILING_BOOK, "You notice several books on the subject of sailing."]);
  await h.continueLine(f);

  const at = f.player.getLocation();
  const captain = h.core.NPC.create(N.CAPTAIN_SIAD, new h.core.Location(at.getX() + 1, at.getY(), 1));
  h.core.World.getNpcs().add(captain);
  t.after(() => h.core.World.getNpcs().remove(captain));
  const boxes = [];
  const show = h.core.StatementDialogue.send;
  t.mock.method(h.core.StatementDialogue, "send", function send(player, text, ...rest) {
    boxes.push(text);
    return show.call(this, player, text, ...rest);
  });
  await h.converse(f, () => h.talk(f, captain), ["I wanted to have a chat?",
    "You seem to have a lot of books!", "So, you're interested in sailing?", "I could tell by the cut of your jib."]);
  assert.ok(boxes.includes(RAMBLE), JSON.stringify([boxes, f.messages.slice(-4)]));
  assert.ok(f.player.getAttribute("the-tourist-trap:distracted-siad"), "the captain is distracted");
});
