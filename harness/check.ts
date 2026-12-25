// SPDX-License-Identifier: MIT
// The rules every site module and everything it finds must follow, as
// plain checks: the tests (test/contract.test.ts) and the playground
// (playground/) use the same ones. Each check returns a list of problems,
// empty when all is well.
import { SDK_VERSION, type Found, type SiteModule } from 'lotus-site-sdk';
import { attributeAllowed, selectorProblem } from './attributes.mjs';
import { descriptionProblems, hostCovers, matchHosts } from './description.mjs';
import { SITES, isNewNetwork } from './networks.mjs';
import { elementOf, pageOf, viewOf } from './page-view';
import { addressOf, readAddress, targetOf, type Claimed, type Target } from './resolve';

/** An item as the extension takes it: the elements a module pointed at, and what the extension read from them. */
export interface Item {
    kind: Target['kind'];
    /** What a vote on the item is on; null on a network that has no number yet ('new:…'): nobody can vote there. */
    target: Target | null;
    /** The address of the item's link, and of its author's when the module points at one. */
    link: string;
    authorLink?: string;
    /** The ids that the element the module points at holds (Found.idElement). */
    idElement?: Record<string, string>;
    /** Only when the link claims its author: read from the page (the author's own link says the same), or as the link writes it. */
    author?: 'read_from_page' | 'as_written';
    anchor: Element;
    place: Found['place'];
    container: Element;
    /** The links themselves: the item's, and its author's. */
    linkElement: Element;
    authorElement?: Element;
}

/** The name of an item in lists and messages: "<platform>/<profile>[/<post>]", "entity/<key>", or the address of its link when the network has no number. */
export function keyOf(item: Pick<Item, 'target' | 'link'>): string {
    const t = item.target;
    return t ? `${t.platform}/${t.profile}${t.post ? '/' + t.post : ''}` : item.link;
}

/** A selector for the anchor, as the .expected.json files hold it. */
function anchorSelector(el: Element): string {
    const tag = el.tagName.toLowerCase();
    // Ids a framework generates (React's "_R_…", ":r1:") change from one page load to the next.
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return `${tag}#${el.id}`;
    for (const a of ['data-testid', 'role']) {
        const v = el.getAttribute(a);
        if (v) return `${tag}[${a}="${v.replace(/["\\]/g, '\\$&')}"]`;
    }
    return tag;
}

/**
 * An item in an .expected.json (test/fixtures/README.md): what a vote on it
 * is on, in the same form for every program that reads a saved page (Lotus
 * Desktop's modules too). On a network that has no number yet, what the
 * module points at. `button` is this extension's own; its anchor is a
 * selector the anchor must match.
 */
export type ExpectedItem = { kind: Item['kind']; button: { place: Found['place']; anchor: string } } & (
    | { profile: string; post?: string; claimed: readonly Claimed[]; author?: Item['author'] }
    | Pick<Item, 'link' | 'authorLink' | 'idElement'>
);

/** The items of a page as its .expected.json holds them. */
export function expectedOf(items: readonly Item[]): ExpectedItem[] {
    return items.map(({ kind, target, author, link, authorLink, idElement, place, anchor }) => ({
        kind,
        ...(target
            ? { profile: target.profile, ...(target.post ? { post: target.post } : {}), claimed: target.claimed, ...(author ? { author } : {}) }
            : { link, ...(authorLink ? { authorLink } : {}), ...(idElement ? { idElement } : {}) }),
        button: { place, anchor: anchorSelector(anchor) },
    }));
}

/** The extension asks the page with a module's itemSelector itself: it follows the rules of the module's other selectors. */
function itemSelectorProblems(m: SiteModule): string[] {
    const bad = m.itemSelector === undefined ? null : selectorProblem(m.itemSelector);
    return bad === null ? [] : [`itemSelector ${JSON.stringify(m.itemSelector)}: it asks about ${bad}, which a module does not read`];
}

const CHANGES = 'doc/MIGRATE-1-TO-2.md shows what changed since version 1';

