// Run after `yarn build`: node --test tests/fremennik-exiles-jormungand-letter.test.cjs
//
// The Fremennik Exiles: the unsealed letter opens interface 95 and can be re-read (rsprox-1768 tick 1484, lines
// 24903-24917), and the Jormungand's specials in his prison play as recorded (ticks 4263-4378, lines 72250-75320):
// his glare warns, then drains 20 and hits up to 50 or is avoided by facing away, his stone binds the player
// ("entombs you in stone!"), five clicks to walk struggle free ("You manage to escape from the stone!"), and
// left alone the stone explodes on them for over 40 ("The stone around you violently explodes!"); the numbers are
// the Wiki walkthrough's, the recording's being Leagues. In the Rellekka market fight (ticks 3464-3702) the
// Fremennik allies and the basilisks attack each other through the live engine's combat. Real plugins, cache,
// Player, packets and combat; only the network is stubbed, as in fremennik-exiles-prison-entry.test.cjs.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const OUTSIDE = [2465, 4010, 0];
const CAVE = [2464, 4011];
const LETTER = 24256;
const LETTER_READ = "quest.the_fremennik_exiles.letter-read";
let core;
let next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(OUTSIDE[0], OUTSIDE[1]);
  core.RegionManager.loadMapFiles(2455, 10390);
  core.RegionManager.loadMapFiles(2650, 3665);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage, attrs = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer(player);
  const username = `exilesjorm${next++}`;
  player.setUsername(username);
  player.setLongUsername(core.Misc.stringToLongBigInt(username));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...OUTSIDE));
  assert.equal(core.World.getPlayers().add(player), true);
  for (let i = 0; i < 3 && player.isNeedsPlacement(); i++) core.World.process();
  player.setLocation(new core.Location(...OUTSIDE));
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  t.after(() => {
    PM.emitPlayerLogout({ player, username });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().remove(player);
  });
  for (const [k, v] of Object.entries(attrs)) player.setAttribute(k, v);
  QuestRuntime.getRegisteredQuests().findLast((q) => q.key === "the_fremennik_exiles").setStage(player, stage);
  return { player, messages };
}

const ticks = (n) => { for (let i = 0; i < n; i++) core.World.process(); };
const said = (f, text) => f.messages.some((m) => m.includes(text));
const owned = (player, id) => core.NPC.ownedBy(player).filter((npc) => npc.getId() === id);
const TYPHOR_DEAD = { "quest.the_fremennik_exiles.typhor-dead": true };
const quest = () => QuestRuntime.getRegisteredQuests().findLast((q) => q.key === "the_fremennik_exiles");

function itemAction(f, id, option) {
  const item = f.player.getInventory();
  const held = item.getValidItems().find((i) => i.getId() === id);
  const slot = item.getItems().indexOf(held);
  return PM.emitItemAction({
    player: f.player, item: held, itemId: id, slot,
    interfaceId: core.CacheDefinitions.getComponentId("inventory:items"),
    option, clickType: 1, handled: false,
  });
}

test("the unsealed letter opens interface 95, sets its varbit flag, and reads again", (t) => {
  const f = actor(t, 5);
  f.player.getInventory().add(new core.Item(LETTER), false);
  assert.equal(itemAction(f, LETTER, "Read"), true);
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("messagescroll_handwriting_2"));
  assert.equal(f.player.getAttribute(LETTER_READ), true);
  assert.equal(said(f, "For years we have waited"), false, "the body is on the scroll, not in chat");
  assert.equal(said(f, "already read"), false);
  // A second read opens it again (tick 1486 closes it; re-reading is not refused).
  assert.equal(itemAction(f, LETTER, "Read"), true);
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("messagescroll_handwriting_2"));
});

