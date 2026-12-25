// SPDX-License-Identifier: MIT
// Reading data a site keeps in an attribute of its page, for the checks of a
// module (does this message still hold its number?). What a module
// returns are elements all the same: the extension reads the ids itself.
import type { PageElement } from './index';

const MAX = 4096;

/**
 * The simple fields of a JSON object held by a `data-…` attribute, as JSON or
 * as base64url JSON (Telegram's data-view), by name and as text; null when it
 * holds no such object. Left out: fields that are not a text or a whole
 * number, and numbers too large to be read exactly.
 */
export function jsonAttribute(el: PageElement, name: `data-${string}`): ReadonlyMap<string, string> | null {
    const held = el.getAttribute(name);
    if (!held || held.length > MAX) return null;
    let read: unknown;
    try {
        read = JSON.parse(held.startsWith('{') ? held : atob(held.replace(/-/g, '+').replace(/_/g, '/')));
    } catch {
        return null;
    }
    if (typeof read !== 'object' || read === null || Array.isArray(read)) return null;
    const fields = new Map<string, string>();
    for (const [key, field] of Object.entries(read)) {
        if (typeof field === 'string') fields.set(key, field);
        else if (typeof field === 'number' && Number.isSafeInteger(field)) fields.set(key, String(field));
    }
    return fields;
}
