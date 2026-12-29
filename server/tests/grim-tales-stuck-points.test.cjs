// From server/: node --test tests/grim-tales-stuck-points.test.cjs (after yarn build).
// The places where Grim Tales left a player stuck or misled. Clicks, talks and drinks are the client's own
// messages, played with every plugin on the real map; quest stages are supplied, so this is not a playthrough.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE = { STARTED: 1, PENDANT_ASKED: 4, GROWN: 9, GOBLIN: 10, GOBLIN_GIVEN: 11, COMPLETE: 14 };
const FRONT_DOOR = { id: 2861, x: 2900, y: 3473 };
const BEANSTALK = { id: 24884, x: 2921, y: 3424 };
const BACK_DOOR = { id: 2862, x: 2901, y: 3465 };
const LOCKED = "This door is locked.";
const RUDE = "It would be rude to break into this house.";

before(async () => {
  await h.setup([[2900, 3473], [2921, 3424], [2275, 5530], [2148, 5528], [2862, 3511], [2968, 3464]]);
  h.key = "grim_tales";
});
after(() => h.teardown());

const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const heard = (f) => f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, ""));
const id = (name) => { const value = h.core.ItemIdentifiers[name]; assert.ok(value > 0, name); return value; };
const near = (npcId, [x, y, z]) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === npcId && npc.getLocation().getZ() === z
  && Math.abs(npc.getLocation().getX() - x) < 20 && Math.abs(npc.getLocation().getY() - y) < 20);
const clickObject = async (f, { id: objectId, x, y }, clickType = 1) => {
  await h.dispatch(f, { type: "object_option", id: objectId, x, y, clickType });
  h.ticks(f, 6);
};

