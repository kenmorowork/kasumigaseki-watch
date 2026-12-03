/**
 * 霞が関ウォッチ サイトDB: 自動収集からの書き込み口。
 * シート上部メニュー「拡張機能 > Apps Script」に貼り付けて使う。
 * 1) 上の関数の選択で setup を選んで「実行」。TOKEN が作られ、実行ログに表示される
 * 2) デプロイ > 新しいデプロイ > 種類「ウェブアプリ」、実行ユーザー「自分」、アクセス「全員」
 * 3) 出てきたURLと TOKEN を GitHub の Secrets（SHEET_WEBAPP_URL / SHEET_TOKEN）に入れる
 * TOKEN を知らない人からの書き込みは拒否する。既にある行（同じIDか同じURL）は追加しない。
 */
/** 1回だけ実行する。合言葉（TOKEN）を作って保存し、ログに出す。2回目以降は既存のものを出すだけ。 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('TOKEN');
  if (!token) {
    token = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('TOKEN', token);
  }
  Logger.log('GitHub の SHEET_TOKEN にこれを入れる: ' + token);
}

const SHEET = '発表';
const LOG = '変更履歴';
const ID_COL = 1, URL_COL = 12, NCOLS = 16;

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return out_({ ok: false, error: 'busy' });
  try {
    const body = JSON.parse(e.postData.contents);
    const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!token || body.token !== token) return out_({ ok: false, error: 'unauthorized' });
    const ss = SpreadsheetApp.getActive();
    const sh = ss.getSheetByName(SHEET);
    const last = sh.getLastRow();
    const norm = u => String(u).trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    const ids = new Set(last > 1 ? sh.getRange(2, ID_COL, last - 1, 1).getValues().flat().map(String) : []);
    const urls = new Set(last > 1 ? sh.getRange(2, URL_COL, last - 1, 1).getValues().flat().map(norm) : []);
    const add = (body.rows || [])
      .filter(r => Array.isArray(r) && r.length === NCOLS)
      .filter(r => !ids.has(String(r[0])) && !urls.has(norm(r[URL_COL - 1])));
    if (add.length) {
      // Write as plain text so dates, times and IDs are not reformatted.
      sh.getRange(last + 1, 1, add.length, NCOLS).setNumberFormat('@').setValues(add.map(r => r.map(String)));
      const lg = ss.getSheetByName(LOG);
      if (lg) lg.appendRow([Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm'), '自動追加', add.length + '件', 'GitHub Actions run ' + (body.run || '')]);
    }
    return out_({ ok: true, added: add.length, received: (body.rows || []).length });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