// "Fish monger" is also NPC 7912 in The Warrens (1761,10145), with his own page (Transcript:Fish monger (The Warrens)).
test("an exile's Talk-to on Rellekka's fish monger plays the exile talk; on The Warrens' it does not", (t) => {
  const f = actor(t, 40);
  const variants = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    if (name === "npc-dialogue:start") variants.push(payload?.variant?.variant ?? null);
    return emit(name, payload);
  });
  for (const [id, [x, y], exileTalk] of [[3947, [2648, 3677], true], [7912, [1761, 10145], false]]) {
    const npc = core.NPC.create(id, new core.Location(x, y, 0));
    core.World.getNpcs().add(npc);
    t.after(() => core.World.getNpcs().remove(npc));
    assert.equal(npc.getCurrentDefinition(f.player).getName(), "Fish monger", `${id} is a fish monger`);
    variants.length = 0;
    PM.emitNpcInteraction({ player: f.player, npc, npcId: id, clickType: 1, handled: false });
    assert.equal(variants.includes("being-exiled-any-other-fremennik-in-rellekka"), exileTalk, `${id} at ${x},${y}: ${variants}`);
    f.player.getDialogueManager().reset?.();
    core.MultiChatboxPrompt.clear?.(f.player);
  }
});

/** In the prison at stage 105 with Typhor dead, fighting the Jormungand until his specials start (stage 110). */
function fighting(t, { faceAway = false } = {}) {
  const f = actor(t, 105, TYPHOR_DEAD);
  new ObjectActionPacketListener().executeAction(f.player, 37433, ...CAVE, 1);
  for (let i = 0; i < 12 && f.player.getLocation().getY() < 10000; i++) ticks(1);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2455, 10393], "landed in the prison");
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.MAGIC, core.Skill.HITPOINTS]) {
    skills.setMaxLevel(skill, 99);
    skills.setCurrentLevel(skill, 99, false);
  }
  f.player.setHitpoints(990);
  const jorm = owned(f.player, core.NpcIdentifiers.THE_JORMUNGAND_3)[0];
  assert.ok(jorm, "the Jormungand waits in the prison");
  f.player.getCombat().attack(jorm);
  for (let i = 0; i < 400 && quest().getStage(f.player) < 110; i++) {
    ticks(1);
    jorm.setHitpoints(100000); // the fight must last for the specials; his death is another test's business
    f.player.setHitpoints(990);
  }
  assert.equal(quest().getStage(f.player), 110, "the first hit starts his phase");
  // Each hit queued on the player, with the chat line said just before it (the special's own line).
  const hits = [];
  const queue = f.player.getCombat().getHitQueue();
  const add = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (list) => {
    for (const hit of list) hits.push({ damage: hit.getDamage(), after: f.messages.at(-1) });
    return add(list);
  };
  const until = (text, max = 40) => {
    for (let i = 0; i < max && !said(f, text); i++) {
      ticks(1);
      jorm.setHitpoints(100000);
      f.player.setHitpoints(990);
    }
    assert.ok(said(f, text), `recorded line arrives: ${text}`);
  };
  return { f, jorm, until, hits };
}

// Wiki walkthrough: "players will take up to 50 damage and have their stats drained by 20".
test("facing him, his glare drains 20 from the player's magic and hits up to 50 (ticks 4263-4266)", (t) => {
  const { f, until, hits } = fighting(t);
  until("The Jormungand gazes upon you!");
  ticks(3);
  assert.ok(said(f, "The gaze of the Jormungand drains you!"));
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.MAGIC), 79, "magic was drained by 20");
  const gaze = hits.filter((hit) => hit.after?.includes("The gaze of the Jormungand drains you!"));
  assert.equal(gaze.length, 1, "one gaze hit");
  assert.ok(gaze[0].damage >= 1 && gaze[0].damage <= 50, `gaze hit ${gaze[0].damage} is up to 50`);
});

test("turned away, his glare is avoided (ticks 4328-4331)", (t) => {
  const { f, until } = fighting(t);
  until("The Jormungand gazes upon you!");
  // The player stops fighting and turns his back (a combat reset clears the faced tile, and
  // auto-retaliate would turn him back to his attacker), held through the three ticks to the answer.
  f.player.setAutoRetaliate(false);
  f.player.getCombat().reset();
  for (let i = 0; i < 3; i++) {
    const at = f.player.getLocation();
    f.player.setPositionToFace(new core.Location(at.getX(), at.getY() + 1, at.getZ()));
    ticks(1);
  }
  assert.ok(said(f, "You avoid the gaze of the Jormungand!"));
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.MAGIC), 99, "nothing was drained");
});

test("killed between his gaze and its answer, the Jormungand drains and hurts nobody", (t) => {
  const { f, jorm, until, hits } = fighting(t);
  until("The Jormungand gazes upon you!");
  jorm.setHitpoints(0); // he dies in the three ticks before the answer
  ticks(3);
  assert.ok(!said(f, "The gaze of the Jormungand drains you!"), "no drain line");
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.MAGIC), 99, "nothing was drained");
  assert.deepEqual(hits.filter((hit) => hit.after?.includes("drains you")), [], "no gaze hit");
});

