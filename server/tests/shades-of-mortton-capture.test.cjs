// Run after `yarn build`: node --test tests/shades-of-mortton-capture.test.cjs
// Shades of Mort'ton's talks, cures, Diary, journal and ending against local recording 1003264 (rev 243), and where that
// has no such moment 1002826, 1002237 and rsprox 227/01846, 227/1000572 and 231/03088. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [3489, 3296, 0], BESIDE = [3490, 3296, 0];
const RAZMIRE_CURED = 1 << 3, RAZMIRE_EVER = 1 << 2, ULSQUIRE_CURED = 1 << 1, ULSQUIRE_EVER = 1;
const BABBLE = "~ This person doesn't make any sense at all. ~";
let core, I, N;

before(async () => {
  h.key = "shades_of_mortton";
  await h.setup([[3489, 3296]], { definitions: true });
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  core = h.core;
  core.ShopManager.initialize();
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const multi = (f) => f.player.getPacketSender().getVarp(340) >>> 0;
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const xp = (f, skill) => f.player.getSkillManager().getExperience(skill);
const form = (npc) => npc.getNpcTransformationId();
const attribute = (name) => `shades-of-mortton:${name}`;

function actor(t, stage, items = [], attributes = {}) {
  const f = h.actor(t, { stage, items, at: AT, attributes, done: ["priest_in_peril"] });
  for (const skill of [core.Skill.CRAFTING, core.Skill.HERBLORE, core.Skill.FIREMAKING]) {
    f.player.getSkillManager().setMaxLevels(skill, 50);
    f.player.getSkillManager().setCurrentLevel(skill, 50, false);
  }
  return f;
}
async function use(f, npc, itemId) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const slot = slotOf(f, itemId);
  assert.ok(slot >= 0, `carries ${itemId}`);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 }]);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
}
const razmire = (f) => h.spawn(f, N.AFFLICTED_RAZMIRE_, BESIDE);
const ulsquire = (f) => h.spawn(f, N.AFFLICTED_ULSQUIRE_, BESIDE);
const curedForGood = { [attribute("perm-razmire")]: true, [attribute("perm-ulsquire")]: true };
const close = (f) => {
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
};
/** `said` from a conversation, without the menus. */
const lines = (said) => said.filter((line) => !line.startsWith("MENU"));
const read = (f) => h.dispatch(f, { type: "inventory_action", itemId: I.DIARY_2, slot: slotOf(f, I.DIARY_2), widgetId: 149 << 16, option: "Read" });

test("serum 207: the dose goes, both bits are sent in order, the talk opens at once and the cure ends after 201 ticks", async (t) => {
  const f = actor(t, 10, [I.SERUM_207_3_, I.SERUM_207_1_]);
  const npc = razmire(f);
  const from = f.calls.length;
  await use(f, npc, I.SERUM_207_3_);
  assert.equal(amount(f, I.SERUM_207_2_), 1);
  assert.equal(form(npc), N.RAZMIRE_KEELGAN);
  const sent = f.calls.slice(from).filter(({ name, args }) => name === "sendConfig" && args[0] === 340).map(({ args }) => args[1] & 15);
  assert.deepEqual(sent, [RAZMIRE_CURED, RAZMIRE_CURED | RAZMIRE_EVER]);
  assert.match(h.shown(f).text, /^Ah, excellent, you've made your own serum/);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Who are you\?\|What is this place\?/);
  // The menu holds the end back.
  h.ticks(f, 230);
  assert.equal(multi(f) & RAZMIRE_CURED, RAZMIRE_CURED);
  close(f);
  h.ticks(f, 3);
  assert.equal(multi(f) & 15, RAZMIRE_EVER);

  await use(f, npc, I.SERUM_207_1_);
  const cured = f.tick;
  assert.equal(amount(f, I.VIAL), 1, "the last dose leaves its vial");
  assert.equal(h.shown(f).text, "Ah, it's you, how's it going?", "only the first cure is thanked for");
  close(f);
  while (multi(f) & RAZMIRE_CURED && f.tick < cured + 250) h.tick(f);
  assert.ok(Math.abs(f.tick - cured - 201) <= 1, `ended after ${f.tick - cured}`);
});

test("an afflicted Razmire babbles to who hasn't cured him, for Talk-to and both Trade options, and is cured again for who has", async (t) => {
  const f = actor(t, 50, [], {});
  const npc = razmire(f);
  npc.setNpcTransformationId(N.RAZMIRE_KEELGAN); // as another player's serum left him
  for (const option of [1, 3, 4]) {
    npc.setNpcTransformationId(N.RAZMIRE_KEELGAN);
    const said = await h.converse(f, () => h.talk(f, npc, option));
    assert.equal(said.length, 2, `option ${option}: ${said}`);
    assert.match(said[0], /^Afflicted\(Razmire\): [a-z']+( [a-z']+){0,5}$/);
    assert.ok(said[1].includes(BABBLE));
    assert.notEqual(form(npc), N.RAZMIRE_KEELGAN);
  }
  f.player.setAttribute(attribute("perm-razmire"), true);
  await h.talk(f, npc);
  assert.equal(form(npc), N.RAZMIRE_KEELGAN);
  assert.equal(h.shown(f).text, "Ah, it's you, how's it going?");
});

