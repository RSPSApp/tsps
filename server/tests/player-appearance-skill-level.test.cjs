// Run after `yarn build`: node --test tests/player-appearance-skill-level.test.cjs
// The appearance block's skill level: the client's right-click shows "(skill-N)" for a non-zero
// value and the combat level for 0 (RSProt PlayerAvatarExtendedInfo.setSkillLevel: "Set to 0 to
// render combat level instead"). Only a skill total world (world type bit 1 << 7, RuneLite
// WorldType.SKILL_TOTAL) shows total levels.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { GameConstants } = require("../dist/game/GameConstants");
const { appearanceSkillLevel, PlayerSession, SKILL_TOTAL_WORLD_FLAG } = require("../dist/net/PlayerSession");
const { createPlayerSyncState } = require("../dist/net/protocol/ClientProtocol");
const { SharedAppearances } = require("../dist/net/SharedAppearances");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Animation } = require("../dist/game/model/Animation");
const { Direction } = require("../dist/game/model/Direction");
const { Flag } = require("../dist/game/model/Flag");
const { Location } = require("../dist/game/model/Location");

const player = { getSkillManager: () => ({ getTotalLevel: () => 1750, getCombatLevel: () => 126 }) };

test("an ordinary world sends a skill level of 0, so players show their combat level", (t) => {
  const type = GameConstants.WORLD_TYPE;
  t.after(() => { GameConstants.WORLD_TYPE = type; });
  GameConstants.setWorldType({ flags: 0 });
  assert.equal(appearanceSkillLevel(player), 0);
  GameConstants.setWorldType({ flags: 1 << 11 }); // a Hardcore world is not a skill total world
  assert.equal(appearanceSkillLevel(player), 0);
});

test("a skill total world sends the total level", (t) => {
  const type = GameConstants.WORLD_TYPE;
  t.after(() => { GameConstants.WORLD_TYPE = type; });
  GameConstants.setWorldType({ flags: SKILL_TOTAL_WORLD_FLAG });
  assert.equal(appearanceSkillLevel(player), 1750);
});

test("a newly visible player sends their retained angle without repeating it on later ticks", () => {
  const observerSession = new PlayerSession(null);
  const watcher = new Player(observerSession, new Location(3200, 3200, 0));
  watcher.setIndex(1);
  observerSession.setPlayer(watcher);
  const sync = createPlayerSyncState(1, { x: 3200, y: 3200, level: 0 });
  observerSession.playerSyncState = sync;
  const actor = new Player(null, new Location(3201, 3200, 0));
  actor.setIndex(2);
  actor.setUsername("visibleactor");

  actor.setPositionToFace(new Location(3202, 3202, 0));
  const turned = observerSession.createPlayerView(actor).faceDirection;
  assert.equal(turned, 1176, "a precise non-compass angle");
  actor.resetUpdating();
  actor.performAnimation(new Animation(624));
  const first = observerSession.createPlayerView(actor);
  assert.equal(first.faceDirection, turned);
  assert.equal(first.animation.id, 624);

  sync.lastTiles.set(2, { x: 3201, y: 3200, level: 0 });
  assert.equal(observerSession.createPlayerView(actor).faceDirection, undefined);
  actor.setPositionToFace(new Location(3201, 3201, 0));
  assert.equal(observerSession.createPlayerView(actor).faceDirection, 1024, "known players still turn normally");
  actor.resetUpdating();
  sync.lastTiles.delete(2);
  assert.equal(observerSession.createPlayerView(actor).faceDirection, 1024, "a returning player gets a fresh heading");

  actor.setWalkingDirection(Direction.WEST);
  actor.resetUpdating();
  assert.equal(observerSession.createPlayerView(actor).faceDirection, 512, "the last step beats an older face target");
  actor.setMobileInteraction(watcher);
  watcher.setLocation(new Location(3202, 3200, 0));
  assert.equal(observerSession.createPlayerView(actor).faceDirection, 1536, "a moving interaction target takes precedence");
});

