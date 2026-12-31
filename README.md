# 近未来火星往復旅行

2035年に地球を出発し、火星に553日滞在して2038年に帰ってくる。953日の有人往復旅行を約9分で体験する、ブラウザ用の3Dツアーです。

- 公開先: https://nakajima-masahiko.github.io/mars-roundtrip/
- 計画書: [docs/PLAN.md](docs/PLAN.md)
- 素材の出典と利用条件: [docs/ASSETS.md](docs/ASSETS.md)

## 見かた

開いて再生を押すと、最後まで自動で進みます。画面を触るか、マウスを動かすと、操作のボタンが出ます。

| したいこと | スマートフォン | キーボードとマウス |
|---|---|---|
| 再生と一時停止 | 下の再生ボタン | スペースキー |
| 見回す、まわりこむ | 指でなぞる。船内などでは「傾けて見回す」も使える | ドラッグ |
| 時刻や場面を移る | 下の目盛り、場面の一覧 | 左右の矢印（Shift で場面ごと） |
| 火星の基地を歩く | 滞在の場面で一時停止して「基地を歩く」、または場面の一覧から。左の丸で歩く | W A S D で歩く。スペースで跳ぶ |
| 空から見る | 歩いているときの「空から見る」。左の丸で進み、右の矢印で上り下り | W、A、S、D で動く。スペースで上がり、Shift で下がる |
| 探査車を運転する | 歩いているときの「探査車に乗る」。左の丸で進み、曲がる | W と S で進み、止まる。A と D で曲がる |
| 場面の背景を読む | 場面の一覧の「いまの場面のはなし」 | 同じ |

途中で閉じても、次に開いたときに続きから見られます。

## 動かす

Node.js 22 以上が必要です。

```sh
npm ci
npm run dev      # 開発用に開く
npm test         # 軌道計算とツアー構成の検証
npm run e2e      # 全場面と操作を実際のブラウザで確認（先に npm run build と npx playwright install chromium）
npm run build    # 型の検査、公開用ファイルの作成、転送量の上限の検査
```

main ブランチに入ると GitHub Actions が GitHub Pages へ公開します。初回だけ、リポジトリの Settings > Pages で Source を「GitHub Actions」にしてください。

## 開発用の指定

URL の末尾につけて使います。

| 指定 | 意味 |
|---|---|
| `?t=200` | 200秒の位置から始める |
| `?quality=low` | 画質（`low`、`medium`、`high`） |
| `?renderer=webgl` | WebGPU を使わず WebGL 2 で描く |

`node scripts/shot.mjs <出力先> 10,50,200` で、指定した秒の画面を画像に保存できます（Playwright と、起動中の開発サーバーが必要）。

## 素材を作り直す

`public/assets/` の画像と標高は `scripts/assets/build_textures.py` で原本から作っています。原本の入手元は `docs/ASSETS.md` にあります。
