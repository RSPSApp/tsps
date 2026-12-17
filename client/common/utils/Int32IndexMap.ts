/**
 * Int32 key to non-negative int index, held in two Int32Arrays (open addressing, linear probing).
 *
 * VertexBuffer looks up three hashed vertex keys per face. In a Map those keys, being full 32-bit
 * hashes, are boxed as heap numbers on every get and set, and the table reallocates as it grows:
 * about a third of the garbage a dense map square's build made. Here a lookup allocates nothing.
 * It answers exactly as a Map<number, number> would for get, set, has, clear and keys.
 */
export class Int32IndexMap {
    private static readonly EMPTY = -1;
    private keyTable: Int32Array;
    private valueTable: Int32Array;
    private mask: number;
    size = 0;

    constructor(capacity = 64) {
        let length = 16;
        while (length < capacity * 2) length <<= 1;
        this.keyTable = new Int32Array(length);
        this.valueTable = new Int32Array(length).fill(Int32IndexMap.EMPTY);
        this.mask = length - 1;
    }

    private slot(key: number): number {
        let slot = Math.imul(key, 0x9e3779b1) & this.mask;
        for (;;) {
            const value = this.valueTable[slot];
            if (value === Int32IndexMap.EMPTY || this.keyTable[slot] === key) return slot;
            slot = (slot + 1) & this.mask;
        }
    }

    get(key: number): number | undefined {
        const value = this.valueTable[this.slot(key | 0)];
        return value === Int32IndexMap.EMPTY ? undefined : value;
    }

    has(key: number): boolean {
        return this.valueTable[this.slot(key | 0)] !== Int32IndexMap.EMPTY;
    }

    set(key: number, value: number): this {
        if (!Number.isInteger(value) || value < 0 || value > 0x7fffffff) {
            throw new RangeError(`Int32IndexMap holds indices 0..2^31-1, not ${value}`);
        }
        key |= 0;
        let slot = this.slot(key);
        if (this.valueTable[slot] === Int32IndexMap.EMPTY) {
            if ((this.size + 1) * 2 > this.valueTable.length) {
                this.grow();
                slot = this.slot(key);
            }
            this.size++;
            this.keyTable[slot] = key;
        }
        this.valueTable[slot] = value;
        return this;
    }

    /** Empties the map and keeps its tables, so a buffer built again does not reallocate them. */
    clear(): void {
        if (this.size === 0) return;
        this.valueTable.fill(Int32IndexMap.EMPTY);
        this.size = 0;
    }

    *keys(): IterableIterator<number> {
        for (let slot = 0; slot < this.valueTable.length; slot++) {
            if (this.valueTable[slot] !== Int32IndexMap.EMPTY) yield this.keyTable[slot];
        }
    }

    private grow(): void {
        const keys = this.keyTable, values = this.valueTable;
        this.keyTable = new Int32Array(keys.length * 2);
        this.valueTable = new Int32Array(values.length * 2).fill(Int32IndexMap.EMPTY);
        this.mask = this.valueTable.length - 1;
        for (let slot = 0; slot < values.length; slot++) {
            if (values[slot] === Int32IndexMap.EMPTY) continue;
            const target = this.slot(keys[slot]);
            this.keyTable[target] = keys[slot];
            this.valueTable[target] = values[slot];
        }
    }
}
