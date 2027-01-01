/** An item and how many of it (RuneLite's ItemStack). */
export class ItemStack {
    constructor(
        private readonly id: number,
        private readonly quantity: number,
    ) {}

    getId(): number {
        return this.id;
    }

    getQuantity(): number {
        return this.quantity;
    }
}
