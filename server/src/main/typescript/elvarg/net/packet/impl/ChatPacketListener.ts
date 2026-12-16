import { PlayerPunishment } from "../../../util/PlayerPunishment";
import { Misc } from "../../../util/Misc";
import { World } from "../../../game/World";
import { PluginManager } from "../../../plugins/PluginManager";
import { ChatType, type ChatStyle } from "../../protocol/ClientProtocol";
import { CommandPacketListener } from "./CommandPacketListener";

export class ChatPacketListener {
  private static allowChat(player: any, text: string) {
    if (!text || text.length === 0) {
      return false;
    }
    if (
      PlayerPunishment.muted(player.getUsername()) ||
      PlayerPunishment.IPMuted(player.getHostAddress())
    ) {
      player.sendMessage("You are muted and cannot chat.");
      return false;
    }
    // The filter reads the text without its brackets, as it always has, so a bracket can't
    // split a blocked word, and the escaping below makes its tag entries (<img=, <col=) moot.
    if (Misc.blockedWord(text.replace(/[<>]/g, ""))) {
      player.sendMessage("Your message did not make it past the filter.");
      return false;
    }
    return true;
  }

  /**
   * "<" and ">" as the fonts draw them literally. Chat goes out as tagged text, so a raw "<"
   * would start a tag (`<img=1>` would draw a crown).
   */
  private static escapeTags(text: string): string {
    return text.replace(/[<>]/g, (bracket) => (bracket === "<" ? "<lt>" : "<gt>"));
  }

  /** `autoChat`: the client's autochat timer sent it (shown as type 90/91; the "Autochat" public filter shows only these). */
  /** [style] is the colour and effect the speaker typed, sent with each copy of the message. */
  public static handleText(player: any, value: string, autoChat = false, style?: ChatStyle): void {
    const raw = String(value ?? "");
    const command = raw.replace(/[<>]/g, "").trim().slice(0, 80);
    if (command.startsWith("::")) {
      CommandPacketListener.execute(player, command.slice(2));
      return;
    }
    // The chatbox takes 80 characters as typed; escaping comes after the cut, so a "<" counts once.
    const typed = raw.trim().slice(0, 80);
    if (!ChatPacketListener.allowChat(player, typed)) return;
    // Let plugins observe or intercept public chat (e.g. NPC dialogue
    // systems). A plugin that marks the event handled suppresses the broadcast.
    const intercepted = PluginManager.emitSocialPacket({
      player,
      packet: { type: "public_chat", text: typed, autoChat },
      handled: false,
    });
    if (intercepted) return;
    // The OSRS client sentence-cases public chat as it decodes it, then escapes its brackets
    // (client/rs/chat/ChatText.ts normalizePublicChatTextOsrs does the same). Here the overhead
    // line and the chatbox line both come from this text, so it is cased and escaped once for both.
    const text = ChatPacketListener.escapeTags(Misc.sentenceCase(typed));
    const iconPrefix = (player.getChatIcons?.() ?? [])
      .map((icon: number) => `<img=${icon}>`)
      .join("");
    // The chat icons go before the name in the chatbox only; the overhead line is the text alone.
    player.forceChat(text);

    // Local lists can be asymmetric at the 255-player cap. Include clients
    // that render the speaker even when the speaker cannot render them.
    const recipients = [
      player,
      ...player.getLocalPlayers(),
      ...World.getNearbyPlayersForUpdate(player).filter((recipient) =>
        recipient.getLocalPlayers().includes(player)
      ),
    ];
    const sent = new Set<number>();
    for (const recipient of recipients) {
      if (
        !recipient ||
        sent.has(recipient.getIndex()) ||
        (recipient !== player && !recipient.getRelations?.().canReceivePublicChatFrom?.(player, autoChat))
      ) continue;
      sent.add(recipient.getIndex());
      recipient.getPacketSender().sendPublicChat(
        text,
        `${iconPrefix}${player.getDisplayName()}`,
        player.getIndex(),
        autoChat ? (iconPrefix ? ChatType.MODAUTOTYPER : ChatType.AUTOTYPER) : undefined,
        style
      );
    }
  }
}
