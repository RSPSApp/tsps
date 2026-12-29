/** What examining a ship says, by world entity config; the cache has the names, not these. From the recordings. */
const SHIP_EXAMINES: ReadonlyMap<number, string> = new Map([
    [13, "Pining for Plunder."], // The Bark of the Bight
    [14, "Any more would be cheating."], // Four of a Kind
]);

/** A ship nobody has recorded gets the line any unwritten examine gets. */
export function shipExamineText(configId: number): string {
    return SHIP_EXAMINES.get(configId) ?? "It's nothing special.";
}
