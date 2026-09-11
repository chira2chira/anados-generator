// public/static/image/sprite 配下のファイル一覧を assets/spriteFiles.json に書き出す。
// 立ち絵画像は Cloudflare R2 から配信し Vercel のデプロイには含めないため、ビルド時
// (getStaticProps) に画像ディレクトリを fs 列挙できない。代わりにこの JSON をコミットしておき
// loadSprite.ts から参照する。マスターデータ (assets/data) は不要。
// sprite 画像を追加したら必ず実行すること (GitHub Actions で更新漏れをチェックしている)。

const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const SPRITE_DIR = path.join(ROOT, "public/static/image/sprite");
const OUTPUT = path.join(ROOT, "assets/spriteFiles.json");

// readdir の列挙順は OS / ファイルシステム依存 (NTFS は名前順、ext4 はハッシュ順) のため、
// ローカル (Windows) と CI (Linux) で同じ結果になるよう明示的にソートする。
function listSorted(dir) {
  return fs.readdirSync(dir).sort();
}

function main() {
  // spriteId → { skins: { skinFolder → files[] } }   skin フォルダ階層を持つ sprite
  //          | { files: files[] }                     画像が直下に並ぶ sprite (1ファイル = 1skin)
  const result = {};

  for (const spriteId of listSorted(SPRITE_DIR)) {
    const spritePath = path.join(SPRITE_DIR, spriteId);
    if (!fs.statSync(spritePath).isDirectory()) continue;
    const entries = listSorted(spritePath);
    if (entries.length === 0) continue;

    // loadSprite.ts と同じ判定: 先頭要素がファイルなら skin フォルダ階層を持たない
    if (!fs.statSync(path.join(spritePath, entries[0])).isDirectory()) {
      result[spriteId] = { files: entries };
      continue;
    }

    const skins = {};
    for (const skinFolder of entries) {
      const skinPath = path.join(spritePath, skinFolder);
      if (!fs.statSync(skinPath).isDirectory()) continue;
      skins[skinFolder] = listSorted(skinPath);
    }
    result[spriteId] = { skins };
  }

  fs.writeFileSync(OUTPUT, JSON.stringify(result, null, 2) + "\n", "utf-8");
  console.log(
    `書き出し完了: ${path.relative(ROOT, OUTPUT)} (${Object.keys(result).length} sprites)`
  );
}

main();
