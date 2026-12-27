// Run after `yarn build`: node --test tests/blood-moon-books.test.cjs
//
// The Blood Moon Rises: what the player reads and the two warnings, as rsprox 4288 (rev 239) and Blood_moon_rises_p1
// (rev 241) record them. Real quest plugin, player, cache, map and packets; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const BOOK = 392, BOOK_NEXT = (392 << 16) | 77;
const WARNING = 959, ACKNOWLEDGE = (959 << 16) | 1, USE_SUGGESTED = (959 << 16) | 2;
const SARIUS = 15839, SARIUS_TILE = [3697, 3184, 0];
const PORTAL = { id: 61216, x: 3161, y: 7710 }, LOBBY = [3161, 7712, 0];

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3697, 3184], [3440, 9897], [3410, 3488], [3161, 7710], [2846, 7391]], { definitions: true });
});
after(() => h.teardown());

const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).at(-1)?.args[1];
const config = (f, id) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === id).at(-1)?.args[1];
const text = (f, child) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === ((BOOK << 16) | child)).at(-1)?.args[0];
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const slot = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const read = (f, id) => {
  h.PM.emitItemAction({ player: f.player, item: f.player.getInventory().getItems()[slot(f, id)], itemId: id, slot: slot(f, id),
    interfaceId: h.core.CacheDefinitions.getComponentId("inventory:items"), option: "Read", clickType: 1, handled: false });
  h.tick(f);
};
const press = async (f, widgetId) => {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: -1 }]);
  h.tick(f);
};
const continueUntil = async (f, done) => {
  for (let i = 0; i < 60 && !done(); i++) {
    if (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
};
/** The strings the last warning_interface_setup (9637) was run with. */
const spyWarnings = (f) => {
  const sender = f.player.getPacketSender(), original = sender.sendInterfaceScript.bind(sender), seen = [];
  sender.sendInterfaceScript = (id, args, ...rest) => { if (id === 9637) seen.push(args); return original(id, args, ...rest); };
  return () => seen.at(-1);
};

test("the squire's journal opens as live's book, turns its page, and reading it moves myq6 28 -> 30", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [3440, 9897, 0], stage: 30, items: [I.SQUIRES_JOURNAL],
    attributes: { [`${Q}slepe-story`]: { manorComplete: true, journalGiven: true } } });
  read(f, I.SQUIRES_JOURNAL);
  assert.equal(f.player.getInterfaceId(), BOOK);
  assert.equal(text(f, 6), "Squire's Journal");
  assert.equal(text(f, 44), "<col=600000>*This journal appears to have"); // tick 1828
  assert.equal(text(f, 60), "Ivandis has gone. His last");
  assert.equal(varbit(f, 15464), 30);
  assert.equal(f.player.getAttribute(`${Q}slepe-story`).journalRead, true);
  await press(f, BOOK_NEXT);
  assert.equal(config(f, 334), 2, "pagepos");
  assert.equal(text(f, 44), "me a book. Inside he'd"); // tick 1830
  assert.equal(text(f, 66), "swore.");
});

test("Ivandis' writings: six spreads, and the first read moves myq6 42 -> 44", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [3416, 3487, 1], stage: 30, items: [I.IVANDIS_WRITINGS],
    attributes: { [`${Q}slepe-story`]: { manorComplete: true, journalGiven: true, journalRead: true, monksRequested: true,
      monksCleared: true, upstairsTalked: true, booksPlaced: true, writingsGiven: true } } });
  read(f, I.IVANDIS_WRITINGS);
  assert.equal(text(f, 6), "Ivandis' Writings");
  assert.equal(text(f, 44), "It is often said that to take"); // tick 2470
  assert.equal(varbit(f, 15464), 44);
  for (let page = 0; page < 5; page++) await press(f, BOOK_NEXT);
  assert.equal(config(f, 334), 10);
  assert.equal(text(f, 9), "11");
  assert.equal(text(f, 44), "Salve is secure, and our"); // tick 2476
});

