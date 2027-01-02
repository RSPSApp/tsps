/** RuneLite's `net.runelite.api.Deque`. */
export interface Deque<T> extends Iterable<T> {
    addLast(item: T): void;
    clear(): void;
}
