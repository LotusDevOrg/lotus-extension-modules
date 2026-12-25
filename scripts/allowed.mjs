// SPDX-License-Identifier: MIT
// What a site module can use: the allow-list of the lint (scripts/lint.mjs).
// The lint knows the type of every object of the code, so a member is allowed
// on ONE kind of object: `add` on a Set, not on the classes of an element.
// Everything else of the browser and of the language is refused, whether or
// not somebody thought of it.
//
//   - a page is seen through Page and PageElement (sdk/index.ts) only: no
//     object of the page itself (Element, Document…) has a member here;
//   - the language's own objects: LANGUAGE;
//   - fields a module gives its own objects: any name the browser does not
//     use for something of its own (memberMessage says so when it does).
//
// To add a name: say in the issue of the site why the module cannot do
// without it, then add it here and in doc/SITE-MODULES.md ("What a module can
// use"; test/allow-list.test.ts compares the two, and refuses here an object
// of the page or a member that changes something).
//
// INSTEAD (below) is not a rule: it only says, for the names contributors
// reach for most, what to do instead.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ATTRIBUTES, attributeAllowed, selectorProblem } from '../harness/attributes.mjs';

export { ATTRIBUTES, attributeAllowed, selectorProblem };

/** Global names, with their use. */
export const GLOBALS = new Map(
    Object.entries({
        undefined: 'no value',
        Array: 'lists: Array.from, Array.isArray',
        Map: 'items by key',
        Set: 'distinct items',
        Object: "a module's own objects: Object.keys, values, entries",
        String: 'to text',
        Number: 'to number',
        URL: 'reading an address',
        decodeURIComponent: 'a part of an address',
    }),
);

/** More, for sdk/ alone (sdk/attributes.ts). */
export const SDK_GLOBALS = new Map(Object.entries({ JSON: 'JSON.parse', atob: 'base64' }));

const LIST = ['length', 'at', 'concat', 'entries', 'every', 'filter', 'find', 'findIndex', 'flat', 'flatMap', 'forEach', 'includes', 'indexOf', 'join', 'keys', 'lastIndexOf', 'map', 'reduce', 'slice', 'some', 'values'];

/** Members of the language's own objects, by the interface of the object (as TypeScript's type files name it). */
export const LANGUAGE = new Map(
    Object.entries({
        ReadonlyArray: LIST,
        Array: [...LIST, 'pop', 'push', 'reverse', 'sort'],
        ArrayConstructor: ['from', 'isArray'],
        ReadonlyMap: ['entries', 'forEach', 'get', 'has', 'keys', 'size', 'values'],
        Map: ['delete', 'entries', 'forEach', 'get', 'has', 'keys', 'set', 'size', 'values'],
        ReadonlySet: ['entries', 'forEach', 'has', 'keys', 'size', 'values'],
        Set: ['add', 'delete', 'entries', 'forEach', 'has', 'keys', 'size', 'values'],
        ObjectConstructor: ['entries', 'keys', 'values'],
        NumberConstructor: ['isInteger', 'isSafeInteger'],
        RegExp: ['exec', 'test'],
        RegExpExecArray: ['groups', 'index'],
        RegExpMatchArray: ['groups', 'index'],
        String: [
            'length', 'at', 'charCodeAt', 'endsWith', 'includes', 'indexOf', 'lastIndexOf', 'match', 'padStart', 'replace', 'search', 'slice', 'split', 'startsWith', 'toLowerCase', 'toUpperCase', 'trim',
        ],
        URL: ['hash', 'hostname', 'href', 'origin', 'pathname', 'protocol', 'search', 'searchParams'],
        URLSearchParams: ['get', 'getAll', 'has'],
    }).map(([name, members]) => [name, new Set(members)]),
);

/** More, for sdk/ alone. */
export const SDK_LANGUAGE = new Map([['JSON', new Set(['parse'])]]);

/** Names a module may give its own fields though the browser uses them: on an object of the page they say nothing and do nothing. */
const FREE = new Set(['id', 'key', 'kind', 'link']);

const WHERE = 'doc/SITE-MODULES.md, "What a module can use"';