test("player sync shows the override and also sends the item actually worn", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  await CachePipeline.initialize();
  const { Equipment, Item, ItemIdentifiers } = PluginManager.getCoreApi();
  const channel = { isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const actor = new Player(session);
  actor.setUsername("appearance");
  const weapon = ItemIdentifiers.ABYSSAL_WHIP;
  const ring = ItemIdentifiers.RING_OF_RECOIL;
  actor.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(weapon));
  actor.getEquipment().setItem(Equipment.RING_SLOT, new Item(ring));
  actor.setDisplayedEquipment({ [Equipment.WEAPON_SLOT]: -1, [Equipment.RING_SLOT]: -1 });

  const { appearance } = session.createPlayerView(actor, true);
  let offset = 3;
  const readSlot = () => {
    if (appearance[offset] === 0) {
      offset++;
      return 0;
    }
    const value = appearance.readUInt16BE(offset);
    offset += 2;
    return value;
  };
  const displayed = Array.from({ length: 12 }, readSlot);
  const worn = Array.from({ length: 12 }, readSlot);
  assert.equal(displayed[Equipment.WEAPON_SLOT], 0);
  assert.equal(worn[Equipment.WEAPON_SLOT], weapon + 2048);
  assert.equal(appearance.readInt32BE(appearance.length - 8), ring);

  const loginAppearance = new ClientConnection(channel).getPlayerAppearance(actor);
  assert.equal(loginAppearance.equip[Equipment.WEAPON_SLOT], weapon);
  assert.equal(loginAppearance.equip[Equipment.RING_SLOT], ring);
});

test("a watcher is resent a known player's appearance only when it changes, and a new player on the same index gets their own", () => {
  const session = new PlayerSession(null);
  const watcher = new Player(session, new Location(3200, 3200, 0));
  watcher.setIndex(1);
  session.setPlayer(watcher);
  session.playerSyncState = createPlayerSyncState(1, { x: 3200, y: 3200, level: 0 });
  session.playerSyncState.lastTiles.set(2, { x: 3201, y: 3200, level: 0 }); // already in view
  const visitor = (name) => {
    const actor = new Player(null, new Location(3201, 3200, 0));
    actor.setIndex(2);
    actor.setUsername(name);
    actor.resetUpdating();
    return actor;
  };
  const block = (actor) => session.createPlayerView(actor).appearance;
  const first = visitor("firstactor");
  const known = block(first);
  assert.ok(known?.length > 0, "an appearance block");
  assert.equal(block(first), known, "nothing changed: the same block");
  first.getUpdateFlag().flag(Flag.APPEARANCE);
  assert.notEqual(block(first), known, "changed: built again");
  const second = visitor("secondactor");
  assert.notDeepEqual(block(second), block(first), "the next player with that index has their own name in it");
});

test("while a tick's frames are sent everyone gets the same appearance block, and the next tick its own", () => {
  const viewer = (index) => {
    const session = new PlayerSession(null);
    const player = new Player(session, new Location(3200, 3200, 0));
    player.setIndex(index);
    session.setPlayer(player);
    session.playerSyncState = createPlayerSyncState(index, { x: 3200, y: 3200, level: 0 });
    return session;
  };
  const [one, two] = [viewer(1), viewer(2)];
  const actor = new Player(null, new Location(3201, 3200, 0));
  actor.setIndex(3);
  actor.setUsername("sharedactor");
  const seen = [];
  SharedAppearances.during(() => { for (const session of [one, two]) seen.push(session.createPlayerView(actor)); });
  assert.equal(seen[1].appearance, seen[0].appearance, "encoded once");
  assert.ok(seen.every((view) => view.appearanceDirty), "and sent to both");
  two.playerSyncState.lastTiles.set(3, { x: 3201, y: 3200, level: 0 });
  actor.resetUpdating();
  assert.equal(two.createPlayerView(actor).appearance, seen[0].appearance, "the second viewer remembers it as sent");
  actor.setUsername("renamedactor");
  actor.getUpdateFlag().flag(Flag.APPEARANCE);
  SharedAppearances.during(() => assert.notDeepEqual(one.createPlayerView(actor).appearance, seen[0].appearance));
});
