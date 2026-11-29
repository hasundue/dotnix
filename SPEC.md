---
status: agreed
session_lang: ja
---

# Herdr handoff を fork ではなくセッションコピーで行う

## 問題

`herdr_worktree_move` は移動先で `pi --fork <session>` を起動する．fork は Pi の
セッション ID を新しく振るため，opencode-go では `x-opencode-session` が変わり，
移動先の最初のリクエストが毎回プロンプト全体を再課金する（実測: 225174 tokens を
`input`，`cacheRead` 0）．cwd の固定ではこの境界を越えられない．

## 設計

- 移動先は，移動元の entry をコピーしたセッションファイルを
  `pi --session <path>`
  で開く．`--fork` は使わない．provider の cache identity を保つため．
- コピーでは header だけを書き換える．`id` は移動元の値を維持し，`cwd` は移動先
  のチェックアウト，`parentSession` は移動元のセッションファイルにする．`id` を
  変えると cache が効かず，`parentSession` は既存 cleanup の照合に使うため．
- コピーは `configs/home/pi/agent/extensions/herdr-worktree/index.ts` が，メタ
  データ追記の後・job を積む前に作る．handoff metadata の entry を含んだ状態を写
  す必要があるため．
- コピー先は移動先 cwd の既定 session dir とし，`SessionManager.create(cwd)` の
  `getSessionDir()` で求める．ファイル名は Pi と同じ
  `<ISO timestamp>_<id>.jsonl`．`--session <path>` は親ディレクトリを session
  dir
  として扱うので，今日の fork と同じく `--continue` で拾える．
- 書き込みは同じディレクトリの tmp ファイルに書いて rename する．部分的なファイ
  ルを Pi が開かないようにするため．
- コピーに失敗した move は job を積まずにツールエラーを返す．worktree を作成済み
  なら既存の `leftover()` 文言を添える．暗黙に `--fork` へ戻すと cache miss を隠
  すため，フォールバックは持たない．
- コピー後の job 書き込みや起動が失敗した場合，destination ペインに agent が無け
  れば用意したコピーを削除する．agent が居る，またはペインを確認できない場合は
  コピーを残す．tool のエラーにはその旨を含める．job を積む前の失敗は tool が，
  action 内の起動失敗は `handoff.sh` が同じ判定で削除する．
- `configs/home/herdr/worktree-handoff.nix` は起動引数を
  `--fork "$session"` から `--session "$session"` に変える．job の `session` は
  用意済みファイルのパスになる．`--fork` 経路は残さない．
- `configs/home/pi/agent/extensions/herdr-worktree/handoff.ts` の settle 待ちを
  1
  つのヘルパに集約し，上限は `SETTLE_TIMEOUT_MS = 20000` として 1 箇所で定義す
  る．`finishHandoff` に直接埋まった 60000 は消す．実測の settle は 3.5〜4 秒
  で，
  60 秒は異常時の打ち切りにしか働いていないため．
- 移動先の steer は，移動元が settle してから送る．時間切れなら送らず
  `ctx.ui.notify` で伝え，移動先は idle のまま残す．同じ `x-opencode-session` を
  2 プロセスが同時に使う窓を作らないため．
- cleanup（移動元ペインの close と移動元セッションファイルの unlink）は現行のま
  ま．
- 受け入れ確認は，`HERDR_WORKTREE_DEV=1 pi --no-extensions -e
  ~/.pi/agent/extensions/herdr-agent-state.ts -e
  <worktree>/configs/home/pi/agent/extensions/herdr-worktree/index.ts` で起動し
  た
  使い捨てペインで行う．`~/.pi/agent/settings.json` の拡張はストアパスを指すた
  め，
  activation までは編集したファイルが走らない．実測値と検証手順は
  `~/vault/research/pi-coding-agent/cache-miss-after-worktree-move.md` にある．

## 対象外

- `--fork --session-id` による cache 回避
- `before_provider_headers` での header 上書き
- Pi 本体と Herdr 本体の変更
- Teleport や pi-worktrunk など他の mover
- activation（`home-switch` など）の実行

## 停止条件

- 移動先 cwd の既定 session dir を一意に決められない
- 移動先に同じ ID のセッションがあり，コピーを置けない
- 実機の deepseek move が cache hit にならない

