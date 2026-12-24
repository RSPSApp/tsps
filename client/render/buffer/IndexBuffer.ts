/**
 * A growable list of int32 vertex indices in one Int32Array.
 *
 * SceneBuffer pushed every index of a map square onto a JS array: 8 bytes an element in V8
 * without pointer compression and in JavaScriptCore, and every growth left the old backing
 * store as garbage. Here an index is 4 bytes, the array doubles, and get/push allocate nothing.
 */
export class IndexBuffer {
    private array: Int32Array;
    private count = 0;

    constructor(capacity = 1024) {
        this.array = new Int32Array(Math.max(16, capacity | 0));
    }

    get length(): number {
        return this.count;
    }

    /** Shortens the list (or empties it with 0); it never grows this way. */
    set length(length: number) {
        if (!Number.isInteger(length) || length < 0 || length > this.count) {
            throw new RangeError(`IndexBuffer can only be shortened, not set to ${length}`);
        }
        this.count = length;
    }

    get(index: number): number {
        return this.array[index];
    }

    push(index: number): void {
        if (this.count === this.array.length) this.grow(1);
        this.array[this.count++] = index;
    }

    push3(a: number, b: number, c: number): void {
        if (this.count + 3 > this.array.length) this.grow(3);
        const array = this.array, at = this.count;
        array[at] = a;
        array[at + 1] = b;
        array[at + 2] = c;
        this.count = at + 3;
    }

    /** Appends `source`, adding `delta` to every index. */
    appendRebased(source: ArrayLike<number>, delta: number): void {
        const length = source.length;
        if (this.count + length > this.array.length) this.grow(length);
        const array = this.array;
        let at = this.count;
        for (let i = 0; i < length; i++) array[at++] = source[i] + delta;
        this.count = at;
    }

    /** The indices held, as a view that the next push may leave stale. */
    view(start = 0, end = this.count): Int32Array {
        return this.array.subarray(start, Math.min(end, this.count));
    }

    /** A copy of the indices held (or of [start, end)), sized exactly, to keep or transfer. */
    slice(start = 0, end = this.count): Int32Array {
        return this.array.slice(start, Math.min(end, this.count));
    }

    toArray(): number[] {
        return Array.from(this.view());
    }

    private grow(extra: number): void {
        const next = new Int32Array(Math.max(this.array.length * 2, this.count + extra));
        next.set(this.array.subarray(0, this.count));
        this.array = next;
    }
}