test("serum before the player has made their own isn't fresh, and wears off as he says so", async (t) => {
  const f = actor(t, 5, [I.SERUM_207_2_]);
  const said = await h.converse(f, () => use(f, ulsquire(f), I.SERUM_207_2_));
  assert.match(said[0], /not too fresh, make some yourself/);
  assert.ok(said.at(-1).includes(BABBLE));
  assert.equal(multi(f) & 15, 0);
  assert.equal(amount(f, I.SERUM_207_1_), 1);
});

test("serum 208: thanks first, then the dose, the bit and the coins; each of the two pays once", async (t) => {
  const f = actor(t, 85, [I.SERUM_208_4_]);
  for (const [spawn, bit, box] of [
    [razmire, 1 << 6, /^ItemStatementDialogue: Razmire gives you (\d+) gold coins$/],
    [ulsquire, 1 << 5, /^ItemStatementDialogue: Ulsquire gives you (\d+) gold coins\.$/],
  ]) {
    const npc = spawn(f), serum = f.player.getInventory().getItems().find((item) => /^Serum 208/.test(item.getDefinition().getName())).getId();
    const coins = amount(f, I.COINS);
    await use(f, npc, serum);
    assert.match(h.shown(f).text, /^Well done - I feel this serum is really working on me/);
    assert.equal(amount(f, serum), 1, "nothing is taken before his thanks are continued");
    assert.equal(multi(f) & bit, 0);
    await h.continueLine(f);
    const shown = h.shown(f), paid = Number(box.exec(`${shown.who}: ${shown.text}`)?.[1]);
    assert.ok(paid >= 180 && paid <= 220, shown.text);
    assert.equal(amount(f, I.COINS) - coins, paid);
    assert.equal(multi(f) & bit, bit);
    await h.converse(f, () => h.continueLine(f));
    close(f);
    const again = f.player.getInventory().getItems().find((item) => /^Serum 208/.test(item.getDefinition().getName())).getId();
    const said = await h.converse(f, () => use(f, npc, again));
    assert.match(said.at(-1), /You've already used the permanent serum on me/);
    assert.equal(amount(f, again), 1);
    core.World.getNpcs().remove(npc);
  }
  assert.equal(amount(f, I.SERUM_208_2_), 1);
});

test("Razmire asks for five shades: a refusal, his stores being shut, and stage 15 as he answers Yes", async (t) => {
  const f = actor(t, 10, [], curedForGood);
  const npc = razmire(f);
  let said = await h.converse(f, () => h.talk(f, npc), ["What are all these shadowy creatures?", "Sorry, not right now, I need to do something else first."]);
  assert.ok(said.some((line) => line.startsWith("MENU[Kill five Shades?]")));
  assert.equal(said.at(-1), "Razmire Keelgan: Ok, fair enough...");
  assert.equal(h.stage(f), 10);
  said = await h.converse(f, () => h.talk(f, npc), ["Who are you?", "Can I see your general store please", "I have another question.", "What is this place?"]);
  assert.ok(said.some((line) => /all of my stock is packed away/.test(line)));
  assert.match(said.at(-1), /^MENU.*Who are you\?/, "each answer comes back to the questions");
  close(f);

  await h.talk(f, npc, 3); // Trade-General-Store
  assert.match(h.shown(f).text, /stock is packed away/);
  await h.continueLine(f);
  await h.continueLine(f);
  await h.choose(f, "Yes, I'll dispatch those dark and evil creatures.");
  assert.equal(h.stage(f), 10, "not while the player speaks");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Great, that's what I wanted to hear/);
  assert.equal(h.stage(f), 15);

  await h.converse(f, () => h.continueLine(f));
  assert.deepEqual(lines(await h.converse(f, () => h.talk(f, npc))).slice(1), [
    "Razmire Keelgan: Hey, have you killed the five shades yet?", "PLAYER: No not yet!",
    "Razmire Keelgan: Come back then when you have. And remember to bring me the remains, Ulsquire seems to think we might be able to send these poor souls to a better place.",
  ]);
  assert.deepEqual(await h.converse(f, () => h.talk(f, npc, 4)), [
    "Razmire Keelgan: Have you killed those Shades yet?", "PLAYER: No, sorry, not yet.", "Razmire Keelgan: Well, come back when you have.",
  ]);
});

test("the remains: Razmire keeps two and opens his stores, Ulsquire one, then the temple", async (t) => {
  const f = actor(t, 40, [I.LOAR_REMAINS, I.LOAR_REMAINS, I.LOAR_REMAINS, I.LOAR_REMAINS], curedForGood);
  const npc = razmire(f), priest = ulsquire(f);
  assert.match((await h.converse(f, () => h.talk(f, npc))).at(-1), /you don't have the five shade remains/);
  assert.equal(h.stage(f), 40);
  f.player.getInventory().add(new core.Item(I.LOAR_REMAINS, 1), false);
  let said = await h.converse(f, () => h.talk(f, npc));
  assert.ok(said.includes("ItemStatementDialogue: Razmire takes two Shade remains."));
  assert.match(said.at(-1), /^MENU\[Select an option\]: Can I see the general store please\?\|Can I see the building store please\?/);
  assert.equal(h.stage(f), 45);
  assert.equal(amount(f, I.LOAR_REMAINS), 3);

  // What really opened: other plugins may refuse a shop (quest-shops.json), so the shop's own event counts.
  const opened = [], emit = h.PM.emitCustomEvent;
  t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
    if (name === "shop:opened" && event.player === f.player) opened.push(event.shopId);
    return emit.call(this, name, event);
  });
  await h.choose(f, "Can I see the building store please?");
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  for (const option of [3, 4]) {
    await h.talk(f, npc, option);
    h.ticks(f, 3);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
  assert.deepEqual(opened, [1293, 1294, 1293]);

  said = await h.converse(f, () => h.talk(f, priest));
  assert.equal(said.at(-1), "ItemStatementDialogue: You show the shade remains to the priest. He wanders off to study the bones.");
  assert.equal(h.stage(f), 47);
  assert.equal(amount(f, I.LOAR_REMAINS), 2);
  said = await h.converse(f, () => h.talk(f, priest), ["What can you tell me about that temple?", "What did you find out about the remains?", "Ok, thanks"]);
  assert.equal(said.at(-1), "PLAYER: Ok, thanks");
  assert.equal(h.stage(f), 50);
});

test("Ulsquire gives the olive oil once", async (t) => {
  const f = actor(t, 55, [], curedForGood);
  const priest = ulsquire(f);
  await h.converse(f, () => h.talk(f, priest), ["What should I do when the temple is built?", "Ok, thanks."]);
  assert.equal(amount(f, I.OLIVE_OIL_3_), 1);
  const said = await h.converse(f, () => h.talk(f, priest), ["What should I do when the temple is built?", "Ok, thanks."]);
  assert.ok(said.some((line) => /You can buy olive oil from Razmire/.test(line)));
  assert.equal(amount(f, I.OLIVE_OIL_3_), 1);
});

test("every stage has something to say, from both, and every menu option leads on", async (t) => {
  for (const stage of [10, 15, 20, 35, 40, 45, 47, 50, 55, 60, 65, 70, 75, 85]) {
    for (const spawn of [razmire, ulsquire]) {
      const f = actor(t, stage, [], curedForGood);
      const npc = spawn(f);
      const said = await h.converse(f, () => h.talk(f, npc));
      assert.ok(said.length >= 2, `${stage}: ${said}`);
      const menu = h.shown(f);
      core.World.getNpcs().remove(npc);
      if (menu?.who !== "menu") continue;
      for (const pick of menu.text.split("|")) {
        const g = actor(t, stage, [], curedForGood);
        const other = spawn(g);
        const branch = await h.converse(g, () => h.talk(g, other), [pick]);
        const opensStore = /store please\?$/.test(pick);
        assert.ok(opensStore || !branch.at(-1).startsWith("MENU") || branch.length > said.length, `${stage} ${pick}: ${branch}`);
        assert.ok(!g.messages.some(({ text }) => /isn't available/.test(text)));
        core.World.getNpcs().remove(other);
      }
    }
  }
});

test("the ending: the Shade is reported to Ulsquire, the scroll lists only the points and the two skills, Razmire tells of the lair once", async (t) => {
  const f = actor(t, 80, [], curedForGood);
  const priest = ulsquire(f);
  const before = [xp(f, core.Skill.CRAFTING), xp(f, core.Skill.HERBLORE)];
  await h.talk(f, priest);
  await h.continueLine(f);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Great! Well done my friend!");
  assert.equal(h.stage(f), 80, "not before the line is continued");
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 85);
  assert.deepEqual([xp(f, core.Skill.CRAFTING) - before[0], xp(f, core.Skill.HERBLORE) - before[1]], [2000, 2000]);
  const scroll = f.calls.filter(({ name }) => name === "sendString").map(({ args }) => String(args[0]));
  assert.ok(scroll.some((text) => /2,000 Crafting XP/.test(text)), JSON.stringify(scroll.slice(-15)));
  assert.ok(!scroll.some((text) => /Access to/.test(text)));
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.match((await h.converse(f, () => h.talk(f, priest))).at(-1), /Many thanks for helping us to solve the riddle/);
  assert.equal(xp(f, core.Skill.CRAFTING) - before[0], 2000, "paid once");

  const npc = razmire(f);
  assert.ok((await h.converse(f, () => h.talk(f, npc), ["Ok, thanks."])).some((line) => /The entrance to the Shade Lair is due North/.test(line)));
  assert.equal(multi(f) & (1 << 29), 1 << 29);
  assert.ok(!(await h.converse(f, () => h.talk(f, npc), ["Ok, thanks."])).some((line) => /Shade Lair/.test(line)));
});

// rsprox.com ea2716803db74e4eaff10031ee015b01 t407 and 9e40ac5d69c94d94b0438fc9987bea4f t149 (revision 243): midi_jingle 154,
// if_setobject 153:5 3469 zoom 400 and if_setposition 153:5 78,128.
test("the completion as the client is sent it: jingle 154, the purple silver key at zoom 400 and 78,128", async (t) => {
  const PLAY_JINGLE = 132, WIDGET_SET_ITEM = 107, WIDGET_SET_POSITION = 118; // ServerPackets.ts, a const enum
  const SCROLL_MODEL = (153 << 16) | 5;
  const f = actor(t, 80, [], curedForGood);
  const sent = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    if (frame[0] === PLAY_JINGLE) sent.push(["jingle", frame.readUInt16BE(1), (frame[3] << 16) | frame.readUInt16LE(4)]);
    if (frame[0] === WIDGET_SET_ITEM && frame.readInt32BE(1) === SCROLL_MODEL) sent.push(["item", frame.readUInt16BE(5), frame.readInt32BE(7)]);
    if (frame[0] === WIDGET_SET_POSITION && frame.readInt32BE(1) === SCROLL_MODEL) sent.push(["place", frame.readInt16BE(5), frame.readInt16BE(7)]);
    return send(frame);
  };
  await h.talk(f, ulsquire(f));
  await h.continueLine(f);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Great! Well done my friend!");
  assert.deepEqual(sent, [], "nothing before the line is continued");
  await h.continueLine(f);
  assert.equal(h.stage(f), 85);
  assert.deepEqual(sent, [["jingle", 154, 5869], ["item", I.SILVER_KEY_PURPLE, 400], ["place", 78, 128]]);
});

test("a villager is cured, thanks the player and pays as that is continued", async (t) => {
  for (const [serum, left, words] of [[I.SERUM_207_1_, I.VIAL, /you used the serum on me/], [I.SERUM_208_2_, I.SERUM_208_1_, /used the permanent serum on me/]]) {
    const f = actor(t, 85, [serum]);
    const npc = h.spawn(f, N.AFFLICTED_3, BESIDE);
    await use(f, npc, serum);
    assert.equal(form(npc), N.MORTTON_LOCAL_3);
    assert.equal(amount(f, left), 1);
    assert.match(h.shown(f).text, words);
    const slots = f.player.getInventory().getFreeSlots();
    await h.continueLine(f);
    assert.match(h.shown(f).text, /^The local gives you /);
    assert.ok(f.player.getInventory().getFreeSlots() < slots || amount(f, left) > 1);
    await h.continueLine(f);
    await h.talk(f, npc);
    assert.equal(h.shown(f).text, "Oh I feel much better for that super serum, I really hate it when I'm afflicted!");
    core.World.getNpcs().remove(npc);
  }
});

test("a villager pays once however his thanks end: a second click, a closed chat or a logout", async (t) => {
  const gained = (f) => f.player.getInventory().getItems().some((item) => item.getId() > 0 && ![I.SERUM_207_3_, I.VIAL].includes(item.getId()));
  const local = (f) => f.messages.filter(({ text }) => /^The local gives you /.test(text)).length;
  for (const end of ["click", "close", "logout"]) {
    const f = actor(t, 85, [I.SERUM_207_4_]);
    const random = t.mock.method(Math, "random", () => 0); // coins
    const npc = h.spawn(f, N.AFFLICTED_3, BESIDE);
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    const packet = { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: I.SERUM_207_4_, slot: slotOf(f, I.SERUM_207_4_), widgetId: 149 << 16 };
    await f.connection.dispatch([packet]);
    if (end === "click") await f.connection.dispatch([packet]);
    if (end === "close") { h.tick(f); assert.ok(!gained(f)); close(f); }
    if (end === "logout") { h.tick(f); h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); }
    if (end !== "logout") h.ticks(f, 4);
    assert.equal(amount(f, I.COINS), 10, end);
    if (end !== "logout") assert.equal(local(f), 1, end);
    h.ticks(f, 4);
    assert.equal(amount(f, I.COINS), 10, `${end}: once`);
    random.mock.restore();
    core.World.getNpcs().remove(npc);
  }
});

