import { Player } from "../../entity/impl/player/Player";
import { DynamicDialogueBuilder } from "./builders/DynamicDialogueBuilder";
import { DialogueBuilder } from "./builders/DialogueBuilder";
import { Dialogue } from "./entries/Dialogue";
import { TestStaticDialogue } from '../../model/dialogues/builders/impl/TestStaticDialogue'
import { DialogueOption } from "./DialogueOption";
import { OptionDialogue } from "./entries/impl/OptionDialogue";
import { ActionDialogue } from "./entries/impl/ActionDialogue";
import { EndDialogue } from "./entries/impl/EndDialogue";
import { MultiChatboxPrompt } from "../menu/MultiChatboxPrompt";
import { ItemStatementDialogue } from "./entries/impl/ItemStatementDialogue";
import { DoubleItemStatementDialogue } from "./entries/impl/DoubleItemStatementDialogue";
import { GraphicStatementDialogue } from "./entries/impl/GraphicStatementDialogue";
import { StatementDialogue } from "./entries/impl/StatementDialogue";
import { DialogueIdentifiers } from "../../../util/DialogueIdentifiers";

interface StaticDialogueDefinition {
    create: () => DialogueBuilder;
    startIndex: number;
}

export class DialogueManager {
    public static readonly STATIC_DIALOGUES: Map<number, StaticDialogueDefinition> = new Map([
        [DialogueIdentifiers.TEST, { create: () => new TestStaticDialogue(), startIndex: 0 }],
    ]);

    private readonly player: Player;

    /**
     * A {@link Map} which holds all of the current dialogue entries and indexes.
     */
    private dialogues: Map<number, Dialogue> = new Map<number, Dialogue>();

    /**
     * The current dialogue's index.
     */
    private index: number;
    private owner: object | undefined;
    /** The option entry whose answer has been taken: its action may move the player and go on with the chain. */
    private answered: Dialogue | undefined;
    /** The player's teleport serial as the current entry was shown. */
    private shownAt: number | undefined;
    private movedUnderBox = false;

    /**
     * Creates a new {@link DialogueManager} for the given {@link Player}.
     *
     * @param player
     */
    constructor(player: Player) {
        this.player = player;
    }

    /**
     * Resets all of the attributes of the {@link DialogueManager}.
     */
    public reset() {
        this.dialogues.clear();
        this.index = -1;
        this.owner = undefined;
    }

    public isActive(): boolean {
        return this.dialogues.has(this.index);
    }

    /** The dialogue entry currently shown, if any. */
    public getCurrent(): Dialogue | undefined {
        return this.isActive() ? this.dialogues.get(this.index) : undefined;
    }

    /** An option entry not answered yet, or an item box with buttons of its own. An ordinary line asks nothing. */
    public isAwaitingAnswer(): boolean {
        const current = this.getCurrent();
        if (current instanceof OptionDialogue) return current !== this.answered;
        return current instanceof ItemStatementDialogue && current.hasButtons();
    }

    /** A box's continue is being answered after the player was moved: the menu it leads to isn't shown. */
    public refusesQuestion(): boolean {
        return this.movedUnderBox;
    }

    /** Opaque owner of this chain, retained across its native continuations. */
    public getOwner(): object | undefined {
        return this.isActive() ? this.owner : undefined;
    }

    /** A gameframe bootstrap replaces the chat pane, but must not restart its dialogue chain. */
    public refreshCurrent(): void {
        const current = this.getCurrent();
        const sender = this.player.getPacketSender();
        // Actions and endings execute code; only redraw an already-presented visible entry.
        // Another feature may have overlaid its own chatbox without ending this chain.
        if (!current || current instanceof ActionDialogue || current instanceof EndDialogue ||
            sender.getChatboxGroupId() < 0 || sender.getChatboxOwner() !== this.owner) return;
        sender.withChatboxOwner(this.owner, () => current.redisplay(this.player));
    }

    public canContinue(widgetId: number): boolean {
        return this.isActive() && this.player.getPacketSender().isChatboxInterface(widgetId >>> 16);
    }

    /** Native option resumes carry their one-based choice in the child index. */
    public handleResume(widgetId: number, childIndex: number): boolean {
        const current = this.getCurrent();
        if (current instanceof OptionDialogue) {
            if (widgetId !== OptionDialogue.OPTIONS_WIDGET_ID || !Number.isInteger(childIndex)
                || childIndex < 1 || childIndex > current.getOptions().length
                || !this.player.getPacketSender().isChatboxInterface(widgetId >>> 16)) return false;
            this.handleOption(childIndex as DialogueOption);
            return true;
        }
        if (!this.isActive()) return this.closeUnownedBox(widgetId);
        // An item box with buttons of its own ("No|Yes") answers with the pressed button's slot.
        if (current instanceof ItemStatementDialogue && current.hasButtons()) {
            return ItemStatementDialogue.isUniverse(widgetId) && current.press(childIndex);
        }
        if (!this.canContinue(widgetId)) return false;
        // An overhead line or a held moment leaves the previous chatbox up; held Space
        // would otherwise end the chain under its timer.
        if (current instanceof ActionDialogue && current.isSelfAdvancing()) return true;
        this.advance();
        return true;
    }

