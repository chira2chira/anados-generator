// sprite.yaml / 3001.json / 000_anados.chapter.json (AnadosCharacter.xlsx:Character) から
// 各 sprite の skin 表示名を抽出し assets/spriteNames.json を生成する。
// 巨大マスター (合計 22MB+) をアプリ実行時にロードせずに済ませるための事前生成スクリプト。

const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const ROOT = process.cwd();
const SPRITE_YAML = path.join(ROOT, "assets/sprite.yaml");
const MASTER_JSON = path.join(ROOT, "assets/data/3001.json");
const CHAPTER_JSON = path.join(ROOT, "assets/data/000_anados.chapter.json");
// 000_anados.chapter.json の settingList のうちキャラクター定義シート
const CHARACTER_SHEET = "Assets/UAnados/AnadosCharacter.xlsx:Character";
const SPRITE_DIR = path.join(ROOT, "public/static/image/sprite");
const OUTPUT = path.join(ROOT, "assets/spriteNames.json");
// manifest は外部 (you-kai.net 等) が直接 fetch する静的ファイルとして配信するため
// public/ 直下に置く。API ルートも同じファイルを静的 import して参照する。
const MANIFEST_OUTPUT = path.join(ROOT, "public/spriteManifest.json");
// 立ち絵なし skin の報告から除外するアダルト系 skin のキーワード (ucharacter_name / title_jp に対して判定)
const ADULT_SKIN_PATTERN = /全裸|勃起|萎え|露出|スリット/;

// manifest は外部から直接参照されるため、画像パスは配信元 (Cloudflare R2) の絶対 URL で書き出す。
// 配信元はアプリ本体と共通の .env.production の NEXT_PUBLIC_SPRITE_BASE_URL から読む。
const { loadEnvConfig } = require("@next/env");
loadEnvConfig(ROOT, false);
const SPRITE_BASE_URL = process.env.NEXT_PUBLIC_SPRITE_BASE_URL;

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf-8"));
}

function loadCharacterList(chapter) {
  // settingList のシートは rows[].strings の行列形式 (headerRow 行目が列名) のため、
  // 列名をキーにしたオブジェクト配列に変換する。
  const sheet = (chapter.settingList ?? []).find(
    (s) => s.name === CHARACTER_SHEET
  );
  if (!sheet) {
    throw new Error(`settingList に ${CHARACTER_SHEET} が見つからない`);
  }
  const headerRow = sheet.headerRow ?? 0;
  const header = sheet.rows.find((r) => r.rowIndex === headerRow)?.strings;
  if (!header) {
    throw new Error(`${CHARACTER_SHEET} のヘッダー行が見つからない`);
  }
  return sheet.rows
    .filter((r) => r.rowIndex > headerRow && !r.isEmpty && !r.isCommentOut)
    .map((r) => {
      const entry = {};
      header.forEach((key, i) => {
        if (key) entry[key] = r.strings[i];
      });
      return entry;
    });
}

function normalizeTitle(s) {
  // <br> はゲーム側で改行に展開されるタグだが、<select>のoptionでは
  // タグが効かずそのまま表示されてしまうため、半角空白に置換しておく。
  if (typeof s !== "string") return s;
  return s.replace(/<br\s*\/?>/gi, " ").trim();
}

function buildSubFileNameMap(uCharacterList) {
  // SubFileName の `/` 以降 (なければ全体) → CharacterName[] のマップ。
  // 1 つの SubFileName に複数の CharacterName が紐づくケースがあるため (例: バカラの
  // skin050 は "バカラミニオン" と "スパイボット統合" の両方が定義される)、候補を全て
  // 保持し、後段の master_galleries 解決で最初にヒットしたものを採用する。
  const map = new Map();
  for (const entry of uCharacterList) {
    const sub = entry.SubFileName;
    if (!sub) continue;
    const stem = sub.includes("/") ? sub.split("/").pop() : sub;
    if (!stem || !entry.CharacterName) continue;
    const arr = map.get(stem);
    if (arr) {
      if (!arr.includes(entry.CharacterName)) arr.push(entry.CharacterName);
    } else {
      map.set(stem, [entry.CharacterName]);
    }
  }
  return map;
}

