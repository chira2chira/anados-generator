# anados-generator

「アナドス」というスマートフォン向けゲームのスクリーンショット風画像を、Web上で自作できる「アナドス会話ジェネレーター」のリポジトリ。
ユーザーが背景画像を選び、キャラ立ち絵 (sprite) を配置し、会話ウィンドウ / スチルウィンドウ / エリア名などの UI を載せた画像を Konva で合成・ダウンロードできる。

公開先: `https://anados-generator.vercel.app/` (Vercel ホスティング想定)。

## 技術スタック

- Next.js 14 (Pages Router) + React 18 + TypeScript
- スタイリング: `@emotion/react` + `@blueprintjs/core`
- キャンバス描画: `konva` (`Konva.Stage` / `Konva.Layer` / `Konva.Image`)
- 国際化: `next-i18next` (`ja` / `en`)
- DnD: `react-dnd` 系
- YAML 読み: `js-yaml`

## ディレクトリ構成

```
assets/
  sprite.yaml             # キャラID/表示名/sortIndexのマスター (リポ管理)
  spriteNames.json        # buildSpriteNames.js で生成する skin 表示名 (リポ管理)
  spriteFiles.json        # buildSpriteFiles.js で生成する立ち絵画像のファイル一覧 (リポ管理)
  data/                   # マスターデータJSON置き場 (.gitignore 済)
    .gitkeep              # ディレクトリ存続用

public/
  spriteManifest.json     # buildSpriteNames.js で生成する unit_id ベースの立ち絵 manifest
                          # (リポ管理 / GitHub Actions で R2 にアップロードし外部配信。
                          #  Vercel からの配信は移行完了までの互換用)
  static/image/sprite/<spriteId>/<skinFolder>/fg_***.webp
                          # 立ち絵画像 (リポにコミット / ~2.1GB)。GitHub Actions で
                          # Cloudflare R2 に同期し、本番は R2 から配信する
                          # (.vercelignore で Vercel のデプロイからは除外)
  locales/{ja,en}/common.json  # next-i18next 翻訳

src/
  pages/
    index.tsx             # トップページ。getStaticProps で loadSprites()
    _app.tsx _document.tsx
    api/sprites/
      [unitId].ts             # GET /api/sprites/<unit_id> → skin 一覧
      [unitId]/[skinId].ts    # GET /api/sprites/<unit_id>/<skin_id> → 画像一覧
  components/
    TalkGenerator/        # メインUI (Konva Stage 管理 / 入力フォーム束ね)
    SpriteAdd/            # 立ち絵レイヤー追加。sprite/skin/表情のプルダウン
    ImageAdd/             # ユーザーアップロード画像レイヤー追加
    ImageControll/        # 個別レイヤーの位置・回転・スケール・不透明度操作
    RubyModal/            # ルビ付き文字挿入モーダル
    CommonMeta/           # OGP/meta タグ
    GoogleAnalytics/
  middleware.ts           # public/ 配下の静的ファイルに Cache-Control を付与
  hooks/
    useFile.ts            # FileReader で画像を base64 化
    useThrottle.ts
    usePageView.ts
  utils/
    loadSprite.ts         # サーバ側で sprite.yaml + spriteNames.json + spriteFiles.json を集約
    spriteManifest.ts     # spriteManifest.json を静的 import し getSkins/getImages を提供 (API 用)
    apiCors.ts            # API ルート共通の CORS / OPTIONS ハンドリング
    talkCanvasUtil.ts     # Konva 描画ユーティリティ (会話ウィンドウ / スチル / エリア名 / ルビ)
    env.ts                # SPRITE_BASE_URL (立ち絵の配信元) など
    gtag.ts
  styles/

scripts/
  buildSpriteNames.js     # 巨大マスター → spriteNames.json + spriteManifest.json 生成 (手動実行)
  buildSpriteFiles.js     # 画像ディレクトリ → spriteFiles.json 生成 (sprite 追加時に必ず実行)

.github/workflows/
  sync-r2.yml             # master push で立ち絵画像 + spriteManifest.json を R2 に同期 + spriteFiles.json の更新漏れチェック

.env.production           # NEXT_PUBLIC_SPRITE_BASE_URL (本番の立ち絵配信元 = R2) (リポ管理)
.vercelignore             # public/static/image/sprite を Vercel のデプロイから除外 (R2 配信のため)
```