    /**
     * A box sent on its own (`StatementDialogue.send`, an arrival message box) has no chain to
     * advance and no plugin answered its continue: close it, as live closes a lone message box
     * on its continue (Sea Slug capture 20261110T112750, tick 88). Unanswered, the client sat on
     * "Please wait..." for good.
     */
    private closeUnownedBox(widgetId: number): boolean {
        const sender = this.player.getPacketSender();
        const groupId = widgetId >>> 16;
        // A held box (sent without its continue) waits for its scene, as live ignores the resume.
        if (!sender.isChatboxInterface(groupId) || sender.isChatboxPauseOff(widgetId)) return false;
        // A menu with an owner of its own (a choice it rejected lands here) is not a lone box.
        if (MultiChatboxPrompt.getPending(this.player)) return false;
        if (widgetId === OptionDialogue.OPTIONS_WIDGET_ID && sender.getChatboxOwner()) return false;
        sender.closeInterface(groupId);
        return true;
    }

    /**
     * Advances, starting the next dialogue.
     */
    public advance() {
        let current = this.dialogues.get(this.index);
        if (current == null) {
            this.reset();
            this.player.getPacketSender().sendInterfaceRemoval();
            return;
        }

        // Only a box: a talk may move the player as part of itself and then ask.
        const box = current instanceof StatementDialogue || current instanceof ItemStatementDialogue
            || current instanceof DoubleItemStatementDialogue || current instanceof GraphicStatementDialogue;
        // An action can advance again before this continuation returns.
        const outerMove = this.movedUnderBox;
        this.movedUnderBox = outerMove || (box && this.shownAt !== this.player.getTeleportSerial?.());
        try {
            this.startDialogue(this.index + 1);
        } finally {
            this.movedUnderBox = outerMove;
        }
    }

    public startDialogue(index: number) {
        this.index = index;
        this.startDialogueOption();
    }

    public startStaticDialogue(id: number): boolean {
        const definition = DialogueManager.STATIC_DIALOGUES.get(id);
        if (!definition) {
            return false;
        }
        this.startDialog(definition.create(), definition.startIndex);
        return true;
    }

    public startDialogues(builder: DialogueBuilder, owner?: object) {
        this.startDialog(builder, 0, owner);
    }

    public startDialog(builder: DialogueBuilder, index: number, owner?: object): void {
        if (builder instanceof DynamicDialogueBuilder) {
            builder.build(this.player);
        }
        this.startDialogueMap(builder.getDialogues(), index, owner);
    }

    private startDialogueMap(entries: Map<number, Dialogue>, index: number, owner?: object) {
        this.reset();
        this.owner = owner;
        entries.forEach((value, key) => {
            this.dialogues.set(key, value);
        });
        this.index = index;
        this.startDialogueOption();
    }

    private startDialogueOption() {
        this.answered = undefined;
        const dialogue = this.dialogues.get(this.index);
        if (!dialogue) {
            this.player.getPacketSender().sendInterfaceRemoval();
            return;
        }
        if (this.movedUnderBox && this.isAwaitingAnswer()) {
            this.reset();
            this.player.getPacketSender().sendInterfaceRemoval();
            return;
        }
        // Consecutive boxes belong to the same explanation, even after a move.
        if (!this.movedUnderBox) this.shownAt = this.player.getTeleportSerial?.();
        // Arbitrary action callbacks may open a different feature's prompt.
        // Only visible entries inherit the chain owner; an action that presents
        // owned UI must scope that presentation explicitly.
        const presentationOwner = dialogue instanceof ActionDialogue ? undefined : this.owner;
        if (this.owner === undefined) dialogue.send(this.player);
        else this.player.getPacketSender().withChatboxOwner(presentationOwner, () => dialogue.send(this.player));
    }

    public handleOption(option: DialogueOption): void {
        const dialogue = this.dialogues.get(this.index);
        if (!(dialogue instanceof OptionDialogue)) {
            this.player.getPacketSender().sendInterfaceRemoval();
            return;
        }
        this.answered = dialogue;
        try {
            dialogue.execute(option);
        } finally {
            // A callback may retain its chain for later. Only its own move is deferred until it returns.
            if (this.answered === dialogue) {
                this.answered = undefined;
                if (this.getCurrent() === dialogue && this.shownAt !== this.player.getTeleportSerial?.()) {
                    this.player.getPacketSender().closeChatboxQuestion();
                }
            }
        }
    }

}
