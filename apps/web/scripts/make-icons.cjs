// One-off: rasterise the SVG marks to PNG with the preinstalled Chromium. Output is committed in public/icons.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.join(__dirname, "..", "public/icons");
const jobs = [];
for (const v of ["neutral", "romantic"]) {
  jobs.push([`${v}.svg`, `${v}-192.png`, 192], [`${v}.svg`, `${v}-512.png`, 512], [`${v}.svg`, `${v}-180.png`, 180], [`${v}-maskable.svg`, `${v}-maskable-512.png`, 512]);
}
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [src, out, size] of jobs) {
    const svg = fs.readFileSync(path.join(dir, src), "utf8");
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body>`);
    await p.screenshot({ path: path.join(dir, out), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }
  await b.close();
})();
