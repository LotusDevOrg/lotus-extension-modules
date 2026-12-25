// SPDX-License-Identifier: MIT
// What a module sees of the page: the Page and PageElement of the SDK, over a
// real document. The extension gives a module the same view, with the same
// rules, so a module that works here works there. A view can be asked for what
// PageElement names and for nothing else: from it there is no way back to the
// element, its text or its window. Only elementOf (the extension, the tests
// and the playground) turns it back into the element.
import type { Page, PageElement } from 'lotus-site-sdk';
import { ATTRIBUTES, attributeAllowed, selectorProblem } from './attributes.mjs';

/** A module asked for something a module does not read. */
export class ModuleRuleError extends Error {}

const elements = new WeakMap<object, Element>();
const views = new WeakMap<Element, PageElement>();
const pages = new WeakMap<Document, Page>();
const documents = new WeakMap<object, Document>();

// The page can hide a member of a form behind a field of that name
// (<input name="querySelector">): the members are taken from the prototypes.
type Method = 'querySelector' | 'querySelectorAll' | 'closest' | 'matches' | 'getAttribute' | 'hasAttribute';
const method = <R>(name: Method) => {
    const f = Element.prototype[name] as (arg: string) => unknown;
    return (el: Element, arg: string) => Reflect.apply(f, el, [arg]) as R;
};
const getter = (proto: object, name: string) => {
    const get = Object.getOwnPropertyDescriptor(proto, name)!.get!;
    return (el: Element) => Reflect.apply(get, el, []) as Element | null;
};
const find = method<Element | null>('querySelector');
const findAll = method<NodeListOf<Element>>('querySelectorAll');
const closest = method<Element | null>('closest');
const matches = method<boolean>('matches');
const attribute = method<string | null>('getAttribute');
const hasAttribute = method<boolean>('hasAttribute');
const containsNode = Node.prototype.contains;
const parent = getter(Node.prototype, 'parentElement');
const next = getter(Element.prototype, 'nextElementSibling');
const previous = getter(Element.prototype, 'previousElementSibling');

/** A text, and not something that becomes one: that could be another text at the next reading. */
function text(x: unknown): string {
    if (typeof x !== 'string') throw new ModuleRuleError('a selector or the name of an attribute is a text');
    return x;
}

function selector(given: string): string {
    const s = text(given);
    const bad = selectorProblem(s);
    if (bad !== null) throw new ModuleRuleError(`the selector ${JSON.stringify(s)} asks about ${bad}: a module looks for elements by their address, id, class, role or data-*, never by the words or the fields they hold`);
    return s;
}

function readable(given: string): string {
    const name = text(given);
    if (!attributeAllowed(name)) throw new ModuleRuleError(`the attribute "${name}" is not one a module reads (${ATTRIBUTES.join(', ')})`);
    return name;
}

function real(view: object): Element {
    const el = elements.get(view);
    if (!el) throw new ModuleRuleError('not an element of the page');
    return el;
}

class ElementView implements PageElement {
    querySelector(s: string): PageElement | null {
        return viewOf(find(real(this), selector(s)));
    }
    querySelectorAll(s: string): readonly PageElement[] {
        return viewsOf(findAll(real(this), selector(s)));
    }
    closest(s: string): PageElement | null {
        return viewOf(closest(real(this), selector(s)));
    }
    matches(s: string): boolean {
        return matches(real(this), selector(s));
    }
    contains(other: PageElement | null): boolean {
        return other !== null && (Reflect.apply(containsNode, real(this), [real(other)]) as boolean);
    }
    getAttribute(name: string): string | null {
        return attribute(real(this), readable(name));
    }
    hasAttribute(name: string): boolean {
        return hasAttribute(real(this), readable(name));
    }
    get parentElement(): PageElement | null {
        return viewOf(parent(real(this)));
    }
    get nextElementSibling(): PageElement | null {
        return viewOf(next(real(this)));
    }
    get previousElementSibling(): PageElement | null {
        return viewOf(previous(real(this)));
    }
}
Object.defineProperty(ElementView.prototype, 'constructor', { value: undefined });
Object.freeze(ElementView.prototype);

/** The view of an element: one per element, so that a module can compare them. */
export function viewOf(el: Element): PageElement;
export function viewOf(el: Element | null): PageElement | null;
export function viewOf(el: Element | null): PageElement | null {
    if (!el) return null;
    let v = views.get(el);
    if (!v) {
        v = Object.freeze(new ElementView());
        views.set(el, v);
        elements.set(v, el);
    }
    return v;
}

function viewsOf(list: NodeListOf<Element>): readonly PageElement[] {
    return Object.freeze(Array.from(list, (el) => viewOf(el)));
}

/** The element of a view, or null for anything else. */
export function elementOf(view: unknown): Element | null {
    return typeof view === 'object' && view !== null ? (elements.get(view) ?? null) : null;
}

// Its methods are of the class, as an element's are: a view has nothing of
// its own, so a copy of it ({ ...page }) is empty.
class PageView implements Page {
    querySelector(s: string): PageElement | null {
        return viewOf(Reflect.apply(Document.prototype.querySelector, realPage(this), [selector(s)]) as Element | null);
    }
    querySelectorAll(s: string): readonly PageElement[] {
        return viewsOf(Reflect.apply(Document.prototype.querySelectorAll, realPage(this), [selector(s)]) as NodeListOf<Element>);
    }
}
Object.defineProperty(PageView.prototype, 'constructor', { value: undefined });
Object.freeze(PageView.prototype);

function realPage(view: object): Document {
    const doc = documents.get(view);
    if (!doc) throw new ModuleRuleError('not the page');
    return doc;
}

/** The view of the whole page. */
export function pageOf(doc: Document): Page {
    let p = pages.get(doc);
    if (!p) {
        p = Object.freeze(new PageView());
        pages.set(doc, p);
        documents.set(p, doc);
    }
    return p;
}
