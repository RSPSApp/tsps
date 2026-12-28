// Run after `yarn build`: node --test tests/quest-completion-endings.test.cjs
// Quests that go on once their scroll is up (docs/quest-completion.md): what they do waits for the player to close the
// scroll and its rating box. Each is played to its end; the box's Close is sent as the official client sends it.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCROLL = 153;
const BOX = 983;
const BOTH = [SCROLL, BOX];
const LEVEL_UP = 233;
const HOME = [3222, 3218, 0];
const NEITIZNOT = [2336, 3806, 0];
before(() => h.setup([HOME, NEITIZNOT, [2825, 3489], [3230, 3285], [3316, 9612], [2517, 4633], [2517, 10003]], { definitions: true }));
after(h.teardown);

const button = (group, child) => ({ type: "widget_action", groupId: group, childId: child, widgetId: (group << 16) | child,
  slot: 65535, itemId: -1, buttonNum: 1, opId: 1, childIndex: -1 });
const open = (f) => [f.player.getInterfaceId(), f.player.getPacketSender().getChatboxGroupId()];
const song = (f) => f.player.getSession().getCurrentMusicTrack();

function actor(t, key, options) {
  h.key = key;
  return h.actor(t, { done: [], ...options });
}
/** IF_CLOSE, then the button (rsprox.com ec0ac4a8dcc448f7881f9295ec3c5f49 tick 5024). */
async function closeBox(f) {
  await f.connection.dispatch([{ type: "interface_close" }, button(BOX, 14)]);
  h.tick(f);
}
async function walk(f) {
  const at = f.player.getLocation();
  await f.connection.dispatch([{ type: "move", worldX: at.getX() + 1, worldY: at.getY(), modifierFlags: 0 }]);
  h.ticks(f, 3);
}
/** Closes the level-up box the reward's experience brings once the scroll has gone. */
async function closeLevelUp(f) {
  assert.deepEqual(open(f), [-1, LEVEL_UP]);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 2);
}
async function playTo(f, done, limit = 80) {
  for (let i = 0; i < limit && !done(); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(done());
}

for (const off of [false, true]) {
  test(`Fishing Contest: Vestri goes on as the scroll closes, rating prompts ${off ? "off" : "on"}`, async (t) => {
    const f = actor(t, "fishing_contest", { stage: 4, items: [h.core.ItemIdentifiers.FISHING_TROPHY], at: [2825, 3488, 0] });
    if (off) h.PM.emitCustomEvent("settings:set", { player: f.player, settingId: 505, value: 1 });
    let opened = 0;
    const sender = f.player.getPacketSender();
    const { sendChatboxInterface } = sender;
    sender.sendChatboxInterface = function (id, ...rest) { if (id === BOX) opened++; return sendChatboxInterface.call(this, id, ...rest); };
    await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.VESTRI, [2825, 3489, 0]));
    await playTo(f, () => f.player.getInterfaceId() === SCROLL);
    assert.equal(opened, off ? 0 : 1);
    assert.deepEqual(open(f), off ? [SCROLL, -1] : BOTH);
    if (off) await f.connection.dispatch([button(SCROLL, 16)]).then(() => h.tick(f));
    else await closeBox(f);
    assert.match(h.shown(f)?.text ?? "", /^You've done us proud/);
  });
}

function killMother(t) {
  const f = actor(t, "horror_from_the_deep", { stage: 5, at: [2517, 4633, 0] });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: h.core.NpcIdentifiers.JOSSIK_2, stepId: "yh8sGI" });
  h.tick(f); // she rises a tick after the camera has moved
  const { World } = h.core;
  const mother = [...World.getNpcs(), ...World.getAddNPCQueue()].find((npc) => npc?.getOwner?.() === f.player);
  h.ticks(f, 12);
  h.PM.emitNpcDeath({ npc: mother, npcId: mother.getId(), killer: f.player, player: f.player });
  assert.equal(h.quest().isComplete(f.player), true);
  return f;
}

