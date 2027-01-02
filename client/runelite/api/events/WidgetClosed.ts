/** An interface is about to close; its widgets can still be read. */
export class WidgetClosed {
    constructor(
        private readonly groupId: number,
        private readonly modalMode: number,
        private readonly unload: boolean,
    ) {}

    getGroupId(): number {
        return this.groupId;
    }

    /** One of `WidgetModalMode`. */
    getModalMode(): number {
        return this.modalMode;
    }

    /** False when the same interface opens again at once. */
    isUnload(): boolean {
        return this.unload;
    }
}