function actor(t, stage, at, { items = [], witchsHouse = "done" } = {}) {
  const f = h.actor(t, { at, stage, items: items.map(id), done: witchsHouse === "done" ? ["witchs_house"] : [] });
  if (typeof witchsHouse === "number") h.quest("witchs_house").setStage(f.player, witchsHouse);
  for (const skill of [h.core.Skill.AGILITY, h.core.Skill.HERBLORE]) f.player.getSkillManager().setCurrentLevel(skill, 80, true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  return f;
}

test("the witch's front door opens with the key after Witch's House, and asks for it without", async (t) => {
  const locked = actor(t, STAGE.PENDANT_ASKED, [2900, 3473, 0]);
  await clickObject(locked, FRONT_DOOR);
  assert.deepEqual(where(locked), [2900, 3473, 0]);
  assert.equal(heard(locked).at(-1), LOCKED);

  const holder = actor(t, STAGE.PENDANT_ASKED, [2900, 3473, 0], { items: ["DOOR_KEY"] });
  await clickObject(holder, FRONT_DOOR);
  assert.deepEqual(where(holder), [2901, 3473, 0], heard(holder).join(" / "));
  assert.equal(heard(holder).filter((line) => line === "You hear an unlocking sound to your right as you enter the house.").length, 1);
  await clickObject(holder, FRONT_DOOR);
  assert.deepEqual(where(holder), [2900, 3473, 0], "and lets them out again");
});

test("Witch's House still guards its door", async (t) => {
  const stranger = actor(t, 0, [2900, 3473, 0], { witchsHouse: 0, items: ["DOOR_KEY"] });
  await clickObject(stranger, FRONT_DOOR);
  assert.deepEqual(where(stranger), [2900, 3473, 0]);
  assert.equal(heard(stranger).at(-1), RUDE);

  const keyless = actor(t, 0, [2900, 3473, 0], { witchsHouse: 1 });
  await clickObject(keyless, FRONT_DOOR);
  assert.deepEqual(where(keyless), [2900, 3473, 0]);
  assert.equal(heard(keyless).at(-1), LOCKED);

  const finished = actor(t, 0, [2900, 3473, 0], { items: ["DOOR_KEY"] });
  await clickObject(finished, FRONT_DOOR);
  assert.deepEqual(where(finished), [2900, 3473, 0], "closed after the quest until Grim Tales starts");
  assert.equal(heard(finished).at(-1), RUDE);
});

test("the garden is closed once the ball is returned, and open on the way to it", async (t) => {
  for (const stage of [STAGE.PENDANT_ASKED, STAGE.COMPLETE]) {
    const visitor = actor(t, stage, [2901, 3466, 0]);
    await clickObject(visitor, BACK_DOOR);
    assert.deepEqual(where(visitor), [2901, 3466, 0], `Grim Tales stage ${stage}`);
    assert.equal(heard(visitor).at(-1), "You have already returned the boy's ball.");
  }
  const onTheWay = actor(t, 0, [2901, 3466, 0], { witchsHouse: 3 });
  await clickObject(onTheWay, BACK_DOOR);
  assert.deepEqual(where(onTheWay), [2901, 3465, 0], heard(onTheWay).join(" / "));
});

test("the shrinking potion leaves the player where they can walk to the nails", async (t) => {
  const f = actor(t, STAGE.PENDANT_ASKED, [2903, 3466, 0], { items: ["SHRINK_ME_QUICK"] });
  const itemId = id("SHRINK_ME_QUICK");
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await h.dispatch(f, { type: "inventory_action", slot, itemId, widgetId: 149 << 16, option: "Drink", optionIndex: 1 });
  h.ticks(f, 35); // the scene, which shrink-me-quick.test.cjs plays
  const landed = f.player.getLocation();
  assert.ok(landed.getY() > 5500 && landed.getY() < 5560, `in the mouse hole: ${where(f)}`);
  assert.equal(h.core.RegionManager.blocked(landed, null), false, `standing in the open at ${where(f)}`);

  await h.dispatch(f, { type: "object_option", id: 24795, x: 2282, y: 5543, clickType: 1 });
  h.ticks(f, 40);
  assert.deepEqual(where(f), [2282, 5543, 1], "walked north to the first nails and climbed them");
});

test("a player who logged out inside the mouse hole's wall is out of it at login", async (t) => {
  const f = actor(t, STAGE.PENDANT_ASKED, [2275, 5530, 0]);
  assert.equal(h.core.RegionManager.blocked(new h.core.Location(2275, 5530, 0), null), true, "the old landing tile is solid");
  assert.deepEqual(where(f), [2276, 5528, 0]);
  await h.dispatch(f, { type: "object_option", id: 24795, x: 2282, y: 5543, clickType: 1 });
  h.ticks(f, 40);
  assert.deepEqual(where(f), [2282, 5543, 1], "and can walk to the nails");

  const elsewhere = actor(t, STAGE.PENDANT_ASKED, [2276, 5530, 0]);
  assert.deepEqual(where(elsewhere), [2276, 5530, 0], "nobody else in the hole is moved");
});

const STORY = ["I heard you were a great and mighty Griffin!", "There once was a graveyard filled with undead.",
  "There lived a skeleton named Skullrot.", "Skullrot was insane!", "Skullrot hungrily grabbed the gnome's hair.",
  "Started to strangle the poor gnome.", "He saw a hole he could just fit through."];

test("the right answer to Grimgnash leads into the bedtime story, and the story to a sleeping griffin", async (t) => {
  const f = actor(t, STAGE.STARTED, [2862, 3510, 0]);
  const griffin = near(h.core.NpcIdentifiers.GRIMGNASH, [2862, 3511, 0])[0] ?? h.spawn(f, h.core.NpcIdentifiers.GRIMGNASH, [2862, 3511, 0]);
  const talk = h.core.CacheDefinitions.getNpc(griffin.getId()).actions.indexOf("Talk-To") + 1;
  const health = f.player.getHitpoints();
  const lines = await h.converse(f, () => h.talk(f, griffin, talk), STORY);
  assert.ok(lines.some((line) => line.includes("used to tell bedtime story to Grimgnash")), lines.join("\n"));
  assert.equal([...lines, ...heard(f)].some((line) => /steal feather|lashes out/.test(line)), false, lines.join("\n"));
  assert.equal(lines.at(-1), "Grimgnash: Zzzzzz....zzzz....zzz...");
  assert.ok(heard(f).some((line) => line.includes("Grimgnash is snoring loudly!")), heard(f).join("\n"));
  assert.equal(f.player.getHitpoints(), health);
});

test("the other answers still anger him", async (t) => {
  const f = actor(t, STAGE.STARTED, [2862, 3510, 0]);
  const griffin = near(h.core.NpcIdentifiers.GRIMGNASH, [2862, 3511, 0])[0] ?? h.spawn(f, h.core.NpcIdentifiers.GRIMGNASH, [2862, 3511, 0]);
  const talk = h.core.CacheDefinitions.getNpc(griffin.getId()).actions.indexOf("Talk-To") + 1;
  const lines = await h.converse(f, () => h.talk(f, griffin, talk), ["I have come for your magic feather!"]);
  assert.ok(lines.some((line) => line.includes("Human come to steal feather?")), lines.join("\n"));
  assert.ok(heard(f).some((line) => line.includes("lashes out")), heard(f).join("\n"));
});

/** This player's living Glods (the harness leaves the dead in the world list). */
const glods = (f) => near(h.core.NpcIdentifiers.GLOD, [2148, 5528, 3]).filter((npc) => npc.getOwner() === f.player && npc.getHitpoints() > 0);
/** Every goblin on the floor that belongs to this player. */
const goblins = (f) => h.core.World.getItems()
  .filter((ground) => ground.getItem().getId() === id("GOLDEN_GOBLIN") && ground.getOwner() === f.player.getUsername());

test("Glod drops one golden goblin, and is gone once Sylas has it", async (t) => {
  const f = actor(t, STAGE.GROWN, [2921, 3423, 0]);
  await clickObject(f, BEANSTALK);
  assert.equal(where(f)[2], 3, "up in the clouds");
  const [glod] = glods(f);
  assert.ok(glod, "Glod is there");
  glod.getCombat().addDamage(f.player, glod.getHitpoints());
  glod.setHitpoints(0);
  glod.appendDeath();
  h.ticks(f, 12);
  assert.equal(h.stage(f), STAGE.GOBLIN);
  assert.equal(goblins(f).length, 1);

  h.quest().setStage(f.player, STAGE.GOBLIN_GIVEN);
  f.player.moveTo(new h.core.Location(2921, 3423, 0));
  h.ticks(f, 2);
  await clickObject(f, BEANSTALK);
  assert.ok(heard(f).at(-1).startsWith("You've given the Golden Goblin to Sylas already."), heard(f).join("\n"));
  assert.deepEqual(where(f), [2921, 3423, 0]);
  assert.equal(glods(f).length, 0);
});

test("a goblin lost before the hand-in can still be fetched from another Glod", async (t) => {
  const f = actor(t, STAGE.GOBLIN, [2921, 3423, 0]);
  await clickObject(f, BEANSTALK);
  assert.equal(where(f)[2], 3);
  assert.equal(glods(f).length, 1);
});

test("Sylas thanks the player by name for the golden goblin", async (t) => {
  const f = actor(t, STAGE.GOBLIN, [2891, 3453, 0], { items: ["GOLDEN_GOBLIN"] });
  const sylas = h.spawn(f, h.core.NpcIdentifiers.SYLAS, [2892, 3454, 0]);
  const lines = await h.converse(f, () => h.talk(f, sylas));
  const thanks = lines.find((line) => line.includes("Excellent work,"));
  assert.ok(thanks, lines.join("\n"));
  assert.ok(thanks.toLowerCase().includes(`excellent work, ${f.player.getUsername().toLowerCase()}!`), thanks);
  assert.equal(h.stage(f), STAGE.GOBLIN_GIVEN);
});

// rsprox_transcripts/243/972856.txt: beard 24776 at 2968,3464, window 24774 at 2968,3467,2 (Talk-to, Climb-down), varbit 3710.
test("Rupert's beard is climbed at the tower's foot, he talks at his window, and it leads down again", async (t) => {
  const f = actor(t, 2, [2966, 3464, 0]);
  const beard = () => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === 3710).at(-1)?.args[1];
  assert.equal(beard(), 0);
  f.player.setAttribute("quest.grim_tales.bits", 1 | 2 | 4);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(beard(), 2, "the beard is down");
  await clickObject(f, { id: 24776, x: 2968, y: 3464 });
  assert.deepEqual(where(f), [2969, 3467, 2], heard(f).join(" / "));
  await h.converse(f, () => h.dispatch(f, { type: "object_option", id: 24774, x: 2968, y: 3467, clickType: 1 }));
  assert.equal(h.quest().getStage(f.player), 3, "Rupert's story is told at the window");
  assert.equal(beard(), 3);
  await clickObject(f, { id: 24774, x: 2968, y: 3467 }, 3);
  assert.deepEqual(where(f), [2968, 3464, 0]);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
});

