/**
 * The Blood Moon Rises: the ways through Castle Drakan (CASTLE_DOOR_TRANSITIONS), one entry per door half, stair and
 * portal and side.
 *
 * Every room is an instance of its own, and a door carries the player to its other end. rsprox 4288 is a whole run
 * through the castle (ticks 3053-14347), and its 214 door trips all follow one rule: the player uses a door half from
 * the tile in front of it and arrives on the tile in front of the matching half at the other end, west half to west
 * half (south to south), facing away from that door. A door is therefore written down once, with both ends, and the
 * tiles follow from the side of the door its room lies on. Both halves of a double door work (Wiki quick guide: "either
 * of the north doors"). A row marked "not recorded" is a door the player of that recording never used; its ends come
 * from the same rule.
 */
module.exports = function castleDoors(I) {
  const CASTLE_ROOM = Object.freeze({
    LOBBY: 1, DINING: 2, THRONE: 3, SOUTH_OF_THRONE: 4, EAST_STAIR_GROUND: 5, STORAGE: 6,
    STUDY: 7, WEST_DINING: 8, THRONE_STORAGE: 9, LARDER: 10, KITCHEN: 11, GALLERY_HALL: 12,
    GALLERY: 13, CHAPEL_LIBRARY: 14, WEST_CHAPEL: 15, BOTTLE_ROOM: 16, NORTH_CHAPEL: 17,
    UPPER_SOUTH_HALL: 18, ABOVE_STUDY: 19, BEDROOM: 20, ORNATE_KNIFE: 21,
    EAST_STAIR_FIRST: 22, VANESCULA_STUDY: 23, VANESCULA_CHAMBER: 24, EMBLEM_ROOM: 25,
    RANIS_PARLOUR: 26, CRESCENT_ROOM: 27, EXPLOSIVE_ROOM: 28, IVAN_ROOM: 29,
    SERVANTS_QUARTERS: 30, EXPLOSIVE_HALL: 31, SECRET_ROOM: 32, SMALL_HALL: 33,
    NORTH_LOBBY_HALL: 34, VANESCULA_HALL: 35, RANIS_HALL: 36, VENATOR_ROOM: 37,
    DISPLAY_ROOM: 38, VENATOR_PUZZLE: 39, SOLID_KEY_ROOM: 40, SOLID_DOOR_STORAGE: 41,
    LABORATORY: 42, STOCKPILE_STORAGE: 43, VENATOR_LIBRARY: 44, SOLID_DOOR_HALL: 45,
    GUEST_STORAGE: 46, BASEMENT_HALL: 48, BASEMENT_VENATOR: 49, BASEMENT_STORAGE: 50,
    BASEMENT_PRISON: 51,
  });
  const R = CASTLE_ROOM;

  // The rooms with a floor above them on the same tiles; every other upstairs room has tiles of its own on plane 0.
  const TWO_PLANES = [R.LOBBY, R.DINING, R.THRONE];
  // Which side of its door the room lies on: the step from the door to the tile in front of it, and the way the player
  // faces after coming out of it (varbit 15500).
  const SIDES = { N: [0, 1, 0], E: [1, 0, 2], S: [0, -1, 4], W: [-1, 0, 6] };

  // [room, floor, side, west or south half [loc, x, y], other half], twice; then what a room asks before it lets the
  // player out that way.
  const DOORS = [
    [[R.THRONE, 1, "E", [61572, 2304, 7391], [61573, 2304, 7392]],
      [R.DINING, 1, "W", [61577, 2358, 7365], [61572, 2358, 7366]]],
    [[R.THRONE, 1, "N", [61586, 2309, 7386], [61587, 2310, 7386]],
      [R.SOUTH_OF_THRONE, 1, "S", [61587, 2327, 7391], [61586, 2328, 7391]]],
    [[R.THRONE, 1, "S", [61576, 2309, 7397], [61573, 2310, 7397]],
      [R.STUDY, 1, "N", [61577, 2357, 7380], [61576, 2358, 7380]]],
    [[R.KITCHEN, 1, "S", [61576, 2309, 7421]],
      [R.LARDER, 1, "N", [61577, 2361, 7393]]],
    [[R.LOBBY, 1, "N", [61586, 2314, 7360], [61587, 2315, 7360]],
      [R.WEST_DINING, 1, "S", [61587, 2330, 7398], [61586, 2331, 7398]]],
    // not recorded
    [[R.LOBBY, 1, "S", [61576, 2314, 7382], [61573, 2315, 7382]],
      [R.GALLERY_HALL, 1, "N", [61577, 2330, 7407], [61572, 2331, 7407]]],
    [[R.KITCHEN, 1, "N", [61577, 2314, 7403]],
      [R.WEST_DINING, 1, "S", [61572, 2325, 7398]]],
    [[R.KITCHEN, 1, "S", [61592, 2314, 7421]],
      [R.GALLERY_HALL, 1, "N", [61593, 2325, 7403]]],
    [[R.WEST_DINING, 1, "E", [61572, 2323, 7395]],
      [R.STORAGE, 1, "W", [61573, 2348, 7383]]],
    [[R.LOBBY, 1, "N", [61577, 2327, 7360], [61576, 2328, 7360]],
      [R.DINING, 1, "S", [61572, 2341, 7373], [61573, 2342, 7373]]],
    [[R.LOBBY, 1, "S", [61572, 2327, 7382], [61577, 2328, 7382]],
      [R.GALLERY_HALL, 1, "N", [61573, 2343, 7407], [61572, 2344, 7407]]],
    [[R.SOUTH_OF_THRONE, 1, "W", [61572, 2333, 7388]],
      [R.THRONE_STORAGE, 1, "E", [61573, 2344, 7395]]],
    [[R.DINING, 1, "E", [61586, 2336, 7370]],
      [R.WEST_DINING, 1, "W", [61587, 2339, 7395]]],
    [[R.GALLERY_HALL, 1, "W", [61592, 2343, 7416], [61593, 2343, 7417]],
      [R.GALLERY, 1, "E", [61593, 2370, 7370], [61592, 2370, 7371]]],
    [[R.THRONE_STORAGE, 1, "S", [61572, 2349, 7399]],
      [R.EAST_STAIR_GROUND, 1, "N", [61573, 2363, 7362]]],
    [[R.WEST_CHAPEL, 1, "E", [61572, 2369, 7384], [61577, 2369, 7385]],
      [R.GALLERY, 1, "W", [61573, 2388, 7365], [61572, 2388, 7366]],
      { [R.WEST_CHAPEL]: { requiresStory: "galleryHallwayEmblemPlaced" },
        [R.GALLERY]: { requiresStory: "galleryHallwayEmblemPlaced" } }],
    [[R.WEST_CHAPEL, 1, "S", [61577, 2371, 7396]],
      [R.NORTH_CHAPEL, 1, "N", [61572, 2372, 7409]],
      { [R.WEST_CHAPEL]: { requiresStory: "northChapelHallwayEmblemPlaced" },
        [R.NORTH_CHAPEL]: { requiresStory: "northChapelHallwayEmblemPlaced" } }],
    [[R.WEST_CHAPEL, 1, "W", [61590, 2373, 7391], [61591, 2373, 7392]],
      [R.BOTTLE_ROOM, 1, "E", [61591, 2379, 7392], [61590, 2379, 7393]]],
    [[R.BOTTLE_ROOM, 1, "W", [61590, 2388, 7383]],
      [R.CHAPEL_LIBRARY, 1, "E", [61591, 2392, 7363]]],
    [[R.UPPER_SOUTH_HALL, 2, "S", [61573, 2434, 7365]],
      [R.THRONE, 2, "N", [61572, 2306, 7386]]],
    [[R.ABOVE_STUDY, 2, "N", [61591, 2434, 7372]],
      [R.THRONE, 2, "S", [61590, 2306, 7397]]],
    [[R.UPPER_SOUTH_HALL, 2, "N", [61590, 2436, 7361]],
      [R.BEDROOM, 2, "S", [61591, 2452, 7365]]],
    [[R.SECRET_ROOM, 2, "W", [61572, 2438, 7419]],
      [R.SMALL_HALL, 2, "E", [61573, 2441, 7413]],
      { [R.SECRET_ROOM]: { key: I.FULL_MOON_KEY, keyName: "full moon key" } }],
    [[R.EXPLOSIVE_ROOM, 1, "N", [61573, 2439, 7384]],
      [R.EMBLEM_ROOM, 1, "S", [61572, 2455, 7381]]],
    // not recorded
    [[R.EXPLOSIVE_ROOM, 1, "S", [61584, 2441, 7389]],
      [R.SERVANTS_QUARTERS, 1, "N", [61585, 2438, 7394]]],
    [[R.SMALL_HALL, 2, "E", [61573, 2441, 7417]],
      [R.IVAN_ROOM, 2, "W", [61572, 2460, 7390]]],
    [[R.UPPER_SOUTH_HALL, 2, "N", [61572, 2442, 7361]],
      [R.ORNATE_KNIFE, 2, "S", [61577, 2452, 7373]]],
    [[R.EXPLOSIVE_ROOM, 1, "W", [61572, 2444, 7386]],
      [R.EXPLOSIVE_HALL, 1, "E", [61577, 2467, 7395]]],
    [[R.SMALL_HALL, 2, "W", [61626, 2445, 7418]],
      [R.NORTH_LOBBY_HALL, 2, "E", [61627, 2452, 7420]]],
    [[R.UPPER_SOUTH_HALL, 2, "W", [61577, 2446, 7364]],
      [R.EAST_STAIR_FIRST, 2, "E", [61572, 2457, 7362]]],
    [[R.VANESCULA_HALL, 2, "N", [61573, 2452, 7403]],
      [R.NORTH_LOBBY_HALL, 2, "S", [61576, 2466, 7422]]],
    [[R.NORTH_LOBBY_HALL, 2, "N", [61573, 2456, 7417], [61576, 2457, 7417]],
      [R.LOBBY, 2, "S", [61572, 2314, 7382], [61573, 2315, 7382]]],
    [[R.VANESCULA_HALL, 2, "N", [61576, 2468, 7407]],
      [R.VANESCULA_STUDY, 2, "S", [61573, 2474, 7372]],
      { [R.VANESCULA_HALL]: { requiresStory: "vanesculaEmblemPlaced" } }],
    [[R.NORTH_LOBBY_HALL, 2, "N", [61573, 2469, 7417], [61572, 2470, 7417]],
      [R.LOBBY, 2, "S", [61572, 2327, 7382], [61577, 2328, 7382]]],
    // not recorded
    [[R.NORTH_LOBBY_HALL, 2, "S", [61593, 2471, 7422]],
      [R.CRESCENT_ROOM, 2, "N", [61592, 2492, 7377]]],
    [[R.EXPLOSIVE_HALL, 1, "S", [61572, 2474, 7398], [61573, 2475, 7398]],
      [R.LOBBY, 2, "N", [61573, 2314, 7360], [61576, 2315, 7360]]],
    [[R.RANIS_PARLOUR, 2, "N", [61577, 2475, 7379]],
      [R.RANIS_HALL, 2, "S", [61576, 2485, 7405]],
      { [R.RANIS_HALL]: { requiresStory: "ranisParlourEmblemPlaced" } }],
    [[R.VANESCULA_STUDY, 2, "W", [61572, 2477, 7366]],
      [R.VANESCULA_CHAMBER, 2, "E", [61573, 2483, 7368]],
      { [R.VANESCULA_STUDY]: { requiresStory: "vanesculaStudyEmblemPlaced" } }],
    [[R.VANESCULA_HALL, 2, "W", [61572, 2477, 7409]],
      [R.RANIS_HALL, 2, "E", [61573, 2481, 7403]],
      { [R.VANESCULA_HALL]: { requiresStory: "ranisHallwayEmblemPlaced" },
        [R.RANIS_HALL]: { requiresStory: "ranisHallwayEmblemPlaced" } }],
    [[R.EXPLOSIVE_HALL, 1, "W", [61589, 2483, 7395]],
      [R.DINING, 2, "E", [61588, 2336, 7370]]],
    [[R.VENATOR_ROOM, 2, "S", [61573, 2487, 7422]],
      [R.RANIS_HALL, 2, "N", [61572, 2488, 7401]],
      { [R.RANIS_HALL]: { requiresStory: "ranisParlourEmblemPlaced" } }],
    [[R.SOLID_DOOR_HALL, 2, "E", [61591, 2499, 7400], [61590, 2499, 7401]],
      [R.DISPLAY_ROOM, 2, "W", [61590, 2510, 7379], [61591, 2510, 7380]]],
    [[R.SOLID_DOOR_HALL, 2, "W", [61575, 2503, 7400], [61574, 2503, 7401]],
      [R.LABORATORY, 2, "E", [61574, 2512, 7382], [61575, 2512, 7383]],
      { [R.SOLID_DOOR_HALL]: { consumesKey: true } }],
    [[R.DISPLAY_ROOM, 2, "N", [61588, 2506, 7363], [61589, 2507, 7363]],
      [R.GUEST_STORAGE, 2, "S", [61589, 2522, 7397], [61588, 2523, 7397]]],
    [[R.SOLID_DOOR_HALL, 2, "W", [61576, 2507, 7409]],
      [R.SOLID_DOOR_STORAGE, 2, "E", [61573, 2553, 7364]]],
    [[R.DISPLAY_ROOM, 2, "W", [61588, 2510, 7370], [61589, 2510, 7371]],
      [R.VENATOR_PUZZLE, 2, "E", [61589, 2515, 7367], [61588, 2515, 7368]]],
    [[R.VENATOR_PUZZLE, 2, "N", [61625, 2519, 7363]],
      [R.VENATOR_LIBRARY, 2, "S", [61577, 2551, 7387]],
      { [R.VENATOR_PUZZLE]: { requiresStory: "gibbousSpearDoorUnlocked" } }],
    [[R.LABORATORY, 2, "S", [61572, 2523, 7389], [61573, 2524, 7389]],
      [R.STOCKPILE_STORAGE, 2, "N", [61573, 2534, 7377], [61572, 2535, 7377]]],
    [[R.VENATOR_PUZZLE, 2, "N", [61590, 2525, 7363], [61591, 2526, 7363]],
      [R.SOLID_KEY_ROOM, 2, "S", [61591, 2540, 7374], [61590, 2541, 7374]]],
    [[R.BASEMENT_VENATOR, 1, "S", [61592, 2566, 7387]],
      [R.BASEMENT_HALL, 1, "N", [61593, 2570, 7365]]],
    [[R.BASEMENT_PRISON, 1, "N", [61585, 2566, 7394]],
      [R.BASEMENT_HALL, 1, "S", [61584, 2570, 7369]]],
    [[R.BASEMENT_VENATOR, 1, "S", [61593, 2575, 7387]],
      [R.BASEMENT_HALL, 1, "N", [61592, 2579, 7365]]],
    [[R.BASEMENT_PRISON, 1, "N", [61584, 2575, 7394]],
      [R.BASEMENT_HALL, 1, "S", [61585, 2579, 7369]]],
    [[R.BASEMENT_HALL, 1, "S", [61573, 2585, 7370]],
      [R.BASEMENT_STORAGE, 1, "N", [61572, 2588, 7380]]],
    [[R.THRONE, 2, "E", [61572, 2304, 7391], [61577, 2304, 7392]],
      [R.DINING, 2, "W", [61573, 2358, 7365], [61572, 2358, 7366]]],
    [[R.LOBBY, 2, "N", [61588, 2327, 7360], [61589, 2328, 7360]],
      [R.DINING, 2, "S", [61589, 2341, 7373], [61588, 2342, 7373]]],
  ];

  // Stairs and portals: [room, floor, option, loc, x, y, the tile it is used from, the way the player faces on arriving
  // there], twice. A null loc is a way with no loc back.
  const STAIRS = [
    [[R.STORAGE, 1, "Climb-up", 61602, 2339, 7383, [2341, 7383], 2],
      [R.EXPLOSIVE_ROOM, 1, "Climb-down", 61604, 2435, 7386, [2437, 7386], 2]],
    [[R.LOBBY, 1, "Climb-up", 61599, 2315, 7370, [2319, 7371], 2],
      [R.LOBBY, 2, "Climb-down", 61608, 2315, 7370, [2314, 7371], 6]],
    [[R.LOBBY, 2, "Climb-up", 61599, 2308, 7365, [2309, 7369], 0],
      [R.DISPLAY_ROOM, 2, "Climb-down", 61609, 2503, 7369, [2503, 7368], 4]],
    [[R.LOBBY, 2, "Climb-up", 61599, 2308, 7374, [2309, 7373], 4],
      [R.DISPLAY_ROOM, 2, "Climb-down", 61609, 2503, 7379, [2503, 7382], 0]],
    [[R.LOBBY, 1, "Climb-down", 61606, 2311, 7366, [2312, 7365], 4],
      [R.BASEMENT_HALL, 1, "Climb-up", 61600, 2564, 7362, [2565, 7366], 0]],
    // not recorded: the same stairs mirrored
    [[R.LOBBY, 1, "Climb-down", 61606, 2311, 7373, [2312, 7377], 0],
      [R.BASEMENT_HALL, 1, "Climb-up", 61600, 2564, 7369, [2565, 7368], 4]],
    [[R.NORTH_CHAPEL, 1, "Climb-up", 61602, 2385, 7403, [2386, 7405], 0],
      [R.RANIS_HALL, 2, "Climb-down", 61604, 2491, 7402, [2492, 7404], 0]],
    // the way up is not recorded
    [[R.EAST_STAIR_GROUND, 1, "Climb-up", 61602, 2363, 7369, [2363, 7368], 4],
      [R.EAST_STAIR_FIRST, 2, "Climb-down", 61604, 2459, 7371, [2459, 7370], 4]],
    // The passage behind the bookcase in Ivan's room; the way back is not recorded.
    [[R.IVAN_ROOM, 2, "Enter", 61615, 2455, 7386, [2454, 7387], null],
      [R.SECRET_ROOM, 2, "Enter", 61619, 2433, 7420, [2434, 7419], 3]],
    // The portals: not recorded. The way back from the guest storeroom is its gibbous moon door: the cache has no
    // portal at 2515, 7396, where Quest Helper marks one.
    [[R.ORNATE_KNIFE, 2, "Enter", 61771, 2450, 7372, [2450, 7371], null],
      [R.GUEST_STORAGE, 2, null, null, null, null, [2522, 7396], null], { [R.ORNATE_KNIFE]: { requiresStory: "gibbousGuestPortalOpened" } }],
    [[R.CHAPEL_LIBRARY, 1, "Enter", 61773, 2393, 7370, [2394, 7370], 2],
      [R.SERVANTS_QUARTERS, 1, "Enter", 61772, 2440, 7400, [2439, 7400], 6], { [R.CHAPEL_LIBRARY]: { requiresStory: "chapelPortalOpened" } }],
  ];

  const KEYS = new Map([
    [[61584, 61585], [I.NEW_MOON_KEY, "new moon key"]],
    [[61586, 61587], [I.HALF_MOON_KEY, "half moon key"]],
    [[61588, 61589], [I.GIBBOUS_MOON_KEY, "gibbous moon key"]],
    [[61590, 61591], [I.FULL_MOON_KEY, "full moon key"]],
    [[61592, 61593], [I.CRESCENT_MOON_KEY, "crescent moon key"]],
    [[61626, 61627], [I.GILDED_KEY, "gilded key"]],
    [[61574, 61575], [I.SOLID_KEY, "solid key"]],
  ].flatMap(([ids, key]) => ids.map((id) => [id, key])));

  const plane = (room, floor) => (floor === 2 && TWO_PLANES.includes(room) ? 1 : 0);
  const entries = [];
  /** Both directions of one way; `ways` are its [loc, x, y, front tile] at each end, in matching order. */
  function add(ends, asks = {}) {
    const passage = Object.freeze({ locs: [] });
    ends.forEach((end, index) => {
      const far = ends[1 - index];
      end.ways.forEach(([id, x, y, front], half) => {
        if (id === null) return;
        const [key, keyName] = KEYS.get(id) ?? [];
        const landing = far.ways[Math.min(half, far.ways.length - 1)][3];
        passage.locs.push(`${id}:${x},${y},${end.z}`);
        entries.push(Object.freeze({
          id, x, y, z: end.z, from: end.room, to: far.room, fromFloor: end.floor, toFloor: far.floor, action: end.action,
          front: [...front, end.z], landing: [...landing, far.z], facing: far.facing ?? undefined, key, keyName, passage, ...asks[end.room],
        }));
      });
    });
  }
  for (const [near, far, asks] of DOORS) {
    add([near, far].map(([room, floor, side, ...halves]) => {
      const [dx, dy, facing] = SIDES[side];
      return { room, floor, z: plane(room, floor), action: "Enter", facing, ways: halves.map(([id, x, y]) => [id, x, y, [x + dx, y + dy]]) };
    }), asks);
  }
  for (const [near, far, asks] of STAIRS) {
    add([near, far].map(([room, floor, action, id, x, y, front, facing]) =>
      ({ room, floor, z: plane(room, floor), action, facing, ways: [[id, x, y, front]] })), asks);
  }

  return { CASTLE_ROOM, CASTLE_DOOR_TRANSITIONS: Object.freeze(entries) };
};