## データフロー (重要)

1. `scripts/buildSpriteNames.js` を `yarn build:sprite-names` で手動実行 → `assets/spriteNames.json` と `public/spriteManifest.json` を生成。
   - 入力: `assets/data/3001.json` (master_galleries) と `assets/data/000_anados.chapter.json` の `settingList` 内 `Assets/UAnados/AnadosCharacter.xlsx:Character` シート (`rows[].strings` の行列形式。`headerRow` 行目の列名でオブジェクト化して使う)。旧 `UAnadosCharacter.json` は使わない。
   - 結合キー: sprite ファイル stem (`fg_<id>_skin***`) ↔ Character シートの `SubFileName` の `/` 以降 → `CharacterName` ↔ `master_galleries.ucharacter_name` → `title_jp` / `title_en` / `title_tw` / `unit_id`。
     - 1 skin フォルダ内に別 CharacterName のファイルが混在しうる (例: einherjar は `fg_einherjar001_*` = `エインヘリヤル` (ギャラリー未登録) / `fg_einherjar002_*` = `エインヘリヤル2`)。そのため先にファイルごとの持ち主 (master_galleries に登録された CharacterName) を決め、ファイル名順で最初に見つかった持ち主を skin の持ち主とし、持ち主が一致しないファイルは別キャラ扱いとして skin から除外する (einherjar の `fg_einherjar001_*` はゲーム内ギャラリーに出ないため除外。warn 出力)。Character シートに行がない stem は判定できないので残す。
       - 持ち主は CharacterName そのままの一致を優先し、なければ末尾 `mini` を外して引く (`mini` 行にしか定義がない表情があるため。例: `fg_rasho006_skin057`)。`mini` 外しを常に行うと、`fg_rai012_skin012` (`ライ覚醒楽器持ち` の表情だが誤って `ライ覚醒mini` にも登録されている) が別 skin の `ライ覚醒` に化けて除外される。
     - 同じ stem に `xxxmini` など別 CharacterName の行が並ぶ (候補には残るがギャラリー未登録なので採用されない)。
   - `<br>` タグは空白に正規化。マッチしない skin はログに warn を出し JSON から除外 (= アプリ側で連番フォールバック)。
   - **表情ソート**: Character シートの `Pattern` (各ファイルの表情名。解決済み CharacterName の行を優先し、なければ同 stem の最初の行。`mini` 行は Pattern が異なることがあるため) と `master_galleries.expression_list` (スペース区切りの表情順リスト) を組み合わせ、各スキンの画像ファイルをゲーム内と同じ順にソートしてから JSON に書き出す。Pattern が expression_list に存在しない場合はファイル名順で末尾に置く。
   - `spriteNames.json` は `spriteId → { skinFolder → { ja, en, files[] } }` 構造。`files` はソート済みファイル名リスト。
   - `public/spriteManifest.json` は `unit_id → [{ id, nameJa, nameEn, nameZh, images[] }]` 構造。`images` も expression_list 順でソート済みで、`.env.production` の `NEXT_PUBLIC_SPRITE_BASE_URL` を前置した R2 の絶対 URL (`@next/env` の `loadEnvConfig` で読む)。**unit_id は skin 単位で紐付く**ため、1 sprite フォルダ内の skin が複数 unit_id に分かれたり、1 unit_id が複数 sprite フォルダにまたがる (多対多)。同一 unit_id 内で skin フォルダ名が衝突する場合は 2 件目以降の id に `_<spriteId>` を付与して一意化する (warn 出力)。各 unit_id 内の skin 配列は `master_galleries.sort_no` (ゲーム内の skin 表示順) で並べる (同値は追加順 = sprite.yaml 順 → フォルダ名順)。
2. `src/utils/loadSprite.ts` の `loadSprites()` がサーバ側 (getStaticProps) で `sprite.yaml` を読み、`spriteFiles.json` (画像ディレクトリの一覧) から skin / ファイルを取り出し、`spriteNames.json` の名前・ファイル順を付与して `SpriteInfo[]` を返す。`spriteNames.json` に `files` が存在する skin はその順序を使い、ない場合は `spriteFiles.json` の並び (ファイル名順) にフォールバック。
   - **画像ディレクトリを fs 列挙しないこと**。本番ビルドには画像が含まれない前提 (R2 配信)。また fs 列挙すると @vercel/nft が画像全体をサーバ関数に同梱し serverless function のサイズ上限を超える (過去は `outputFileTracingExcludes` で回避していたが、`spriteFiles.json` 化で不要になり削除した)。
   - `spriteFiles.json` は `scripts/buildSpriteFiles.js` が生成。readdir の列挙順は OS 依存のため明示的に `sort()` している。
   - `getStaticProps` の戻り値は JSON シリアライズされるため、`nameJa`/`nameEn` は値があるときだけスプレッドで付ける (`undefined` 不可)。