test("the Paterdomus books: Essiandar's notes as recorded, Sarl's journal is a box", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [3410, 3488, 1], stage: 30, items: [I.ESSIANDARS_NOTES, I.SARLS_JOURNAL] });
  read(f, I.ESSIANDARS_NOTES);
  assert.equal(text(f, 6), "Essiandar's notes");
  assert.equal(text(f, 60), "We've made it through"); // p1 tick 1829
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  read(f, I.SARLS_JOURNAL);
  assert.match(h.shown(f)?.text ?? "", /dropped face down in a puddle\. They're totally illegible\./);
});

// The Wiki transcripts end on these lines (Transcript:<item>); each is the last line of spread 2.
for (const [name, item, child, last] of [
  ["Scruffy notebook", "SCRUFFY_NOTEBOOK", 44 + 10, "must come next."],
  ["Pious Proceedings", "PIOUS_PROCEEDINGS", 60 + 7, "addition to this operation."],
  ["The Life of Friar", "THE_LIFE_OF_FRIAR", 44 + 9, "next mission, I suppose."],
  ["From Misthalin to Morytania", "FROM_MISTHALIN_TO_MORYTANIA", 44 + 14, "words."],
]) {
  test(`${name} reads to the Wiki transcript's last paragraph`, async (t) => {
    const id = h.core.ItemIdentifiers[item];
    const f = h.actor(t, { at: [3410, 3488, 1], stage: 30, items: [id] });
    read(f, id);
    assert.equal(text(f, 6), name);
    await press(f, BOOK_NEXT);
    assert.equal(config(f, 334), 2, "pagepos");
    assert.equal(text(f, child), last);
    // Nothing follows it on the spread: the rest of its page and the right page after it are blank.
    for (let line = child + 1; line <= 74; line++) if (line !== 59) assert.equal(text(f, line), "", `line ${line} after the end`);
  });
}

test("the quest journal at myq6 78 is the recorded one", (t) => {
  const f = h.actor(t, { at: [2846, 7391, 0], stage: 40, attributes: { [`${Q}castle-native-stage`]: 78 } });
  const lines = h.quest().buildJournal(f.player);
  assert.equal(lines.length, 87); // rsprox 4288 line 144955: qj1-qj87
  assert.equal(lines[0], "<str>I encountered Sarius Guile, the former servant of Vanescula");
  assert.equal(lines[78], "<str>eventually found Veliaf again.");
  assert.equal(lines[86], "<col=000080>find and destroy the <col=800000>Blood Stockpile<col=000080>.");
});

