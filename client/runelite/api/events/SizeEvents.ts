/** The game changed between the fixed and a resizable layout. */
export class ResizeableChanged {
    constructor(private readonly resized: boolean) {}

    isResized(): boolean {
        return this.resized;
    }
}

/** The canvas has another size. */
export class CanvasSizeChanged {}