## 受け入れ条件

- 移動先の最初のリクエストがプロンプトを cache から読む
  - [x] 使い捨て Pi ペインの小さな deepseek セッションを 1 回 move し，移動先
        session の最初の assistant `usage` で `cacheRead` が正かつ `input` が
        1000 未満．結果は `cacheRead=4992`, `input=210`．cwd.ts を両ペインで読み
        込んだ場合で，未ロードでは `cacheRead=1152`, `input=3979` だった．
- 移動先セッションが移動元と同じ Pi session ID を持ち，所在だけが違う
  - [x] move 後の 2 つの session ファイルの header を `jq` で比べ，`id` が一致
        し，`cwd` が移動先，`parentSession` が移動元パス．worktree header は
        `{id:01a22549…, cwd:…forkless-handoff, parentSession:…dotnix--/…}`，
        main header は `{id:01a22549…, cwd:…/dotnix,
        parentSession:…forkless-handoff--/…}` で，`id` は一致した．移動元
        header は unlink 前に取得した．
- 起動経路から `--fork` が消えている
  - [x] `rg -n -- '--fork' configs/home/herdr/worktree-handoff.nix` の出力が空．
        出力なし（exit 1）．
- コピーに失敗した move は job を積まずに失敗する
  - [x] 移動先 session dir に同じ ID のファイルを置いて move し，ツールがエラー
        を返し，`~/.local/state/herdr/plugins/local.worktree-handoff/` に新しい
        job が作られない．`A session with ID 01a2254c-… already exists at …;
        remove it before the move.` を返し，state dir は 8 ファイルのまま．
- コピー後に destination が起動しなかった move はコピーを残さない
  - [x] `plugin action invoke` を失敗させた move で，ツールがエラーを返し，移動
        先 session dir に該当 ID のファイルが無い．`simulated handoff action
        failure` を返し，state dir は 10 ファイルのまま，session dir は空だっ
        た．
  - [x] action 内の `agent start` を失敗させた job で，free な pane なら session
        ファイルが削除され，agent の居る pane なら残る．不正な agent 名の job
        で，
        free pane は削除，agent の居る pane は保持，どちらも `.failed` になっ
        た．
- settle の上限が 1 箇所で 20 秒
  - [x] `rg -n 'SETTLE_TIMEOUT_MS|60000'
        configs/home/pi/agent/extensions/herdr-worktree/` が定義 1 件と参照のみ
        で，`60000` を含まない．定義 1 件・doc 1 件・参照 1 件で，`60000` なし．
- 移動元が settle する前に steer が送られない
  - [x] `handoff.ts` の `session_start` で `sendMessage` が settle ヘルパの後ろ
        にあり，時間切れ経路が notify だけで終わる．`session_start` は
        `finishHandoff` を呼ぶだけで，`finishHandoff` は `focusDestination` →
        `waitForSourceSettled` → `sendMessage` の順．未 settle は warning の
        notify のみで return．実測は steer 03:11:53.069Z，移動元の最後の
        リクエスト 03:11:49.773Z，移動先の最初のリクエスト 03:11:55.102Z．
- main と worktree の往復が衝突なく完了する
  - [x] 使い捨てペインで main → worktree → main を実行し，両方向で移動先ペインの
        `agent_session.value` が別パスになり，戻りで ID 衝突が起きない．往路は
        `--home-hasundue-dotnix.forkless-handoff--/2026-11-29T03-11-36-708Z_01a22549-….jsonl`，
        復路は
        `--home-hasundue-dotnix--/2026-11-29T03-11-36-708Z_01a22549-….jsonl`．
        復路も成功し，ID 衝突なし．
- 既存の quick check が通る
  - [x] `nix fmt` が差分を残さない．2 回目は `0 changed`．
  - [x] `nix eval .#homeConfigurations."hasundue@x1carbon".config.home.file` が
        評価できる．exit 0．

## 追加確認

- tool が新規作成する worktree への move で，新しい session dir にコピーが置か
  れ，
  destination の初回リクエストが `cacheRead=4992`, `input=129` で cache hit し
  た．
- `plugin action invoke` が起動成功後に失敗した場合，destination ペインに agent
  が
  居るためコピーは削除されず，destination はそのコピーで起動した．