test("the Diary and serum 208 are found where the player has moved them while the talk is open", async (t) => {
  const f = actor(t, 85, [I.DIARY_2, I.SERUM_208_2_]);
  const move = (id) => f.connection.dispatch([{ type: "inventory_move", from: slotOf(f, id), to: 20, widgetId: 149 << 16 }]);
  const moved = (id) => {
    const inventory = f.player.getInventory();
    if (slotOf(f, id) !== 20) inventory.swap(slotOf(f, id), 20);
    assert.equal(slotOf(f, id), 20);
  };
  await use(f, h.spawn(f, N.APOTHECARY, BESIDE), I.DIARY_2);
  await h.continueLine(f);
  await h.continueLine(f);
  await move(I.DIARY_2);
  moved(I.DIARY_2);
  await h.converse(f, () => h.choose(f, "Yes, I'll trade it for Herblore training."));
  assert.deepEqual([amount(f, I.DIARY_2), multi(f) >>> 30 & 1], [0, 1]);
  await use(f, razmire(f), I.SERUM_208_2_);
  await move(I.SERUM_208_2_);
  moved(I.SERUM_208_2_);
  await h.continueLine(f);
  assert.deepEqual([amount(f, I.SERUM_208_2_), amount(f, I.SERUM_208_1_), multi(f) >>> 6 & 1], [0, 1, 1]);
  assert.ok(amount(f, I.COINS) >= 180);
});

