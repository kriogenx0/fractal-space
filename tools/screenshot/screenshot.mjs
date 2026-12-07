// Captures Orbit Breach's in-game screenshot for Dance Party Games (dancepartygames.com): serves dist/,
// starts a run in headless Chromium and writes dist/dpg/screenshot-{1280,640}.{webp,jpg}, which the
// hub shows in its lobby. Run `make screenshot` after a change to how the game looks, then commit
// the four files. CHROMIUM_PATH points at another Chromium than Playwright's own.
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const ROOT = resolve(new URL('../../dist/', import.meta.url).pathname);
const OUT = join(ROOT, 'dpg');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

// A small static server for dist/, enough for the game page.
function serve() {
  const server = createServer((req, res) => {
    const path = resolve(ROOT, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname)}`);
    if (!path.startsWith(ROOT) || !existsSync(path) || statSync(path).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(res);
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

// The first walls of a run on Normal closing in, with the pilot steered a little off its start.
async function play(page) {
  await page.locator('#start').click();
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(300);
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(1500);
}

// Crops the middle of the arena to 16:10, inside its border and the score text along its top, and encodes it at both sizes as WebP and JPEG with the browser's encoders.
async function encode(page, png) {
  return page.evaluate(async (dataUrl) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const sourceHeight = 0.82 * Math.min(image.height, (image.width * 10) / 16);
    const sourceWidth = (sourceHeight * 16) / 10;
    const sx = (image.width - sourceWidth) / 2;
    const sy = (image.height - sourceHeight) / 2;
    const out = {};
    for (const width of [1280, 640]) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = (width * 10) / 16;
      canvas.getContext('2d').drawImage(image, sx, sy, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
      out[`${width}.webp`] = canvas.toDataURL('image/webp', 0.82);
      out[`${width}.jpg`] = canvas.toDataURL('image/jpeg', 0.84);
    }
    return out;
  }, `data:image/png;base64,${png.toString('base64')}`);
}

const server = await serve();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  await page.goto(`http://127.0.0.1:${server.address().port}/orbit-breach.html`);
  await page.locator('#arena').waitFor();
  await play(page);
  const files = await encode(page, Buffer.from((await page.locator('#arena').evaluate((canvas) => canvas.toDataURL('image/png'))).split(',')[1], 'base64'));
  mkdirSync(OUT, { recursive: true });
  for (const [name, dataUrl] of Object.entries(files)) {
    writeFileSync(join(OUT, `screenshot-${name}`), Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  console.log(`Wrote ${Object.keys(files).length} files to dist/dpg/`);
} finally {
  await browser.close();
  server.close();
}