/** Names of fields that make an object act by itself: when it is waited for, turned into a text, or asked for a field it does not have. */
const ACTING = new Set(['__proto__', 'constructor', 'prototype', 'then', 'toJSON', 'toString', 'valueOf']);

/** Why a module gives no field of its objects this name, or null. */
export function fieldMessage(name) {
    return ACTING.has(name) ? `${name}: …: the language uses a field of that name by itself, without the code saying so. Give it another name. (${WHERE})` : null;
}

/** What to do instead, by kind of name. */
const INSTEAD_OF = [
    [
        'A module contacts nothing and loads nothing: return the item, and the extension reads its votes and sends the vote.',
        ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'BroadcastChannel', 'SharedWorker', 'Worker', 'ServiceWorker', 'postMessage', 'importScripts', 'Image', 'Audio',
            'Option', 'FontFace', 'fonts', 'load', 'open', 'sendBeacon', 'RTCPeerConnection', 'Request', 'Response', 'Notification', 'import', 'src', 'srcset', 'srcdoc', 'action'],
    ],
    [
        'A module keeps nothing: the same page must always give the same items, worked out from the page and its address alone.',
        ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore', 'cookie', 'storage'],
    ],
    ["Talking to the extension is not a module's part: return the item, and the extension draws the button and sends the vote.", ['chrome', 'browser', 'runtime', 'sendMessage']],
    [
        'Module code runs in the browser, where Node.js does not exist: code that needs Node.js belongs in test/ or harness/.',
        ['process', 'Buffer', 'global', 'require', 'module', 'exports', '__dirname', '__filename', 'setImmediate', 'clearImmediate'],
    ],
    [
        'Write the code out: plain functions, called by their name, and fields named in the code.',
        ['eval', 'Function', 'Reflect', 'Proxy', 'WebAssembly', 'constructor', 'prototype', '__proto__', 'call', 'apply', 'bind', 'caller', 'callee', 'raw', 'Symbol'],
    ],
    ['Build a new object instead: { ...a, key: value }.', ['assign', 'defineProperty', 'defineProperties', 'setPrototypeOf', 'getPrototypeOf', 'create', 'getOwnPropertyDescriptor', 'getOwnPropertyDescriptors']],
    [
        'scan() answers at once with what the page holds now: the extension calls it again when the page changes.',
        ['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'queueMicrotask', 'Promise', 'then', 'MutationObserver', 'IntersectionObserver', 'ResizeObserver', 'addEventListener',
            'removeEventListener', 'dispatchEvent'],
    ],
    ['Use the page and the url that scan() is given.', ['document', 'window', 'globalThis', 'self', 'top', 'parent', 'opener', 'frames', 'defaultView', 'contentWindow', 'contentDocument', 'location', 'body', 'head']],
    ['A module never acts on the page or moves the user: return the item, and the user clicks its button.', ['history', 'alert', 'confirm', 'prompt', 'click', 'focus', 'blur', 'submit', 'requestSubmit', 'scrollIntoView', 'scrollTo', 'scrollBy', 'pushState', 'replaceState', 'reload']],
    ['A module works the same on every device.', ['navigator', 'screen', 'matchMedia', 'getComputedStyle', 'getBoundingClientRect', 'innerWidth', 'innerHeight', 'offsetWidth', 'offsetHeight']],
    ['To see what a module finds, open the playground (npm run playground) or write a test.', ['console']],
    ['Ids come from addresses, never from the time or from chance.', ['Date', 'performance', 'crypto', 'random', 'now', 'randomUUID', 'getRandomValues']],
    [
        "A module never reads what people write (posts, messages, names, form fields). Take the id from the item's own link: link.getAttribute('href').",
        ['value', 'textContent', 'innerText', 'outerText', 'innerHTML', 'outerHTML', 'getHTML', 'data', 'nodeValue', 'wholeText', 'text', 'title', 'alt', 'placeholder', 'defaultValue', 'selectedOptions', 'options',
            'files', 'getSelection', 'attributes', 'getAttributeNode', 'getAttributeNames', 'FormData', 'elements', 'forms', 'childNodes', 'firstChild', 'lastChild', 'nextSibling', 'previousSibling', 'content', 'ariaLabel',
            'XMLSerializer', 'dataset', 'name'],
    ],
    [
        'A module never changes the page: return the anchor and the place, and the extension puts its button there.',
        ['append', 'prepend', 'appendChild', 'insertBefore', 'replaceChild', 'replaceWith', 'replaceChildren', 'removeChild', 'remove', 'before', 'after', 'insertAdjacentHTML', 'insertAdjacentElement',
            'insertAdjacentText', 'setAttribute', 'setAttributeNS', 'setAttributeNode', 'removeAttribute', 'toggleAttribute', 'attachShadow', 'setHTML', 'setHTMLUnsafe', 'style', 'classList', 'className', 'write',
            'writeln', 'execCommand', 'createElement', 'createElementNS', 'createTextNode', 'cloneNode', 'importNode', 'adoptNode', 'hidden', 'DOMParser'],
    ],
];
const INSTEAD = new Map(INSTEAD_OF.flatMap(([say, names]) => names.map((n) => [n, say])));
const HANDLER = 'A module sets no event handler: the extension listens to its own buttons and watches the page.';

