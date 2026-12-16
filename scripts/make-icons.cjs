// Renders public/icon.svg to the desktop app icons: build/icon.ico (multi-size), build/icon.png, electron/icon.png.
// Run: node scripts/make-icons.cjs  (uses the Playwright Chromium already on the machine)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const svg = fs.readFileSync(path.join(root, "public/icon.svg"), "utf8");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const render = async (size) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace("<svg", `<svg width="${size}" height="${size}"`)}</body></html>`);
    return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  };
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
  const pngs = [];
  for (const s of sizes) pngs.push(await render(s));
  // ICO with PNG-compressed images (supported since Windows Vista)
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    header[e] = s >= 256 ? 0 : s;
    header[e + 1] = s >= 256 ? 0 : s;
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bpp
    header.writeUInt32LE(pngs[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  fs.writeFileSync(path.join(root, "build/icon.ico"), Buffer.concat([header, ...pngs]));
  const big = await render(512);
  fs.writeFileSync(path.join(root, "build/icon.png"), big);
  fs.writeFileSync(path.join(root, "electron/icon.png"), big);

  // Installer artwork (NSIS wants 24-bit BMPs): welcome/finish sidebar 164x314, header 150x57.
  const art = async (w, h, html, file) => {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden">${html}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: w, height: h } });
    // decode via the browser to raw RGBA, then write a bottom-up 24-bit BMP
    const rgba = await page.evaluate(async ({ b64, w, h }) => {
      const img = new Image();
      img.src = "data:image/png;base64," + b64;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      return Array.from(ctx.getImageData(0, 0, w, h).data);
    }, { b64: png.toString("base64"), w, h });
    const row = Math.ceil((w * 3) / 4) * 4;
    const bmp = Buffer.alloc(54 + row * h);
    bmp.write("BM", 0);
    bmp.writeUInt32LE(bmp.length, 2);
    bmp.writeUInt32LE(54, 10);
    bmp.writeUInt32LE(40, 14);
    bmp.writeInt32LE(w, 18);
    bmp.writeInt32LE(h, 22);
    bmp.writeUInt16LE(1, 26);
    bmp.writeUInt16LE(24, 28);
    bmp.writeUInt32LE(row * h, 34);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const o = 54 + (h - 1 - y) * row + x * 3;
        bmp[o] = rgba[i + 2];
        bmp[o + 1] = rgba[i + 1];
        bmp[o + 2] = rgba[i];
      }
    fs.writeFileSync(path.join(root, "build", file), bmp);
  };
  const logo = (s) => svg.replace("<svg", `<svg width="${s}" height="${s}"`);
  await art(
    164,
    314,
    `<div style="width:164px;height:314px;background:radial-gradient(120% 70% at 20% 0%,#3b2f8f 0%,rgba(59,47,143,0) 60%),radial-gradient(90% 60% at 100% 100%,#0f5f73 0%,rgba(15,95,115,0) 65%),#07080b;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font-family:system-ui,sans-serif;color:#fff">
      ${logo(84)}
      <div style="font-size:26px;font-weight:700;letter-spacing:-.5px">Orbit</div>
      <div style="font-size:11px;color:#a5a9b8;text-align:center;line-height:1.5;padding:0 14px">Android Device Studio</div>
    </div>`,
    "installer-sidebar.bmp",
  );
  await art(150, 57, `<div style="width:150px;height:57px;background:#ffffff;display:flex;align-items:center;justify-content:flex-end;padding-right:10px;box-sizing:border-box">${logo(40)}</div>`, "installer-header.bmp");
  await browser.close();
  console.log("icons written");
})();
