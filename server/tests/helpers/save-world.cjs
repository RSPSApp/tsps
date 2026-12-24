// A server process on the SQLite saves at PLAYER_SAVE_DATABASE_PATH, for player-save-unused-attributes.test.cjs.
// argv[2]: { register: [[key, default?, options?]], name, at: [x, y, z], set: { key: value }, saves }. Logs the player in and saves them.
const { Server } = require("../../dist/Server");
Server.installProductionPathResolver();
const { Player } = require("../../dist/game/entity/impl/player/Player");
const { Location } = require("../../dist/game/model/Location");
const { PlayerSave } = require("../../dist/game/entity/impl/player/persistence/PlayerSave");

const { register, name, at, set = {}, saves = 1 } = JSON.parse(process.argv[2]);
let persistence = null;
require("../../plugins/persistence/SqlitePlayerPersistence.plugin").register({
  getSkillManager: () => require("../../dist/game/content/skill/SkillManager").SkillManager,
  setPlayerPersistence: (backend) => { persistence = backend; },
  log() {},
});

(async () => {
  for (const entry of register) PlayerSave.persistAttribute(...entry);
  const player = new Player(null);
  player.setUsername(name);
  const save = persistence.load(name);
  if (save) save.applyToPlayer(player);
  else PlayerSave.applyAttributeDefaults(player);
  const loaded = Object.fromEntries(register.map(([key]) => [key, player.getAttribute(key)]));
  const displaced = Object.fromEntries(register.map(([key]) => [key, PlayerSave.displacedAttribute(player, key)]).filter(([, value]) => value !== undefined));
  if (at) player.setLocation(new Location(...at));
  for (const [key, value] of Object.entries(set)) player.setAttribute(key, value);
  for (let i = 0; i < saves; i++) {
    persistence.save(player, "autosave");
    await persistence.flush();
  }
  const row = persistence.database.prepare("SELECT save_json AS json FROM player_saves WHERE username = ?").get(name);
  process.stdout.write(`\nRESULT ${JSON.stringify({
    loaded, displaced, saved: JSON.parse(row.json).attributes, places: JSON.parse(row.json).attributePlaces ?? null, bytes: row.json.length,
  })}\n`, () => process.exit(0));
})().catch((error) => { console.error(error); process.exit(1); });