test("Horror from the Deep: the talk outside the wall waits for the scroll, and so does the music", async (t) => {
  const f = killMother(t);
  h.ticks(f, 10);
  assert.deepEqual([...open(f), song(f)], [...BOTH, -1]);
  await closeBox(f);
  assert.equal(h.shown(f)?.text, "Okay, it's dead! Let's get out of here!");
  assert.equal(song(f), -1, "a talk holds it too");
  await playTo(f, () => !h.shown(f));
  h.tick(f);
  assert.ok(song(f) > 0);
});

test("Horror from the Deep: a player who walks off has no talk", async (t) => {
  const f = killMother(t);
  h.ticks(f, 2);
  await walk(f);
  await closeLevelUp(f);
  assert.deepEqual(open(f), [-1, -1]);
  assert.ok(song(f) > 0);
});

const COMBAT_XP_LEFT = "quest.the_fremennik_isles.combat-xp-left";
test("The Fremennik Isles: the combat skills are asked as the scroll closes, by Mawnis if the player walks off", async (t) => {
  const f = actor(t, "the_fremennik_isles", { at: NEITIZNOT });
  h.quest().complete(f.player);
  h.ticks(f, 5);
  assert.deepEqual(open(f), BOTH);
  await closeBox(f);
  assert.equal(h.shown(f)?.title, "Choose a combat skill (1 of 2)");
  await h.choose(f, "Attack");
  await h.choose(f, "Attack");
  assert.equal(f.player.getAttribute(COMBAT_XP_LEFT), 0);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.ATTACK), 20_000);

  const g = actor(t, "the_fremennik_isles", { at: NEITIZNOT });
  h.quest().complete(g.player);
  h.ticks(g, 2);
  await walk(g);
  await closeLevelUp(g);
  assert.deepEqual([...open(g), g.player.getAttribute(COMBAT_XP_LEFT)], [-1, -1, 2]);
  await h.talk(g, h.spawn(g, h.core.NpcIdentifiers.MAWNIS_BUROWGAR, [2338, 3806, 0]));
  assert.equal(h.shown(g)?.title, "Choose a combat skill (1 of 2)");
});

for (const first of ["the button", "IF_CLOSE"]) {
  test(`The Fremennik Isles: the menu stays when a tick ends between the scroll's two closes, ${first} first`, async (t) => {
    const f = actor(t, "the_fremennik_isles", { at: NEITIZNOT });
    h.quest().complete(f.player);
    h.ticks(f, 5);
    const closes = [button(SCROLL, 16), { type: "interface_close" }];
    if (first === "IF_CLOSE") closes.reverse();
    for (const close of closes) {
      await f.connection.dispatch([close]);
      h.tick(f);
    }
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.title, "Choose a combat skill (1 of 2)");
    await h.choose(f, "Attack");
    assert.equal(f.player.getAttribute(COMBAT_XP_LEFT), 1);
  });
}

test("Death to the Dorgeshuun: scroll and box stay up as the scene ends, and the cave's music comes as they close", async (t) => {
  const f = actor(t, "death_to_the_dorgeshuun", { stage: 13, at: [3230, 3285, 0], items: [h.core.ItemIdentifiers.LIT_TORCH] });
  const use = (id) => {
    const object = new h.core.GameObject(id, f.player.getLocation().clone(), 10, 0, null);
    const at = f.player.getLocation();
    const event = { player: f.player, object, objectId: id, definition: h.core.ObjectDefinition.forId(id),
      location: { x: at.getX(), y: at.getY(), z: at.getZ() }, clickType: 1, handled: false };
    h.PM.emitObjectInteraction(event);
    assert.equal(event.handled, true);
  };
  use(h.core.ObjectIdentifiers.TRAPDOOR_64);
  h.ticks(f, 5);
  await playTo(f, () => !h.shown(f));
  use(h.core.ObjectIdentifiers.TUNNEL_19);
  await playTo(f, () => h.quest().isComplete(f.player));
  h.ticks(f, 10);
  const { x, y } = { x: f.player.getLocation().getX(), y: f.player.getLocation().getY() };
  assert.deepEqual([x, y, ...open(f), song(f)], [3316, 9612, ...BOTH, -1]);
  await closeBox(f);
  h.tick(f);
  await closeLevelUp(f);
  assert.deepEqual([...open(f), song(f)], [-1, -1, 407]);
});
