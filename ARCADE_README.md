# NEON ARCADE — 自作ゲーム統合ポータル

自作Webゲームを1つのゲームセンター風ポータル（`dist/`）にまとめるビルド＆確認ツールです。  
各ゲームのソースフォルダはそのまま残しているため、アップデートや新作追加も1コマンドで本番反映できます。

## 0. ワンコマンド更新（おすすめ・本番反映まで自動）

```bash
# 変更されたゲームを自動検出して、ビルド → サムネ撮影 → 検証 → commit → GitHub push（Cloudflare自動デプロイ）
npm run publish

# オプション例
npm run publish -- --dry-run            # 何が実行されるかだけ確認
npm run publish -- --no-push            # pushせずにローカルcommitまで
npm run publish -- --all                # 全ゲームをクリーンビルド＆サムネ全更新
npm run publish -- rob-run keiba-game   # 特定ゲームだけ明示指定
npm run publish -- -m "更新内容メモ"     # コミットメッセージ指定
```

## 1. ローカル起動

```bash
# 初回・全体ビルド（全6作品を dist/ へビルド＆統合）
npm run build

# ローカルサーバー起動（http://127.0.0.1:4170/）
npm run serve
```

## 2. アップデート反映（ダンジョン経営 / 3D強盗ゲーム）

ゲーム本体を編集した後は、単体コマンドで高速に再ビルドできます（他のゲームは消えません）。

```bash
# ダンジョン経営（境界砦の帳簿）だけ再ビルドして反映
npm run build:dungeon

# 3D強盗ゲーム（ROB RUN: Looty Bay）だけ再ビルドして反映
npm run build:rob

# 全ゲームまとめてクリーンビルド
npm run build
```

画面の見た目が変わった場合は、サムネイルも更新できます。

```bash
# 単体更新
npm run thumbs -- dungeon-ledger
npm run thumbs -- rob-run

# 全6作品まとめて更新
npm run thumbs
```

サムネイル更新後、マニフェスト（`hasThumb`）を更新したい場合は以下を実行します。

```bash
npm run build:portal
```

## 3. 新しいゲームの追加手順

1. 新ゲームのフォルダをルート直下に置く。
2. Vite製なら `vite.config.ts` に `base: './',` を追加する（静的HTML/JSなら相対パスにする）。
3. `games.config.mjs` の `GAMES` 配列に1エントリ追加する。
4. `npm run build` → `npm run thumbs -- <新しいslug>` → `npm run build:portal` を実行する。

## 4. 動作検証

```bash
npm run verify
```

ヘッドレスChromeでポータル（デスクトップ／モバイル）、フィルター、モーダル、全6ゲームの起動、`◀ ARCADE` 戻るボタンの動作を確認します。  
（確認用画像は `.verify-artifacts/` に出力されます）

## 5. 公開方法（無料）

- **最速でお試し公開**: **Cloudflare Pages** または **Netlify Drop** に `dist/` フォルダをドラッグ＆ドロップするだけでURLが発行されます。
- **GitHub連携で自動デプロイ（Cloudflare Workers）**:
  - 既存アプリに紐づける場合は `wrangler.jsonc` の `"name"` を Cloudflare 側のアプリ名に合わせる
  - Build command: `npm run build`
  - Deploy command: `npx wrangler deploy`
- **GitHub連携で自動デプロイ（Cloudflare Pages / GitHub Pages / Vercel）**:
  - Build command: `npm run build`
  - Output directory: `dist`
  - すべてのリンクが相対パスになっているため、ルート配信でもサブパス配信でもそのまま動きます。

## 構成メモ

- 公開物 `dist/` にはゲーム6作品とポータルのみが入り、ルート直下のメモや画像ファイルは含まれません。
- `keiba-game/test/` もコピー対象外です。
- プレイ画面左下の `◀ ARCADE` ピルはビルド時に `dist/games/<slug>/index.html` へ自動注入されるため、各ゲームのソースコードには手を加えていません（ポインタロック中や `×` での折りたたみ時は邪魔になりません）。
