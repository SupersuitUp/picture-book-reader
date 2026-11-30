// Browser check of the BUILT mount bundle: page turning in WebKit and Chromium
// at phone size, portrait and landscape.
//
// The rule (garysheng-books, 2026-11-30): a check of page turning taps next
// DURING flips and screenshots after each tap, then waits past the flip and
// screenshots the settled page. A frame taken mid-flip may show two pages; a
// SETTLED frame showing a slice of another page fails. On a real iPhone that
// slice stayed stuck while the counter moved on.
//
// Each placeholder page is one flat hue (make-fixture.mjs), so a settled frame
// is read by machine: every saturated pixel in the book must be the hue of the
// page the counter names. Anything else is a slice of another page.
//
// Usage: pnpm build && node check/flip-check.mjs
//   PLAYWRIGHT_DIR   folder holding node_modules/playwright (default: resolve normally)
//   CHROMIUM_PATH    a Chromium executable, when Playwright's own is missing
// Writes screenshots and report.json to check/out/. Exit 1 on any failure.
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { HUES, makeFixture } from "./make-fixture.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const out = join(here, "out");
const req = createRequire(process.env.PLAYWRIGHT_DIR ? join(process.env.PLAYWRIGHT_DIR, "x.js") : import.meta.url);
const { webkit, chromium, devices } = req("playwright");

for (const f of ["mount.js", "mount.global.js", "reader.css"]) {
  if (!existsSync(join(root, "dist", f))) {
    console.error(`dist/${f} is missing: run \`pnpm build\` first`);
    process.exit(2);
  }
}
makeFixture();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// ---- a static server over the repo: /dist, /check ----
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".map": "application/json" };
const requested = [];
const server = createServer((rq, rs) => {
  const url = new URL(rq.url, "http://x");
  requested.push(url.pathname + url.search);
  const p = normalize(join(root, url.pathname === "/" ? "/check/page.html" : url.pathname));
  if (!p.startsWith(root) || !existsSync(p) || statSync(p).isDirectory()) {
    rs.writeHead(404).end();
    return;
  }
  rs.writeHead(200, { "content-type": TYPES[extname(p)] ?? "application/octet-stream", "cache-control": "no-store" });
  createReadStream(p).pipe(rs);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---- pixel reading, done in a blank page: no image library needed ----
const PALETTE = { ...HUES, gold: 40 };
async function readFrame(analysis, png, masks) {
  return analysis.evaluate(
    async ({ b64, palette, masks }) => {
      const img = new Image();
      img.src = "data:image/png;base64," + b64;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const counts = {};
      let total = 0;
      const inMask = (x, y) => masks.some((m) => x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h);
      for (let i = 0; i < data.length; i += 4 * 3) {
        const px = (i / 4) % c.width, py = Math.floor(i / 4 / c.width);
        if (inMask(px, py)) continue;
        const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        const s = max === 0 ? 0 : d / max;
        if (s < 0.45 || max < 0.25) continue;
        let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        h = (h * 60 + 360) % 360;
        let best = null, bestD = 999;
        for (const [k, ph] of Object.entries(palette)) {
          const dd = Math.min(Math.abs(h - ph), 360 - Math.abs(h - ph));
          if (dd < bestD) { bestD = dd; best = k; }
        }
        if (bestD > 18) continue;
        counts[best] = (counts[best] ?? 0) + 1;
        total++;
      }
      return { counts, total, w: c.width, h: c.height };
    },
    { b64: png.toString("base64"), palette: PALETTE, masks }
  );
}

async function readSize(analysis, png) {
  return analysis.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    return { w: img.width, h: img.height };
  }, png.toString("base64"));
}

async function counterKey(page) {
  return page.evaluate(() => {
    if (document.querySelector(".restart-btn")) return "end";
    const slot = document.querySelector(".counter-slot");
    // before the reader engages there is no chrome and no counter: the cover
    if (!slot) return "cover";
    const t = slot.textContent ?? "";
    if (/COVER/i.test(t)) return "cover";
    const m = t.match(/(\d+)/);
    return m ? m[1] : "?";
  });
}

const RUNS = [
  { browser: "webkit", device: "iPhone 15", mode: "global" },
  { browser: "webkit", device: "iPhone 15 landscape", mode: "module" },
  { browser: "chromium", device: "iPhone 15", mode: "module" },
  { browser: "chromium", device: "iPhone 15 landscape", mode: "global" },
];

const report = [];
let failed = false;

