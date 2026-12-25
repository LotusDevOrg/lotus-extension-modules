// SPDX-License-Identifier: MIT
// The developer extension in a real Chrome and a real Firefox: real mouse
// clicks on real buttons, on saved pages answered at the site's own address.
// Nothing leaves this machine: the page is answered here, the Lotus node is a
// server of this test (--node http://127.0.0.1:<port>), and any other request
// fails.
//
//   npm run test:browser                      the browsers found on this machine
//   npm run test:browser -- chrome firefox    these two: one that is missing is an error
//
// CHROME and FIREFOX name a browser that is not found (Chrome or Chromium
// 126 or newer; Firefox 140 or newer).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { devExtension } from '../../scripts/dev-extension.mjs';
import { Chrome, buttons, byClass, chromePath, sleep, textOf, until } from './chrome.mjs';
import { Firefox, firefoxPath, snapProblem } from './firefox.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-dev-browser-'));

/** The saved page of X, what the module finds there, and its first post. */
const TIMELINE = path.join(root, 'test/fixtures/twitter/signed-in-timeline');
const KEYS = JSON.parse(fs.readFileSync(`${TIMELINE}.expected.json`, 'utf8')).found.map(({ profile, post }) => `twitter/${profile}${post ? `/${post}` : ''}`);
const [, profile, post] = KEYS[0].split('/');
const FIRST = { profile, post };
/** The bytes of a vote against it: "RANK", against, network 1, the profile in 16 bytes, the post in 8. */
const AGAINST = `6a0452414e4b00010110${Buffer.from(profile).toString('hex').padStart(32, '0')}08${BigInt(post).toString(16).padStart(16, '0')}`;

/** Set: the node takes the requests and never answers. */
let silent = false;

/** The node's answers: X has votes. */
const asked = [];
/** When it was asked, and when it had answered: for the networks it knows, then for scores. */
const noTimes = () => ({ networks: { asked: [], answered: [] }, scores: { asked: [], answered: [] } });
let times = noTimes();
function node(method, pathname, body) {
    asked.push(`${method} ${pathname}`);
    if (silent) return null;
    if (pathname === '/api/v1/social/platforms') return { platforms: [{ id: 1, name: 'twitter' }] };
    if (pathname === '/api/v1/social/decode') return { outputs: [{ vote: { platform: 'twitter', profileId: FIRST.profile, postId: FIRST.post, sentiment: JSON.parse(body).script.startsWith('6a0452414e4b51') ? 'positive' : 'negative' } }] };
    if (pathname.startsWith('/api/v1/social/twitter/')) return { summary: { ranking: 5e6, votesPositive: 12, votesNegative: 3 } };
    return { ranking: 0, votesPositive: 0, votesNegative: 0 }; // zeros for anything, as a node answers
}

const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (d) => { body += d; }).on('end', () => {
        const [pathname] = request.url.split('?');
        const answer = node(request.method, pathname, body);
        if (!pathname.endsWith('/decode')) {
            const { asked: at, answered } = times[pathname.endsWith('/platforms') ? 'networks' : 'scores'];
            at.push(Date.now());
            response.on('finish', () => answered.push(Date.now()));
        }
        if (answer !== null) response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
    });
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
/** Every build here: that node, and nothing printed. */
const local = { node: `http://127.0.0.1:${server.address().port}`, log: () => {} };