function insteadOf(name) {
    return INSTEAD.get(name) ?? (/^on[a-z]+$/.test(name) ? HANDLER : null);
}

/** Why a global name is refused, and what to do instead. */
export function globalMessage(name) {
    const say = insteadOf(name);
    if (say) return `${name} is not for a site module. ${say} (${WHERE})`;
    return `${name} is not declared in this file, and it is not one of the global names a site module can use: ${[...GLOBALS.keys()].join(', ')}. If the site cannot be read without it, say so in your issue. (${WHERE})`;
}

/** Why a member is refused, and what to do instead. */
export function memberMessage(name, type = null) {
    const own = type ? '' : ` If .${name} is a field of your own object, give it another name: the browser uses this one.`;
    const say = insteadOf(name);
    if (say) return `.${name}${type ? ` of ${type}` : ''} is not for a site module. ${say}${own} (${WHERE})`;
    return `.${name}${type ? ` of ${type}` : ''} is not one of the members a site module can use.${own} If the site cannot be read without it, say so in your issue. (${WHERE})`;
}

/** A member of an object of the page itself (Element, Document, an event…). */
export function pageMessage(name, type) {
    const say = insteadOf(name);
    return `.${name} of ${type} is not for a site module. ${say ?? 'A module sees the page through Page and PageElement (lotus-site-sdk), which have what it needs.'} (${WHERE})`;
}

/** A copy of the page's view, or of an element's. */
export const COPY_MESSAGE = `{ ...page }: a module does not copy the page or an element, nor list what they have: call page.querySelector('…') and el.getAttribute('…') on them. (${WHERE})`;

/** jsonAttribute (sdk/attributes.ts), called otherwise than with a name that can be read. */
export const JSON_MESSAGE = `jsonAttribute: call it by its name, with an element and the attribute's name between quotes: jsonAttribute(el, 'data-view'). It is not kept, passed on or renamed. (${WHERE})`;

export const attributeMessage = (call, name) =>
    `${call}('${name}') is not for a site module: that attribute can hold the words of the page. Take the id from an address or an id: ${ATTRIBUTES.map((a) => `'${a}'`).join(', ')}.`;

export const WRITE_MESSAGE = (name) =>
    `${name} = …: a module never changes the page, nor an object once it is made. Return the anchor and the place, and the extension puts its button there. For an object of your own, set its fields where you build it ({ …, field: value }), or keep what changes in a variable of the function (let), a list (push), a Map or a Set. (${WHERE})`;

/** What a selector may be. */
export const SELECTOR_MESSAGE = (method) => `${method}: write the selector as text between quotes, or as a constant (const SEL = { … } as const; for (const s of LIST) with const LIST = [ … ] as const), so that it can be read here. (${WHERE})`;

