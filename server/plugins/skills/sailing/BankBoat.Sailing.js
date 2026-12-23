// The bank boat in the Barracuda Belt (OSRS Wiki, Bank boat 15422415): a ship that never moves, with
// its banker aboard, whose bank is used from the deck of the player's own boat. Nobody boards it. Its
// place, scene and banker are as recorded (rsprox 3863); its Bank options open the bank as any do.
const StaticShips = require("./StaticShips.Sailing");

const SHIP = "bank_boat";

function spawnBoat() {
  if (StaticShips.all().some((ship) => ship.id === SHIP)) return;
  const { angle } = StaticShips.definitions.get(SHIP);
  StaticShips.spawn(SHIP, { angle });
}

module.exports = {
  SHIP,
  spawnBoat,
  register(api) {
    StaticShips.attach(api);
    api.onServerStartup(spawnBoat);
  },
};