test("the beard takes two ticks to climb, up and down, and Rupert is met with his first line (rsprox 243/972856 ticks 10461-10467, 10581-10583)", async (t) => {
  const f = actor(t, 2, [2967, 3464, 0]);
  f.player.setAttribute("quest.grim_tales.bits", 1 | 2 | 4);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const animate = f.player.performAnimation.bind(f.player), reaches = [];
  f.player.performAnimation = (animation) => { reaches.push([f.tick, animation.getId(), animation.delay]); return animate(animation); };
  const sent = (varbit, from) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === varbit && call.tick >= from).map((call) => [call.tick, call.args[1]]);
  for (const [click, line, end] of [
    [{ id: 24776, x: 2968, y: 3464, clickType: 1 }, "You nimbly scale up the beard to the top of the tower.", [2969, 3467, 2]],
    [{ id: 24774, x: 2968, y: 3467, clickType: 3 }, "You nimbly scale back down the beard to the floor below.", [2968, 3464, 0]],
  ]) {
    reaches.length = 0;
    const from = where(f);
    await h.dispatch(f, { type: "object_option", ...click });
    for (let i = 0; i < 6 && !reaches.length; i++) h.tick(f);
    const [[start, ...reach]] = reaches;
    assert.deepEqual(reach, [828, 25]);
    assert.deepEqual(where(f), from);
    h.tick(f);
    assert.deepEqual([where(f), f.player.getMovementQueue().isMovementBlocked()], [from, true]);
    h.tick(f);
    assert.deepEqual([where(f), heard(f).at(-1), f.player.getMovementQueue().isMovementBlocked()], [end, line, false]);
    assert.deepEqual(sent(12393, start), [[start + 1, 1], [start + 2, 0]], "busy");
    if (end[2] === 0) continue;
    const at = f.tick;
    await h.dispatch(f, { type: "object_option", id: 24774, x: 2968, y: 3467, clickType: 1 });
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
    assert.equal(h.shown(f).text, "Aha! You made it. Well done, old sausage!");
    assert.equal(sent(3710, at).at(-1)?.[1], 3, "met with his first line");
    f.player.getDialogueManager().reset();
    f.player.getPacketSender().sendInterfaceRemoval();
    h.tick(f);
  }
});