test("a player who dies in the stone is let go at once: no stone pose after the death", (t) => {
  const { f, until } = fighting(t);
  until("The Jormungand entombs you in stone!", 90);
  ticks(1); // the stone closes
  const poses = [];
  const perform = f.player.performAnimation.bind(f.player);
  f.player.performAnimation = (animation) => {
    if ([8504, 8505].includes(animation?.getId?.())) poses.push(animation.getId());
    return perform(animation);
  };
  f.player.setHitpoints(0);
  ticks(3);
  assert.deepEqual(poses, [], "the stone sends no pose over the death");
});

// Wiki walkthrough: "the stone will violently break, dealing over 40 damage" (infobox max hit "50+ (Bind attack)").
test("his stone entombs the player, five struggles free them, and left alone it explodes for over 40 (ticks 4303-4371)", (t) => {
  const { f, jorm, until, hits } = fighting(t);
  until("The Jormungand entombs you in stone!", 90);
  ticks(1); // the stone closes this tick: the first struggle counts next tick, as recorded
  // Clicks to walk, one per tick, are struggles (the recording's 4367-4371).
  for (let i = 0; i < 5; i++) {
    PM.emitCustomEvent("player:world-input", { player: f.player, packet: { type: "move" }, handled: false });
    ticks(1);
    jorm.setHitpoints(100000);
    f.player.setHitpoints(990);
  }
  assert.ok(said(f, "You manage to escape from the stone!"), "the fifth struggle frees them");
  // The next bind, left unstruggled, explodes on its twelfth tick (the first bind's fate, tick 4315).
  const entombed = f.messages.filter((m) => m.includes("entombs you in stone")).length;
  for (let i = 0; i < 200 && f.messages.filter((m) => m.includes("entombs you in stone")).length <= entombed; i++) {
    ticks(1);
    jorm.setHitpoints(100000);
    f.player.setHitpoints(990);
  }
  assert.ok(f.messages.filter((m) => m.includes("entombs you in stone")).length > entombed, "he binds them again");
  ticks(13);
  assert.ok(said(f, "The stone around you violently explodes!"));
  const blast = hits.filter((hit) => hit.after?.includes("violently explodes"));
  assert.equal(blast.length, 1, "one explosion hit");
  assert.ok(blast[0].damage > 40 && blast[0].damage <= 50, `explosion hit ${blast[0].damage} is over 40`);
});