test("a villager's reward still owed when the server went down comes at the next login, once", (t) => {
  const f = actor(t, 85, [], { [attribute("villager-owes")]: { permanent: false } });
  for (let i = 0; i < 2; i++) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.messages.filter(({ text }) => /^The local gives you /.test(text)).length, 1);
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  f.player.setAttribute(attribute("villager-owes"), { permanent: true });
  assert.match(JSON.stringify(PlayerSave.fromPlayer(f.player)), /villager-owes[^}]*permanent/);
});

test("varp 340: a cure keeps the player's pyre and temple resources, and a login sends the saved resources", async (t) => {
  const units = 3000, PYRE = 21; // 20% of the pool of 15,000
  const f = actor(t, 85, [I.SERUM_207_4_], { "shades-of-mortton:temple-resources": 20 });
  const sender = f.player.getPacketSender();
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(multi(f) >>> 14 & 0x3fff, units);
  sender.sendConfig(340, sender.getVarp(340) | PYRE << 9);
  await use(f, razmire(f), I.SERUM_207_4_);
  assert.deepEqual([multi(f) >>> 9 & 31, multi(f) >>> 14 & 0x3fff, multi(f) & 15], [PYRE, units, RAZMIRE_CURED | RAZMIRE_EVER]);
});

test("the shelf and the smashed table show what they hold in a box, and nothing the second time", async (t) => {
  const { ObjectIdentifiers: O } = core;
  const near = (id) => {
    for (let x = 3470; x < 3520; x++) for (let y = 3268; y < 3310; y++) {
      if (core.MapObjects.get(id, new core.Location(x, y, 0), null)) return [x, y];
    }
    assert.fail(`no ${id} in Mort'ton`);
  };
  const shelf = near(O.SHELF_9), table = near(O.SMASHED_TABLE_2);
  assert.deepEqual(shelf, [3481, 3279]);
  const f = actor(t, 0);
  /** The nearest tile to `tile` that the click can be answered from. */
  const beside = async (id, tile) => {
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [0, 2], [2, 0], [0, -2], [-2, 0]]) {
      const said = f.said.length, messages = f.messages.length;
      close(f);
      f.player.getMovementQueue().reset();
      f.player.setLocation(new core.Location(tile[0] + dx, tile[1] + dy, 0));
      await h.clickObject(f, id, tile);
      if (f.said.length > said || (f.messages.length > messages && !/reach/.test(f.messages.at(-1).text))) return;
    }
  };
  await beside(O.SHELF_9, shelf);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["ItemStatementDialogue", "You find an interesting looking book on the shelf."]);
  assert.equal(amount(f, I.DIARY_2), 1);
  await beside(O.SHELF_9, shelf);
  assert.equal(f.messages.at(-1).text, "You find nothing useful here.");
  assert.equal(amount(f, I.DIARY_2), 1);
  await beside(O.SMASHED_TABLE_2, table);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["DoubleItemStatementDialogue", "You find a selection of herbs."]);
  assert.deepEqual([amount(f, I.GRIMY_TARROMIN), amount(f, I.GRIMY_ROGUES_PURSE)], [2, 1]);
  await beside(O.SMASHED_TABLE_2, table);
  assert.equal(f.messages.at(-1).text, "You search the table but find nothing.");
  assert.equal(amount(f, I.GRIMY_TARROMIN), 2);
});