3. ブラウザ側の `SpriteAdd` が `i18n.language` に応じて `nameJa` / `nameEn` を表示。未設定 skin は `t("ui.text.spriteSkin") + paddingZero(...)` で連番フォールバック。画像 URL は `SPRITE_BASE_URL` (`src/utils/env.ts`) + `/<spriteId>/<file>`。

## 立ち絵画像の配信 (Cloudflare R2)

立ち絵画像 (~2.1GB) を Vercel のデプロイに含めると 1 デプロイごとに約 2GB の Deployment Storage を消費し Plan 上限 (10GB) を超過したため、Cloudflare R2 から配信する。

- Deployment Storage に計上されるのは**ビルド出力 (静的アセット)** のみで、ソースファイルは含まれない (Function バンドルは別枠の Functions Storage)。`.vercelignore` 適用後もデプロイの Source > Source タブには画像が表示されるが、Source > Output から消えていれば問題ない (確認済み)。
- 計測単位は GB-month (プロジェクトごとの日次最大保存量を請求期間で合算)。古いデプロイを削除しても、その請求期間にすでに積み上がった分は減らない。効果は日次の保存量の推移で確認する。

- バケット `anados-sprites` / カスタムドメイン `https://sprites.you-kai.net`。オブジェクトキーは `public/static/image/sprite/` 以下のパスそのまま (`<spriteId>/<skinFolder>/fg_***.webp`)。
  - 画像以外 (manifest 等のメタデータ) は `_meta/` 配下に置く。spriteId (英小文字 + 数字) と衝突しない名前にするため `_` 始まり (`.` 始まりは WAF 等で隠しファイル扱いされうるので避けた)。将来画像の sync に `--delete` を付ける場合は `--exclude "_meta/*"` が必須。
- 同期: `.github/workflows/sync-r2.yml` が master への push (画像 / spriteFiles.json / spriteManifest.json 変更時) で `aws s3 sync` を実行。手動実行 (workflow_dispatch) も可。GitHub Secrets `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` が必要。アプリ (Vercel) と画像 (R2) の反映には数分の時差がある (許容済み)。
  - `--size-only` 必須。checkout でファイルの mtime が更新されるため、デフォルト判定だと毎回全件再アップロードになる。
  - `--delete` なし。既存ファイルは上書きせず追加のみの運用 (sync 時にオブジェクトへ Cache-Control `max-age=31536000, immutable` を付与しているため)。
  - 画像の同期後に `public/spriteManifest.json` を `s3://anados-sprites/_meta/spriteManifest.json` へ `aws s3 cp` で毎回上書きアップロードする (同名で内容が変わるため sync / `--size-only` は使わない。Cache-Control `public, max-age=900`)。manifest は画像の絶対 URL を含むので、未アップロードの画像を指さないよう必ず画像同期の後に上げる。
  - 同 workflow の `check-sprite-files` ジョブが `spriteFiles.json` の更新漏れを検出して失敗する。
