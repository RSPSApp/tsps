export interface EnteredSyntaxAction {
    execute(syntax: string): void;
    /** Runs when the prompt is dropped unanswered (PacketSender.abortInputPrompt). */
    cancel?(): void;
}