test("pyre logs name the logs they were made from", async (t) => {
  const f = actor(t, 65, [I.SACRED_OIL_4_, I.MAPLE_LOGS]);
  await h.dispatch(f, { type: "inventory_use_on", slot: slotOf(f, I.SACRED_OIL_4_), itemId: I.SACRED_OIL_4_,
    target: { kind: "inventory", slot: slotOf(f, I.MAPLE_LOGS), itemId: I.MAPLE_LOGS } });
  h.ticks(f, 3);
  assert.deepEqual([amount(f, I.MAPLE_PYRE_LOGS), h.stage(f)], [1, 70]);
  assert.deepEqual(f.messages.filter(({ text }) => /sacred oil/.test(text)).map(({ text, type }) => [text, type]),
    [["You use the sacred oil on the maple logs and get maple pyre logs.", core.ChatType.SPAM]]);
});

test("sacred oil on several logs asks how many, then makes one every 4 ticks from one vial after another (Wiki)", async (t) => {
  const f = actor(t, 85, [I.SACRED_OIL_2_, I.SACRED_OIL_4_, I.SACRED_OIL_4_, ...Array(6).fill(I.LOGS)]);
  const xp = () => f.player.getSkillManager().getExperience(core.Skill.FIREMAKING);
  await h.dispatch(f, { type: "inventory_use_on", slot: 1, itemId: I.SACRED_OIL_4_,
    target: { kind: "inventory", slot: slotOf(f, I.LOGS), itemId: I.LOGS } });
  h.tick(f);
  const menu = f.player.getCreationMenu();
  assert.equal(menu.getOptions().maxAmount, 5, "ten doses, two a log");
  assert.equal(amount(f, I.PYRE_LOGS), 0);
  const before = xp(), made = [];
  menu.execute(I.PYRE_LOGS, 4);
  for (let i = 0; i < 16; i++) { made.push(amount(f, I.PYRE_LOGS)); h.tick(f); }
  assert.deepEqual([0, 3, 4, 8, 12, 15].map((i) => made[i]), [1, 1, 2, 3, 4, 4]);
  assert.equal(xp() - before, 40);
  // The clicked vial first, then the first in the pack.
  assert.deepEqual([0, 1, 2].map((slot) => f.player.getInventory().forSlot(slot).getId()), [I.VIAL, I.VIAL, I.SACRED_OIL_2_]);
  assert.equal(amount(f, I.LOGS), 2);
});