- 配信元は `NEXT_PUBLIC_SPRITE_BASE_URL` (`.env.production`) で切り替え。未設定の `yarn dev` では `/static/image/sprite` (public/) から配信されるので、push 前に新規 sprite をローカル確認できる。`yarn build` / `yarn start` は R2 を参照する。
- **CORS 必須**: 立ち絵は `stage.toDataURL()` で合成画像にするため、`addAdditionalImage` (`talkCanvasUtil.ts`) で `crossOrigin = "anonymous"` を付けて読み込む。レスポンスに `Access-Control-Allow-Origin` がないと画像の読み込み自体が失敗する。
  - R2 バケットの CORS ポリシーで `AllowedOrigins: ["*"]` / `AllowedMethods: ["GET", "HEAD"]` を許可する。公開画像なので全許可で問題ない。Vercel の Preview URL はデプロイごとにサブドメインが変わるため、個別指定だと Preview で立ち絵が出ない。
  - Cloudflare の CDN キャッシュはキャッシュキーに `Origin` ヘッダーを含むため、Origin なしのリクエスト (直リンク / you-kai.net の `<img>`) でキャッシュされたレスポンスが CORS リクエストに返ることはない。実測済み: Origin なしで `HIT` している URL に Origin 付きで GET すると `MISS` になり、`Access-Control-Allow-Origin: *` 付きの別エントリとしてキャッシュされる (Origin の値ごとに別エントリ)。
  - キャッシュの確認は GET で行うこと (`curl -s -o /dev/null -D - <URL>`)。`curl -I` (HEAD) ではキャッシュに乗らず `cf-cache-status: DYNAMIC` と表示される。
  - ただし R2 は `Vary: Origin` を返さないため、**ブラウザの HTTP キャッシュ**では同一ページ内で同じ URL を `crossOrigin` あり / なしで混在して読むと CORS エラーになりうる。立ち絵を読み込む箇所には必ず `crossOrigin = "anonymous"` を付けること。
  - Transform Rule で `Access-Control-Allow-Origin` を付与する方式は使えない (Cloudflare が `'set' is not a valid value for operation because it cannot be used on header 'Access-Control-Allow-Origin'` で拒否する)。
- `.vercelignore` で `public/static/image/sprite` を Vercel のデプロイから除外している。**Vercel のビルド環境には立ち絵画像が存在しない**ので、ビルド時に画像ファイルそのものが必要な処理を追加しないこと (必要な情報は `spriteFiles.json` / `spriteNames.json` 経由で渡す)。

## 立ち絵データの外部公開

`https://you-kai.net/` 等の外部オリジンから `unit_id` 指定で立ち絵を取得するための口。**R2 の静的 JSON 配信 (推奨) / Vercel の静的 JSON 配信 (互換) / API ルート (旧方式) の 3 系統がある**。

### 静的 JSON 配信 (R2 / 推奨)

`GET https://sprites.you-kai.net/_meta/spriteManifest.json` で manifest 全体 (`unit_id → skin[]`、R2 の画像絶対 URL 込み) をそのまま取得する。you-kai.net 側は相対パス / 絶対 URL のどちらでも表示できるよう対応済み。

- `sync-r2.yml` がアップロード時に `Cache-Control: public, max-age=900` (15 分) を付与。Vercel の Edge Requests を消費しないので短くしてある。CORS は R2 バケットの CORS ポリシー (`*` 許可) で付く。
- 全部入りで生 1.3MB だが gzip 92KB / brotli 46KB (Cloudflare が配信時に圧縮)。
- API 版の 2 エンドポイント (skin 一覧 → 画像一覧) を 1 リクエストに畳める。

### 静的 JSON 配信 (Vercel / 互換用)

`GET https://anados-generator.vercel.app/spriteManifest.json`。R2 移行前の配信元。`src/middleware.ts` で `Cache-Control: public, max-age=28800` (8 時間、Edge Requests 節約のため据え置き) と CORS 全許可を付与。**利用者 (you-kai.net) が R2 の URL に移行したら middleware ごと削除してよい** (`public/spriteManifest.json` は API ルートが静的 import しているので、API ルート削除まではファイル自体は残す)。

### API ルート (旧方式 / 移行後は削除予定)

`src/pages/api/sprites/**`。`public/spriteManifest.json` を静的 import して返すだけのステートレスな実装。CORS は全許可 (`Access-Control-Allow-Origin: *`)。**you-kai.net が静的 JSON 方式に移行完了したら削除してよい** (現状これが唯一の利用者)。

- `GET /api/sprites/<unit_id>` → `{ "skins": [{ "id", "nameJa", "nameEn", "nameZh" }] }`。該当 unit_id なしでも `200 { "skins": [] }`。
- `GET /api/sprites/<unit_id>/<skin_id>` → `{ "images": ["https://sprites.you-kai.net/<spriteId>/<skinFolder>/fg_***.webp"] }`。unit_id / skin_id が見つからなければ `404`。

実装メモ:
- Vercel の serverless 関数は `public/` をランタイム fs 列挙できない (トレース外) ため、ビルド時に確定させた `public/spriteManifest.json` を `src/utils/spriteManifest.ts` で静的 import する (静的 import は webpack バンドルに取り込まれる)。よって **`public/spriteManifest.json` は必ずコミットしておく** (未コミットだとビルド失敗)。
- skin 名の言語: `nameJa`=title_jp / `nameEn`=title_en / `nameZh`=title_tw。

