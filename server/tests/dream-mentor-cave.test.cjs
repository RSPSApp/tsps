// Run after `yarn build`: node --test tests/dream-mentor-cave.test.cjs
//
// The fallen man who starts Dream Mentor lies in a cave off the Lunar Isle mine; its entrance did nothing.
// rsprox 3027 ticks 1268-1313. Real plugins, map and Player, and the client's own object and continue packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { MultiChatboxPrompt } = h;

const ENTRANCE = 11399;
const LOBSTER = 379, SWORDFISH = 373;
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

before(async () => {
  h.key = "dream_mentor";
  await h.setup([[2335, 10346], [2341, 10356], [2073, 3912], [2069, 3911]], { definitions: true });
});
after(h.teardown);

test("the mine's cave entrance warns, then leads to the fallen man, and back out", async (t) => {
  const f = h.actor(t, { at: [2335, 10345, 2], done: [] });
  await h.clickObject(f, ENTRANCE, [2335, 10346]);
  assert.match(h.shown(f)?.text ?? "", /If you leave any items in the cave/);
  assert.deepEqual(at(f), [2335, 10345, 2], "nothing before it is read");
  await h.continueLine(f);
  assert.equal(f.animations.at(-1)?.id, 6300);
  h.ticks(f, 12);
  assert.deepEqual(at(f), [2341, 10356, 2]);
  const man = h.spawn(f, h.core.NpcIdentifiers.FALLEN_MAN, [2348, 10362, 2]);
  await h.talk(f, man);
  assert.ok(h.shown(f), "the man who starts the quest can be reached on foot");
  while (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
  f.player.getDialogueManager().reset?.();
  f.player.moveTo(new h.core.Location(2341, 10356, 2));
  h.ticks(f, 2);
  await h.clickObject(f, ENTRANCE, [2341, 10355]);
  h.ticks(f, 10);
  assert.deepEqual(at(f), [2335, 10345, 2], "the way out asks nothing");
});

test("his recovery sends the guide's steps: fed awake, talked to, fed to 40 and 70 for his armour, and to 100 once dressed", async (t) => {
  const f = h.actor(t, { at: [2347, 10361, 2], stage: 2, done: [], items: [...Array(10).fill(LOBSTER), ...Array(10).fill(SWORDFISH)] });
  const man = h.spawn(f, h.core.NpcIdentifiers.FALLEN_MAN, [2348, 10362, 2]);
  const guide = () => f.player.getPacketSender().getVarbit(3618);
  const feed = async (meals) => {
    for (let i = 0; i < meals; i++) {
      const itemId = f.player.getAttribute("quest.dream_mentor.last-food") === LOBSTER ? SWORDFISH : LOBSTER;
      const slot = f.player.getInventory().getSlotForItemId(itemId);
      h.PM.emitItemOnNpc({ player: f.player, target: man, definition: man.getCurrentDefinition(f.player), npcId: man.getId(),
        targetIndex: man.getIndex(), interfaceId: 149 << 16, item: f.player.getInventory().forSlot(slot), itemId, slot, handled: false });
      f.player.getDialogueManager().reset();
    }
  };
  const cheer = (spirit) => f.player.setAttribute("quest.dream_mentor.spirit", spirit);
  const talk = async () => { await h.talk(f, man); f.player.getDialogueManager().reset(); };

  await feed(3);
  assert.equal(guide(), 4);
  await feed(1);
  assert.equal(guide(), 6, "awake at 20: talk to him");
  cheer(20);
  await talk();
  assert.equal(guide(), 8, "feed him to 40, then talk");
  await feed(4);
  cheer(40);
  await talk();
  assert.equal(h.stage(f), 6, "he tells his name");
  assert.equal(guide(), 12, "feed him to 70, then talk");
  cheer(72);
  await talk();
  assert.equal(h.stage(f), 6, "not at 40 health");
  await feed(6);
  await talk();
  if (h.stage(f) === 6) await talk(); // "How are you feeling?" comes first at 60 spirit
  assert.equal(h.stage(f), 16, "his armour is asked for at 70 and 72");

  h.quest().setStage(f.player, 18);
  assert.equal(guide(), 16, "dressed, but not yet well");
  await feed(6);
  await talk();
  assert.notEqual(h.stage(f), 20, "nothing is told before he is cheerful too");
  cheer(95);
  await h.talk(f, man);
  await h.choose(f, MultiChatboxPrompt.getPending(f.player).options[0]);
  assert.equal(guide(), 18, "well again: he has something to tell");
  h.quest().setStage(f.player, 22);
  assert.equal(guide(), 24, "the vial is in hand: the potion is next");
});

test("a dreamer who left the dream is told to go back in, not to make another potion", async (t) => {
  // Quest Helper's enterDream: with dream_cutscene_seen (3625) set it is the brazier and Cyrisus again, without it a new potion.
  const f = h.actor(t, { at: [2074, 3912, 0], stage: 24, done: [], items: [h.core.ItemIdentifiers.DREAM_POTION] });
  const seen = () => f.player.getPacketSender().getVarbit(3625);
  const cyrisus = h.spawn(f, h.core.NpcIdentifiers.CYRISUS_7, [2073, 3912, 0]);
  await h.talk(f, cyrisus);
  assert.ok(!seen(), "not before the first dream");
  for (let i = 0; i < 40 && at(f)[0] === 2074; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Yes, let's go!");
    else await h.continueLine(f);
  }
  assert.equal(at(f)[0], 1824, "in the dream");
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DREAM_POTION), 0, "the potion is drunk");
  assert.equal(seen(), 1);
  f.player.getPacketSender().sendVarbit(3625, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(seen(), 1, "and after a relog");
});

test("the world's own Inadequacy does not come beside the dreamer's when somebody nears the arena", () => {
  const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
  new NpcSpawnDefinitionLoader().load();
  NpcSpawnDefinitionLoader.activateNear(new h.core.Location(1824, 5150, 2), 20);
  const worldOwn = [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === h.core.NpcIdentifiers.THE_INADEQUACY && !npc.getOwner?.());
  assert.equal(worldOwn.length, 0);
});

test("Cyrisus offers the dream wherever he has wandered to by the brazier", async (t) => {
  // He walks up to five tiles from his place; past four he sent the player to the Oneiromancer again, who had nothing more to say.
  const f = h.actor(t, { at: [2070, 3912, 0], stage: 24, done: [], items: [h.core.ItemIdentifiers.DREAM_POTION] });
  const cyrisus = h.spawn(f, h.core.NpcIdentifiers.CYRISUS_7, [2069, 3911, 0]);
  await h.talk(f, cyrisus);
  for (let i = 0; i < 40 && at(f)[0] !== 1824; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Yes, let's go!");
    else await h.continueLine(f);
  }
  assert.equal(at(f)[0], 1824, "in the dream");
});
