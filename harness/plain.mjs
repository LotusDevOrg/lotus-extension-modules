// SPDX-License-Identifier: MIT
// Texts of a module, made fit for a terminal and for a log.

/** Characters that are not seen, or that move the text around them: control and format characters, letters that do not show. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
/** One line, with every such character written as U+…. */
export const plainLine = (text) => [...text].map((c) => (UNSEEN.test(c) ? `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>` : c)).join('');
/** The same for a text of several lines. */
export const plainText = (text) => text.split('\n').map(plainLine).join('\n');
