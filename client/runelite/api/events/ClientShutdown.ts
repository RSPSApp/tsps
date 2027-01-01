/** The page is closing, the last moment to save something. A browser can bring the page back after it. */
export class ClientShutdown {
    /** RuneLite waits for the task before it closes. A browser doesn't, so what must be saved has to be saved in the handler. */
    waitFor(_task: Promise<unknown>): void {}
}
