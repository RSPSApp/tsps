import { Dialogue } from "../Dialogue";
import { Player } from "../../../../entity/impl/player/Player";

/** OBJECTBOX (193): a message beside an item, as OSRS shows "You collect your ore from the sack.". */
export class ItemStatementDialogue extends Dialogue {
    private static readonly GROUP_ID = 193;
    private static readonly UNIVERSE_UID = (ItemStatementDialogue.GROUP_ID << 16) | 0;
    private static readonly ITEM_UID = (ItemStatementDialogue.GROUP_ID << 16) | 1;
    private static readonly TEXT_UID = (ItemStatementDialogue.GROUP_ID << 16) | 2;
    /** objbox_setbuttons: builds the "Click here to continue" button. */
    private static readonly SET_BUTTONS_SCRIPT = 2868;
    /** The item's zoom, passed in the count field. */
    private static readonly ITEM_ZOOM = 400;
    private static readonly PAUSE_BUTTON = 1;
    private itemId: number;
    private text: string;
    private buttons: string[];
    private onButton: ((slot: number) => void) | null;

    /**
     * `buttons` (optional): the box answers with its own buttons in place of "Click here to continue", as live's crate
     * boxes offer "No|Yes" (objbox_setbuttons); a press reaches `onButton` with the button's slot, counted from 0.
     */
    constructor(index: number, itemId: number, text: string, buttons: string[] = [], onButton: ((slot: number) => void) | null = null) {
        super(index);
        this.itemId = itemId;
        this.text = text;
        this.buttons = buttons;
        this.onButton = onButton;
    }

    public hasButtons(): boolean {
        return this.buttons.length > 0 && this.onButton !== null;
    }

    /** A press of the button in `slot`; false when there is no such button. */
    public press(slot: number): boolean {
        if (!this.hasButtons() || !Number.isInteger(slot) || slot < 0 || slot >= this.buttons.length) return false;
        this.onButton!(slot);
        return true;
    }

    public static isUniverse(widgetId: number): boolean {
        return widgetId === ItemStatementDialogue.UNIVERSE_UID;
    }

    public getItemId(): number {
        return this.itemId;
    }

    public getText(): string {
        return this.text;
    }

    send(player: Player) {
        if (this.hasButtons()) ItemStatementDialogue.sendWithButtons(player, this.itemId, this.text, this.buttons);
        else ItemStatementDialogue.send(player, this.itemId, this.text);
    }

    /** The item box with its own buttons ("No|Yes"), each a pause button on the box's universe. */
    static sendWithButtons(player: Player, itemId: number, text: string, buttons: string[]) {
        Dialogue.sendBoxChatLine(player, text);
        player.getPacketSender()
            .sendChatboxInterface(ItemStatementDialogue.GROUP_ID)
            .sendClientScript(ItemStatementDialogue.SET_BUTTONS_SCRIPT, buttons.join("|"))
            // Live sends the same 0-1 range for "No|Yes" as for one button (capture local 1003132, ticks 2126 and 2177).
            .sendInterfaceFlagsRange(ItemStatementDialogue.UNIVERSE_UID, 0, 1, ItemStatementDialogue.PAUSE_BUTTON)
            .sendItemOnInterfaces(ItemStatementDialogue.ITEM_UID, itemId, ItemStatementDialogue.ITEM_ZOOM)
            .sendString(text, ItemStatementDialogue.TEXT_UID);
    }

    /**
     * Opens the item box, its text going to the chat first. Without `canContinue` it has no
     * "Click here to continue", as OSRS shows it while something plays out (an item being repaired).
     */
    static send(player: Player, itemId: number, text: string, canContinue = true) {
        Dialogue.sendBoxChatLine(player, text);
        player.getPacketSender()
            .sendChatboxInterface(ItemStatementDialogue.GROUP_ID)
            .sendClientScript(ItemStatementDialogue.SET_BUTTONS_SCRIPT, canContinue ? "Click here to continue" : "")
            .sendInterfaceFlagsRange(ItemStatementDialogue.UNIVERSE_UID, canContinue ? 0 : -1, canContinue ? 1 : -1,
                canContinue ? ItemStatementDialogue.PAUSE_BUTTON : 0)
            .sendItemOnInterfaces(ItemStatementDialogue.ITEM_UID, itemId, ItemStatementDialogue.ITEM_ZOOM)
            .sendString(text, ItemStatementDialogue.TEXT_UID);
    }
}