function readyForSarius(t) {
  const f = h.actor(t, { at: [3696, 3184, 0], done: ["sins_of_the_father", "a_night_at_the_theatre"] });
  const S = h.core.Skill;
  for (const skill of [S.SLAYER, S.WOODCUTTING, S.SMITHING, S.COOKING, S.FLETCHING, S.MINING, S.HUNTER, S.CRAFTING, S.HERBLORE, S.MAGIC]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  const sarius = h.spawn(f, SARIUS, SARIUS_TILE);
  const talk = async () => {
    h.PM.emitNpcInteraction({ player: f.player, npc: sarius, npcId: sarius.getId(), definition: sarius.getCurrentDefinition(f.player),
      option: "Talk-to", clickType: 1, handled: false });
    h.tick(f);
    await continueUntil(f, () => f.player.getInterfaceId() === WARNING || h.shown(f)?.who === "menu");
  };
  return { f, talk };
}

test("Suggested Settings opens before Sarius's question; closing it starts nothing, using it raises what is low", async (t) => {
  const { f, talk } = readyForSarius(t);
  const warning = spyWarnings(f);
  await talk();
  assert.equal(f.player.getInterfaceId(), WARNING);
  // p1 (rev 241) line 4406, the newest recorded wording.
  const [title, body, keep, use] = warning();
  assert.equal(title, "Suggested Settings");
  assert.equal(body, "Before you begin The Blood Moon Rises, you may wish to use the following recommended settings:<br><br>Master Volume - 100%<br>Music Volume - 20% or greater<br>Sound Effects Volume - 45% or greater<br>Area Sounds Volume - 25% or greater<br>Music Mode - Area<br>View Distance - 50 or greater");
  assert.deepEqual([keep, use], ["Keep Current Settings", "<col=0dc10d>Use Suggested Settings</col>"]);
  f.player.getPacketSender().sendInterfaceRemoval(); // Escape
  h.ticks(f, 2);
  assert.equal(h.stage(f), 0);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getAttribute("the-blood-moon-rises:suggested-settings"), undefined, "not answered");

  f.player.applyAudioSettingFromClient(168, 0);
  f.player.applyAudioSettingFromClient(169, 60);
  await talk();
  assert.equal(f.player.getInterfaceId(), WARNING, "asked again");
  await press(f, USE_SUGGESTED);
  assert.equal(varbit(f, 15484), 1);
  assert.equal(f.player.getAudioSettings()[168], 20, "music raised to 20");
  assert.equal(f.player.getAudioSettings()[169], 60, "sound effects already above 45");
  assert.equal(h.shown(f)?.title, "Start The Blood Moon Rises quest?");
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), 10);
});

test("Vampyrium awaits... opens before the portal's question; closing it leaves the player in the lobby", async (t) => {
  const f = h.actor(t, { at: LOBBY, stage: 30, attributes: { [`${Q}slepe-story`]: { refineryComplete: true } } });
  const enter = async () => {
    // The Enter on the portal as the quest gets it, once the player stands beside it (as blood-moon-lost-items does).
    const portal = h.core.MapObjects.getObjectsAt(new h.core.Location(PORTAL.x, PORTAL.y, 0), null).find((o) => o.getType() === 10);
    h.PM.emitObjectInteraction({ player: f.player, object: portal, objectId: portal.getId(),
      definition: h.core.ObjectDefinition.forPlayer(portal.getId(), f.player), location: { x: PORTAL.x, y: PORTAL.y, z: 0 },
      option: "Enter", clickType: 1, handled: false });
    h.tick(f);
    await continueUntil(f, () => f.player.getInterfaceId() === WARNING || h.shown(f)?.who === "menu");
  };
  const warning = spyWarnings(f);
  await enter();
  assert.equal(f.player.getInterfaceId(), WARNING);
  // p1 (rev 241) line 53735, the newest recorded wording.
  const [title, body, acknowledge, second] = warning();
  assert.equal(title, "Vampyrium awaits...");
  assert.equal(body, "The land of Vampyrium awaits, but before you depart, you should be aware of the following:<br><br>If you die in Vampyrium, you will respawn there with all of your items. However, these deaths are not considered safe. As such, Hardcore status will be lost.<br><br>Bank depositing is available in Vampyrium, but withdrawing is not. Because of this, you should make sure you're well equipped before your journey begins. That said, grit and perseverance will matter far more than your weapons and armour.<br><br>All the key items you need to be successful in your journey can be found while in Vampyrium. Consumable supplies such as food and potions will also be available.<br><br>If you do have to leave, you can do so by teleporting. Your Home Teleport spell will always be available.<br><br>If you do leave, the story will act as if you never did. It will instead treat your journey as having been completed without interruptions.");
  assert.deepEqual([acknowledge, second], ["Acknowledge", ""]);
  const before = at(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual(at(f), before);
  assert.equal(h.shown(f), null);

  await enter();
  assert.equal(f.player.getInterfaceId(), WARNING, "shown until acknowledged");
  await press(f, ACKNOWLEDGE);
  assert.equal(varbit(f, 15483), 1);
  assert.equal(h.shown(f)?.title, "Use the portal?");
});