/** Problems of what a module says about itself (harness/description.mjs), its version and its itemSelector. */
export function checkModule(m: SiteModule): string[] {
    const out: string[] = [];
    if (m.sdk !== SDK_VERSION) out.push(`sdk ${String(m.sdk)}: this repository has version ${SDK_VERSION} of the interface (sdk/index.ts); ${CHANGES}`);
    const { id, label, platform, origins, matches } = m;
    const has = Object.keys(m).filter((k) => m[k as keyof SiteModule] !== undefined);
    out.push(...descriptionProblems({ id, label, platform, origins, matches, has }).map(([, why]) => why));
    if (has.includes('scan') && typeof m.scan !== 'function') out.push('scan: not a function');
    out.push(...itemSelectorProblems(m));
    return out;
}

const FIELDS = ['kind', 'link', 'authorLink', 'idElement', 'anchor', 'place', 'container'];
const VOID = ['img', 'input', 'br', 'hr', 'svg', 'video', 'audio', 'iframe', 'textarea', 'select', 'a', 'button'];

/** The ids an element holds, in the attributes a module can read. */
function idsOf(el: Element): Record<string, string> {
    return Object.fromEntries([...el.attributes].filter((a) => /^(id|data-.+)$/.test(a.name) && attributeAllowed(a.name)).map((a) => [a.name, a.value]));
}

/**
 * Is `other` an address like `own`, so of an item of the same kind? For a
 * network whose rules nobody has written yet, by the form alone. Alike are:
 * the same page asked for another item (/item?id=1, /item?id=2); the same
 * last part but for its digits (/p/1, /p/2; /alice/entry-1.html,
 * /bob/entry-2.html); the same word after another name (/alice/post/3kab,
 * /bob/post/3kzz). Of two forms that differ otherwise nothing is known.
 */
function likeAddress(own: string, other: string): boolean {
    if (own === other) return true;
    const [a, b] = [readAddress(own), readAddress(other)];
    if (!a || !b || a.host !== b.host || a.path.length !== b.path.length) return false;
    const before = (path: string[]) => path.slice(0, -1).join('/');
    const asks = (address: string) => [...new URL(address).searchParams.keys()].sort().join('&');
    if (a.path.join('/') === b.path.join('/')) return !/[0-9]/.test(a.path.join('/')) && asks(own) !== '' && asks(own) === asks(other);
    const form = (path: string[]) => (path.at(-1) ?? '').replace(/[0-9]+/g, '0');
    const word = a.path.length > 1 && a.path.at(-2) === b.path.at(-2);
    if (form(a.path) === form(b.path) && form(a.path).includes('0')) return word || /[a-z]/i.test(form(a.path));
    return word && before(a.path) !== before(b.path);
}

/** The sites of a network whose links are read here; none for another one. */
const sitesOf = (platform: string): readonly string[] => (Object.hasOwn(SITES, platform) ? SITES[platform as keyof typeof SITES] : []);

/**
 * The address of a link as the browser opens it, written plainly: https, and
 * no user name, port, dot behind the host or percent sign for a plain letter.
 * '' when it opens no page of the web, or the same page again (#top).
 */
