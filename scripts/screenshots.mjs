// Retakes the pictures of the page that the README shows: node scripts/screenshots.mjs
//
// It opens this checkout's page in a browser and uses it as a visitor would, with a stand-in for the
// picture service that answers with the example outfit from public/examples/. So it needs no key, spends
// nothing, and every picture in the screenshots is one the repository already holds.
// Where the installed Chromium is not the one Playwright pins, set CHROMIUM_EXECUTABLE to its path.

import http from "node:http";
import path from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright";

import { createApp } from "../server.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "docs/screenshots");
mkdirSync(out, { recursive: true });

// The page as GitHub Pages serves it: under /fitbash/, with no helper behind it.
const app = createApp();
const server = http
  .createServer((req, res) => {
    if (!req.url.startsWith("/fitbash/") || req.url.startsWith("/fitbash/api/")) return res.writeHead(404).end();
    req.url = req.url.slice("/fitbash".length);
    app(req, res);
  })
  .listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const site = `http://127.0.0.1:${server.address().port}/fitbash/`;

const outfit = readFileSync(path.join(root, "public/examples/outfit.webp")).toString("base64");
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });

/** A page on the site with the stand-in picture service behind it. */
async function open(context) {
  const ctx = await browser.newContext({ deviceScaleFactor: 2, reducedMotion: "reduce", ...context });
  // A device with a share sheet, so the Share button is in the picture.
  await ctx.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async () => {};
  });
  const page = await ctx.newPage();
  await page.route("https://generativelanguage.googleapis.com/**", (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const json = (body) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (request.method() === "GET") return json({ models: [] });
    json({ steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/webp", data: outfit }] }] });
  });
  await page.goto(site);
  await page.waitForSelector("#example:not([hidden])");
  await page.waitForFunction(() => [...document.querySelectorAll("#example img")].every((picture) => picture.complete && picture.naturalWidth > 0));
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/** Connect a (placeholder) key, load the example's three pieces and make the outfit. */
async function makeTheExample(page) {
  await page.fill("#provider-key", "a-placeholder-not-a-key");
  await page.waitForFunction(() => /works/.test(document.querySelector("#provider-key-status").textContent));
  await page.evaluate(() => (document.querySelector("#settings").open = false));
  await page.click("#example-try");
  await page.waitForFunction(() => document.querySelectorAll(".item").length === 3);
  await page.click("#generate");
  await page.waitForFunction(() => document.querySelector("#progress").textContent.includes("ready"));
  await page.waitForSelector(".past");
}

/** Save a PNG as WebP, a third of the size, using the browser's own encoder. */
async function save(name, png) {
  const page = await browser.newPage();
  const data = await page.evaluate(async (source) => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const canvas = document.createElement("canvas");
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    canvas.getContext("2d").drawImage(picture, 0, 0);
    return canvas.toDataURL("image/webp", 0.9).split(",")[1];
  }, `data:image/png;base64,${png.toString("base64")}`);
  await page.close();
  writeFileSync(path.join(out, name), Buffer.from(data, "base64"));
  console.log(`${name}: ${Math.round(Buffer.from(data, "base64").length / 1024)} KB`);
}

// 1. A first visit on a computer: the name, and three pictures in, one outfit out.
{
  const page = await open({ viewport: { width: 1180, height: 900 } });
  const bottom = await page.$eval("#example", (node) => Math.ceil(node.getBoundingClientRect().bottom + 8));
  await save("first-visit.webp", await page.screenshot({ clip: { x: 0, y: 0, width: 1180, height: bottom } }));
  await page.context().close();
}

// 2. An outfit made: the pieces, the look and the picture, side by side.
{
  const page = await open({ viewport: { width: 1180, height: 1000 } });
  await makeTheExample(page);
  await page.locator(".workspace").scrollIntoViewIfNeeded();
  await save("outfit.webp", await page.locator(".workspace").screenshot());
  await page.context().close();
}

// 3. On a phone: the first screen in the dark colours, the choices for a look, and the finished outfit.
{
  const phone = devices["Pixel 7"];
  const screens = [];

  const first = await open({ ...phone, deviceScaleFactor: 2, colorScheme: "dark" });
  screens.push(await first.screenshot());
  await first.context().close();

  const page = await open({ ...phone, deviceScaleFactor: 2 });
  await makeTheExample(page);
  await page.check('input[name="style"][value="model"]', { force: true });
  await page.locator("#look-heading").scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, document.querySelector("#look-heading").getBoundingClientRect().top - 24));
  screens.push(await page.screenshot());
  await page.evaluate(() => window.scrollBy(0, document.querySelector("#stage").getBoundingClientRect().top - 12));
  screens.push(await page.screenshot());
  await page.context().close();

  // The three side by side, as three phones.
  const board = await browser.newPage({ viewport: { width: 1180, height: 800 }, deviceScaleFactor: 2 });
  await board.setContent(
    `<body style="margin:0;background:transparent"><div id="row" style="display:flex;gap:28px;padding:10px;width:max-content">${screens
      .map((png) => `<img src="data:image/png;base64,${png.toString("base64")}" style="width:330px;border-radius:26px;border:6px solid #17140f;box-shadow:0 10px 26px -14px rgba(23,20,15,.6)">`)
      .join("")}</div></body>`,
  );
  await board.waitForFunction(() => [...document.images].every((picture) => picture.complete));
  await save("phone.webp", await board.locator("#row").screenshot({ omitBackground: true }));
  await board.close();
}

await browser.close();
server.close();
