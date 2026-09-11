const { i18n } = require("./next-i18next.config");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  i18n,
  // public/ 配下の静的ファイル (spriteManifest.json) のキャッシュ制御は
  // headers() では効かないため src/middleware.ts で行う。詳細はそちらのコメント参照。
};

module.exports = nextConfig;
