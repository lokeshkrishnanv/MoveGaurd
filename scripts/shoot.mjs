#!/usr/bin/env node
/**
 * Headless screenshot + console audit tool for visual verification.
 *
 * Usage:
 *   node scripts/shoot.mjs --url http://localhost:4180/ --out .agent-builds/x/shots/home.png
 *     [--width 1440] [--height 900] [--mobile] [--wait 1500] [--scroll 1200] [--full-page]
 *     [--theme light|dark] [--reduced-motion] [--click "<css selector>"]...
 *     [--actions '<json array>'] [--fake-camera path/to/video.y4m] [--gpu] [--timeout 45000]
 *
 * --actions steps (run in order after load + wait):
 *   {"click": "sel"} {"hover": "sel"} {"press": "Tab"} {"type": ["sel", "text"]} {"wait": 500}
 *   {"scroll": 1200}            window.scrollTo(0, y)
 *   {"scrollBy": 400}
 *   {"drag": {"from": [x, y], "to": [x, y], "steps": 20, "holdMs": 0}}
 *   {"mouse": [x, y]}           move the mouse
 *   {"shot": "path.png"}        intermediate screenshot (viewport)
 *   {"eval": "js expression"}   prints the JSON result
 *
 * Prints console errors/warnings, page errors and failed or 4xx/5xx requests. Exit code 0 even when
 * errors are found (read the report); exit 1 only when the page could not be loaded at all.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opts = { click: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) continue;
  const key = a.slice(2);
  const next = argv[i + 1];
  const isFlag = next === undefined || next.startsWith('--');
  if (key === 'click') {
    opts.click.push(next);
    i++;
  } else if (isFlag) {
    opts[key] = true;
  } else {
    opts[key] = next;
    i++;
  }
}

if (!opts.url) {
  console.error('Missing --url');
  process.exit(1);
}

const CANDIDATES = [
  process.env.MG_CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const executablePath = CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge executable found. Set MG_CHROME_PATH.');
  process.exit(1);
}

const mobile = Boolean(opts.mobile);
const width = Number(opts.width ?? (mobile ? 390 : 1440));
const height = Number(opts.height ?? (mobile ? 844 : 900));
const waitMs = Number(opts.wait ?? 1500);
const timeout = Number(opts.timeout ?? 45000);

const args = ['--no-first-run', '--no-default-browser-check', '--disable-extensions'];
if (!opts.gpu) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist');
if (opts['fake-camera']) {
  args.push(
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-video-capture=${path.resolve(String(opts['fake-camera']))}`,
  );
} else if (opts['fake-media']) {
  const n = Number(opts['fake-devices'] ?? 0);
  args.push(n > 1 ? `--use-fake-device-for-media-stream=device-count=${n}` : '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream');
}

const report = { console: [], pageErrors: [], failedRequests: [], evals: [] };
let browser;
try {
  browser = await chromium.launch({ executablePath, headless: true, args });
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: opts['reduced-motion'] ? 'reduce' : 'no-preference',
    colorScheme: opts.theme === 'dark' ? 'dark' : 'light',
    permissions: opts['fake-camera'] || opts['fake-media'] ? ['camera', 'microphone'] : [],
  });
  if (opts.theme === 'light' || opts.theme === 'dark') {
    await context.addInitScript((t) => {
      try {
        localStorage.setItem('mg-theme', t);
      } catch {}
    }, opts.theme);
  }
  if (opts.init) {
    await context.addInitScript({ content: String(opts.init) });
  }
  const page = await context.newPage();
  page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error' || type === 'warning') report.console.push(`[${type}] ${msg.text().slice(0, 500)}`);
  });
  page.on('pageerror', (err) => report.pageErrors.push(String(err?.stack ?? err).slice(0, 800)));
  page.on('requestfailed', (req) => report.failedRequests.push(`FAILED ${req.url()} ${req.failure()?.errorText ?? ''}`));
  page.on('response', (res) => {
    if (res.status() >= 400) report.failedRequests.push(`HTTP ${res.status()} ${res.url()}`);
  });

  await page.goto(String(opts.url), { waitUntil: 'load', timeout });
  await page.waitForTimeout(waitMs);

  for (const sel of opts.click) {
    await page.click(sel, { timeout: 5000 });
    await page.waitForTimeout(400);
  }
  if (opts.scroll !== undefined) {
    const y = opts.scroll === 'bottom' ? 'document.body.scrollHeight' : Number(opts.scroll);
    await page.evaluate(`window.scrollTo(0, ${y})`);
    await page.waitForTimeout(Math.max(600, waitMs / 2));
  }

  if (opts.actions) {
    const steps = JSON.parse(String(opts.actions));
    for (const step of steps) {
      if (step.click) await page.click(step.click, { timeout: 5000 });
      else if (step.hover) await page.hover(step.hover, { timeout: 5000 });
      else if (step.press) await page.keyboard.press(step.press);
      else if (step.type) await page.fill(step.type[0], step.type[1]);
      else if (step.wait) await page.waitForTimeout(step.wait);
      else if (step.scroll !== undefined) await page.evaluate((y) => window.scrollTo(0, y), step.scroll);
      else if (step.scrollBy !== undefined) await page.evaluate((y) => window.scrollBy(0, y), step.scrollBy);
      else if (step.mouse) await page.mouse.move(step.mouse[0], step.mouse[1]);
      else if (step.drag) {
        const { from, to, steps: n = 20, holdMs = 0 } = step.drag;
        await page.mouse.move(from[0], from[1]);
        await page.mouse.down();
        await page.mouse.move(to[0], to[1], { steps: n });
        if (holdMs) await page.waitForTimeout(holdMs);
        await page.mouse.up();
      } else if (step.shot) {
        fs.mkdirSync(path.dirname(path.resolve(step.shot)), { recursive: true });
        await page.screenshot({ path: step.shot });
        console.log(`shot: ${step.shot}`);
      } else if (step.eval) {
        const result = await page.evaluate(step.eval);
        report.evals.push({ expr: step.eval.slice(0, 120), result });
      }
    }
  }

  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(String(opts.out))), { recursive: true });
    await page.screenshot({ path: String(opts.out), fullPage: Boolean(opts['full-page']) });
    console.log(`shot: ${opts.out}`);
  }
} catch (err) {
  console.error(`LOAD/RUN ERROR: ${err?.message ?? err}`);
  if (browser) await browser.close();
  printReport();
  process.exit(1);
}
await browser.close();
printReport();

function printReport() {
  const lines = [];
  lines.push(`console (${report.console.length}):`);
  for (const l of report.console.slice(0, 40)) lines.push('  ' + l);
  lines.push(`pageErrors (${report.pageErrors.length}):`);
  for (const l of report.pageErrors.slice(0, 20)) lines.push('  ' + l);
  lines.push(`failedRequests (${report.failedRequests.length}):`);
  for (const l of report.failedRequests.slice(0, 40)) lines.push('  ' + l);
  if (report.evals.length) {
    lines.push('evals:');
    for (const e of report.evals) lines.push(`  ${e.expr} => ${JSON.stringify(e.result)?.slice(0, 1500)}`);
  }
  console.log(lines.join('\n'));
}
