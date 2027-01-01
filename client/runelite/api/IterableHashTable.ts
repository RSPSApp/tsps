import type { HashTable } from "./HashTable";

/** RuneLite's `net.runelite.api.IterableHashTable`. */
export interface IterableHashTable<T> extends HashTable<T> {
    put(node: T, hash: number): void;
}
