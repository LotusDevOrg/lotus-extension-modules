// SPDX-License-Identifier: MIT
// CSS.escape (CSSOM, "serialize an identifier"), for jsdom, which lacks it.
export function cssEscape(value: string): string {
    const s = String(value);
    const n = s.length;
    let out = '';
    const first = s.charCodeAt(0);
    if (n === 1 && first === 0x2d) return '\\-';
    for (let i = 0; i < n; i++) {
        const c = s.charCodeAt(i);
        if (c === 0) {
            out += '\uFFFD';
        } else if ((c >= 0x1 && c <= 0x1f) || c === 0x7f || (i === 0 && c >= 0x30 && c <= 0x39) || (i === 1 && c >= 0x30 && c <= 0x39 && first === 0x2d)) {
            out += '\\' + c.toString(16) + ' ';
        } else if (c >= 0x80 || c === 0x2d || c === 0x5f || (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) {
            out += s.charAt(i);
        } else {
            out += '\\' + s.charAt(i);
        }
    }
    return out;
}