function buildPatternMap(uCharacterList) {
  // stem (ファイル名の拡張子なし) → Pattern (表情名) のマップ。
  // 表情ソートに使う。同一 stem が別 CharacterName (例: "テオドール" と "テオドールmini")
  // で異なる Pattern を持つことがあるため、CharacterName ごとに保持し、解決済みの
  // CharacterName で引く。該当しない場合は stem 単位の先勝ちにフォールバックする。
  const byName = new Map();
  const byStem = new Map();
  for (const entry of uCharacterList) {
    const sub = entry.SubFileName;
    if (!sub || !entry.Pattern) continue;
    const stem = sub.includes("/") ? sub.split("/").pop() : sub;
    if (!stem) continue;
    const key = `${entry.CharacterName}\t${stem}`;
    if (!byName.has(key)) byName.set(key, entry.Pattern);
    if (!byStem.has(stem)) byStem.set(stem, entry.Pattern);
  }
  return (characterName, stem) =>
    byName.get(`${characterName}\t${stem}`) ?? byStem.get(stem);
}

function buildGalleryMap(master) {
  // ucharacter_name → { ja, en, unitId, sortNo, expressionList } のマップ
  // sortNo は unit_id 内でのゲーム内 skin 表示順。
  const map = new Map();
  const galleries = master?.ret?.master_galleries ?? [];
  for (const g of galleries) {
    if (!g.ucharacter_name) continue;
    if (map.has(g.ucharacter_name)) continue;
    map.set(g.ucharacter_name, {
      ja: normalizeTitle(g.title_jp),
      en: normalizeTitle(g.title_en),
      zh: normalizeTitle(g.title_tw),
      unitId: g.unit_id,
      sortNo: g.sort_no,
      expressionList: g.expression_list
        ? g.expression_list.split(" ").filter(Boolean)
        : [],
    });
  }
  return map;
}