test("the drain pipe leads up the beard only while it hangs", async (t) => {
  for (const [stage, end] of [[3, [2969, 3467, 2]], [6, [2966, 3464, 0]], [STAGE.COMPLETE, [2966, 3464, 0]]]) {
    const f = actor(t, stage, [2966, 3464, 0]);
    f.player.setAttribute("quest.grim_tales.bits", 1 | 2 | 4);
    await clickObject(f, { id: 24723, x: 2966, y: 3465 }, 3);
    assert.deepEqual(where(f), end, `stage ${stage}: Rupert's window has no way down once he is free`);
  }
});

test("only the selected Gricoller's can waters the beans", async (t) => {
  const f = actor(t, 8, [2920, 3423, 0], { items: ["GRICOLLERS_CAN", "GRICOLLERS_CAN"] });
  const itemId = id("GRICOLLERS_CAN");
  const slot = 1;
  const other = f.player.getInventory().forSlot(0);
  other.setMetaValue("farming:water", 2);
  const water = async () => {
    await h.converse(f, async () => {
      await h.dispatch(f, { type: "item_on_object", itemId, slot, widgetId: 149 << 16, objectId: BEANSTALK.id, x: BEANSTALK.x, y: BEANSTALK.y });
      h.ticks(f, 6);
    });
  };
  await water();
  assert.equal(h.stage(f), 8, "a dry can waters nothing");
  const can = f.player.getInventory().forSlot(slot);
  can.setMetaValue("farming:water", 5);
  await water();
  assert.equal(h.stage(f), STAGE.GROWN);
  assert.equal(can.getMetaValue("farming:water"), 4, "one dose");
  assert.equal(other.getMetaValue("farming:water"), 2, "the first can stays untouched");
});

