// The font library (src/utils/editor/font-library.ts) and its substitute names
// in the editor's font catalog (local-fonts.ts buildCatalog).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-font-library-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, format: "esm", write: false });
  const file = path.join(temporaryDir, path.basename(entry).replace(/\.ts$/, ".mjs"));
  writeFileSync(file, result.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}
const lf = await load("src/utils/editor/local-fonts.ts");
const library = await load("src/utils/editor/font-library.ts");

const face = (family, extra = {}) => ({ family, style: "Regular", fullName: family, postscriptName: family.replace(/\W/g, ""), blob: async () => new Blob(), ...extra });

test("a substitute names the library font only where no font has that name", () => {
  const { families } = lf.buildCatalog([
    face("Zhuque Fangsong (technical preview)", { addedFile: "z", aliases: ["朱雀仿宋"], substitutes: ["仿宋", "FangSong_GB2312", "SimSun"] }),
    // The device has a real 仿宋 (FangSong, with its localized name)
    face("FangSong", { aliases: ["仿宋"] }),
    // An added file is named SimSun
    face("SimSun", { addedFile: "s" }),
  ]);
  const zhuque = families.find((f) => f.name.startsWith("Zhuque"));
  assert.deepEqual(zhuque.substitutes, ["FangSong_GB2312"]);
  // Substitutes stay apart from the font's own names (the font list label)
  assert.deepEqual(zhuque.aliases, ["朱雀仿宋"]);
});

test("two library fonts don't claim the same substitute", () => {
  const { families } = lf.buildCatalog([
    face("A", { addedFile: "a", substitutes: ["Shared"] }),
    face("B", { addedFile: "b", substitutes: ["Shared"] }),
  ]);
  const claimed = families.flatMap((f) => f.substitutes ?? []);
  assert.deepEqual(claimed, ["Shared"]);
});

test("a library font counts as installed once all its files are stored", () => {
  const font = library.FONT_LIBRARY.find((f) => f.files.length > 1);
  const stored = font.files.map((_, i) => ({ id: String(i), library: { id: font.id, aliases: [], substitutes: [] } }));
  assert.ok(library.installedLibraryFonts(stored).has(font.id));
  assert.ok(!library.installedLibraryFonts(stored.slice(1)).has(font.id));
  assert.equal(library.installedLibraryFonts([{ id: "x" }]).size, 0);
});

test("the font library list is consistent with the files served from public/fonts", () => {
  const ids = new Set();
  for (const font of library.FONT_LIBRARY) {
    assert.ok(!ids.has(font.id), `duplicate id ${font.id}`);
    ids.add(font.id);
    assert.ok(font.files.length > 0 && font.substitutes.length > 0, font.id);
    for (const file of font.files) {
      if (/^https?:/.test(file.url)) continue; // another CDN
      const local = path.join("public", library.FONT_LIBRARY_BASE, file.url);
      assert.ok(existsSync(local), `${local} missing`);
      assert.equal(statSync(local).size, file.size, `${file.url} size`);
      assert.ok(file.size < 25 * 1024 * 1024, `${file.url} over the Pages 25 MiB limit`);
    }
  }
});
