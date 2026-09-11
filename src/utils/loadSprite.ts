import yaml from "js-yaml";
import fs from "fs";
import path from "path";

type SkinInfo = {
  index: number;
  files: string[];
  nameJa?: string;
  nameEn?: string;
};

export type SpriteInfo = {
  id: string;
  sortIndex: string;
  nameJa: string;
  nameEn: string;
  skins: SkinInfo[];
};

type SpriteNamesJson = Record<
  string,
  Record<string, { ja: string; en: string; files?: string[] }>
>;

// scripts/buildSpriteFiles.js が生成する public/static/image/sprite 配下のファイル一覧。
// 立ち絵画像は Cloudflare R2 から配信し Vercel のデプロイには含めないため、
// ビルド時に画像ディレクトリを fs 列挙する代わりにこれを参照する。
type SpriteFilesJson = Record<
  string,
  // skin フォルダ階層を持つ sprite
  | { skins: Record<string, string[]> }
  // 画像が直下に並ぶ sprite (1ファイル = 1skin として扱う)
  | { files: string[] }
>;

export function loadYaml<T>(yamlPath: string) {
  return yaml.load(
    fs.readFileSync(path.join(process.cwd(), yamlPath), "utf-8")
  ) as T;
}

function loadSpriteNames(): SpriteNamesJson {
  const file = path.join(process.cwd(), "assets/spriteNames.json");
  if (!fs.existsSync(file)) {
    console.warn(
      "assets/spriteNames.json が見つかりません。skin名は連番表示にフォールバックします。" +
        " 生成するには `yarn build:sprite-names` を実行してください。"
    );
    return {};
  }
  return JSON.parse(fs.readFileSync(file, "utf-8")) as SpriteNamesJson;
}

function loadSpriteFiles(): SpriteFilesJson {
  const file = path.join(process.cwd(), "assets/spriteFiles.json");
  return JSON.parse(fs.readFileSync(file, "utf-8")) as SpriteFilesJson;
}

export function loadSprites() {
  const spriteNames = loadSpriteNames();
  const spriteFiles = loadSpriteFiles();

  const spriteInfo: SpriteInfo[] = loadYaml<SpriteInfo[]>("assets/sprite.yaml")
    .map((x) => {
      const skins: SkinInfo[] = [];
      const entry = spriteFiles[x.id];
      if (!entry)
        throw new Error(
          `assets/spriteFiles.json に ${x.id} がありません。` +
            " 画像を配置して `yarn build:sprite-files` を実行してください。"
        );
      if ("files" in entry) {
        entry.files.forEach((y, i) => skins.push({ index: i, files: [y] }));
        return { ...x, skins };
      }

      const nameMap = spriteNames[x.id] ?? {};
      Object.entries(entry.skins).forEach(([folder, images], i) => {
        const names = nameMap[folder];
        // expression_list 順にソートされたファイルリストが spriteNames.json にあれば使う。
        // ない場合はファイル名順 (spriteFiles.json の並び) にフォールバック。
        const sortedFiles = names?.files?.length ? names.files : images;
        skins.push({
          index: i,
          files: sortedFiles.map((f) => `${folder}/${f}`),
          ...(names?.ja ? { nameJa: names.ja } : {}),
          ...(names?.en ? { nameEn: names.en } : {}),
        });
      });
      return { ...x, skins };
    })
    .sort((a, b) =>
      a.sortIndex < b.sortIndex ? -1 : a.sortIndex > b.sortIndex ? 1 : 0
    );

  return spriteInfo;
}
