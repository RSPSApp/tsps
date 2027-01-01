/*
 * Copyright (c) 2018, Jordan Atwood <jordan.atwood423@gmail.com>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import { Color } from "@runelite/awt/Color";

/** The game's colours that plugins draw with too. */
export const JagexColors = {
    /*
     * Colors of chat text when displayed on an opaque background.
     */
    CHAT_PUBLIC_TEXT_OPAQUE_BACKGROUND: Color.BLUE,
    CHAT_PRIVATE_MESSAGE_TEXT_OPAQUE_BACKGROUND: new Color(127, 0, 0), // in chatbox, not split chat
    CHAT_FC_TEXT_OPAQUE_BACKGROUND: new Color(127, 0, 0),
    CHAT_FC_NAME_OPAQUE_BACKGROUND: Color.BLUE,
    CHAT_GAME_EXAMINE_TEXT_OPAQUE_BACKGROUND: Color.BLACK,
    CHAT_TYPED_TEXT_OPAQUE_BACKGROUND: Color.BLUE,

    /*
     * Colors of chat text when displayed on a transparent background.
     */
    CHAT_PUBLIC_TEXT_TRANSPARENT_BACKGROUND: new Color(144, 144, 255),
    CHAT_PRIVATE_MESSAGE_TEXT_TRANSPARENT_BACKGROUND: new Color(191, 32, 32), // in chatbox, not split chat
    CHAT_FC_TEXT_TRANSPARENT_BACKGROUND: new Color(239, 80, 80),
    CHAT_FC_NAME_TRANSPARENT_BACKGROUND: new Color(144, 112, 255),
    CHAT_GAME_EXAMINE_TEXT_TRANSPARENT_BACKGROUND: Color.WHITE,
    CHAT_TYPED_TEXT_TRANSPARENT_BACKGROUND: new Color(144, 144, 255),

    /*
     * Colors relating to right-click menus.
     */
    MENU_TARGET: new Color(255, 144, 64),
    MENU_TARGET_TAG: "<col=ff9040>",

    /*
     * Colors relating to tooltips.
     */
    TOOLTIP_BACKGROUND: new Color(255, 255, 160),
    TOOLTIP_BORDER: Color.BLACK,
    TOOLTIP_TEXT: Color.BLACK,

    /*
     * Colors used in interfaces
     */
    DARK_ORANGE_INTERFACE_TEXT: new Color(255, 152, 31),
    YELLOW_INTERFACE_TEXT: Color.YELLOW,
} as const;
