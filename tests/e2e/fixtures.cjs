/**
 * Test fixtures, generated on the fly into a temp folder (no binaries in git):
 *   boot.img     3 MB of zeros (raw image; the name makes Orbit guess the "boot" partition)
 *   demo.xapk    XAPK bundle: base APK, ABI + language splits and an OBB expansion
 *   factory.zip  Pixel-style factory zip holding an inner image-*.zip
 * The demo device and demo bootloader only look at names and sizes, so contents are filler.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { zipSync, strToU8 } = require("fflate");

const store = (data) => [data, { level: 0 }];

function makeFixtures() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-e2e-fixtures-"));
  fs.writeFileSync(path.join(dir, "boot.img"), Buffer.alloc(3_000_000));

  const obb = "Android/obb/com.example.game/main.1.com.example.game.obb";
  const manifest = {
    package_name: "com.example.game",
    expansions: [{ file: obb, install_location: "EXTERNAL_STORAGE", install_path: obb }],
  };
  const xapk = zipSync({
    "manifest.json": store(strToU8(JSON.stringify(manifest))),
    "com.example.game.apk": store(strToU8("PK-base-apk!")),
    "config.arm64_v8a.apk": store(strToU8("arm64!")),
    "config.x86_64.apk": store(strToU8("x86_64-apk")),
    "config.en.apk": store(strToU8("lang!")),
    [obb]: store(new Uint8Array(5000)),
  });
  fs.writeFileSync(path.join(dir, "demo.xapk"), xapk);

  const factory = zipSync({ "image.zip": store(new Uint8Array(1000).fill(0x78)) });
  fs.writeFileSync(path.join(dir, "factory.zip"), factory);

  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { makeFixtures };

if (require.main === module) console.log(makeFixtures().dir);
