/** RuneLite's `net.runelite.api.HashTable`. */
export interface HashTable<T> extends Iterable<T> {
    get(hash: number): T | null;
}
