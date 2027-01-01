/**
 * RuneLite's VarbitChanged, posted as soon as a varp changes, whether the server or a client
 * script wrote it. Each varbit whose value changed gets an event, in id order. The varp itself
 * (`getVarbitId()` -1) only gets one when a changed bit belongs to no varbit.
 */
export class VarbitChanged {
    constructor(
        private readonly varpId: number,
        private readonly varbitId: number,
        private readonly value: number | bigint,
    ) {}

    getVarpId(): number {
        return this.varpId;
    }

    /** -1 when this is about the whole varp. */
    getVarbitId(): number {
        return this.varbitId;
    }

    /** The varbit's value, or the varp's. A 64-bit varp gives its low 32 bits. */
    getValue(): number {
        return typeof this.value === "bigint" ? Number(BigInt.asIntN(32, this.value)) : this.value;
    }

    getLongValue(): bigint {
        return BigInt(this.value);
    }
}
