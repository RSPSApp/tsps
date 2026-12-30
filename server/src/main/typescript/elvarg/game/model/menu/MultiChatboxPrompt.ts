import { PluginInterfaceActionClickEvent } from "../../../plugins/PluginTypes";

type MultiChatboxPromptCallback = (
  player: any,
  optionIndex: number,
  optionText: string
) => void;

type MultiChatboxPromptOption = {
  text: string;
  callback: MultiChatboxPromptCallback;
};

type PendingMultiChatboxPrompt = {
  pluginName: string;
  title: string;
  options: MultiChatboxPromptOption[];
  expiresAt: number;
  beforeSelect?: (optionIndex: number) => boolean;
};

export class MultiChatboxPrompt {
  private static pendingPrompts = new WeakMap<any, PendingMultiChatboxPrompt>();
  private static readonly INTERFACE_ID = 219;
  /** Option n is picked with a resume (dialogue_continue) on this widget, childIndex n. */
  public static readonly OPTIONS_WIDGET_ID = (219 << 16) | 1;
  private static readonly PROMPT_TTL_MS = 10 * 60_000;

  public static showPrompt(
    pluginName: string,
    player: any,
    title: string,
    optionCallbackPairs: Array<string | MultiChatboxPromptCallback>,
    beforeSelect?: (optionIndex: number) => boolean
  ): boolean {
    if (
      !player ||
      !player.getPacketSender ||
      typeof title !== "string" ||
      !title.trim().length
    ) {
      return false;
    }

    if (
      !Array.isArray(optionCallbackPairs) ||
      optionCallbackPairs.length < 2 ||
      optionCallbackPairs.length % 2 !== 0
    ) {
      console.warn(
        `[plugins] ${pluginName} attempted invalid sendMultiChatboxPrompt registration`
      );
      return false;
    }

    const options: MultiChatboxPromptOption[] = [];
    for (let i = 0; i < optionCallbackPairs.length; i += 2) {
      const optionText = optionCallbackPairs[i];
      const callback = optionCallbackPairs[i + 1];
      if (
        typeof optionText !== "string" ||
        !optionText.trim().length ||
        typeof callback !== "function"
      ) {
        console.warn(
          `[plugins] ${pluginName} attempted invalid sendMultiChatboxPrompt option pair at index ${i}`
        );
        return false;
      }
      options.push({ text: optionText, callback });
    }

    if (options.length > 5) {
      console.warn(
        `[plugins] ${pluginName} attempted unsupported sendMultiChatboxPrompt option count=${options.length}`
      );
      return false;
    }

    // Cache script 58 always renders at least two options.
    if (options.length === 1) {
      options.push({ text: "Cancel", callback: () => {} });
    }

    if (player.getDialogueManager?.()?.refusesQuestion?.()) {
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
      return false;
    }

    // A multi prompt takes ownership from any native dialogue that showed it.
    // Conversely, a later native dialogue must not resume this prompt's callbacks.
    player.getDialogueManager?.()?.reset?.();
    const sender = player.getPacketSender();
    sender.sendInterfaceScript(2379);
    sender.sendChatboxInterface(MultiChatboxPrompt.INTERFACE_ID, true);
    sender.sendClientScript(58, title, options.map((option) => option.text).join("|"));
    sender.sendInterfaceFlagsRange(
      MultiChatboxPrompt.OPTIONS_WIDGET_ID,
      1,
      options.length,
      1
    );

    MultiChatboxPrompt.pendingPrompts.set(player, {
      pluginName,
      title,
      options,
      beforeSelect,
      expiresAt: Date.now() + MultiChatboxPrompt.PROMPT_TTL_MS,
    });

    return true;
  }

  /** The prompt the player has open, if any. */
  public static getPending(player: any): { title: string; options: string[] } | null {
    const pending = MultiChatboxPrompt.ownedPrompt(player);
    if (!pending) return null;
    return {
      title: pending.title,
      options: pending.options.map((option) => option.text),
    };
  }

  /** Another menu takes the interface over: the prompt can't be answered any more. */
  public static forget(player: any): void {
    MultiChatboxPrompt.pendingPrompts.delete(player);
  }

  private static ownedPrompt(player: any): PendingMultiChatboxPrompt | null {
    const pending = MultiChatboxPrompt.pendingPrompts.get(player);
    if (!pending) return null;
    if (!Number.isInteger(pending.expiresAt) || pending.expiresAt < Date.now()
      || player.getDialogueManager?.()?.isActive?.()
      || !player.getPacketSender?.()?.isChatboxInterface?.(MultiChatboxPrompt.INTERFACE_ID)) {
      MultiChatboxPrompt.pendingPrompts.delete(player);
      return null;
    }
    return pending;
  }

  public static handleInterfaceActionClick(
    event: PluginInterfaceActionClickEvent
  ): boolean {
    const pending = MultiChatboxPrompt.ownedPrompt(event.player);
    if (!pending) {
      return false;
    }
    if (
      event.buttonId !== MultiChatboxPrompt.OPTIONS_WIDGET_ID &&
      event.groupId !== MultiChatboxPrompt.INTERFACE_ID
    ) {
      return false;
    }

    // A callback can open another question on 219 in the same turn. Leave
    // that question pending when a second reply was queued on the old mount.
    if (event.clickedMount !== undefined) {
      const mounts = event.player.getPacketSender().getOpenSubInterfaces();
      const current = mounts.find(mount => mount.groupId === MultiChatboxPrompt.INTERFACE_ID) ?? null;
      if (event.clickedMount !== current) return true;
    }

    const optionNumber = typeof event.slot === "number" && Number.isInteger(event.slot)
      ? event.slot
      : event.action;
    return MultiChatboxPrompt.selectOption(event.player, optionNumber - 1);
  }

  private static selectOption(player: any, optionIndex: number): boolean {
    const pending = MultiChatboxPrompt.ownedPrompt(player);
    if (!pending) {
      return false;
    }
    if (
      !Number.isInteger(optionIndex) ||
      optionIndex < 0 ||
      optionIndex >= pending.options.length
    ) {
      return false;
    }

    MultiChatboxPrompt.pendingPrompts.delete(player);
    // Let a scoped prompt reject a stale reply before removal can close a newer window.
    if (pending.beforeSelect && !pending.beforeSelect(optionIndex)) return true;
    const selected = pending.options[optionIndex];
    try {
      player?.getPacketSender?.()?.sendInterfaceRemoval?.();
    } catch (err) {
      console.error(
        `[plugins] multi_chatbox_prompt close failed (${pending.pluginName})`,
        err
      );
    }
    try {
      selected.callback(player, optionIndex, selected.text);
    } catch (err) {
      console.error(
        `[plugins] multi_chatbox_prompt callback failed (${pending.pluginName})`,
        err
      );
    }
    return true;
  }
}
