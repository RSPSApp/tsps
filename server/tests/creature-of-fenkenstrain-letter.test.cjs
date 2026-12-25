// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-letter.test.cjs
//
// Reading the clock's letter, against rsprox.net 369 tick 3801 (revision 231, a normal world), packet by packet: "You read
// the letter." in the chat, the 101 texts of letterscroll (70), children 2 to 102, then script 2524 and the scroll itself.
const { before, after, test } = require("node:test");
const { encodeWidgetSetText, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");
const { h, assert, STAGE, setup, enter, send, said, itemId } = require("./creature-of-fenkenstrain-harness.cjs");

const LETTER_SCROLL = 70, MAIN_MODAL = (161 << 16) | 16, TITLE = 2, FIRST = 3, LAST = 102;
/** The recording's texts, child 2 first; those after the signature are empty. */
const RECORDED = [
  "Rologarric, ",
  "I am writing to you, my brother, to ask for your aid,",
  "and to forgive me on behalf of all the poor souls that I",
  "have sacrificed to save my own neck. I have no doubt",
  "that my own soul lies forfeit, but I would wish to see",
  "you once again before I am cast into the eternal fire.",
  "You well know the history of our noble ancestors, who",
  "have stood against the wave of darkness covering all of",
  "Morytania, protecting the inhabitants of this castle by",
  "sheer force of personality.  I, however, stand lacking in",
  "their all too dominating shadow.  I have been weak, my",
  "brother, letting Him rule in my stead.",
  "",
  "You know of whom I speak but dare not name - my",
  "'doctor' of many years, the very same creature you",
  "sought to escape ten years ago.  He advised me that",
  "the power in the South was rising, and that soon our",
  "ancestral home would fall to the growing evil. He",
  "advised me to send a gift of tribute to the vampyres, to",
  "satisfy their hunger for at least a while. I regret to say",
  "that I acceded to this request. I ordered a young girl",
  "out into the Forest to pick mushrooms, knowing that I",
  "was sending her to her death, or worse, her undeath.",
  "",
  "Of course, soon after my advisor told me that the",
  "vampyres were again restive, and to send another 'gift'.",
  "And of course, this I did, to ensure the safety of",
  "everyone in the castle.",
  "",
  "But a vampyre's hunger can never be sated.  Every",
  "innocent soul I have sent into the Forest to their doom",
  "both strengthens their power and increases their",
  "hunger.",
  "",
  "He knows this.  I look into his eyes and see",
  "amusement. In his eyes I see the truth - that he must",
  "have struck a deal with them some time ago.  He sold",
  "my people to them, in exchange for ... this castle.",
  "",
  "I have sent them all to their doom, and now I fear my",
  "own.",
  "",
  "Your brother,",
  "",
  "Rologarth,",
  "",
  "15th Lord of the North Coast",
];
const textOf = (child) => RECORDED[child - TITLE] ?? "";

before(setup);
after(h.teardown);

const read = (f) => {
  const slot = f.player.getInventory().getSlotForItemId(itemId("LETTER"));
  return send(f, { type: "inventory_action", slot, itemId: itemId("LETTER"), widgetId: 149 << 16, option: "Read" });
};
const strings = (f) => f.calls.filter(({ name, args }) => name === "sendString" && args[1] >>> 16 === LETTER_SCROLL).map(({ args }) => [args[1] & 0xffff, args[0]]);
const whole = () => Array.from({ length: LAST - TITLE + 1 }, (_, i) => [TITLE + i, textOf(TITLE + i)]);

test("the chat line, then all 101 texts as recorded, then the scroll opens, in live's order", async (t) => {
  const f = enter(t, { stage: STAGE.PARTS, items: ["LETTER"] });
  f.packets.length = 0;
  await read(f);
  assert.equal(said(f).filter((text) => text === "You read the letter.").length, 1);
  assert.equal(f.player.getInterfaceId(), LETTER_SCROLL);
  assert.deepEqual(strings(f), whole());
  const at = (packet) => f.packets.findIndex((entry) => entry.packet.equals(Buffer.from(packet)));
  const texts = whole().map(([child, text]) => at(encodeWidgetSetText((LETTER_SCROLL << 16) | child, text)));
  texts.forEach((index, i) => assert.ok(index >= 0 && index === texts[0] + i, `child ${TITLE + i} reached the client in its turn`));
  const chat = f.packets.findIndex(({ packet }) => packet.includes("You read the letter."));
  const opened = at(encodeWidgetOpenSub(MAIN_MODAL, LETTER_SCROLL, 0));
  assert.ok(chat >= 0 && chat < texts[0], "the chat line first");
  assert.equal(opened, texts.at(-1) + 2, "script 2524 between the last text and the scroll");
});

test("it closes, opens again whole, and gives way to a walk or a teleport", async (t) => {
  const f = enter(t, { stage: STAGE.COMPLETE, items: ["LETTER"] });
  await read(f);
  await send(f, { type: "interface_close" });
  assert.notEqual(f.player.getInterfaceId(), LETTER_SCROLL);
  f.calls.length = 0;
  f.packets.length = 0;
  await read(f);
  assert.equal(f.player.getInterfaceId(), LETTER_SCROLL);
  assert.deepEqual(strings(f), whole());
  assert.ok(f.packets.some(({ packet }) => packet.equals(Buffer.from(encodeWidgetSetText((LETTER_SCROLL << 16) | LAST, "")))), "the same texts are sent again");
  // Read again with it open.
  f.packets.length = 0;
  await read(f);
  for (const [child, text] of whole()) assert.ok(f.packets.some(({ packet }) => packet.equals(Buffer.from(encodeWidgetSetText((LETTER_SCROLL << 16) | child, text)))), `child ${child}`);
  const at = f.player.getLocation();
  await send(f, { type: "move", worldX: at.getX() + 1, worldY: at.getY(), modifierFlags: 0 });
  assert.notEqual(f.player.getInterfaceId(), LETTER_SCROLL);
  await read(f);
  h.core.TeleportHandler.teleport(f.player, new h.core.Location(3488, 3480, 0), h.core.TeleportType.TELE_TAB, false);
  h.ticks(f, 6);
  assert.notEqual(f.player.getInterfaceId(), LETTER_SCROLL);
  assert.equal(f.player.getPacketSender().getVarbit(12393), 0);
});