test("using the sacred oil again, or answering its menu again, makes the pyre logs no faster", async (t) => {
  const f = actor(t, 85, [...Array(7).fill(I.SACRED_OIL_4_), ...Array(18).fill(I.LOGS)]);
  // Each use clicks a vial and logs of its own, as the last one's may be used up on the tick of the click.
  const useOil = (i) => f.connection.dispatch([{ type: "inventory_use_on", slot: i, itemId: I.SACRED_OIL_4_,
    target: { kind: "inventory", slot: 7 + i, itemId: I.LOGS } }]);
  const made = [];
  let menus = 0;
  for (let i = 0; i < 16; i++) {
    if (i < 6) await useOil(i);
    h.tick(f);
    const menu = i < 6 && f.player.getCreationMenu();
    if (menu) for (let answer = 0; answer < 2; answer++) menu.execute(I.PYRE_LOGS, 10);
    if (menu) menus++;
    made.push(amount(f, I.PYRE_LOGS));
  }
  assert.deepEqual(made, [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4]);
  assert.equal(menus, 6, "each use opened the menu");
  await useOil(6);
  h.tick(f);
  const left = amount(f, I.PYRE_LOGS);
  h.ticks(f, 10);
  assert.equal(amount(f, I.PYRE_LOGS), left, "the use itself ends the one running");
});

