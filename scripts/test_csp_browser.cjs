/* Real-browser check of the Content-Security-Policy on every page (CJR-90).
 * Run: node scripts/test_csp_browser.cjs
 * Requires Playwright and Chromium (CHROMIUM_PATH can override the executable).
 * Every page is served locally, in both shop states. Google, GoatCounter and the font host are answered
 * by stubs, so nothing is counted or sent. A copy with foreign scripts proves that the policy blocks them.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '..');
const basePath = '/-zero-cashflow/';
const origin = 'http://127.0.0.1';
const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png'};
const goat = 'izzopac-solutions.goatcounter.com';
const pages = [];
(function collect(folder) {
  for (const entry of fs.readdirSync(path.join(root, folder), {withFileTypes: true})) {
    const name = path.posix.join(folder, entry.name);
    if (entry.isDirectory() && !['.git', 'node_modules', '_shop'].includes(entry.name)) collect(name);
    else if (entry.isFile() && name.endsWith('.html')) pages.push(name);
  }
})('');
const gated = ['index.html', 'start.html', 'quickcards.html', 'website-auditor.html', 'website-fix-checklist.html', 'chaos-button.html'];

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izzopac-csp-'));
function stage(name, state) {
  const folder = path.join(temp, name);
  for (const item of ['assets', 'data', 'tools', '_shop', 'scripts/check_shop_pause.py', ...pages]) {
    const dest = path.join(folder, item);
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.cpSync(path.join(root, item), dest, {recursive: true,
      filter: file => !['.git', 'node_modules'].includes(path.basename(file)) && !fs.lstatSync(file).isSymbolicLink()});
  }
  execFileSync(process.env.PYTHON || 'python', ['scripts/check_shop_pause.py', '--set', state], {cwd: folder});
  return folder;
}
function edit(folder, file, old, replacement) {
  const target = path.join(folder, file), text = fs.readFileSync(target, 'utf8');
  assert.equal(text.split(old).length, 2, `${file}: one place for the test edit`);
  fs.writeFileSync(target, text.replace(old, replacement));
}

// GoatCounter's client sends by beacon, or by image without beacon. The stub does both.
const countStub = `window.goatcounter = Object.assign(window.goatcounter || {}, {
  get_data: vars => ({p: vars.path}),
  count: vars => { const url = window.goatcounter.endpoint + '?p=' + encodeURIComponent(vars.path);
    navigator.sendBeacon(url); const image = new Image(); image.src = url + '&image=1'; }
});`;

const results = [];
let browser;
async function check(name, {folder, ...options}, run) {
  const context = await browser.newContext({serviceWorkers: 'block', viewport: {width: 390, height: 850}, ...options});
  context.setDefaultTimeout(5000);
  const seen = {errors: [], external: [], fonts: [], goat: [], goatPaths: [], violations: [], google: 0, vendor: 0};
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e =>
      console.error(`CSP-VIOLATION ${e.effectiveDirective} ${e.blockedURI || 'inline'} ${e.sourceFile || ''}`));
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({contentType: 'text/css',
      body: "@font-face{font-family:'Manrope';src:url(https://fonts.gstatic.com/s/manrope/test.woff2) format('woff2')}" +
            "@font-face{font-family:'DM Mono';src:url(https://fonts.gstatic.com/s/dmmono/test.woff2) format('woff2')}"});
    if (url.hostname === 'fonts.gstatic.com') { seen.fonts.push(url.pathname); return route.fulfill({status: 404, body: ''}); }
    if (url.hostname === 'www.googleapis.com') {
      seen.google++;
      const category = {score: 0.9, auditRefs: []};
      return route.fulfill({contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify({lighthouseResult: {categories: {performance: category, accessibility: category, 'best-practices': category, seo: category}, audits: {}}})});
    }
    if (url.hostname === 'gc.zgo.at') { seen.vendor++; return route.fulfill({contentType: 'text/javascript', body: countStub}); }
    if (url.hostname === goat) {
      seen.goat.push(url.search.includes('image=1') ? 'image' : route.request().resourceType());
      seen.goatPaths.push(url.searchParams.get('p') || '');
      return route.fulfill({status: 204, body: ''});
    }
    if (url.origin !== origin) { seen.external.push(url.href); return route.abort(); }
    const file = path.resolve(folder, decodeURIComponent(url.pathname.slice(basePath.length)));
    if (!url.pathname.startsWith(basePath) || !file.startsWith(folder + path.sep) || !fs.existsSync(file)) {
      seen.errors.push('Missing local asset: ' + url.pathname);
      return route.fulfill({status: 404, body: 'Not found'});
    }
    return route.fulfill({path: file, contentType: mime[path.extname(file)] || 'application/octet-stream'});
  });
  const page = await context.newPage();
  page.on('pageerror', error => seen.errors.push(error.message));
  page.on('console', message => {
    const text = message.text();
    if (text.startsWith('CSP-VIOLATION') || /Content Security Policy/i.test(text)) seen.violations.push(page.url().split(basePath)[1] + ': ' + text);
  });
  try {
    await run(page, seen);
    results.push(true);
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push(false);
    console.error(`FAIL ${name}: ${error.stack}`);
  } finally { await context.close(); }
}
async function open(page, target) {
  const response = await page.goto(origin + basePath + target, {waitUntil: 'load'});
  assert.equal(response.status(), 200, target);
  await page.waitForTimeout(50);
}
function clean(seen) {
  assert.deepEqual(seen.violations, [], 'nothing blocked by the policy');
  assert.deepEqual(seen.errors, [], 'no browser errors');
  assert.deepEqual(seen.external, [], 'no request to another outside address');
}

(async () => {
  const folders = {open: stage('open', 'open'), paused: stage('paused', 'paused'), foreign: stage('foreign', 'paused')};
  // A copy with foreign scripts: one in the page, one from outside, and one known script changed by one character.
  edit(folders.foreign, 'privacy.html', '</body>',
    '<script>window.foreign = "inline";</script><script src="https://evil.example/x.js"></script>' +
    '<script src="assets/try-eval.js"></script></body>');
  // A file on the site itself is allowed ('self'), but even there eval stays blocked.
  fs.writeFileSync(path.join(folders.foreign, 'assets/try-eval.js'),
    'window.evaluated = "blocked"; try { window.evaluated = eval("\\"ran\\""); } catch (_) {}');
  edit(folders.foreign, 'contact.html', "briefing.querySelector('button[type=\"submit\"]').disabled = false;",
    "briefing.querySelector('button[type=\"submit\"]').disabled = false; ");
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/lib/chromium/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});
  console.log('Chromium', browser.version(), 'Playwright', require('playwright/package.json').version, 'Node', process.version);

  for (const state of ['open', 'paused']) {
    await check(`every page, shop ${state}, nothing blocked`, {folder: folders[state]}, async (page, seen) => {
      for (const file of pages) {
        await open(page, file);
        const policies = await page.locator('meta[http-equiv="Content-Security-Policy"]').count();
        assert.equal(policies, 1, file + ' has its policy');
        if (state === 'open' && gated.includes(file)) {
          await page.locator('[data-product-checkout]').first().waitFor({state: 'visible'});
        }
      }
      clean(seen);
      assert.ok(seen.fonts.length > 0, 'fonts from fonts.gstatic.com are allowed');
      console.log(`${state}: ${pages.length} pages, ${seen.fonts.length} font requests, 0 blocked`);
    });
  }

  for (const state of ['open', 'paused']) {
    await check(`tools work under the policy, shop ${state}`, {folder: folders[state], permissions: ['clipboard-read', 'clipboard-write']}, async (page, seen) => {
      await open(page, 'website-auditor.html');
      await page.locator('#site-url').fill('https://example.com');
      await page.locator('#run').click();
      await page.locator('#result').waitFor({state: 'visible'});
      assert.equal(await page.locator('#scores strong').first().innerText(), '90', 'auditor shows the scores');
      assert.equal(seen.google, 1, 'auditor reached the Google scan');
      for (const local of ['localhost.', 'localhost..', 'printer.local.', '127.0.0.1.']) {
        await page.locator('#site-url').fill('http://' + local);
        await page.locator('#run').click();
        await page.waitForTimeout(50);
      }
      assert.equal(seen.google, 1, 'local addresses with a trailing dot are refused before any scan');

      await open(page, 'contact.html');
      assert.equal(await page.locator('#briefing button[type="submit"]').isDisabled(), false, 'contact script ran');

      await open(page, 'tools/roi-calculator.html');
      await page.locator('#minutes').fill('30');
      assert.equal((await page.locator('#annual').innerText()).replace(/[^0-9]/g, ''), '10400', 'calculator recomputes');

      await open(page, 'quickcards-birthday.html');
      const button = page.locator('button[data-copy]').first(), message = await button.getAttribute('data-copy');
      await button.click();
      await page.waitForFunction(() => document.querySelector('button[data-copy]').textContent === 'Copied');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), message, 'QuickCards copies');

      await open(page, 'chaos-button.html');
      const question = await page.locator('#question').innerText();
      await page.locator('#next').click();
      assert.notEqual(await page.locator('#question').innerText(), question, 'the game gives a next question');
      clean(seen);
    });
  }

  await check('optional statistics after a yes are not blocked', {folder: folders.paused}, async (page, seen) => {
    await open(page, 'tools/roi-calculator.html');
    assert.equal(seen.vendor, 0, 'nothing loaded before a yes');
    await page.locator('#measurement-allow').click();
    await page.waitForFunction(() => typeof window.goatcounter?.count === 'function');
    await page.waitForTimeout(300);
    assert.equal(seen.vendor, 1, 'GoatCounter script loaded from gc.zgo.at');
    assert.ok(seen.goat.includes('ping') || seen.goat.includes('fetch') || seen.goat.includes('other'), 'beacon sent: ' + seen.goat);
    assert.ok(seen.goat.includes('image'), 'image fallback allowed: ' + seen.goat);
    const before = seen.goat.length;
    await open(page, 'website-auditor.html');
    await page.locator('#audit-measure-allow').click();
    await page.waitForTimeout(300);
    assert.ok(seen.goat.length > before, 'auditor count sent');
    clean(seen);
  });

  // Since proposal 40, 23 pages load assets/audit-measurement.js, which counts with fetch after a yes.
  // Without the counter in connect-src that fetch would be blocked without any visible error.
  for (const state of ['paused', 'open']) {
    for (const file of ['quickcards-birthday.html', 'product.html']) {
      await check(`statistics on ${file} leave only after a yes, shop ${state}`, {folder: folders[state]}, async (page, seen) => {
        await open(page, file);
        await page.waitForTimeout(300);
        assert.deepEqual(seen.goat, [], 'nothing sent without a choice');
        await page.locator('#audit-measure-decline').click();
        await page.waitForTimeout(300);
        assert.deepEqual(seen.goat, [], 'nothing sent after a no');
        await open(page, file);
        await page.waitForTimeout(300);
        assert.deepEqual(seen.goat, [], 'nothing sent on the next visit after a no');
        await page.locator('#audit-measure-settings').click();
        await page.locator('#audit-measure-allow').click();
        await page.waitForTimeout(300);
        assert.equal(seen.goat.length, 1, 'one count sent after a yes: ' + seen.goat);
        assert.match(seen.goatPaths[0], new RegExp('^/shop/' + file.slice(0, -5) + '/visit/'), 'counted path');
        clean(seen);
        console.log(`${state} ${file}: 0 counts before a yes, 1 after (${seen.goat[0]})`);
      });
    }
  }

  await check('foreign scripts on a copy are blocked', {folder: folders.foreign}, async (page, seen) => {
    await open(page, 'privacy.html');
    assert.equal(await page.evaluate(() => window.foreign), undefined, 'foreign script in the page did not run');
    const injected = await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.injected = true;';
      document.head.appendChild(script);
      return {injected: window.injected === true, evaluated: window.evaluated};
    });
    assert.deepEqual(injected, {injected: false, evaluated: 'blocked'}, 'injected script and eval blocked');
    await open(page, 'contact.html');
    assert.equal(await page.locator('#briefing button[type="submit"]').isDisabled(), true, 'changed script is blocked by its old hash');
    await page.waitForTimeout(100);
    const text = seen.violations.join('\n');
    assert.match(text, /privacy\.html: CSP-VIOLATION script-src-elem inline/, 'inline foreign script reported');
    assert.match(text, /CSP-VIOLATION script-src-elem https:\/\/evil\.example\/x\.js/, 'outside script reported');
    assert.match(text, /CSP-VIOLATION script-src unsafe-eval|CSP-VIOLATION script-src eval/, 'eval reported');
    assert.match(text, /contact\.html: CSP-VIOLATION script-src-elem inline/, 'changed script reported');
    assert.deepEqual(seen.external, [], 'the outside script was never requested');
    console.log('blocked:', seen.violations.length, 'violations as expected');
  });

  console.log(`CSP browser checks: ${results.filter(Boolean).length}/${results.length} passed.`);
  if (results.includes(false)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  fs.rmSync(temp, {recursive: true, force: true});
});
