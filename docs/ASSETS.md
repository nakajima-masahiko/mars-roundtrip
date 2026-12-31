# 素材の出典

`public/assets/` のファイルは、下の原本を `scripts/assets/build_textures.py` で縮小、着色調整、結合したものです。名前の末尾が `_s` のものは、スマートフォン用に縦横を半分にした版です。

| ファイル | 原本 | 利用条件 | 加工 |
|---|---|---|---|
| `earth_day.jpg` | NASA Earth Observatory「Blue Marble: Next Generation」2004年7月、地形と海底地形つき、5400×2700（R. Stöckli）。npm の `@sundownreel/mcp-geodata` に同梱の原本を使用 | パブリックドメイン。NASA のクレジット表記 | 縮小 |
| `earth_mask.jpg` | npm の `three-globe` に同梱の `earth-night.jpg`（赤: 街明かり）、`clouds.png`（緑: 雲）、`earth-water.png`（青: 水域） | パッケージは MIT License（Vasco Asturiano）。画像ごとの原典は同梱資料に記載なし | 街明かりの抽出、3枚を1枚に結合 |
| `mars_color.jpg`、`valles_color.jpg` | USGS Astrogeology「Mars Viking Global Color Mosaic 925m」 | パブリックドメイン | 縮小、切り抜き。暗部が青い疑似カラーを、赤茶の色調に置き換え |
| `mars_relief.jpg`、`valles_relief.jpg`、`valles_height.bin`、`base_height.bin` | USGS Astrogeology / NASA「Mars MGS MOLA DEM 463m」 | パブリックドメイン | 傾きへの変換、切り抜き |
| `moon.jpg` | USGS / NASA / GSFC / Arizona State University「Lunar LRO LROC WAC Global Morphology Mosaic 100m」 | パブリックドメイン | 縮小、明るさの調整 |
| `stars.bin` | npm の `d3-celestial` に同梱の `stars.8.json` のうち7等級まで | BSD 3-Clause License（Olaf Frohn） | 方向、等級、色指数だけを8バイトにまとめた |
| `milkyway.jpg` | 自作（銀河面に沿った手続き生成） | 自作 | なし |
| `public/stills/`、`public/icons/` | 自作（この作品の画面と図形） | 自作 | 縮小 |

音と音楽は録音を使わず、`src/core/sound.ts` でその場で合成しています。

USGS の原本は `https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/` で配布されている `Mars_Viking_ClrMosaic_global_925m.tif`、`Mars_MGS_MOLA_DEM_mosaic_global_463m.tif`、`Lunar_LRO_LROC-WAC_Mosaic_global_100m_June2013.tif` です。

計画書では火星に 232 m/画素の「Viking Colorized Global Mosaic」を予定していましたが、公開用に縮小すると差がなくなるため、同じ系列で軽い 925 m/画素版を使いました。

低い軌道や着陸の途中で見える小さなクレーターは、画像に写らない細かさを補うためにコードで描き足したもので、実際の場所とは一致しません。

宇宙船、着陸船、基地、探査車、地表の模様は、すべてコードで生成した自作です。描画には Three.js（MIT License）を使っています。