test("a last pyre log waits out the 4 ticks too, of the same wood or another", async (t) => {
  for (const second of [I.LOGS, I.OAK_LOGS]) {
    const f = actor(t, 85, [I.SACRED_OIL_4_, I.SACRED_OIL_4_, I.LOGS, second]);
    const made = [];
    for (let i = 0; i < 6; i++) {
      if (i < 2) await f.connection.dispatch([{ type: "inventory_use_on", slot: i, itemId: I.SACRED_OIL_4_,
        target: { kind: "inventory", slot: 2 + i, itemId: i ? second : I.LOGS } }]);
      h.tick(f);
      if (i === 0) f.player.getCreationMenu()?.execute(I.PYRE_LOGS, 1);
      made.push(amount(f, I.PYRE_LOGS) + amount(f, I.OAK_PYRE_LOGS));
    }
    assert.deepEqual(made, [1, 1, 1, 1, 2, 2], `then ${second}`);
  }
});

test("serum 207 is made one at a time, also when the ashes are used again", async (t) => {
  const f = actor(t, 10, [...Array(12).fill(I.TARROMIN_POTION_UNF_), ...Array(12).fill(I.ASHES)]);
  const made = [];
  for (let i = 0; i < 12; i++) {
    // Each use clicks a vial and ashes of its own, from the back.
    if (i < 5) await f.connection.dispatch([{ type: "inventory_use_on", slot: 23 - i, itemId: I.ASHES,
      target: { kind: "inventory", slot: 11 - i, itemId: I.TARROMIN_POTION_UNF_ } }]);
    h.tick(f);
    made.push(amount(f, I.SERUM_207_3_));
  }
  assert.deepEqual(made, [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
});

test("closing a talk halfway loses nothing, and a relog leaves only the permanent cure", async (t) => {
  const f = actor(t, 40, [I.LOAR_REMAINS, I.LOAR_REMAINS, I.LOAR_REMAINS, I.LOAR_REMAINS, I.LOAR_REMAINS, I.SERUM_207_2_, I.SERUM_208_1_],
    { [attribute("perm-ulsquire")]: true });
  const npc = razmire(f), priest = ulsquire(f);
  await use(f, npc, I.SERUM_207_2_);
  await h.continueLine(f); // his question
  await h.continueLine(f); // "Yes I have actually!"
  close(f);
  assert.deepEqual([h.stage(f), amount(f, I.LOAR_REMAINS)], [40, 5]);
  await h.converse(f, () => h.talk(f, npc));
  assert.deepEqual([h.stage(f), amount(f, I.LOAR_REMAINS)], [45, 3]);
  close(f);
  await h.talk(f, priest);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  close(f);
  await h.converse(f, () => h.talk(f, priest));
  assert.deepEqual([h.stage(f), amount(f, I.LOAR_REMAINS)], [47, 2], "the last remains are taken with the stage");
  close(f);

  await use(f, npc, I.SERUM_208_1_);
  close(f);
  assert.deepEqual([amount(f, I.SERUM_208_1_), amount(f, I.COINS), multi(f) & (1 << 6)], [1, 0, 0]);
  assert.equal(multi(f) & 15, RAZMIRE_CURED | RAZMIRE_EVER);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  assert.equal(multi(f) & 0b1101111, RAZMIRE_EVER | 1 << 5);
});

test("the Diary starts the quest on Yes only, opens at its first spread and holds all thirteen", async (t) => {
  const f = actor(t, 0, [I.DIARY_2]);
  await read(f);
  assert.deepEqual([h.shown(f).title, h.shown(f).text], ["Start the Shades of Mort'ton quest?", "Yes.|No."]);
  await h.choose(f, "No.");
  assert.equal(h.stage(f), 0);
  await read(f);
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), 5);
  assert.ok(f.messages.some(({ text }) => /You've started a new quest/.test(text)));
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), 392, "the book is still open once the conversation has closed");
  const page = (component) => f.calls.filter(({ name, args }) => name === "sendString" && args[1] === ((392 << 16) | component)).at(-1)?.args[0];
  assert.equal(page(6), "Diary of Herbi Flax");
  assert.match(page(44), /Page 11/);
  const { SPREADS } = require("../plugins/quests/shadesofmortton/Diary.ShadesOfMortton");
  assert.equal(SPREADS.length, 13);
  assert.ok(SPREADS.flat().every((side) => side.length <= 15));

  // Wiki: the three skills are not needed to start, Priest in Peril is.
  for (const [done, stage] of [[["priest_in_peril"], 5], [[], 0]]) {
    const low = h.actor(t, { at: AT, items: [I.DIARY_2], done });
    await read(low);
    await h.choose(low, "Yes.");
    assert.equal(h.stage(low), stage);
  }
});

