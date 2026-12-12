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
const { PlayerSession, appearanceSkillLevel, SKILL_TOTAL_WORLD_FLAG } = require("../dist/net/PlayerSession");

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

test("player sync shows the override and also sends the item actually worn", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  await CachePipeline.initialize();
  const { Player, Equipment, Item, ItemIdentifiers } = PluginManager.getCoreApi();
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