// Normal world 512, revision 243, fa746e61c0834004a78ca44d04ed3a17, ticks 11904–11911.
async function plantBeans(t) {
  const f = actor(t, 7, [2920, 3424, 0], { items: ["MAGIC_BEANS", "SEED_DIBBER", "WATERING_CAN_8_"] });
  await h.dispatch(f, { type: "item_on_object", itemId: id("MAGIC_BEANS"), slot: 0, widgetId: 149 << 16,
    objectId: BEANSTALK.id, x: BEANSTALK.x, y: BEANSTALK.y });
  for (let i = 0; i < 5 && h.stage(f) === 7; i++) h.tick(f);
  assert.equal(h.stage(f), 8);
  assert.equal(f.player.getInventory().getAmount(id("MAGIC_BEANS")), 0);
  return f;
}

test("bean planting animates with the mound change and shows the reminder four ticks later", async t => {
  const f = await plantBeans(t);
  assert.deepEqual(f.animations.filter(a => a.id === 6584), [{ tick: f.tick, id: 6584 }]);
  assert.ok(f.calls.some(c => c.tick === f.tick && c.name === "sendVarbit" && c.args[0] === 3714 && c.args[1] === 1));
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  h.tick(f);
  const line = "You plant the beans in the dry ground. Perhaps you should give<br>them some water as well.";
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  assert.equal(f.player.getDialogueManager().getCurrent().getText(), line);
  assert.deepEqual(heard(f).filter(s => s.startsWith("You plant")), [line.replace("<br>", " ")]);
});

test("walking away after planting leaves the mound planted without a late reminder", async t => {
  const f = await plantBeans(t);
  await h.dispatch(f, { type: "move", worldX: 2919, worldY: 3424, modifierFlags: 0, run: false });
  h.ticks(f, 5);
  assert.equal(h.stage(f), 8);
  assert.equal(h.shown(f), null);
  assert.equal(heard(f).some(s => s.startsWith("You plant")), false);
});

test("the bean reminder cannot replace a newer dialogue", async t => {
  const f = await plantBeans(t);
  const other = new h.core.StatementDialogue(0, "Another conversation.");
  f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(other));
  h.ticks(f, 5);
  assert.equal(f.player.getDialogueManager().getCurrent(), other);
  assert.equal(heard(f).some(s => s.startsWith("You plant")), false);
});

// World 512 rev 243 fa746e61c0834004a78ca44d04ed3a17, t12404–12468.
async function finalLine(t) {
  const f = actor(t, 13, [2891, 3453, 0]);
  const sylas = h.spawn(f, h.core.NpcIdentifiers.SYLAS, [2892, 3454, 0]);
  const sender = f.player.getPacketSender();
  f.positions = [];
  const position = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (uid, x, y) => {
    if (uid === ((153 << 16) | 5)) f.positions.push([x, y]);
    return position(uid, x, y);
  };
  f.expressions = [];
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, seq) => {
    if (uid === ((231 << 16) | 2) || uid === ((217 << 16) | 2)) f.expressions.push(seq);
    return animate(uid, seq);
  };
  await h.talk(f, sylas);
  for (let i = 0; i < 13; i++) {
    const line = h.shown(f);
    assert.ok(line, heard(f).join(" / "));
    if (line.text.startsWith("Anyway, I have removed")) return f;
    await h.continueLine(f);
  }
  assert.fail("Sylas did not offer the helmet");
}