test("the Apothecary trades the Diary for Herblore training, once", async (t) => {
  const f = actor(t, 85, [I.DIARY_2, I.DIARY_2]);
  const npc = h.spawn(f, N.APOTHECARY, BESIDE);
  const before = xp(f, core.Skill.HERBLORE);
  let said = await h.converse(f, () => use(f, npc, I.DIARY_2), ["No thanks, I want to keep hold if it a bit longer."]);
  assert.equal(said.at(-1), "Apothecary: Oh, that's a shame... Come back if you change your mind.");
  assert.equal(amount(f, I.DIARY_2), 2);
  said = await h.converse(f, () => use(f, npc, I.DIARY_2), ["Yes, I'll trade it for Herblore training."]);
  assert.equal(said.at(-1), "Apothecary: Ok, that's all I can teach you. Many thanks for the diary.");
  assert.deepEqual([amount(f, I.DIARY_2), xp(f, core.Skill.HERBLORE) - before, multi(f) >>> 30 & 1], [1, 335, 1]);
  said = await h.converse(f, () => use(f, npc, I.DIARY_2));
  assert.match(said.at(-1), /you've already sold me one/);
  assert.equal(amount(f, I.DIARY_2), 1);
});

test("the journal says what live's does at each recorded stage", (t) => {
  const { journal } = require("../plugins/quests/shadesofmortton/Journal.ShadesOfMortton");
  const last = (stage, state = {}) => journal(stage, { kills: 0, met: true, ...state }).filter((line) => !line.startsWith("<str>"))
    .map((line) => line.replace(/<[^>]+>/g, "")).join(" ");
  assert.equal(last(5), "I made my way down through Mort Myre and I found the town of Mort'ton. I've found a diary which has some interesting notes in it. Perhaps this can help me?");
  assert.equal(last(15), "I talked to Razmire Keelgan and he asked me to kill five shades for him. He seems to hate them! I have to kill five shades.");
  assert.equal(last(25, { kills: 2 }), "I've killed two shades, I need to kill another three.");
  assert.equal(last(45), "I should show the shade remains to Ulsquire.");
  assert.equal(last(50), "Ulsquire seems to know a lot about this area, he's quite interested in 'Flaemtaer temple' and wishes he could rebuild it.");
  assert.equal(last(70), "I have some Shade remains and I have some pyre logs, I can now try to put a shades spirit to rest.");
  assert.equal(last(80), "The shades spirit was released, I should tell Ulsquire.");
  assert.equal(journal(80, { kills: 5, met: true }).filter((line) => line.startsWith("<str>")).length, 28);
  for (const stage of [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 47, 50, 55, 60, 65, 70, 75, 80, 85]) {
    for (const kills of [0, 1, 5]) assert.ok(!journal(stage, { kills, met: false }).some((line) => /undefined|@/.test(line)), `stage ${stage}`);
  }
});
