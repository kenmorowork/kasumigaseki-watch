# 霞が関ウォッチ サイト

各省庁・国会・e-Gov・官報の新着を毎朝1回集め、出典つきの一覧ページを作る。編集: Ken。

## 仕組み
1. `scripts/collect.mjs` が `config/sources.json` の14か所（公式RSS 8、ページ読み取り 5、官報）を取得し、新しい発表だけを `data/releases.json` に足す。
2. 種類（国会・意見募集・閣議/法令/認可 など）とテーマは `config/rules.json` のキーワード規則で機械的に付ける。人の評価は入れない。自動で付いたテーマには「対象は未確認」と表示する。
3. `scripts/build.mjs` が Ken のデザイン（`template/source-v2.html`）にデータを差し込み、`docs/index.html` を作る。表示は直近14日分。
4. `scripts/sync-sheet.mjs` が直近3日分をスプレッドシート「霞が関ウォッチ サイトDB」に送る。シート側（`apps-script/Code.gs`）が重複を除いて追記する。
5. `.github/workflows/hourly.yml` が毎朝7時（日本時間）にこれを実行し、データをコミットする。

## 自動運転のための部品（2026-12-12 追加、どれも投稿はしない）
- `scripts/health.mjs`：情報源ごとに「何日続けて取れていないか」を `data/health.json` に残す。2日続いたら alerts に出る。
- `scripts/drafts.mjs`：`data/releases.json` から予備の下書き（I1・T1、締切3日前のR3、日曜のI4）を `data/drafts/<日付>.json` に作る。Museの07:30の下書きが本線で、これは控え。
- `scripts/qa.mjs`：下書きの検査。Xの文字数（280）、公式（go.jp）リンク、締切がe-Govの記録と合うか、締切までの日数、推奨の言葉・政党名、非公開サイトへのリンク。Museの drafts_<日付>.json もそのまま検査できる（`node scripts/qa.mjs ファイル…`）。結果は `data/qa/<日付>.json`。
- `scripts/publish.mjs`：投稿役。2026-12-12にKenが「Threadsは自動、Xは押すだけ」と決めた。Threadsへは、検査に合格し500字以内で、まだ出していない案だけを投稿する（作成と公開の間に約30秒待つ）。Museの下書き `data/drafts/muse-<日付>.json`（08:15の確認でDriveから入れる）を先に、予備の `data/drafts/<日付>.json` を後に読み、同じ案は1回だけ。`config/quiet-days.json` の日（選挙の投票日など）は出さない。結果は `data/publish-log.jsonl`。XはAPIが有料（リンクつき1本約0.2ドル）のため自動投稿せず、Kenが押すリンクだけ。Instagramは下の「Instagram」を参照。
- `scripts/threads-token.mjs`：Threadsの鍵（60日で切れる）を毎朝7:07に確かめ、週1回延長する（残り7日以下なら週を待たずに延長）。残り日数と期限だけを `data/threads-token.json` に書く。鍵そのものは書かない。次のときはその朝の実行を失敗にする（GitHubから持ち主にメールが届き、8:15の確認もこのファイルを見て知らせる）：鍵が使えない・別のアカウントの鍵・延長に失敗・期限が読めない・残り7日以下（1時間で切れる鍵は初日の朝に止まる）。（2026-12-13）
- Threadsの投稿枠（2026-12-12 Kenの決定「threadは常に複数」）：`.github/workflows/threads-slots.yml` が日本時間 09:00・12:30・18:00・21:00 に動き、1枠 `THREADS_PER_SLOT`（既定2）本、1日 `THREADS_DAILY_MAX`（既定8）本まで。数えるのは `data/publish-log.jsonl` のその日（日本時間）の投稿済み行。どちらもリポジトリ変数で変えられる。
- 毎朝のワークフロー（07:07）：health → drafts → qa → Threadsの鍵の確認・延長 → DBシート → 保存。投稿はしない。Threads投稿は次の3つがそろうまで何もしない：
  1. リポジトリ変数 `AUTOPUBLISH` = `true`
  2. シークレット `THREADS_USER_ID`（ThreadsのユーザーID）
  3. シークレット `THREADS_TOKEN`（threads_basic と threads_content_publish の長期トークン）
  どれもKenが GitHub の Settings → Secrets and variables → Actions で入れる。止めたいときは `AUTOPUBLISH` を `false` にするだけ。

## Instagram（2026-12-12 追加、Kenの「自動化を進めて」）
- 使うのはMetaの無料の公式API。有料サービスは使わない。キーは2種類どちらでも動く（`connect()` が自動で見分ける）：
  - Instagram Login のキー（60日）→ `graph.instagram.com`
  - Unified login のキー（Metaのダッシュボードで推奨。システムユーザーのキー）や Facebook login のキー → `graph.facebook.com`