// rsprox-1768 ticks 3464-3674: in the copy of Rellekka the Fremennik Warriors, Thorvald and Koschei swing at the
// basilisks about them and the basilisks swing back. Brundt's cry at stage 80 takes the player back in (the parity
// test's entry); here the engine's own NPC-against-NPC combat runs it: targets are taken and blows land.
test("market fight: the allies and the basilisks attack each other in the live engine", (t) => {
  const f = actor(t, 80);
  f.player.setLocation(new core.Location(2659, 3669, 0));
  f.player.setHitpoints(100000);
  f.player.setAutoRetaliate(false); // the player strikes nothing: every blow on a basilisk is an ally's
  // The line as the dialogue runner hands it to the line hooks: the step it plays and its text.
  const text = "Basilisks in the market! Basilisks in the market!";
  const step = { type: "line", speaker: "Brundt the Chieftain", npc: text };
  const cry = { player: f.player, npcId: core.NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_6, step, text, handled: false };
  PM.emitCustomEvent("npc-dialogue:line", cry);
  assert.equal(typeof cry.after, "function", "the cry leads back into the fight");
  cry.after();
  ticks(5);
  assert.ok(f.player.getArea()?.isMulti?.(), "the player is in the multi-combat copy");
  const allyIds = new Set([9276, 9277, 9280, 9281]);
  const foeIds = new Set([9283, 9284, 9285, 9286, 9287, 9288]);
  const npcs = () => core.NPC.ownedBy(f.player);
  const allies = npcs().filter((npc) => allyIds.has(npc.getId()));
  const foes = npcs().filter((npc) => foeIds.has(npc.getId()));
  assert.ok(allies.length >= 10 && foes.length >= 12, "the allies and the basilisks stand in the copy");
  const brundt = npcs().find((npc) => npc.getId() === 9278);
  assert.ok(brundt, "Brundt fights beside the player");
  const brundtHp = brundt.getHitpoints();
  const full = new Map([...allies, ...foes].map((npc) => [npc, npc.getHitpoints()]));
  let allyOnFoe = false, foeOnAlly = false;
  for (let i = 0; i < 30 && !(allyOnFoe && foeOnAlly); i++) {
    ticks(1);
    f.player.setHitpoints(100000);
    allyOnFoe ||= allies.some((ally) => foeIds.has(ally.getCombat().getTarget()?.getId?.()));
    foeOnAlly ||= foes.some((foe) => allyIds.has(foe.getCombat().getTarget()?.getId?.()));
  }
  assert.ok(allyOnFoe, "an ally takes a basilisk for its target");
  assert.ok(foeOnAlly, "a basilisk takes an ally for its target");
  for (let i = 0; i < 30 && ![...full].some(([npc, hp]) => foeIds.has(npc.getId()) && npc.getHitpoints() < hp); i++) {
    ticks(1);
    f.player.setHitpoints(100000);
  }
  assert.ok([...full].some(([npc, hp]) => foeIds.has(npc.getId()) && npc.getHitpoints() < hp), "an ally's blow lands on a basilisk");
  assert.equal(brundt.getHitpoints(), brundtHp, "Brundt is not struck");

  // An ally's kill, by the engine's own combat: every basilisk an ally is fighting is held at 1 hitpoint, so the
  // first blow that lands kills one. No credit (the recording's ally kills left varbit 9466 where it stood), and a
  // new basilisk two ticks after its death animation (basilisk_death 1548 at 3498, the next one in at 3500).
  const alive = (ids) => npcs().filter((npc) => ids.has(npc.getId()) && npc.getHitpoints() > 0);
  const marked = (fighters, ids) => fighters().map((npc) => npc.getCombat().getTarget())
    .filter((target) => ids.has(target?.getId?.()) && target.getHitpoints() > 0);
  /** Ticks until one NPC in `marks()` dies, holding each at 1 hitpoint; that NPC. */
  const killOne = (marks) => {
    for (let i = 0; i < 200; i++) {
      const held = marks();
      for (const mark of held) if (mark.getHitpoints() > 1) mark.setHitpoints(1);
      ticks(1);
      f.player.setHitpoints(100000);
      const dead = held.find((npc) => npc.getHitpoints() === 0);
      if (dead) return dead;
    }
    return null;
  };
  const knownFoes = new Set(npcs().filter((npc) => foeIds.has(npc.getId())));
  const victim = killOne(() => marked(() => alive(allyIds), foeIds));
  assert.ok(victim && foeIds.has(victim.getId()), "an ally's blow kills a basilisk");
  let reinforcement = null;
  for (let i = 0; i < 6 && !reinforcement; i++) {
    ticks(1);
    f.player.setHitpoints(100000);
    reinforcement = npcs().find((npc) => foeIds.has(npc.getId()) && !knownFoes.has(npc));
  }
  assert.ok(reinforcement, "a new basilisk comes in after it");
  assert.equal(f.player.getAttribute("quest.the_fremennik_exiles.basilisk-kills") ?? 0, 0, "the ally's kill earns the player nothing");
  assert.ok(!f.messages.some((m) => m.startsWith("You have defeated")), "no progress line for an ally's kill");

  // A basilisk's kill of an ally: a new one comes in at (2629, 3681), as the recording's did at tick 3534.
  const knownAllies = new Set(npcs().filter((npc) => allyIds.has(npc.getId())));
  const fallen = killOne(() => marked(() => alive(foeIds), allyIds));
  assert.ok(fallen && allyIds.has(fallen.getId()), "a basilisk's blow kills an ally");
  let newcomer = null;
  for (let i = 0; i < 6 && !newcomer; i++) {
    ticks(1);
    f.player.setHitpoints(100000);
    newcomer = npcs().find((npc) => allyIds.has(npc.getId()) && !knownAllies.has(npc));
  }
  assert.ok(newcomer, "a new ally comes in for the fallen one");
  const at = f.player.getArea().toSource(newcomer.getSpawnPosition());
  assert.deepEqual([at.getX(), at.getY()], [2629, 3681], "he comes in on the recorded tile");
});