function main() {
  if (!SPRITE_BASE_URL) {
    throw new Error(
      "NEXT_PUBLIC_SPRITE_BASE_URL が未設定。.env.production に立ち絵の配信元 URL を設定すること"
    );
  }
  const sprites = yaml.load(fs.readFileSync(SPRITE_YAML, "utf-8"));
  const uCharacterList = loadCharacterList(loadJson(CHAPTER_JSON));
  const master = loadJson(MASTER_JSON);

  const subFileMap = buildSubFileNameMap(uCharacterList);
  const getPattern = buildPatternMap(uCharacterList);
  const galleryMap = buildGalleryMap(master);

  const result = {};
  // unit_id → [{ id, nameJa, nameEn, images: [全画像パス] }]
  // unit_id は skin 単位で紐付くため、同一 sprite フォルダ内の skin が複数 unit_id に
  // 分かれる / 1 unit_id が複数 sprite フォルダにまたがるケースを skin 粒度で統合する。
  const manifest = {};
  const unmatched = [];
  const skinIdCollisions = [];
  const excludedFiles = [];

  for (const sprite of sprites) {
    const spritePath = path.join(SPRITE_DIR, sprite.id);
    if (!fs.existsSync(spritePath)) {
      console.warn(`[skip] sprite ディレクトリが存在しない: ${sprite.id}`);
      continue;
    }
    const rootFiles = fs.readdirSync(spritePath);
    if (rootFiles.length === 0) continue;
    // skin フォルダ構造でないもの (直下に画像が並ぶもの) はスキップ。
    // 既存 loadSprite.ts と同様にアプリ側のフォールバック (連番) に任せる。
    const firstStat = fs.statSync(path.join(spritePath, rootFiles[0]));
    if (!firstStat.isDirectory()) continue;

    const skinEntries = {};

    for (const skinFolder of rootFiles) {
      const skinPath = path.join(spritePath, skinFolder);
      if (!fs.statSync(skinPath).isDirectory()) continue;
      const images = fs.readdirSync(skinPath);
      if (images.length === 0) continue;
      // 各ファイルの持ち主 (master_galleries に登録された CharacterName) を先に決め、
      // そこから skin の持ち主と載せるファイルを決める。同フォルダ内に別 CharacterName の
      // ファイルが混在することがあるため (例: einherjar は fg_einherjar001_* が
      // "エインヘリヤル" (ギャラリー未登録 = ゲーム内ギャラリーに出ない)、fg_einherjar002_* が
      // "エインヘリヤル2")。
      // 持ち主は 1 ファイルに複数ありうるため (例: バカラ skin050) 優先順付きの配列で持つ。
      // CharacterName そのままの一致を優先し、なければ末尾 "mini" を外して引く
      // (mini 行にしか定義がない表情があるため。例: fg_rasho006_skin057)。そのままの一致を
      // 優先するのは、fg_rai012_skin012 のように "ライ覚醒楽器持ち" の表情が誤って
      // "ライ覚醒mini" にも登録されており、mini を外すと別 skin の "ライ覚醒" に一致するため。
      //   undefined = Character シートに行がない (判定不能なので残す)
      //   []        = 行はあるがギャラリー未登録 (別キャラ扱いで除外)
      const ownersOf = (img) => {
        const names = subFileMap.get(path.parse(img).name);
        if (!names) return undefined;
        const exact = names.filter((n) => galleryMap.has(n));
        if (exact.length > 0) return exact;
        return [...new Set(names.map((n) => n.replace(/mini$/, "")))].filter((n) =>
          galleryMap.has(n)
        );
      };
      const owners = new Map([...images].sort().map((img) => [img, ownersOf(img)]));
      // skin の持ち主 = ファイル名順で最初に見つかった登録名
      const resolved = [...owners.values()].find((o) => o?.length > 0)?.[0];
      if (!resolved) {
        const names = [
          ...new Set(images.flatMap((img) => subFileMap.get(path.parse(img).name) ?? [])),
        ];
        unmatched.push(
          names.length === 0
            ? `${sprite.id}/${skinFolder} (stem=${path.parse(images[0]).name})`
            : `${sprite.id}/${skinFolder} (CharacterName=${names.join(" | ")})`
        );
        continue;
      }
      const title = galleryMap.get(resolved);
      const isOwn = (img) => {
        const o = owners.get(img);
        return o === undefined || o.includes(resolved);
      };
      const ownImages = images.filter(isOwn);
      for (const img of images) {
        if (isOwn(img)) continue;
        const o = owners.get(img);
        excludedFiles.push(
          o.length === 0
            ? `${sprite.id}/${skinFolder}/${img} (ギャラリー未登録 / resolved=${resolved})`
            : `${sprite.id}/${skinFolder}/${img} (別のギャラリー登録名 ${o.join(" | ")} / resolved=${resolved})`
        );
      }

      // expression_list の順にファイルをソートする。
      // Pattern が expression_list にない場合はファイル名順で末尾に置く。
      const expressionList = title.expressionList ?? [];
      const sortedImages = [...ownImages].sort((a, b) => {
        const aPattern = getPattern(resolved, path.parse(a).name) ?? "";
        const bPattern = getPattern(resolved, path.parse(b).name) ?? "";
        const aIdx = expressionList.indexOf(aPattern);
        const bIdx = expressionList.indexOf(bPattern);
        const aOrder = aIdx === -1 ? Infinity : aIdx;
        const bOrder = bIdx === -1 ? Infinity : bIdx;
        return aOrder !== bOrder ? aOrder - bOrder : a.localeCompare(b);
      });

      skinEntries[skinFolder] = { ja: title.ja, en: title.en, files: sortedImages };

      // manifest: unit_id 単位で skin を集約 (画像フルパス込み)
      const unitId = String(title.unitId);
      const skins = (manifest[unitId] = manifest[unitId] ?? []);
      // 異なる sprite フォルダが同じ unit_id 内で同名 skin フォルダを持つ場合は
      // id が衝突するため、衝突時のみ sprite 名を付与して一意化する (先勝ち優先で
      // 1 件目は素の skin 番号を維持)。
      let skinId = skinFolder;
      if (skins.some((s) => s.id === skinId)) {
        skinId = `${skinFolder}_${sprite.id}`;
        skinIdCollisions.push(`unit ${unitId} / ${sprite.id}/${skinFolder} → ${skinId}`);
      }
      skins.push({
        id: skinId,
        nameJa: title.ja,
        nameEn: title.en,
        nameZh: title.zh,
        images: sortedImages.map(
          (img) => `${SPRITE_BASE_URL}/${sprite.id}/${skinFolder}/${img}`
        ),
        // 並べ替え用。書き出し前に削除する。
        sortNo: title.sortNo,
      });
    }

    if (Object.keys(skinEntries).length > 0) {
      result[sprite.id] = skinEntries;
    }
  }

  // manifest の各 unit_id 内の skin をゲーム内の表示順 (master_galleries.sort_no) に並べる。
  // 同じ sort_no (1 つの CharacterName に複数 skin フォルダが紐づく場合) は追加順を維持する。
  for (const skins of Object.values(manifest)) {
    skins.sort((a, b) => a.sortNo - b.sortNo);
    for (const s of skins) delete s.sortNo;
  }

  fs.writeFileSync(OUTPUT, JSON.stringify(result, null, 2) + "\n", "utf-8");
  fs.writeFileSync(
    MANIFEST_OUTPUT,
    JSON.stringify(manifest, null, 2) + "\n",
    "utf-8"
  );

  if (unmatched.length > 0) {
    console.warn(`未マッチ skin: ${unmatched.length} 件`);
    for (const u of unmatched) console.warn(`  - ${u}`);
  }
  // master_galleries にあるが立ち絵画像が 1 枚も存在しない skin (= 画像の追加漏れ)。
  // Character シートの SubFileName が指すファイルの有無で判定する。skin フォルダを持たない
  // sprite (直下に画像が並ぶもの) も対象にするため、sprite.yaml ではなく画像ディレクトリ全体を見る。
  // SubFileName に `_skinNNN` を含まないもの (fg_xxx_promotion 等) は立ち絵ではなく
  // イラストなので対象外。アダルト系 (ADULT_SKIN_PATTERN にマッチするもの) は
  // アプリに収録しない方針のため対象外。
  const existingStems = new Set();
  for (const spriteId of fs.readdirSync(SPRITE_DIR)) {
    const spritePath = path.join(SPRITE_DIR, spriteId);
    if (!fs.statSync(spritePath).isDirectory()) continue;
    for (const child of fs.readdirSync(spritePath)) {
      const childPath = path.join(spritePath, child);
      const files = fs.statSync(childPath).isDirectory()
        ? fs.readdirSync(childPath)
        : [child];
      for (const f of files) existingStems.add(path.parse(f).name);
    }
  }
  const subFilesByName = new Map();
  for (const entry of uCharacterList) {
    if (!entry.CharacterName || !entry.SubFileName) continue;
    const arr = subFilesByName.get(entry.CharacterName) ?? [];
    if (!arr.includes(entry.SubFileName)) arr.push(entry.SubFileName);
    subFilesByName.set(entry.CharacterName, arr);
  }
  const missingSprites = [...galleryMap]
    .filter(([name, t]) => !ADULT_SKIN_PATTERN.test(`${name} ${t.ja ?? ""}`))
    .map(([name, t]) => ({ name, t, subFiles: subFilesByName.get(name) ?? [] }))
    .filter(({ subFiles }) => subFiles.some((s) => /_skin\d+/.test(s)))
    .filter(
      ({ subFiles }) => !subFiles.some((s) => existingStems.has(s.split("/").pop()))
    )
    .sort((a, b) => a.t.unitId - b.t.unitId || a.t.sortNo - b.t.sortNo)
    .map(
      ({ name, t, subFiles }) =>
        `unit ${t.unitId} / ${name} (${t.ja}) SubFileName=${subFiles[0]}`
    );
  if (missingSprites.length > 0) {
    console.warn(`立ち絵なし skin (master_galleries にあるが sprite 未配置): ${missingSprites.length} 件`);
    for (const m of missingSprites) console.warn(`  - ${m}`);
  }
  if (excludedFiles.length > 0) {
    console.warn(`別 CharacterName のため除外したファイル: ${excludedFiles.length} 件`);
    for (const e of excludedFiles) console.warn(`  - ${e}`);
  }
  if (skinIdCollisions.length > 0) {
    console.warn(`skin id 衝突: ${skinIdCollisions.length} 件 (sprite 名付与で一意化)`);
    for (const c of skinIdCollisions) console.warn(`  - ${c}`);
  }
  console.log(`書き出し完了: ${path.relative(ROOT, OUTPUT)}`);
  console.log(`書き出し完了: ${path.relative(ROOT, MANIFEST_OUTPUT)}`);
  console.log(
    `マッチ sprite: ${Object.keys(result).length} / ${sprites.length}`
  );
  console.log(`manifest unit 数: ${Object.keys(manifest).length}`);
}

main();