/** Per browser: start it, and open a page with an extension loaded; the page is answered here. */
const browsers = {
    chrome: {
        label: 'Chrome',
        exe: chromePath,
        start: (exe) => Chrome.start(exe, ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']),
        async open(chrome, dir, address, html) {
            await chrome.loadExtension(dir);
            const page = await chrome.newPage();
            await chrome.intercept(page.session, (u) => (u === address ? { body: html() } : null));
            await page.goto(address);
            page.loaded = Date.now();
            return page;
        },
    },
    firefox: {
        label: 'Firefox',
        exe: firefoxPath,
        problem: snapProblem,
        // (a proxy that is not there: only what is answered here, and this machine, can be reached)
        start: (exe) => Firefox.start(exe, { prefs: { 'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': 9, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': 9 } }),
        async open(firefox, dir, address, html) {
            await firefox.loadExtension(dir);
            const page = await firefox.newPage();
            await page.intercept((u) => (u === address ? { body: html() } : null));
            await page.goto(address);
            page.loaded = Date.now();
            return page;
        },
    },
};

const panelOf = async (page) => {
    const p = byClass(await page.nodes(), 'panel');
    return p && textOf(p).replace(/\s+/g, ' ');
};
const vote = async (page, button) => {
    await page.click(button);
    return until('the panel', () => panelOf(page));
};
/**
 * The way of a count, from the page to the node and back, for the message of
 * a test that waits in vain: the first step without a mark is the one that
 * is missing. (`scores`: the node is asked.)
 */
const steps = (page, scores = true) => async () => {
    const nodes = await page.nodes().catch(() => []);
    const bs = buttons(nodes);
    const after = (list) => list.length && `${list.length} times, last ${((list.at(-1) - page.loaded) / 1000).toFixed(1)} s after the page was loaded`;
    return [
        ['the extension runs in the page (its badge is there)', byClass(nodes, 'badge') && 'yes'],
        ['its buttons are on the page', bs.length && bs.map((b) => b.key).join(' ')],
        ...(scores ? [
            ['the page asked, and the extension asked the node for its networks', after(times.networks.asked)], ['the node answered', after(times.networks.answered)],
            ['the extension asked the node for scores', after(times.scores.asked)], ['the node answered', after(times.scores.answered)],
        ] : []),
        ['there is something on the buttons', bs.some((b) => b.counts.join('')) && bs.map((b) => b.counts.join('/')).join(' ')],
    ].map(([what, seen]) => `  [${seen ? 'x' : ' '}] ${what}: ${seen || 'NO'}`).join('\n');
};

const tests = {
    async 'X: buttons, counts, a simulated vote, an element the site used again'(kind, browser) {
        const out = path.join(tmp, kind, 'x');
        await devExtension({ module: 'twitter', out, ...local });
        const html = fs.readFileSync(`${TIMELINE}.html`, 'utf8');
        const page = await browsers[kind].open(browser, path.join(out, kind), 'https://x.com/home', () => html);
        const bs = await until('the counts', async () => {
            const b = buttons(await page.nodes());
            return b.length === KEYS.length && b[0].counts[0] === '12' && b;
        }, { steps: steps(page) });
        assert.deepEqual(bs.map((b) => b.key), KEYS);
        assert.deepEqual(bs[0].counts, ['12', '3']);

        await page.click(bs[0].down);
        const text = await until('the whole panel', async () => {
            const t = await panelOf(page);
            return t?.includes('The node reads') && t;
        });
        for (const s of ['SIMULATED VOTE: nothing is signed or sent', '▼ Against', 'X (Twitter) (number 1)', `Profile ${FIRST.profile}`, `Post ${FIRST.post}`, `https://x.com/${FIRST.profile}/status/${FIRST.post}`, '12 for, 3 against', AGAINST, `The node reads this script as: twitter / ${FIRST.profile} / ${FIRST.post} / negative`]) assert.ok(text.toLowerCase().includes(s.toLowerCase()), `the panel lacks "${s}":\n${text}`);
        assert.ok(!text.includes('Wrong item'));

        // A click made by the page itself counts for nothing.
        await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
        assert.equal(await panelOf(page), undefined);
        await page.eval(`document.querySelector('[data-lotus-rank]').click()`);
        await new Promise((r) => setTimeout(r, 500));
        assert.equal(await panelOf(page), undefined);

        // The site puts another post into the same element.
        await page.eval(`(() => {
            const article = document.querySelector('[data-lotus-rank]').closest('article');
            for (const a of article.querySelectorAll('a')) a.setAttribute('href', a.getAttribute('href').replace(/${FIRST.profile}/i, 'mallory').replace('${FIRST.post}', '1860000000000000999'));
        })()`);
        // No vote for the first post may come out of it. A runtime that keeps the button: the panel warns.
        // One that reads the element again: no vote, it says so, and the button is then the new post's.
        const NEW = 'twitter/mallory/1860000000000000999';
        const button = async () => buttons(await page.nodes())[0];
        await page.click((await button()).up);
        const after = await until('a panel, or the button of the new post', async () => (await panelOf(page)) ?? ((await button())?.key === NEW && 'drawn again'));
        if (after === 'drawn again') {
            assert.ok(textOf((await page.nodes())[0]).includes('not sent: the page changed here'));
            assert.match(await vote(page, (await button()).up), /Profile mallory .*Post 1860000000000000999/);
        } else assert.ok(after.includes(`Wrong itemThis button was drawn for ${KEYS[0]}, and the page now shows ${NEW}`), after);
        assert.ok(asked.every((a) => /^(GET|POST) \/api\/v1\/social\//.test(a)), asked.join('\n'));
    },

    async 'a node that does not answer: the panel says "simulated" at once, and nothing looks sent'(kind, browser) {
        const out = path.join(tmp, kind, 'silent');
        await devExtension({ module: 'twitter', out, ...local });
        const page = await browsers[kind].open(browser, path.join(out, kind), 'https://x.com/home', () => fs.readFileSync(`${TIMELINE}.html`, 'utf8'));
        const b = await until('the counts', async () => {
            const x = buttons(await page.nodes())[0];
            return x?.counts[0] === '12' && x;
        }, { steps: steps(page) });
        // The first post's score was read; the node is asked how it reads the script, and never says.
        silent = true;
        await page.click(b.up);
        // (once the node is given up, the panel no longer says that it is asking)
        const text = await until('the panel', () => panelOf(page));
        assert.ok(text.includes('SIMULATED VOTE: nothing is signed or sent') && text.includes('asking the node…'), text);
        const nodes = await page.nodes();
        assert.deepEqual(buttons(nodes)[0].counts, ['12', '3']);
        assert.doesNotMatch(textOf(nodes[0]), /sending/i);
        assert.match(textOf(byClass(nodes, 'badge')), /votes are simulated/);
    },

    async 'a network without a number: the link, no count, and no zeros; a new build'(kind, browser) {
        const dir = path.join(tmp, kind, 'repo');
        fs.mkdirSync(path.join(dir, 'src/modules'), { recursive: true });
        fs.cpSync(path.join(root, 'sdk'), path.join(dir, 'sdk'), { recursive: true });
        const source = (label) => `import { SDK_VERSION, type Found, type Page, type SiteModule } from 'lotus-site-sdk';
export const demo: SiteModule = {
    sdk: SDK_VERSION, id: 'demo', label: '${label}', platform: 'new:example', origins: ['https://example.com'], matches: ['https://example.com/*'],
    scan(page: Page): Found[] {
        return page.querySelectorAll('article').flatMap((el): Found[] => {
            const link = el.querySelector('a[href]');
            return link ? [{ kind: 'post', link, anchor: link, place: 'after', container: el }] : [];
        });
    },
};\n`;
        const LINK = 'https://example.com/someone/entry-7.html';
        const file = path.join(dir, 'src/modules/demo.ts');
        fs.writeFileSync(file, source('First'));
        const out = path.join(tmp, kind, 'demo');
        const running = await devExtension({ module: 'demo', dir, out, watch: true, ...local });
        let loads = 0;
        try {
            const manifest = path.join(out, kind, 'manifest.json');
            await until('the first build', () => fs.existsSync(path.join(out, kind, 'build.json')));
            const page = await browsers[kind].open(browser, path.join(out, kind), 'https://example.com/', () => {
                loads++;
                // (the page has an element with the name of the panel's: it is not taken for an old build)
                return '<!doctype html><title>Demo</title><lotus-dev-extension></lotus-dev-extension><article><h2>Post</h2><a href="/someone/entry-7.html">7</a></article>';
            });
            const [b] = await until('no count', async () => {
                const x = buttons(await page.nodes());
                return x[0]?.counts[0] === '–' && x;
            }, { steps: steps(page, false) });
            await page.click(b.up);
            const text = await until('the panel', () => panelOf(page));
            for (const s of ['SIMULATED VOTE: nothing is signed or sent', 'Network new:example', `Link ${LINK}`, 'Target none yet']) assert.ok(text.includes(s), `the panel lacks "${s}":\n${text}`);
            assert.deepEqual(asked.filter((a) => a.includes('example')), []);
            await sleep(3000);
            assert.equal(loads, 1, 'the page was loaded again');
            assert.ok(!/\b0 for\b/.test(text), text);

            // A change is built, and the open page takes it by itself.
            fs.writeFileSync(file, source('Second'));
            await until('the second build', () => fs.readFileSync(manifest, 'utf8').includes('Second'));
            await until('the page with the second build', async () => {
                const badge = byClass(await page.nodes().catch(() => []), 'badge');
                return badge && textOf(badge).includes('Second');
            }, { steps: steps(page, false) });
            const [again, ...more] = await until('its button', async () => {
                const x = buttons(await page.nodes().catch(() => []));
                return x[0]?.key === `new:example/${LINK}` && x;
            }, { steps: steps(page, false) });
            assert.equal(more.length, 0, 'the buttons of the first build are still there');
            assert.match(await vote(page, again.up), /SIMULATED VOTE/);
            assert.ok(loads <= 2, `the page was loaded ${loads} times`);
        } finally {
            await running.stop();
        }
    },
};

const asks = process.argv.slice(2);
const kinds = asks.length ? asks : Object.keys(browsers).filter((k) => browsers[k].exe());
let failed = 0;
if (!kinds.length) {
    failed++;
    console.error('no browser found: set CHROME or FIREFOX to its path');
}
for (const kind of kinds) {
    const exe = browsers[kind]?.exe();
    if (!exe) {
        failed++;
        console.error(`FAIL  ${kind}: not found${browsers[kind] ? `, set ${kind.toUpperCase()} to its path` : ''}`);
        continue;
    }
    const problem = browsers[kind].problem?.(exe);
    if (problem) {
        // Asked for, it is an error; found by itself, the other browser is tested.
        const error = asks.length || kinds.length === 1;
        if (error) failed++;
        console.error(`${error ? 'FAIL ' : '     '} ${browsers[kind].label}: not tested. ${problem}`);
        continue;
    }
    for (const [name, run] of Object.entries(tests)) {
        asked.length = 0;
        times = noTimes();
        silent = false;
        let browser;
        const start = Date.now();
        try {
            browser = await browsers[kind].start(exe);
            const ready = Date.now();
            await run(kind, browser);
            console.log(`ok    ${browsers[kind].label} ${browser.version}: ${name} (${Math.round((Date.now() - ready) / 1000)} s, and ${Math.round((ready - start) / 1000)} s for the browser to start)`);
        } catch (e) {
            failed++;
            console.error(`FAIL  ${browsers[kind].label} ${browser?.version ?? exe}: ${name}\n${e.stack ?? e}`);
        } finally {
            await browser?.close();
        }
        if (!browser) break; // it did not start: nor will it for the next test
    }
}
for (const k of Object.keys(browsers)) if (!kinds.includes(k)) console.log(`      ${browsers[k].label}: not tested (${asks.length ? 'not asked' : 'not found'})`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0); // (the server of the node stops with it)
