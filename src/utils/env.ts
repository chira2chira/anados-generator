export const isProd = process.env.NODE_ENV === "production";

// 立ち絵画像の配信元。本番は .env.production で Cloudflare R2 のカスタムドメインを指定する。
// 未設定 (yarn dev) の場合は public/static/image/sprite から同一オリジンで配信する。
export const SPRITE_BASE_URL =
  process.env.NEXT_PUBLIC_SPRITE_BASE_URL || "/static/image/sprite";