export function selectorMessage(selector, bad) {
    return `the selector ${JSON.stringify(selector)} asks about ${bad}, which a module does not read: that would tell the words of the page or a form field. Look for the element by its address, id, class, role or data-* (${ATTRIBUTES.map((a) => `[${a}]`).join(', ')}). (${WHERE})`;
}

// ── the names the browser and the language use ──────────────────────────
//
// A field of a module's own objects has a name of its own (handle, postId).
// One that the browser uses is refused: the code would read the same on an
// element of the page. The names are those of TypeScript's type files
// (lib.dom, lib.es*), of every object the browser has, and those of
// browser-names.json: what Chromium has and the type files do not.

let names = null;

function readPlatformNames() {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const dir = path.dirname(fileURLToPath(import.meta.resolve('typescript')));
    const files = fs.readdirSync(dir).filter((f) => /^lib\.(dom|es[\w.]*)\.d\.ts$/.test(f) && !/\.full\./.test(f));
    if (!files.includes('lib.dom.d.ts') || !files.includes('lib.es5.d.ts')) throw new Error(`lint: the type files of TypeScript are not in ${dir}`);
    const interfaces = new Map(); // name -> { members, parents }
    const roots = []; // the interfaces of real objects (declare var X: …), not of option bags
    const out = new Set();
    const nameOf = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteral(n)) ? n.text : null);
    const addMembers = (list, to) => {
        for (const m of list) {
            const n = nameOf(m.name);
            if (n) to.add(n);
        }
    };
    const read = (statements) => {
        for (const s of statements) {
            if (ts.isInterfaceDeclaration(s)) {
                const e = interfaces.get(s.name.text) ?? { members: new Set(), parents: new Set() };
                addMembers(s.members, e.members);
                for (const h of s.heritageClauses ?? []) for (const t of h.types) if (ts.isIdentifier(t.expression)) e.parents.add(t.expression.text);
                interfaces.set(s.name.text, e);
            } else if (ts.isVariableStatement(s)) {
                for (const d of s.declarationList.declarations) {
                    const n = nameOf(d.name);
                    if (!n) continue;
                    out.add(n);
                    roots.push(n);
                    if (d.type && ts.isTypeLiteralNode(d.type)) addMembers(d.type.members, out);
                    if (d.type && ts.isTypeReferenceNode(d.type) && ts.isIdentifier(d.type.typeName)) roots.push(d.type.typeName.text);
                }
            } else if (ts.isFunctionDeclaration(s) && s.name) out.add(s.name.text);
            else if (ts.isModuleDeclaration(s)) {
                out.add(s.name.text);
                if (s.body && ts.isModuleBlock(s.body)) read(s.body.statements);
            }
        }
    };
    for (const f of files) read(ts.createSourceFile(f, fs.readFileSync(path.join(dir, f), 'utf8'), ts.ScriptTarget.Latest, false).statements);
    roots.push('Window', 'Location', 'ArrayLike', 'ReadonlyArray', 'IArguments', 'CallableFunction', 'NewableFunction', 'RegExpExecArray', 'RegExpMatchArray', 'Iterator', 'Generator');
    const seen = new Set();
    for (const n of roots) {
        const todo = [n];
        while (todo.length) {
            const i = todo.pop();
            const e = interfaces.get(i);
            if (!e || seen.has(i)) continue;
            seen.add(i);
            for (const m of e.members) out.add(m);
            todo.push(...e.parents);
        }
    }
    for (const n of JSON.parse(fs.readFileSync(path.join(here, 'browser-names.json'), 'utf8'))) out.add(n);
    // A changed layout of the type files must not turn the list into an empty one.
    for (const n of ['innerHTML', 'value', 'fetch', 'assign', 'constructor', 'href', 'cookie']) if (!out.has(n)) throw new Error(`lint: ${n} not found in TypeScript's type files`);
    return out;
}

/** Can a module give a field of its own objects this name? */
export function ownName(name) {
    if (FREE.has(name)) return true;
    if (/^__|^(webkit|moz|ms|o)[A-Z]|^on[a-z]+$/.test(name) || INSTEAD.has(name)) return false;
    names ??= readPlatformNames();
    return !names.has(name);
}
