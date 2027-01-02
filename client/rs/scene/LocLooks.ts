import {
    PRIF_GAUNTLET_FLOOR_TILE_01, PRIF_GAUNTLET_FLOOR_TILE_01_HIT, PRIF_GAUNTLET_FLOOR_TILE_01_HIT_HM,
    PRIF_GAUNTLET_FLOOR_TILE_01_HM, PRIF_GAUNTLET_FLOOR_TILE_01_WARNING, PRIF_GAUNTLET_FLOOR_TILE_01_WARNING_HM,
} from "../../runelite/api/gameval/ObjectID";

/**
 * Floor tiles a fight keeps recolouring by changing the object: the Hunllef's, plain, warning and
 * hurting. Rebuilding an instance's objects takes seconds in a lit maze, longer than the warning
 * lasts, so an instance scene holds every look of these tiles and a change only picks one.
 */
const LOOKS: readonly (readonly number[])[] = [
    [PRIF_GAUNTLET_FLOOR_TILE_01, PRIF_GAUNTLET_FLOOR_TILE_01_WARNING, PRIF_GAUNTLET_FLOOR_TILE_01_HIT],
    [PRIF_GAUNTLET_FLOOR_TILE_01_HM, PRIF_GAUNTLET_FLOOR_TILE_01_WARNING_HM, PRIF_GAUNTLET_FLOOR_TILE_01_HIT_HM],
];
const byId = new Map(LOOKS.flatMap((looks) => looks.map((id) => [id, looks] as const)));

/** The looks a floor tile changes between, this id among them, or undefined for any other object. */
export function locLooks(locId: number): readonly number[] | undefined {
    return byId.get(locId);
}
