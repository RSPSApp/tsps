import { Dialogue } from "../Dialogue";
import { Player } from "../../../../entity/impl/player/Player";
import { DialogueExpression } from "../../DialogueExpression";

export class PlayerDialogue extends Dialogue {
    // CHAT_RIGHT, confirmed against the active cache (scripts/dump-widget.ts 217).
    private static readonly GROUP_ID = 217;
    private static readonly HEAD_UID = (PlayerDialogue.GROUP_ID << 16) | 2;
    private static readonly NAME_UID = (PlayerDialogue.GROUP_ID << 16) | 4;
    private static readonly TEXT_UID = (PlayerDialogue.GROUP_ID << 16) | 6;
    private static readonly CONTINUE_UID = (PlayerDialogue.GROUP_ID << 16) | 5;
    private text: string;
    private expression: number | DialogueExpression;
    private name: string | undefined;

    /** `name` titles the box and its chat line in place of the player's own name (a disguise's name, as live). */
    constructor(index: number, text: string, expression?: number | DialogueExpression, name?: string) {
        super(index);
        this.text = text;
        this.expression = expression ?? DialogueExpression.CALM;
        this.name = name;
    }

    public getText(): string {
        return this.text;
    }

    send(player: Player) {
        PlayerDialogue.send(player, this.text, this.expression, this.name);
    }

    /** The line with its "Click here to continue" held back: blank and not clickable (a cutscene's camera move). */
    public sendHeld(player: Player): void {
        this.send(player);
        player.getPacketSender()
            .sendString("", PlayerDialogue.CONTINUE_UID)
            .sendInterfaceFlagsRange(PlayerDialogue.CONTINUE_UID, -1, -1, 0);
    }

    static send(player: Player, text: string, expression: number | DialogueExpression, name?: string) {
        const shownName = name ?? player.getDisplayName();
        Dialogue.sendDialogueChatLine(player, shownName, text);
        player.getPacketSender()
            .sendChatboxInterface(PlayerDialogue.GROUP_ID)
            .sendPlayerHeadOnInterface(PlayerDialogue.HEAD_UID)
            .sendInterfaceAnimation(PlayerDialogue.HEAD_UID, typeof expression === "number" ? expression : expression.getExpression())
            .sendString(shownName, PlayerDialogue.NAME_UID);
        PlayerDialogue.sendChatText(player, text, PlayerDialogue.TEXT_UID, PlayerDialogue.CONTINUE_UID);
    }
}