test("Sylas awards the wearable helmet on Continue, with Rupert's helmet on the scroll", async t => {
  const f = await finalLine(t);
  const count = () => f.player.getInventory().getAmount(11200);
  assert.equal(h.stage(f), 13);
  assert.equal(count(), 0);
  await h.continueLine(f);
  assert.equal(h.stage(f), STAGE.COMPLETE);
  assert.equal(count(), 1);
  assert.deepEqual(f.expressions, [567, 567, 569, 567, 568, 567, 569, 568, 575, 568, 567, 569, 570]);
  h.ticks(f, 3);
  const model = f.calls.filter(c => c.name === "sendItemOnInterfaces" && c.args[0] === ((153 << 16) | 5));
  assert.deepEqual(f.positions, [[78, 128]]);
  const last = f.calls.find(c => c.name === "sendString" && String(c.args[0]).startsWith("Anyway, I have removed"));
  assert.equal(last.args[0], "Anyway, I have removed the potion now and you may<br>keep the helmet along with your rewards. Don't worry,<br>it's quite harmless and the helmet should help you in<br>your adventures.");
  assert.deepEqual(model.map(c => c.args.slice(1)), [[11199, 400]]);
  const lines = f.calls.filter(c => c.name === "sendString" && (c.args[1] >>> 16) === 153 &&
    (c.args[1] & 65535) >= 9 && (c.args[1] & 65535) <= 15);
  assert.deepEqual(lines.map(c => c.args[0]), ["1 Quest Point", "60,000 Woodcutting XP", "25,000 Agility & Thieving XP",
    "15,000 Herblore XP", "10,000 Farming XP", "5,000 Hitpoints XP", "A Dwarven Helmet"]);
  await h.dispatch(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
  assert.equal(count(), 1);
});

test("leaving Sylas's final line before Continue keeps the quest unfinished", async t => {
  const f = await finalLine(t);
  await h.dispatch(f, { type: "move", worldX: 2890, worldY: 3453, modifierFlags: 0, run: false });
  h.ticks(f, 3);
  assert.deepEqual(where(f), [2890, 3453, 0]);
  assert.equal(h.shown(f), null);
  await h.dispatch(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
  h.ticks(f, 2);
  assert.equal(h.stage(f), 13);
  assert.equal(f.player.getInventory().getAmount(11200), 0);
});

test("the drain pipe after the quest is only talked into sillily, and will not be climbed (rsprox 3243 t1119/t1178)", async (t) => {
  const f = actor(t, STAGE.COMPLETE, [2966, 3464, 0]);
  await clickObject(f, { id: 24723, x: 2966, y: 3465 }, 1);
  assert.ok(heard(f).includes("You talk into the drain pipe. You feel a bit silly."), heard(f).join(" / "));
  assert.equal(h.shown(f), null, "no Rupert dialogue after the quest");
  assert.deepEqual(where(f), [2966, 3464, 0]);
  assert.equal(h.stage(f), STAGE.COMPLETE);
  await clickObject(f, { id: 24723, x: 2966, y: 3465 }, 3);
  assert.ok(heard(f).includes("The drain pipe is much too old and rusty to climb. You decide not to risk using it."), heard(f).join(" / "));
  assert.equal(f.messages.some(m => m.text === "The drain pipe is much too old and rusty to climb. You decide not to risk using it." && m.type === h.core.ChatType.MESBOX), true, "the rusty line is a 229 mesbox");
  assert.deepEqual(where(f), [2966, 3464, 0]);
  assert.equal(h.stage(f), STAGE.COMPLETE);
});

test("Sylas needs the helmet slot to remain free through Continue", async t => {
  const f = await finalLine(t);
  const inv = f.player.getInventory();
  for (let i = 0; i < 28; i++) inv.add(new h.core.Item(1511, 1), false);
  assert.equal(inv.getFreeSlots(), 0);
  await h.continueLine(f);
  assert.equal(h.stage(f), 13);
  assert.equal(inv.getAmount(11200), 0);
});