for (const run of RUNS) {
  const type = run.browser === "webkit" ? webkit : chromium;
  const launchOpts = run.browser === "chromium" && process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};
  const browser = await type.launch(launchOpts);
  const dev = devices[run.device];
  const ctxOpts = { ...dev };
  if (run.browser === "chromium") delete ctxOpts.defaultBrowserType;
  const context = await browser.newContext(ctxOpts);
  const page = await context.newPage();
  // pixels are read in a page of its OWN context: a second tab in the reader's
  // context would hide the reader's tab, and Chromium stops painting a hidden tab
  const analysis = await (await browser.newContext()).newPage();
  await page.bringToFront();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const tag = `${run.browser}-${run.device.replace(/\s+/g, "-").toLowerCase()}-${run.mode}`;
  const frames = [];
  let n = 0;
  console.log(`run ${tag}`);

  const shoot = async (kind, label) => {
    const box = await page.locator(".stf__block").boundingBox();
    const vp = page.viewportSize();
    const clip = {
      x: Math.max(0, box.x), y: Math.max(0, box.y),
      width: Math.min(box.width, vp.width - Math.max(0, box.x)),
      height: Math.min(box.height, vp.height - Math.max(0, box.y)),
    };
    const png = await page.screenshot({ clip });
    // The reader's own overlays (captions, the control strip, the arrows) sit on
    // the art and blend its hue with their gold and cream. They are not pages,
    // so their boxes are left out; what remains is art, which must be one page.
    const scale = (await readSize(analysis, png)).w / clip.width;
    const masks = (
      await page.evaluate(() =>
        [...document.querySelectorAll(".page-caption, .controls, .nav-btn")]
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))
      )
    ).map((r) => ({
      x: Math.floor((r.x - clip.x - 4) * scale),
      y: Math.floor((r.y - clip.y - 4) * scale),
      w: Math.ceil((r.w + 8) * scale),
      h: Math.ceil((r.h + 8) * scale),
    }));

    const file = join(out, `${tag}-${String(++n).padStart(2, "0")}-${kind}-${label}.png`);
    writeFileSync(file, png);
    const f = await readFrame(analysis, png, masks);
    const expected = await counterKey(page);
    const pageKeys = Object.keys(f.counts).filter((k) => k !== "gold");
    const foreign = pageKeys.filter((k) => k !== expected).reduce((a, k) => a + f.counts[k], 0);
    const own = f.counts[expected] ?? 0;
    const frac = f.total ? foreign / f.total : 0;
    const bad = kind === "settled" && (own === 0 || frac > 0.002);
    frames.push({ file, kind, label, counter: expected, counts: f.counts, foreignFraction: +frac.toFixed(4), bad });
    if (bad) failed = true;
  };

  await page.goto(`${base}/check/page.html?mode=${run.mode}`);
  try {
    await page.locator("img.cover-art").waitFor({ state: "visible", timeout: 15000 });
  } catch (e) {
    await page.screenshot({ path: join(out, `${tag}-no-cover.png`) });
    console.error(`${tag}: the cover never showed. Page errors: ${errors.join(" | ") || "none"}`);
    throw e;
  }
  await page.waitForFunction(() => document.querySelector("img.cover-art")?.complete);
  await page.waitForTimeout(800);
  await shoot("settled", "cover");

  // a tap on the book engages it: the arrows and the counter appear
  const book = page.locator(".stf__block");
  const tap = async (loc) => (dev.hasTouch ? loc.tap() : loc.click());
  await tap(book);
  const nextBtn = page.getByRole("button", { name: "Next page" });
  const prevBtn = page.getByRole("button", { name: "Previous page" });
  await nextBtn.waitFor({ state: "visible" });
  await page.waitForTimeout(400);
  await shoot("settled", "engaged");

  const burst = async (btn, taps, gap, label) => {
    for (let i = 0; i < taps; i++) {
      await tap(btn);
      await shoot("midflip", `${label}-tap${i + 1}`);
      if (i < taps - 1) await page.waitForTimeout(gap);
    }
    await page.waitForTimeout(1500);
    await shoot("settled", label);
  };

  await burst(nextBtn, 1, 0, "next1");
  await burst(nextBtn, 2, 120, "next2-during-flip");
  await burst(nextBtn, 3, 90, "next3-during-flip");
  await burst(nextBtn, 2, 200, "next2-to-end");
  await burst(prevBtn, 3, 100, "prev3-during-flip");
  await burst(prevBtn, 1, 0, "prev1");
  await burst(prevBtn, 4, 60, "prev4-fast");

  const keyed = requested.filter((u) => u.startsWith("/check/fixture/spreads/"));
  const unkeyed = keyed.filter((u) => !u.endsWith("?lk=check"));
  report.push({
    run: tag,
    errors,
    artRequests: keyed.length,
    artRequestsWithoutKey: unkeyed,
    settled: frames.filter((f) => f.kind === "settled").length,
    settledBad: frames.filter((f) => f.bad).map((f) => f.file),
    frames,
  });
  if (errors.length || unkeyed.length) failed = true;
  await browser.close();
}
server.close();
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
for (const r of report) {
  console.log(
    `${r.bad ? "FAIL" : r.settledBad.length || r.errors.length || r.artRequestsWithoutKey.length ? "FAIL" : "ok  "} ${r.run}: ${r.settled} settled frames, ${r.settledBad.length} with another page's slice; ${r.frames.length - r.settled} mid-flip frames; ${r.errors.length} page errors; art requests without the key: ${r.artRequestsWithoutKey.length}`
  );
  for (const f of r.frames.filter((x) => x.kind === "settled")) {
    console.log(`     ${f.bad ? "BAD " : "    "}${f.label.padEnd(20)} counter=${String(f.counter).padEnd(5)} counts=${JSON.stringify(f.counts)}`);
  }
  for (const e of r.errors) console.log(`     error: ${e}`);
}
console.log(`screenshots and report.json in ${out}`);
process.exit(failed ? 1 : 0);
