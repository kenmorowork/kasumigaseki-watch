# 霞が関ウォッチ サイト

各省庁・国会・e-Gov・官報の新着を毎朝1回集め、出典つきの一覧ページを作る。編集: Ken。

## 仕組み
1. `scripts/collect.mjs` が `config/sources.json` の14か所（公式RSS 8、ページ読み取り 5、官報）を取得し、新しい発表だけを `data/releases.json` に足す。
2. 種類（国会・意見募集・閣議/法令/認可 など）とテーマは `config/rules.json` のキーワード規則で機械的に付ける。人の評価は入れない。自動で付いたテーマには「対象は未確認」と表示する。
3. `scripts/build.mjs` が Ken のデザイン（`template/source-v2.html`）にデータを差し込み、`docs/index.html` を作る。表示は直近14日分。
4. `scripts/sync-sheet.mjs` が直近3日分をスプレッドシート「霞が関ウォッチ サイトDB」に送る。シート側（`apps-script/Code.gs`）が重複を除いて追記する。
5. `.github/workflows/hourly.yml` が毎朝7時（日本時間）にこれを実行し、データをコミットする。

## 公開について
公開（GitHub Pages）は、リポジトリ変数 `PUBLISH` を `true` にしたときだけ動く。それまではどこにも公開されない。

## 確認
`npm test` で、ネットに出ずに `test/fixtures` の見本データで取得と生成を試す。

## わかっている弱点
- ページ読み取り（外務省・環境省・文科省・消費者庁・衆議院）は、本物のページで未検証。初回の実行結果（`data/source-status.json`）で直す。
- GitHub のサーバーは海外にあるため、海外からの取得を拒むサイトは取れないことがある。
- 経産省・防衛省・法務省・首相官邸・財務省・参議院・出入国在留管理庁は未収集。
