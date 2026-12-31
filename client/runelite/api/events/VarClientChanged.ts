/** RuneLite's VarClientIntChanged: a client int variable was written, even with the value it had. */
export class VarClientIntChanged {
    constructor(private readonly index: number) {}

    getIndex(): number {
        return this.index;
    }
}

/** RuneLite's VarClientStrChanged: a client string variable was written, even with the value it had. */
export class VarClientStrChanged {
    constructor(private readonly index: number) {}

    getIndex(): number {
        return this.index;
    }
}
