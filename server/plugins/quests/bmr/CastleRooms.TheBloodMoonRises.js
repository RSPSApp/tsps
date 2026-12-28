"use strict";

/**
 * Where the player has been in Castle Drakan and what is left there, for the castle's own map ("you can use your world map
 * to track where you've been and what you've done"), from rsprox.net recording 4288.
 *
 * castle_drakan_room_status_1..4 (varps 5632-5635) hold two bits for each room, in the order of castle_drakan_last_room:
 * 0 not been there, 1 been there and something is left, 2 nothing left. A room with nothing in it goes to 2 as it is entered;
 * the others go to 1, and to 2 on the tick what they hold is taken (EMPTIED_BY). Once 2, a room stays 2.
 * Accounts that had finished the castle log in with every room at 2 but 27, 30 and 47 (recordings 2, 4267-4270).
 */
const ROOM_STATUS_VARPS = Object.freeze([5632, 5633, 5634, 5635]);
const ROOMS_PER_VARP = 16;
const BEEN = 1, EMPTY = 2;

module.exports = function castleRooms(R) {
  /** What a room holds, and the line of recording 4288 where taking it empties the room. */
  const EMPTIED_BY = new Map([
    [R.LOBBY, "leaving it"], // 49186: done once the player is in the throne room and opens the map
    [R.DINING, "the emblem in the fireplace"], // 58493
    [R.THRONE, "the half moon key"], // 50128
    [R.SOUTH_OF_THRONE, "the small clock hand"], // 53080
    [R.STUDY, "the new moon key"], // 80586
    [R.LARDER, "what opens the kitchen's chest"], // 79888: done when the map is next opened after the chest. Ours: at the chest
    [R.KITCHEN, "the left half of the crest"], // 73188
    [R.GALLERY, "the crescent moon key"], // 68258
    [R.BOTTLE_ROOM, "the ancient symbol"], // 136241
    [R.ABOVE_STUDY, "the ancient shield"], // 150780
    [R.ORNATE_KNIFE, "the ornate knife"], // 100693
    [R.VANESCULA_STUDY, "the large clock hand"], // 56804
    [R.EMBLEM_ROOM, "the emblem in the crate"], // 55009
    [R.RANIS_PARLOUR, "the ornate skull"], // 123081
    [R.EXPLOSIVE_ROOM, "the explosive barrel"], // 62277
    [R.IVAN_ROOM, "the bookcase puzzle"], // 129486
    [R.SECRET_ROOM, "the full moon key"], // 129792
    [R.VENATOR_ROOM, "the emblem in the receptacle"], // 65746
    [R.DISPLAY_ROOM, "the gilded key"], // 124789
    [R.VENATOR_PUZZLE, "the ornate hourglass"], // 119965
    [R.SOLID_KEY_ROOM, "the solid key"], // 155332
    [R.LABORATORY, "the fourth potion in the basin"], // 159214
    [R.STOCKPILE_STORAGE, "the stockpile"], // 159967
    [R.VENATOR_LIBRARY, "the oddly weighted book"], // 109238
    [R.BASEMENT_VENATOR, "the right half of the crest"], // 78989
    [R.BASEMENT_PRISON, "the gibbous moon key"], // 82794
  ]);

  /** The four varps' values for `rooms`, { room: 1 or 2 }. */
  const values = (rooms) => ROOM_STATUS_VARPS.map((varp, index) => {
    let value = 0;
    for (let slot = 0; slot < ROOMS_PER_VARP; slot++) value |= ((rooms[index * ROOMS_PER_VARP + slot + 1] ?? 0) & 3) << (slot * 2);
    return [varp, value];
  });
  const entered = (rooms, room) => rooms[room] ? rooms : { ...rooms, [room]: EMPTIED_BY.has(room) ? BEEN : EMPTY };
  const emptied = (rooms, ...which) => ({ ...rooms, ...Object.fromEntries(which.map((room) => [room, EMPTY])) });
  return { EMPTIED_BY, values, entered, emptied };
};