- `.github/workflows/ig-daily.yml` が毎日19:00（日本時間）に動き、1日 `IG_DAILY_MAX`（既定1）本まで。手で動かすと既定はキー確認だけ（投稿しない）。
- `scripts/ig-publish.mjs`：`platforms` に `ig` がある下書きのうち、検査（コンプライアンス含む）に合格し、キャプションが2,200字・タグ30以内で、画像がすでに公開の画像置き場にあるものだけを出す。画像1枚は単体投稿、2〜10枚はカルーセル（1投稿と数える）。同じ案は1回だけ、投稿しない日は出さない。結果は `data/publish-log.jsonl`（platform: ig）。
- 画像：公開リポジトリ `kenmorowork/kasumi-watch-media`（画像だけ）。08:15の確認が検査に通ったIG向け下書きのカード（Museの `<id>.png`、または card に書かれたファイル名）を `inbox/<日付>/` に入れ、向こうのワークフローがJPEG（4:5〜1.91:1）にして `ig/<日付>/<名前>.jpg` に置く。投稿役はそのURLだけを使い、下書きに書かれたURLは使わない。
- `scripts/ig-token.mjs`：Instagram Login のキー（60日）は週1回延長する。Unified login のキーには延長の仕組みがなく、期限はMeta側の設定（configuration）で決まる（霞が関ウォッチは「なし」）ので、毎日19:00に使えるかだけ確かめ、使えなければその実行を失敗にする（2026-12-13から毎日）。アカウント名・キーの種類・残り日数だけを `data/ig-token.json` に書き、キーそのものは書かない。
- 投稿が始まる条件（どれもKenが GitHub の Settings → Secrets and variables → Actions で入れる）：
  1. シークレット `IG_TOKEN`（Instagram Login なら instagram_business_basic・instagram_business_content_publish、Unified login なら instagram_basic・instagram_content_publish のキー）
  2. リポジトリ変数 `IG_AUTOPUBLISH` = `true`（Threadsの `AUTOPUBLISH` とは別。止めたいときは `false`）
  - `IG_USER_ID`（変数かシークレット）は任意。キーが複数のアカウントに届くときはこれでどれか決める。

### Unified login でキーを作る（2026-12-12 に実際に通った手順）
Metaの画面に「Generate token」ボタンはない。キー（SUAT、期限なし）は、ログインで受け取る1回きりのコードと交換して作る。
0. 先にビジネスポートフォリオ「霞が関ウォッチ」に Instagram の @kasumi_watch（IG id 17841445629312473）を入れておく。広告アカウント（Metaが自動で作った 788822661746152）は選ばない。
1. App Dashboard → Instagram API → API setup with Unified login → Create new configuration。資産は @kasumi_watch だけ。configuration ID は 1135442386154738。
2. Facebook Login for Business の設定で、Valid OAuth Redirect URIs に `https://kenmorowork.github.io/` を入れる（facebook.com のアドレスはMetaが受け付けない）。
3. ブラウザで `https://www.facebook.com/v26.0/dialog/oauth?client_id=<アプリID>&redirect_uri=https://kenmorowork.github.io/&config_id=1135442386154738&response_type=code&override_default_response_type=true` を開き、Facebook（アプリ管理者のアカウント）でログインして許可する。Instagramでログインすると「app not active」で止まる。移った先のアドレスの `code=` の後ろ（`#_=_` の手前まで）がコード。数分で切れる。
4. すぐに `https://graph.facebook.com/v26.0/oauth/access_token?client_id=<アプリID>&redirect_uri=https://kenmorowork.github.io/&client_secret=<アプリシークレット>&code=<コード>` を開く。出てきた `access_token` を、そのままシークレット `IG_TOKEN` に入れる。
- コード、アプリシークレット、キーはチャットにもスクショにも出さない。キーはGitHubのシークレットにだけ入れる。
- コードが使うのは instagram_basic と instagram_content_publish だけ。ads 系の権限は、広告アカウントを入れなければ何にも届かない。
- 任意：リポジトリ変数 `IG_USER_ID` = 17841445629312473 を入れると、キーの届く先を確かめる。

### キーやアプリシークレットが漏れたとき
1. アプリシークレットをリセットする（App Dashboard → App settings → Basic → App secret → Reset）。これで古いキーが止まるとはMetaの説明に書いていないので、2もやる。
2. 古いキーを止める：ビジネス設定（霞が関ウォッチ）→ Integrations → Connected apps → このアプリを外す（Metaの説明：これで system user のキーが無効になる）。
3. 上の3〜4をやり直す（新しいシークレットで交換）→ 新しいキーで `IG_TOKEN` を上書きする。
4. キー確認（ig-daily を mode=check で手動実行）で通るのを確かめる。

## コンプライアンス（2026-12-12 追加）
Kenさんの「SNS運用コンプライアンス・リスク管理ガイド」（Drive の JP Politics フォルダ）を毎朝の下書きチェック（scripts/qa.mjs）に入れた。
機械で見られるものは `scripts/post-rules.mjs` の COMPLIANCE にあり、どれかに当たった投稿は自動投稿されず、人が見る：
侮辱・人格攻撃（1-1）、電話番号・メール（1-1）、企業名（1-1・3）、選挙運動の言葉（1-2）、投資の売買をすすめる言葉（1-4）、効能をうたう言葉（1-4）、広告・案件（1-4）、煽り・断定（2）、国籍・属性のひとまとめ（2）。
カードの文字とハッシュタグもチェックする。「推奨・呼びかけの言葉」は、すぐ後ろで打ち消している文（「特定の政党を応援するものではありません」「応援しません」）では止めない。「応援しない理由はありません」「応援しないでください」「応援しませんか」は止める（2026-12-13）。投票日は config/quiet-days.json に入れれば投稿しない。
機械で見られないもの（一次情報の確認、引用の範囲、写り込み、本業の守秘義務）はガイドの「B. 投稿前セルフチェックリスト」で人が確認する。

## 公開について
公開（GitHub Pages）は、リポジトリ変数 `PUBLISH` を `true` にしたときだけ動く。それまではどこにも公開されない。

## 確認
`npm test` で、ネットに出ずに `test/fixtures` の見本データで取得と生成を試す。

## わかっている弱点
- ページ読み取り（外務省・環境省・文科省・消費者庁・衆議院）は、本物のページで未検証。初回の実行結果（`data/source-status.json`）で直す。
- GitHub のサーバーは海外にあるため、海外からの取得を拒むサイトは取れないことがある。
- 経産省・防衛省・法務省・首相官邸・財務省・参議院・出入国在留管理庁は未収集。
