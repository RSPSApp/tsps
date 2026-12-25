// Run after `yarn build`: node --test tests/the-feud-play.test.cjs
// The Feud played by a real Player with every plugin loaded, against the user's RSProx recording 243/930113
// (revision 243; ticks in the test names and comments): stages, side varbits, lines, menus, boxes and items.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const STAGE = "quest.the_feud.stage";
const TOWN = [3352, 2960, 0];
let core, I, quest;
let nextIndex = 2610;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((entry) => entry.key === "the_feud");
});
after(() => PM.emitServerShutdown({}));

function character(t, { stage = 0, at = TOWN, thieving = 55, set = {} } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`feud${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const skills = player.getSkillManager();
  for (const [skill, level] of [[core.Skill.THIEVING, thieving], [core.Skill.AGILITY, 99]]) {
    skills.setMaxLevels(skill, level, false);
    skills.setCurrentLevel(skill, level, false);
    skills.setExperiences(skill, core.SkillManager.getExperienceForLevel(level), false);
  }
  player.setAttribute("the-feud:save-version", 2);
  const log = []; // what the player is shown, in order: "Name: line", "[box] text", "msg text", "? a|b"
  const varbits = new Map();
  const sounds = [];
  const sender = player.getPacketSender();
  t.mock.method(player, "sendMessage", (line) => { log.push(`msg ${line}`); return player; });
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { varbits.set(id, value); return sendVarbit(id, value); });
  const sendSoundEffect = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, ...rest) => { sounds.push(id); return sendSoundEffect(id, ...rest); });
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  if (stage) quest.setStage(player, stage);
  for (const [field, value] of Object.entries(set)) player.setAttribute(`the-feud:${field}`, value);
  const logout = () => PM.emitPlayerLogout({ player, username: player.getUsername() });
  t.after(() => {
    logout();
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  const turn = (count = 1) => {
    for (let n = 0; n < count; n++) {
      player.resetUpdating();
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      player.getTimers().process();
      connection.processTurnPackets();
    }
  };
  const send = async (packet) => { await connection.dispatch([packet]); turn(); };
  const pending = () => MultiChatboxPrompt.getPending(player);
  const next = () => {
    const group = sender.getChatboxGroupId();
    return send({ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
  };
  const note = () => {
    if (pending()) { const line = `? ${pending().options.map((option) => option.text ?? option).join("|")}`; if (log.at(-1) !== line) log.push(line); return; }
    const current = player.getDialogueManager().getCurrent();
    if (!current || current === note.last) return;
    note.last = current;
    const text = [current.getText?.() ?? current.text ?? ""].flat().join(" ");
    log.push(text);
  };
  /** Continues to the end of the talk, answering its menus with `answers` in order. */
  const talkOn = async (answers = []) => {
    const left = [...answers];
    for (let n = 0; n < 200; n++) {
      if (pending()) {
        note();
        if (left.length === 0) return;
        const wanted = left.shift();
        const options = pending().options.map((option) => option.text ?? option);
        const index = options.indexOf(wanted);
        assert.ok(index >= 0, `"${wanted}" in ${JSON.stringify(options)}`);
        await send({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: index + 1 });
      } else if (player.getDialogueManager().isActive()) {
        note();
        await next();
      } else {
        turn();
        if (!pending() && !player.getDialogueManager().isActive()) { assert.deepEqual(left, [], "answers left over"); return; }
      }
    }
    assert.fail("the talk never ended");
  };
  /** An NPC of the test's own beside the player. */
  const place = (id) => {
    const npc = core.NPC.create(id, player.getLocation().clone());
    core.World.getNpcs().add(npc);
    npc.setRegistered?.(true);
    t.after(() => { if (npc.isRegistered()) core.World.getNpcs().remove(npc); });
    return npc;
  };
  const spawned = (id) => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === id);
  const npcEvent = (npc, option) => ({ player, npc, npcId: npc.getContentId(player), definition: npc.getCurrentDefinition(player), npcIndex: npc.getIndex(),
    clickType: { Pickpocket: 3, Lure: 4, "Knock-Out": 5 }[option] ?? 1, option, handled: false });
  const click = (npc, option = "Talk-to") => { const event = npcEvent(npc, option); PM.emitNpcInteraction(event); return event.handled; };
  /** Talks to a fresh NPC of `id` standing with the player. */
  const talk = async (id, ...answers) => {
    const from = log.length;
    const npc = core.NPC.create(id, player.getLocation().clone());
    assert.equal(click(npc), true, `npc ${id} answers`);
    await talkOn(answers);
    return log.slice(from);
  };
  const useOnNpc = (item, npc) => { const event = { player, item: new core.Item(item, 1), itemId: item, target: npc, definition: npc.getCurrentDefinition(player), npcId: npc.getContentId(player), handled: false }; PM.emitItemOnNpc(event); return event.handled; };
  const object = (id, x, y, z = 0) => ({ getId: () => id, getDefinition: () => core.ObjectDefinition.forId(id), getLocation: () => new core.Location(x, y, z), getType: () => 10, getFace: () => 0 });
  const operate = (id, x, y, z, option) => {
    const event = { player, objectId: id, option, clickType: 1, location: { x, y, z }, handled: false, object: object(id, x, y, z), definition: core.ObjectDefinition.forId(id) };
    PM.emitObjectInteraction(event);
    return event.handled;
  };
  const useOn = (item, id, x, y, z = 0) => {
    const event = { player, item: new core.Item(item, 1), itemId: item, objectId: id, location: { x, y, z }, object: object(id, x, y, z), definition: core.ObjectDefinition.forId(id), handled: false };
    PM.emitItemOnObject(event);
    return event.handled;
  };
  return { player, log, varbits, sounds, turn, next, talkOn, talk, click, useOnNpc, operate, useOn, place, spawned, logout,
    stage: () => quest.getStage(player), attr: (field) => Number(player.getAttribute(`the-feud:${field}`)) || 0,
    give: (id, amount = 1) => player.getInventory().adds(id, amount), carried: (id) => player.getInventory().getAmount(id),
    wear: (slot, id) => player.getEquipment().setItem(slot, new core.Item(id, 1)),
    press: (group, component) => PM.emitInterfaceActionClick({ player, buttonId: (group << 16) | component, action: 1, groupId: group, childId: component, handled: false }) };
}

const varb = () => require("../plugins/quests/thefeud/State.TheFeud").VARBIT;
const said = (lines, text) => assert.ok(lines.some((line) => String(line).includes(text)), `"${text}" in\n${lines.join("\n")}`);

test("the whole quest, in the recording's order", async (t) => {
  const f = character(t);
  f.give(I.COINS, 2000);
  const start = await f.talk(3533, "Are you really the greatest salesman in the world?", "I'd like to help you, but...", "Yes.", "No, I'm really too busy.");
  assert.equal(start[1], "Hello to you too."); // t57
  assert.equal(f.stage(), 1);
  assert.equal(f.carried(I.COINS), 1990, "his junk, sold before the last menu (t197)");
  for (let beer = 1; beer <= 3; beer++) {
    f.give(I.BEER);
    const drunk = core.NPC.create(11871, f.player.getLocation().clone());
    const drinks = t.mock.method(drunk, "performAnimation", () => {});
    assert.equal(f.useOnNpc(I.BEER, drunk), true);
    assert.deepEqual(drinks.mock.calls.map(({ arguments: [animation] }) => [animation.getId(), animation.getDelay()]), [[1327, 5]]); // t1046
    await f.talkOn();
    assert.equal(f.attr("drink"), beer);
  }
  assert.equal(f.carried(I.BEER), 0);
  assert.equal(f.stage(), 2);
  await f.talk(6138);
  assert.deepEqual([f.stage(), f.attr("talk-gangs")], [2, 2]);
  said(await f.talk(1975), "Maybe if I got both gangs a camel");
  assert.equal(f.stage(), 3);
  said(await f.talk(1975), "Maybe if I got both gangs a camel"); // again at t1202

  // The price just refused is left out (t1302); 500 buys two receipts and stage 4 (t1316).
  let lines = await f.talk(11877, "Are those camels around the side for sale?", "What price do you want for both of them?",
    "Would 200 gold coins for the pair of them do?", "Would 500 gold coins for the pair of them do?", "No, but thanks for your time.");
  said(lines, "? So can I have them for free then?|Would 500 gold coins for the pair of them do?|Would 1,000 gold coins for the pair of them do?");
  assert.deepEqual([f.stage(), f.carried(I.RECEIPT)], [4, 2]);
  await f.talk(6138);
  assert.deepEqual([f.stage(), f.attr("comp-gangs"), f.carried(I.RECEIPT)], [4, 2, 1]);
  said(await f.talk(1975), "The camel approach doesn't seem to be working.");
  assert.deepEqual([f.stage(), f.carried(I.RECEIPT)], [5, 0]);
  await f.talk(6138);

  await f.talk(11888, "Yes, of course, those bandits should be taught a lesson.", "No thanks.");
  assert.equal(f.stage(), 6);
  // The first pocket (t1894-1897), and then nobody can be picked again without help (t1925-1930).
  const villager = f.place(6139);
  assert.equal(f.click(villager, "Pickpocket"), true);
  f.turn(4);
  assert.equal(f.stage(), 7);
  assert.equal(f.log.at(-1), "msg You pick the villager's pocket.");
  f.click(villager, "Pickpocket");
  f.turn(6);
  assert.ok(f.log.includes("msg You fail to pick the villager's pocket."));
  assert.equal(f.stage(), 7);

  // The urchin's distraction, with a villager near him (t1955-1964).
  const urchin = f.place(3539);
  assert.equal(f.click(urchin), true);
  await f.talkOn();
  said(f.log, "Okay, I see them. Here I go!");
  assert.deepEqual([f.stage(), f.attr("closest-villager")], [8, 1]);
  f.turn(10); // the stun
  f.click(villager, "Pickpocket");
  f.turn(4);
  assert.equal(f.stage(), 9);
  const coins = f.carried(I.COINS);
  f.click(urchin);
  await f.talkOn(["Here you go, thanks.", "No thanks."]);
  assert.deepEqual([f.attr("urchin"), f.carried(I.COINS)], [1, coins - 10]);
  f.click(urchin);
  await f.talkOn(["No thanks."]);
  said(f.log, "I think I need to try a different tactic. Sorry, kid!");
  assert.equal(f.attr("closest-villager"), 1, "still the first of the three villagers");

  await f.talk(11888, "Yeah, I could do with a bit of advice.");
  assert.equal(f.carried(I.OAK_BLACKJACK), 1);
  f.player.getInventory().deleteNumber(I.OAK_BLACKJACK, 1);
  f.wear(core.Equipment.WEAPON_SLOT, I.OAK_BLACKJACK);
  f.player.setLocation(new core.Location(3300, 3100, 0)); // out of everybody's sight
  const victim = f.place(6141);
  for (let n = 0; n < 2; n++) { // a second lure changes nothing (243/922339 t4398, t4486)
    f.click(victim, "Lure");
    assert.equal(f.stage(), n === 0 ? 9 : 10, "not before the last line is continued");
    await f.talkOn([]);
    assert.deepEqual([f.stage(), f.varbits.get(334), victim.getFollowing() === f.player], [10, 10, true]);
  }
  said(f.log, "It's a surprise! Follow me.");
  for (let n = 0; n < 40 && f.stage() !== 11; n++) { f.click(victim, "Knock-Out"); f.turn(2); }
  assert.equal(f.stage(), 11);
  said(f.log, "You smack the villager over the head and render them unconscious.");
  f.click(victim, "Pickpocket");
  f.turn(4);
  assert.equal(f.stage(), 12);

  f.player.setLocation(new core.Location(...TOWN));
  await f.talk(11888);
  assert.deepEqual([f.stage(), f.carried(I.KEYS)], [13, 1]);

  // The mayor's house (t2655-3196).
  assert.equal(f.useOn(I.KEYS, 6240, 3370, 2970), true);
  await f.talkOn();
  said(f.log, "I had better stake the place out first");
  f.player.setLocation(new core.Location(3362, 2966, 0));
  assert.equal(f.operate(6277, 3363, 2967, 0, "Hide-behind"), true);
  await f.talkOn();
  said(f.log, "I need something to cover my hands");
  f.wear(core.Equipment.HANDS_SLOT, I.LEATHER_GLOVES);
  f.operate(6277, 3363, 2967, 0, "Hide-behind");
  await f.talkOn();
  said(f.log, "I need something to disguise my head");
  f.wear(core.Equipment.HEAD_SLOT, I.DESERT_DISGUISE);
  f.operate(6277, 3363, 2967, 0, "Hide-behind");
  f.turn(5);
  await f.talkOn();
  said(f.log, "The coast is clear, nobody's home.");
  assert.equal(f.stage(), 14);
  f.useOn(I.KEYS, 6240, 3370, 2970);
  f.turn(2);
  assert.equal(f.attr("mayors-door"), 1);
  f.player.getMovementQueue().reset(); // this test's player never walks: a step still waiting would keep the safe shut
  f.operate(6275, 3367, 2966, 0, "Search");
  await f.talkOn();
  assert.equal(f.carried(I.NOTE_2), 1);
  f.operate(6274, 3373, 2974, 1, "Search");
  await f.talkOn();
  assert.equal(f.carried(I.NOTE), 1);
  f.operate(6276, 3374, 2974, 1, "Search");
  await f.talkOn();
  f.turn(1);
  assert.equal(f.player.getInterfaceId(), 330);
  for (const digit of [1, 1, 2, 3, 5, 8]) { f.press(330, digit + 2); f.turn(1); f.press(330, digit + 2); f.turn(2); } // the second is too soon
  assert.equal(f.varbits.get(varb().SAFE_DIGIT), 6);
  assert.equal(f.varbits.get(varb().SAFE_CORRECT), 0);
  f.turn(9);
  await f.talkOn();
  assert.deepEqual([f.stage(), f.carried(I.JEWELS), f.varbits.get(varb().SAFE_DIGIT)], [15, 1, 0]);

  lines = await f.talk(11888);
  assert.deepEqual([f.stage(), f.attr("given-jewels"), f.carried(I.JEWELS)], [16, 1, 0]);
  assert.ok(lines.indexOf("Aw! You can count on me to find the traitor.") === lines.indexOf("You can count on me to find out.") + 1
    && lines.includes("You can count on me to find out."), "t3290, t3294");
  await f.talk(6138);
  assert.equal(f.attr("found-trait"), 1);
  await f.talk(11888);
  assert.equal(f.stage(), 17);
  await f.talk(11873, "I'm looking for Traitorous Ali.", "No thanks, I'm ok.");
  assert.equal(f.attr("drink-found"), 1);

  // The hag, the charmer and the snake (t3608-4433).
  await f.talk(11880);
  assert.deepEqual([f.attr("met-witch"), f.attr("hag-list")], [1, 1]);
  assert.equal(f.useOn(I.COINS, 6230, 3355, 2953), true);
  await f.talkOn();
  assert.deepEqual([f.carried(I.SNAKE_CHARM), f.carried(I.SNAKE_BASKET)], [1, 1]);
  let snake;
  for (let n = 0; n < 12 && !f.carried(I.SNAKE_BASKET_FULL); n++) {
    snake = f.place(3544);
    assert.equal(f.useOnNpc(I.SNAKE_CHARM, snake), true);
    f.turn(14);
    await f.talkOn();
  }
  assert.deepEqual([f.carried(I.SNAKE_BASKET), f.carried(I.SNAKE_BASKET_FULL)], [0, 1]);
  await f.talk(11880);
  assert.deepEqual([f.stage(), f.carried(I.SNAKE_BASKET_FULL)], [18, 0]);
  f.give(I.UGTHANKI_DUNG);
  await f.talk(11880);
  assert.deepEqual([f.stage(), f.carried(I.HAGS_POISON), f.carried(I.UGTHANKI_DUNG)], [22, 1, 0]);
  assert.equal(f.useOn(I.HAGS_POISON, 6246, 3356, 2957), true);
  assert.equal(f.varbits.get(varb().BOSS_VIS), 1, "the leader is there with stage 23 (t4488)");
  f.turn(5);
  assert.deepEqual([f.stage(), f.carried(I.HAGS_POISON), f.carried(I.VIAL)], [23, 0, 1]);
  await f.talk(11888);
  assert.equal(f.stage(), 24);

  // The Menaphites' leader and the Tough Guy (t4547-4672).
  const fight = (npc) => { npc.setHitpoints(0); PM.emitNpcDeath({ npc, npcId: npc.getId(), killer: f.player, player: f.player }); core.World.getNpcs().remove(npc); };
  f.player.setLocation(new core.Location(3334, 2954, 0));
  assert.equal(f.click(f.place(6136)), true);
  await f.talkOn();
  said(f.log, "Sorry, I have this irrational hatred for megalomaniac, despotic zealots!");
  assert.equal(f.attr("mena-boss"), 1);
  const toughGuy = f.spawned(core.NpcIdentifiers.TOUGH_GUY);
  assert.ok(toughGuy, "he is sent");
  fight(toughGuy);
  assert.deepEqual([f.stage(), f.varbits.get(varb().BOSS_VIS), f.varbits.get(varb().BOSS_VIS2)], [25, 0, 1]);
  f.turn(8);
  assert.equal(f.varbits.get(varb().BOSS_VIS2), 0);
  f.turn(4);
  await f.talkOn();
  said(f.log, "No doubt I haven't seen the last of you");

  // The bandits' (t4814-5092).
  await f.talk(6139, "Okay, I'll get to it.");
  assert.deepEqual([f.attr("talk-villager"), f.varbits.get(varb().BANDIT_BOSS_VIS)], [1, 1]);
  f.player.setLocation(new core.Location(3353, 2998, 0)); // his words are for whoever is still there
  assert.equal(f.click(f.place(1974)), true);
  await f.talkOn();
  assert.equal(f.attr("bandit-boss"), 1);
  fight(f.spawned(core.NpcIdentifiers.BANDIT_CHAMPION));
  const ending = f.log.length;
  await f.talkOn();
  assert.equal(f.log.slice(ending).filter((line) => String(line).startsWith("I'll go talk to a villager now")).length, 1); // t5104
  assert.equal(f.stage(), 26);
  said(f.log, "You've been had!");
  assert.equal(f.varbits.get(varb().MAYOR_MULTIVAR), 2);
  await f.talk(6139);
  assert.equal(f.attr("talk-villager"), 2);
  await f.talk(6134);
  assert.equal(f.stage(), 27);

  // The reward (t5804-5925): the coins in the talk, once.
  const before = f.carried(I.COINS);
  const thieving = f.player.getSkillManager().getExperience(core.Skill.THIEVING);
  lines = await f.talk(3533, "No, I'm really too busy.");
  said(lines, "Ali Morrisane gives you 500 coins.");
  assert.equal(f.stage(), 28);
  assert.ok(f.carried(I.COINS) >= before + 490 && f.carried(I.COINS) <= before + 500, "500, less a junk sale");
  assert.ok(f.player.getSkillManager().getExperience(core.Skill.THIEVING) > thieving);
  assert.equal(f.carried(I.KEYS), 1, "the keys stay (t6141)");
});

test("what goes wrong on the way: full packs, lost things, the wrong time and the wrong sequence", async (t) => {
  const fill = (f) => { while (f.player.getInventory().getFreeSlots() > 0) f.give(I.LOGS); };

  // Nobody in reach of the urchin (t1950).
  const lonely = character(t, { stage: 7, at: [3300, 3100, 0] });
  said(await lonely.talk(3539), "Listen, you're crazy. I can't see anyone to distract.");
  assert.equal(lonely.stage(), 7);

  // Someone watching (t2266), and no blackjack in hand.
  const seen = character(t, { stage: 9, at: [3300, 3100, 0] });
  const victim = seen.place(6139);
  seen.click(victim, "Knock-Out");
  said(seen.log, "You need to equip a blackjack to do this.");
  seen.wear(core.Equipment.WEAPON_SLOT, I.OAK_BLACKJACK);
  seen.place(6140);
  seen.click(victim, "Knock-Out");
  assert.equal(seen.log.at(-1), "msg Perhaps I shouldn't do this just yet. I think someone will see me.");

  // Refusing the urchin doubles his price.
  const refuses = character(t, { stage: 9 });
  refuses.give(I.COINS, 30);
  await refuses.talk(3539, "What money?");
  assert.equal(refuses.attr("urchin"), 2);
  await refuses.talk(3539);
  assert.deepEqual([refuses.attr("urchin"), refuses.carried(I.COINS)], [1, 10]);

  // Paid, refused or never settled, the same after the quest: he takes his money once.
  const owes = character(t, { stage: 28 });
  owes.give(I.COINS, 30);
  owes.player.setAttribute("the-feud:urchin", 0);
  await owes.talk(3539, "Here you go, thanks.", "No thanks.");
  assert.deepEqual([owes.attr("urchin"), owes.carried(I.COINS)], [1, 20]);
  await owes.talk(3539);
  assert.equal(owes.carried(I.COINS), 20);

  // The Wiki: nobody can be picked before the Operator asks for it.
  const early = character(t, { stage: 2, at: [3300, 3100, 0] });
  early.click(early.place(6139), "Pickpocket");
  early.turn(6);
  said(early.log, "You fail to pick the villager's pocket.");
  assert.equal(early.carried(I.COINS), 0);

  // Keys: no room at first, a second set when lost (t2392).
  const keys = character(t, { stage: 12 });
  fill(keys);
  await keys.talk(11888);
  assert.deepEqual([keys.stage(), keys.carried(I.KEYS)], [12, 0]);
  keys.player.getInventory().deleteNumber(I.LOGS, 1);
  await keys.talk(11888);
  assert.deepEqual([keys.stage(), keys.carried(I.KEYS)], [13, 1]);
  keys.player.getInventory().deleteNumber(I.KEYS, 1);
  said(await keys.talk(11888), "So you've lost your keys then.");
  assert.equal(keys.carried(I.KEYS), 1);

  // The safe: a wrong sequence jams on the seventh turn (t2797), the reset clears it, a full pack leaves the jewels.
  const safe = character(t, { stage: 14, at: [3374, 2975, 1] });
  const dial = async (...digits) => {
    safe.operate(6276, 3374, 2974, 1, "Search");
    await safe.talkOn();
    safe.turn(1);
    for (const digit of digits) { safe.press(330, digit + 2); safe.turn(3); }
  };
  await dial(1, 1, 2, 3, 5, 7);
  assert.equal(safe.varbits.get(varb().SAFE_CORRECT), 1);
  assert.equal(safe.player.getInterfaceId(), 330, "six wrong ones say nothing yet");
  safe.press(330, 3);
  await safe.talkOn();
  said(safe.log, "A rather loud clank reverberates from the safe.");
  assert.deepEqual([safe.varbits.get(varb().SAFE_DIGIT), safe.stage()], [0, 14]);
  await dial(4);
  safe.press(330, 12);
  assert.equal(safe.log.at(-1), "msg Clank!! That must be the safe resetting itself.");
  fill(safe);
  for (const digit of [1, 1, 2, 3, 5, 8]) { safe.press(330, digit + 2); safe.turn(3); }
  safe.turn(9);
  await safe.talkOn();
  said(safe.log, "you have no room in your inventory to take them");
  assert.equal(safe.stage(), 14);
  safe.player.getInventory().deleteNumber(I.LOGS, 1);
  await dial(1, 1, 2, 3, 5, 8);
  safe.turn(9);
  await safe.talkOn();
  assert.deepEqual([safe.stage(), safe.carried(I.JEWELS)], [15, 1]);
  await dial(1, 1, 2, 3, 5, 8);
  safe.turn(9);
  await safe.talkOn();
  said(safe.log, "There's nothing left in the safe");
  assert.equal(safe.carried(I.JEWELS), 1);

  // No basket: the snake turns on its charmer (t4143).
  const charmer = character(t, { stage: 17 });
  charmer.give(I.SNAKE_CHARM);
  const snake = charmer.place(3544);
  charmer.useOnNpc(I.SNAKE_CHARM, snake);
  charmer.turn(11);
  assert.equal(charmer.log.at(-1), "msg You have nowhere to put the snake.");
  assert.equal(charmer.stage(), 17);
});

test("somebody else's beer answers in the chatbox (t4499)", (t) => {
  const f = character(t, { stage: 22 });
  assert.equal(f.operate(6246, 3356, 2957, 0, "Take-beer"), true);
  assert.equal(f.log.at(-1), "msg I'm not going to rob a stranger's beer, I don't want their germs!");
});

test("a delay cut short: nothing is given for an act that was left", async (t) => {
  const hider = character(t, { stage: 13, at: [3362, 2966, 0] });
  hider.wear(core.Equipment.HANDS_SLOT, I.LEATHER_GLOVES);
  hider.wear(core.Equipment.HEAD_SLOT, I.DESERT_DISGUISE);
  hider.operate(6277, 3363, 2967, 0, "Hide-behind");
  hider.turn(1);
  hider.player.setLocation(new core.Location(3222, 3218, 0));
  hider.turn(6);
  assert.equal(hider.stage(), 13);

  const safe = character(t, { stage: 14, at: [3374, 2975, 1] });
  safe.operate(6276, 3374, 2974, 1, "Search");
  await safe.talkOn();
  safe.turn(1);
  for (const digit of [1, 1, 2, 3, 5, 8]) { safe.press(330, digit + 2); safe.turn(3); }
  safe.player.getPacketSender().sendInterfaceRemoval();
  safe.turn(12);
  assert.deepEqual([safe.stage(), safe.carried(I.JEWELS), safe.varbits.get(varb().SAFE_DIGIT)], [14, 0, 0]);

  // Knocked out by somebody who is gone before the villager wakes.
  const thug = character(t, { stage: 9, at: [3300, 3100, 0], thieving: 99 });
  thug.wear(core.Equipment.WEAPON_SLOT, I.OAK_BLACKJACK);
  const victim = thug.place(6141);
  for (let n = 0; n < 60 && thug.stage() !== 11; n++) { thug.click(victim, "Knock-Out"); thug.turn(2); }
  assert.equal(thug.stage(), 11);
  thug.logout();
  thug.turn(14);
  const next = character(t, { stage: 12, at: [3300, 3100, 0] });
  await next.talk(6141);
  assert.equal(next.log.includes("msg I can't talk to them. They're unconscious."), false);
  next.click(victim);
  assert.notEqual(next.log.at(-1), "msg I can't talk to them. They're unconscious.", "awake again");
});

test("the second receipt handed over and the talk left: the quest goes on", async (t) => {
  for (const next of [6138, 1975, 11888, 11877]) {
    const f = character(t, { stage: 4, set: { "comp-gangs": 2 } });
    f.give(I.RECEIPT);
    f.click(f.place(1975));
    for (let n = 0; n < 9 && f.attr("comp-gangs") !== 3; n++) await f.next();
    f.player.getPacketSender().sendInterfaceRemoval();
    f.turn(2);
    assert.deepEqual([f.stage(), f.attr("comp-gangs"), f.carried(I.RECEIPT)], [4, 3, 0], "left before the last line (t1454, t1457)");
    f.click(f.place(next));
    assert.equal(f.stage(), 5, `npc ${next}`);
    assert.equal(f.carried(I.RECEIPT), 0);
  }
});

test("the sauce once, a pocket only from beside the villager, a Regen bracelet behind the cactus", async (t) => {
  const f = character(t, { stage: 18 });
  const SAUCE = "Would you sell me that bottle of special kebab sauce?";
  const ask = async () => { f.click(f.place(11875)); await f.talkOn([SAUCE, "No thanks, I'm good."]); };
  await ask();
  await ask();
  assert.equal(f.carried(I.RED_HOT_SAUCE), 1);
  f.player.getInventory().deleteNumber(I.RED_HOT_SAUCE, 1);
  await ask();
  assert.equal(f.carried(I.RED_HOT_SAUCE), 1, "a lost one again");

  const thief = character(t, { stage: 6 });
  thief.click(thief.place(6139), "Pickpocket");
  thief.turn(1);
  thief.player.setLocation(new core.Location(3222, 3218, 0));
  thief.turn(5);
  assert.deepEqual([thief.stage(), thief.carried(I.COINS)], [6, 0]);

  const hider = character(t, { stage: 13, at: [3362, 2966, 0] });
  hider.wear(core.Equipment.HANDS_SLOT, I.REGEN_BRACELET);
  hider.wear(core.Equipment.HEAD_SLOT, I.DESERT_DISGUISE);
  hider.operate(6277, 3363, 2967, 0, "Hide-behind");
  hider.turn(5);
  assert.equal(hider.stage(), 14);
});

test("the flute lights its buttons and plays a tick a page (t3833-4083)", async (t) => {
  const f = character(t, { stage: 17 });
  f.give(I.SNAKE_CHARM);
  const act = (itemId, option) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    PM.emitItemAction({ player: f.player, itemId, slot, option, clickType: 1 + CacheDefinitions.getItem(itemId).inventoryActions.indexOf(option), interfaceId: 3214, item: f.player.getInventory().getItems()[slot], handled: false });
  };
  await act(I.SNAKE_CHARM, "Play");
  assert.equal(f.player.getInterfaceId(), 282);
  const shown = () => [1420, 1411].map((id) => f.varbits.get(id));
  f.press(282, 12);
  assert.deepEqual(shown(), [0, 63]);
  f.press(282, 11);
  assert.deepEqual(shown(), [0, 127], "the octave of the note already there (t3916)");
  f.press(282, 21);
  assert.deepEqual([...shown(), f.varbits.get(1395)], [1, 0, 127], "a new page starts low (t3927)");
  f.press(282, 13);
  assert.equal(f.sounds.at(-1), 1837);
  f.press(282, 21);
  f.press(282, 21);
  f.press(282, 11);
  f.press(282, 19);
  assert.deepEqual([f.log.at(-1), f.varbits.get(1411)], ["msg I just can't hit that high note.", 88]);
  f.press(282, 21);
  f.press(282, 12);
  f.sounds.length = 0;
  f.press(282, 20);
  assert.equal(f.varbits.get(1421), 5);
  const heard = [f.sounds.slice()];
  for (let n = 0; n < 5; n++) { f.sounds.length = 0; f.turn(1); heard.push(f.sounds.slice()); }
  assert.deepEqual(heard, [[1824], [1837], [], [], [1836], []], "blank pages and a high C are silent, and take their tick");
});

test("the town's gangs fight with the values of the form they show (a thug hit for 7 at t5496)", (t) => {
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  const f = character(t, { stage: 24 });
  for (const [id, form, attack] of [[6138, 3550, 395], [1975, 735, 390], [1976, 737, 395]]) {
    const shown = core.NpcDefinition.forId(form);
    const npc = f.place(id);
    core.World.getNpcs().add(npc.clone());
    const respawned = [...core.World.getNpcs()].filter((other) => other?.getId?.() === id).at(-1);
    assert.equal(respawned.getCurrentDefinition().getMaxHit(), shown.getMaxHit(), "a respawn too");
    t.after(() => core.World.getNpcs().remove(respawned));
    assert.deepEqual([npc.getCurrentDefinition().getMaxHit(), npc.getCurrentDefinition().getStats()], [shown.getMaxHit(), shown.getStats()]);
    assert.ok(npc.getCurrentDefinition().getMaxHit() >= 7);
    assert.equal(npc.getAttackAnim(), attack);
  }
});

test("a fighter left behind is sent again by his leader, and the reward is paid once", async (t) => {
  const f = character(t, { stage: 24, at: [3334, 2954, 0] });
  const leader = f.place(6136);
  f.click(leader);
  await f.talkOn();
  assert.ok(f.spawned(core.NpcIdentifiers.TOUGH_GUY));
  f.logout();
  assert.equal(Boolean(f.spawned(core.NpcIdentifiers.TOUGH_GUY)), false, "gone with the player");
  f.click(leader);
  assert.ok(f.spawned(core.NpcIdentifiers.TOUGH_GUY), "no second talk");
  assert.equal(f.player.getDialogueManager().isActive(), false);

  // A quest pack's completion pays what the talk would have.
  const pack = character(t);
  quest.complete(pack.player, { scroll: false });
  assert.deepEqual([pack.stage(), pack.carried(I.COINS), pack.carried(I.OAK_BLACKJACK), pack.carried(I.DESERT_DISGUISE)], [28, 500, 1, 1]);
  assert.equal(quest.complete(pack.player), false);
  assert.equal(pack.carried(I.COINS), 500);
});

test("a fighter who has left the world on his own is sent again too", async (t) => {
  const f = character(t, { stage: 24, at: [3334, 2954, 0] });
  const leader = f.place(6136);
  f.click(leader);
  await f.talkOn();
  const first = f.spawned(core.NpcIdentifiers.TOUGH_GUY);
  core.World.getNpcs().remove(first);
  first.setRegistered(false);
  f.click(leader);
  const second = f.spawned(core.NpcIdentifiers.TOUGH_GUY);
  assert.ok(second && second !== first);
});

test("the villa's keys on the ground are still the player's: the operator has no others for them", async (t) => {
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const lost = character(t, { stage: 13 });
  await lost.talk(11888);
  assert.equal(lost.carried(I.KEYS), 1, "lost for good, they are given again");
  const f = character(t, { stage: 13 });
  const pile = ItemOnGroundManager.registers(f.player, new core.Item(I.KEYS, 1));
  t.after(() => ItemOnGroundManager.deregister(pile));
  await f.talk(11888);
  assert.equal(f.carried(I.KEYS), 0);
});

test("the snake charm's Play opens the flute before Ratcatchers, and the two notes read", async (t) => {
  const f = character(t, { stage: 17 });
  const act = (itemId, option) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    PM.emitItemAction({ player: f.player, itemId, slot, option, clickType: 1 + CacheDefinitions.getItem(itemId).inventoryActions.indexOf(option), interfaceId: 3214, item: f.player.getInventory().getItems()[slot], handled: false });
  };
  const texts = new Map();
  const packets = f.player.getPacketSender(), sendString = packets.sendString;
  t.mock.method(packets, "sendString", function (text, id, ...rest) { texts.set(id, text); return sendString.call(this, text, id, ...rest); });
  f.give(I.SNAKE_CHARM);
  act(I.SNAKE_CHARM, "Play");
  assert.equal(texts.get((282 << 16) | 10), "Page 1 of 8");
  assert.equal(f.player.getInterfaceId(), 282);
  const flute = (component) => f.press(282, component);
  const from = f.log.length;
  flute(11); // the high octave
  flute(18); // C, which has no high note (t3918)
  assert.ok(f.log.slice(from).includes("msg I just can't hit that high note."));
  f.give(I.NOTE_2);
  f.player.getPacketSender().sendInterfaceRemoval();
  act(I.NOTE_2, "Read");
  assert.equal(f.player.getInterfaceId(), 331);
  assert.deepEqual([2, 4, 5, 6, 3].map((child) => texts.get((331 << 16) | child)), ["Five numbers arranged within, ",
    "An age-old sequence thus begins, ", "Upon the safe, a dial awaits,", "Now where do they fit in?", "1,1,2,3,5."]); // t2963
});

test("what lies in another bank tab is not handed over again", async (t) => {
  const banked = (options, ids) => {
    const f = character(t, options);
    ids.forEach((id, slot) => f.player.getBank(3).setItem(slot, new core.Item(id, 1)));
    return f;
  };

  const charmer = banked({ stage: 17 }, [I.SNAKE_CHARM, I.SNAKE_BASKET_FULL]);
  charmer.give(I.COINS, 5);
  assert.equal(charmer.useOn(I.COINS, 6230, 3355, 2953), true);
  await charmer.talkOn();
  said(charmer.log, "You have your own snake charming flute.");
  assert.deepEqual([charmer.carried(I.SNAKE_CHARM), charmer.carried(I.SNAKE_BASKET)], [0, 0]);

  const safe = banked({ stage: 14, at: [3374, 2975, 1] }, [I.JEWELS]);
  safe.operate(6276, 3374, 2974, 1, "Search");
  await safe.talkOn();
  safe.turn(1);
  for (const digit of [1, 1, 2, 3, 5, 8]) { safe.press(330, digit + 2); safe.turn(3); }
  safe.turn(9);
  await safe.talkOn();
  said(safe.log, "There's nothing left in the safe");
  assert.equal(safe.carried(I.JEWELS), 0);

  const sauce = banked({ stage: 18 }, [I.RED_HOT_SAUCE]);
  sauce.click(sauce.place(11875));
  await sauce.talkOn(["Would you sell me that bottle of special kebab sauce?", "No thanks, I'm good."]);
  assert.equal(sauce.carried(I.RED_HOT_SAUCE), 0);

  const keys = banked({ stage: 13 }, [I.KEYS]);
  const lines = await keys.talk(11888);
  assert.equal(lines.some((line) => String(line).includes("So you've lost your keys then.")), false);
  assert.equal(keys.carried(I.KEYS), 0);

  const reward = banked({ stage: 26 }, [I.OAK_BLACKJACK, I.DESERT_DISGUISE]);
  quest.complete(reward.player);
  assert.deepEqual([reward.carried(I.OAK_BLACKJACK), reward.carried(I.DESERT_DISGUISE)], [0, 0]);
});

test("the hag's poison and the camel receipts: none handed out for one in the bank or on the floor", async (t) => {
  const bank = (f, id, amount) => { f.player.getBank(2).add(new core.Item(id, amount), false); };
  const floor = (f, id, amount) => { for (let n = 0; n < amount; n++) core.ItemOnGroundManager.registers(f.player, new core.Item(id, 1)); };
  for (const put of [bank, floor]) {
    const poisoner = character(t, { stage: 22 });
    put(poisoner, I.HAGS_POISON, 1);
    await poisoner.talk(11880);
    assert.equal(poisoner.carried(I.HAGS_POISON), 0);
    for (const [has, given] of [[2, 0], [1, 1]]) {
      const buyer = character(t, { stage: 4 });
      put(buyer, I.RECEIPT, has);
      buyer.click(buyer.place(11877));
      await buyer.talkOn(["About those camels. I've lost the receipt. Can I have another?"]);
      assert.equal(buyer.carried(I.RECEIPT), given, `${has} put away`);
    }
  }
  const lost = character(t, { stage: 22 });
  await lost.talk(11880);
  assert.equal(lost.carried(I.HAGS_POISON), 1, "really lost: another");
});