function plainly(address: string, page: URL): string {
    if (!/^\s*[^\s?#]/.test(address)) return '';
    try {
        const at = new URL(address, page);
        const path = at.pathname.replace(/%([2-7][0-9a-f])/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
        return /^https?:$/.test(at.protocol) ? `https://${at.hostname.replace(/\.+$/, '')}${path}${at.search}` : '';
    } catch {
        return '';
    }
}

/**
 * A link of the network's own site that names no target can be another post's
 * all the same (X: /i/web/status/2, /home/status/2), and whose it is, nobody
 * can say. Beside a post it counts as one when a part of its path is a number,
 * also the item's own. Beside a profile only the two forms X has for a post
 * without its author do: a text about a person may hold /hashtag/2026.
 */
function unclear(platform: string, kind: Target['kind'], plain: string): boolean {
    const [, host, path] = /^https:\/\/([^/]+)([^?#]*)/.exec(plain) ?? ['', '', ''];
    if (!sitesOf(platform).some((s) => host === s || host.endsWith(`.${s}`))) return false;
    return (kind === 'profile' ? /^\/i(?:\/web)?\/status\/[0-9]+(?:\/|$)/ : /\/[0-9]+(?:\/|$)/).test(path);
}

/** The host and the path of an address that ends with a number, or null. */
function numbered(address: string): string | null {
    const at = readAddress(address);
    return at && /^[0-9]+$/.test(at.path.at(-1) ?? '') ? [at.host, ...at.path].join('/').toLowerCase() : null;
}

/**
 * The link of another item beside the button, or null: in the anchor, also
 * when the anchor holds `link` itself (a post and the one it quotes, in one
 * box), or in the largest element around it that does not hold `link`. There
 * the button would seem to be the other item's.
 */
function besideAnother(link: Element, anchor: Element, isOther: (link: Element) => boolean): Element | null {
    let part = anchor;
    while (part.parentElement && !part.parentElement.contains(link)) part = part.parentElement;
    return [part, ...part.querySelectorAll('a')].find((el) => el.localName === 'a' && el.hasAttribute('href') && isOther(el)) ?? null;
}

/**
 * One item a module found in `doc`, as the extension takes it: every field an
 * element of the page, both links and the button inside the container, and
 * the target read from the address of the link. `item` is null when there is
 * no button; `problems` says what the module did wrong; `links` are the
 * elements of the item's link and of its author's. On a network that has no
 * number yet there is no target, which is not a problem. `asked`: the element
 * scanItem was asked about; the item is that element or inside it.
 */
export function itemOf(m: SiteModule, f: Found, doc: Document, url: URL, asked?: Element): { item: Item | null; problems: string[]; links: Element[] } {
    const problems: string[] = [];
    const none = (why: string) => ({ item: null, problems: [...problems, why], links: [] });
    // Each field is read once: what is checked is what is used.
    const given = { kind: f.kind, link: f.link, authorLink: f.authorLink, idElement: f.idElement, anchor: f.anchor, place: f.place, container: f.container };
    const extra = Object.keys(f).filter((k) => !FIELDS.includes(k));
    if (extra.length) problems.push(`fields ${extra.join(', ')}: a module points at elements (${FIELDS.join(', ')}); the extension works out the target and writes the words${extra.includes('target') ? ` (${CHANGES})` : ''}`);
    const link = elementOf(given.link);
    const container = elementOf(given.container);
    const anchor = elementOf(given.anchor);
    if (!link) return none('link is not an element of the page');
    if (!container) return none('container is not an element of the page');
    if (!anchor) return none('anchor is not an element of the page');
    const isLink = (el: Element) => el.localName === 'a' && el.hasAttribute('href');
    if (!isLink(link)) return none(`link is a <${link.localName}>: it must be an <a href>`);
    if (!doc.contains(container)) return none('container is not in the page');
    if (asked && !asked.contains(container)) return none('container is not in the element that scanItem was asked about');
    if (!container.contains(link)) return none('link is not inside container');
    if (!container.contains(anchor)) return none('anchor is not inside container');
    if (!['append', 'after', 'prepend'].includes(given.place)) return none(`place "${String(given.place)}"`);
    if (given.place !== 'after' && VOID.includes(anchor.localName)) return none(`a button cannot go inside <${anchor.localName}> (use place "after" or another anchor)`);
    if (given.place === 'after' && anchor === container) return none('place "after" with the container as anchor puts the button outside the item: take an anchor inside container');
    let idElement: Element | null = null;
    if (given.idElement !== undefined) {
        idElement = elementOf(given.idElement);
        if (!idElement || !doc.contains(idElement)) return none('idElement is not an element of the page');
        // Any other site can write what it likes into such an attribute.
        const sites = sitesOf(m.platform);
        if (sites.length && (url.protocol !== 'https:' || !sites.includes(url.host))) return none(`idElement counts on the network's own pages only (${sites.join(', ')}), and this page is on ${url.host}`);
    }

    let author: Element | null = null;
    if (given.authorLink !== undefined) {
        author = elementOf(given.authorLink);
        if (!author || !isLink(author)) return none('authorLink is not a link of the page');
        if (!container.contains(author)) return none('authorLink is not inside container');
    }

    const links = author ? [link, author] : [link];
    const address = addressOf(link, url);
    const authorAddress = author && addressOf(author, url);
    const target = targetOf(m.platform, address, idElement);
    const read = { target, link: address ?? '', ...(authorAddress ? { authorLink: authorAddress } : {}), ...(idElement ? { idElement: idsOf(idElement) } : {}), anchor, place: given.place, container, linkElement: link, ...(author ? { authorElement: author } : {}) };
    /** The address of another item beside the button: the vote would be on this one, and seem to be on that one. */
    const beside = (isOther: (address: string) => boolean) => {
        const el = besideAnother(link, anchor, (l) => isOther(addressOf(l, url) ?? ''));
        return el && `its button would be beside the link of another item, ${JSON.stringify(addressOf(el, url))}: put it into the item it is for, in a part that holds no other item's link`;
    };
    if (isNewNetwork(m.platform)) {
        const plain = 'a plain https address, or one that starts with "/" (no user name, port, percent sign or empty part in it)';
        const at = readAddress(address ?? '');
        const byAt = readAddress(authorAddress ?? '');
        if (!at) return none(`link ${JSON.stringify(address)}: the item's own link is ${plain}`);
        if (author && !byAt) return none(`authorLink ${JSON.stringify(authorAddress)}: the author's link is ${plain}`);
        // A network with a number names its hosts (harness/resolve.ts); here they are the module's own.
        const hosts = matchHosts(m.matches);
        const elsewhere = (host: string) => !hosts.some((h) => hostCovers(h, host));
        if (elsewhere(at.host)) return none(`link ${JSON.stringify(address)}: ${at.host} is not one of the sites of the module (matches: ${hosts.join(', ')})`);
        if (byAt && elsewhere(byAt.host)) return none(`authorLink ${JSON.stringify(authorAddress)}: ${byAt.host} is not one of the sites of the module (matches: ${hosts.join(', ')})`);
        if (given.kind !== 'post' && given.kind !== 'profile') return none(`kind "${String(given.kind)}": 'post' or 'profile' on a network`);
        if (given.kind === 'post' && author && likeAddress(address!, authorAddress!)) return none(`authorLink ${JSON.stringify(authorAddress)} is an address like the item's own: the link of a post, not of its author. Return the link of the author's page, or leave authorLink out.`);
        const other = given.kind === 'post' && beside((el) => el !== address && plainly(el, url) !== address && likeAddress(address!, plainly(el, url)));
        if (other) return none(other);
        return { item: { kind: given.kind, ...read }, problems, links };
    }
    if (!target) return none(`link ${JSON.stringify(address)} is not the address of an item of ${m.platform}`);
    const says = ['post', 'profile', 'entity'].includes(target.kind) ? target.kind : given.kind;
    if (says !== given.kind) problems.push(`kind "${given.kind}": the link is the address of a ${says}`);
    const who = author && targetOf(m.platform, authorAddress);
    // Two authors: no button (a module that sees it should find nothing there).
    if (who?.kind === 'profile' && who.profile !== target.profile) return none(`authorLink names ${who.profile}, link names ${target.profile}`);
    // The link of something else says nothing of the author, and may be somebody else's.
    if (author && who?.kind !== 'profile') return none(`authorLink ${JSON.stringify(authorAddress)} is not the address of a profile of ${m.platform}. Return the link of the author's page, or leave authorLink out.`);
    // For a profile: a post of somebody else.
    const other = target.kind !== 'entity' && beside((el) => {
        const plain = plainly(el, url);
        const of = targetOf(m.platform, plain, idElement);
        // A message's own link names no target either, without its idElement; with ?comment= it is a message of another chat.
        const itself = target.kind === 'message' && numbered(plain) === numbered(address!) && !new URL(plain).searchParams.has('comment');
        if (!of) return !itself && unclear(m.platform, target.kind, plain);
        return of.post !== undefined && (of.profile !== target.profile || (target.post !== undefined && of.post !== target.post));
    });
    if (other) return none(other);
    const claimed = target.claimed.includes('profile');
    return { item: { kind: target.kind, ...read, ...(claimed ? { author: who?.kind === 'profile' ? 'read_from_page' : 'as_written' } : {}) }, problems, links };
}

/** A whole scan as the extension takes it: the items, and the problems of each and of the list. `asked`: for what scanItem found, the element it was asked about. */
export function itemsOf(m: SiteModule, found: readonly Found[], doc: Document, url: URL, asked?: ReadonlyMap<Found, Element>): { items: Item[]; problems: string[] } {
    const items: Item[] = [];
    const problems: string[] = [];
    const seen = new Map<Element, Set<string>>();
    const places = new Set<Element>();
    const held: Array<{ name: string; item: Item; links: Element[] }> = [];
    found.forEach((f, i) => {
        const r = itemOf(m, f, doc, url, asked?.get(f));
        const name = r.item ? keyOf(r.item) : `item ${i + 1}`;
        for (const p of r.problems) problems.push(`${name}: ${p}`);
        if (!r.item) return;
        const had = seen.get(r.item.container) ?? new Set<string>();
        if (had.has(name)) problems.push(`${name}: found twice in the same container`);
        seen.set(r.item.container, had.add(name));
        // With one container for both, the link of one passes for the other's: in the page, nothing tells them apart.
        const { kind, container } = r.item;
        const other = held.find((h) => h.item.kind === kind && h.item.container === container && h.name !== name);
        if (other) problems.push(`${name}: its container also holds ${other.name}, another ${kind}. Give each item a container of its own: the smallest element that holds it and no other.`);
        if (places.has(r.item.anchor)) problems.push(`${name}: another item has its button at the same place. Give each item an anchor of its own.`);
        places.add(r.item.anchor);
        items.push(r.item);
        held.push({ name, item: r.item, links: r.links });
    });
    // An item inside another one (a reply, a quoted post) keeps its place and its links.
    // A profile may point at its name on one of its own posts.
    for (const outer of held) {
        for (const inner of held) {
            if (inner.item.container === outer.item.container || !outer.item.container.contains(inner.item.container)) continue;
            const [link, authorLink] = outer.item.kind === inner.item.kind ? outer.links : [];
            for (const [part, el] of Object.entries({ link, authorLink, anchor: outer.item.anchor })) {
                if (el && inner.item.container.contains(el)) problems.push(`${outer.name}: its ${part} is of another item, ${inner.name}, which is inside it`);
            }
        }
    }
    return { items, problems };
}

/** Run a module on a page, as the extension does: it sees the page through the page view. */
export function scanPage(m: SiteModule, doc: Document, url: URL): Found[] {
    return m.scan(pageOf(doc), new URL(url));
}

/** The items of a page, as the extension takes them. Throws when the module did something wrong: for the tests of a module. */
export function readPage(m: SiteModule, doc: Document, url: URL): Item[] {
    const { items, problems } = itemsOf(m, scanPage(m, doc, url), doc, url);
    if (problems.length) throw new Error(problems.join('\n'));
    return items;
}

/**
 * Incremental modules (itemSelector + scanItem): the runtime looks at the
 * items one by one and at the page-level ones apart; both ways must find
 * the same items as `scan` of the whole page. The same: what the vote is on,
 * and the very same elements of the page. A name alone would not do: with the
 * links of two posts exchanged, every name is still there.
 */
export function checkIncremental(m: SiteModule, doc: Document, url: URL, found: readonly Found[]): string[] {
    const { itemSelector } = m;
    if (itemSelector === undefined || !m.scanItem) return [];
    const bad = itemSelectorProblems({ ...m, itemSelector });
    if (bad.length) return bad;
    const one: Found[] = [];
    const asked = new Map<Found, Element>();
    for (const el of doc.querySelectorAll(itemSelector)) {
        const f = m.scanItem(viewOf(el), new URL(url), pageOf(doc));
        if (!f) continue;
        one.push(f);
        asked.set(f, el);
    }
    if (m.scanPage) one.push(...m.scanPage(pageOf(doc), new URL(url)));
    const all = [...doc.querySelectorAll('*')];
    const nth = (el: Element | null | undefined) => (el ? `<${el.localName}> ${all.indexOf(el)}` : 'none');
    /** Each item in full, and in short for the message. */
    const list = (of: readonly Found[]) => {
        const { items, problems } = itemsOf(m, of, doc, url, asked);
        return { problems, items: items.map((i) => `${i.kind} ${keyOf(i)}, button ${i.place} ${nth(i.anchor)}, container ${nth(i.container)}, ${i.author ?? 'author not claimed'}${i.authorLink ? ` ${i.authorLink}` : ''}${i.idElement ? ` ${JSON.stringify(i.idElement)}` : ''}`) };
    };
    const whole = list(found).items;
    const { items, problems } = list(one);
    const out = problems.map((p) => `scanItem, scanPage: ${p}`);
    const missing = less(whole, items);
    const more = less(items, whole);
    if (missing.length || more.length) out.push(`scanItem + scanPage do not find the items that scan finds. Only scan: [${missing.join('; ')}]. Only scanItem + scanPage: [${more.join('; ')}]`);
    return out;
}

/** Those of `a` that are not in `b`, each counted once. */
function less(a: readonly string[], b: readonly string[]): string[] {
    const left = [...b];
    return a.filter((x) => {
        const i = left.indexOf(x);
        if (i >= 0) left.splice(i, 1);
        return i < 0;
    });
}