## よく使うコマンド

```bash
yarn dev                  # 開発サーバ (localhost:3000)
yarn build                # 本番ビルド
yarn start                # 本番ビルド起動
yarn lint                 # next lint
yarn build:sprite-names   # assets/data/* から assets/spriteNames.json + public/spriteManifest.json を再生成
yarn build:sprite-files   # public/static/image/sprite の一覧から assets/spriteFiles.json を再生成
```

## 新しい sprite を追加するときの流れ

1. `public/static/image/sprite/<spriteId>/<skinFolder>/fg_***.webp` を配置。
2. `assets/sprite.yaml` に `id` / `sortIndex` / `nameJa` / `nameEn` を追記。
3. `yarn build:sprite-files` を実行して `assets/spriteFiles.json` を更新 (**必須**。忘れるとアプリに新 sprite が出ない。GitHub Actions の `check-sprite-files` ジョブが失敗して気付ける)。
4. (skin 名をマスターから反映 / 外部配信に反映したい場合) `assets/data/` を最新化し、`yarn build:sprite-names` を実行して `assets/spriteNames.json` と `public/spriteManifest.json` を更新。
5. `yarn dev` で動作確認 (ローカルは public/ から配信)。
6. master に push → Vercel がアプリを、GitHub Actions が画像と `spriteManifest.json` を R2 に反映する。

## 注意点

- `spriteNames.json` には skin 表示名 (`ja`/`en`) とゲーム内順ソート済みのファイルリスト (`files`) が入る。巨大マスター由来の他データはアプリに混入しない。
- sprite フォルダで「skin フォルダ階層を持たない」(画像が直下に並ぶ) 構造のものは `loadSprite.ts` 側で 1ファイル = 1skin として扱う。スクリプトはこれをスキップしてアプリのフォールバックに任せる。`spriteManifest.json` にもこれらは載らない (= unit_id 解決不可のため外部公開の対象外)。
- `public/spriteManifest.json` はビルド時の master データ依存の生成物。新規 sprite 画像だけコミットして `yarn build:sprite-names` を再実行しないと manifest (= 外部公開されるデータ) が古いままになる。
- **public/ 配下のキャッシュ制御は `src/middleware.ts` で行う**。Vercel のデフォルトは `public, max-age=0, must-revalidate` でブラウザキャッシュが効かず、再訪のたびに条件付き GET が飛び 304 でも Edge Requests を 1 消費するため、明示指定が必須。
  - **`next.config.js` の `headers()` も `vercel.json` の `headers` も public/ 配下の静的ファイルには適用されない**。どちらも実際に Vercel にデプロイして `Cache-Control: public, max-age=0, must-revalidate` のまま変わらないことを確認済み (`routes-manifest.json` には headers が出力されているのに効かない)。静的アセット配信がルーティング層より手前で Cache-Control を確定させるため。**この 2 つで再挑戦しないこと。**
  - middleware はレスポンス生成後にヘッダーを差し替えられるため唯一効く経路。`matcher` で `/spriteManifest.json` に限定しており、ページ (i18n locale prefix 付き) や `/_next/static` には影響しない。
  - middleware は `next start` でローカル検証できる (`curl -I http://localhost:3000/spriteManifest.json`)。
  - 立ち絵画像は R2 配信のため middleware の対象外。Cache-Control (`max-age=31536000, immutable`) は sync 時に R2 のオブジェクトへ付与している。**既存ファイルを上書きせず追加のみ**という運用が前提。同名ファイルを差し替える場合は、この設定の見直しに加え、sync が `--size-only` なのでサイズが同じだと上書きされない点と、Cloudflare のキャッシュ削除が必要な点に注意。
  - Vercel の `/spriteManifest.json` は sprite 追加で内容が変わるため `max-age=28800` (8 時間)。R2 側は `max-age=900`。
- Konva 描画は `TalkGenerator` で Stage を 1 つ作り、`bgLayer` (背景) / 任意の追加 Layer (Image/Sprite) / `uiLayer` (会話ウィンドウ) の順で重ねる。レイヤー順は `SpriteAdd` の上下ボタンで `moveUp` / `moveDown` する。
