---
status: agreed
---

# ワークツリー移動先で移動ツールの結果を引き継ぐ

## 問題

`herdr_worktree_move` の移動先セッションでは，移動ツールの呼び出しに対応する結果
が
なく，未完了のツール行として残る．移動先は元セッションのコピーなので，この欠落は
表示だけでなく会話の整合性も壊す．

## 設計

- `execute()` は worktree/tab の準備と検証だけを行い，成功結果の `details` に
  handoff に必要な値（コピー先 cwd としての `destination`，`rootPaneId`，
  `oldPaneId`，`agent`）を入れて返す．コピー，job 公開，plugin invoke は行わな
  い．
  ツール結果が永続化される前にコピーすると，結果のない会話を移動先に渡すため．
- `pi.on("turn_end")` は `event.toolResults` から成功した
  `herdr_worktree_move` result を探し，その `details` で handoff を実行する．
  `turn_end` は assistant とすべての tool result の永続化後に発火するため．
- `handoffId` には result の `toolCallId` を使い，同じ id の metadata が
  セッションにすでにあれば何もしない．重複した `turn_end` と `/reload` 後の
  再処理を冪等にするため．
- metadata は `turn_end` のコピー直前に `pi.appendEntry` する．`turn_end` に
  到達しなかった場合に source へ孤立 metadata を残さないため．
- コピー対象の entries に，その `toolCallId` を持つ成功 `toolResult` が含まれる
  ことをコピー前に検証する．Pi のイベント順序が変わったときに静かに元の不具合へ
  戻らないため．
- metadata の append に失敗した場合は warning を出して終了する．コピーも job も
  まだ存在しないため．
- コピー，job 公開，plugin invoke が失敗した場合は warning を出し，
  `HANDOFF_DONE` を append し，job/tmp と未使用のコピーを削除する．結果はすでに
  永続化済みなので error に変えず，ソース pane を残すため．
- 同一 `turn_end` に成功した move result が複数ある場合は，どれも handoff せず
  warning を出す．移動先が一意でないため．
- ソースの成功文と expanded renderer は `Queued` ではなく `Prepared` とし，
  job 公開前の状態を正確に表す．
- テストは `ExtensionAPI` と Herdr を stub し，実 JSONL と実ファイルでイベント
  順序，コピー内容，失敗時の後始末を検証する．テストの `HOME` と
  `PI_CODING_AGENT_DIR` は一時ディレクトリへ向け，実在の state/session dir を
  触らない．

対象パス：

- `configs/home/pi/agent/extensions/herdr-worktree/index.ts`
- `configs/home/pi/agent/extensions/herdr-worktree/common.ts`
- `tests/pi-herdr-worktree-handoff.test.ts`

## 対象外

- `configs/home/pi/agent/extensions/herdr-worktree/handoff.ts` の focus，source
  settle，cleanup ロジックの変更．
- `configs/home/herdr/worktree-handoff.nix` の job schema と plugin protocol の
  変更．
- セッション ID やプロバイダーのキャッシュ戦略の変更．
- Home Manager の activation．
- `herdr_worktree_move` が他の tool と同じ batch にあり，`terminate: true` が
  効かない場合の追加 turn の扱い．move は単独の tool call として使う前提を
  維持する．

## 受け入れ条件

- 移動先のセッションコピーに，移動ツールの `toolCallId` と一致する成功
  `toolResult` が存在する．
  - [x] `node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts`
    - 成功 `turn_end` 後のコピーで，assistant の tool call と tool result の ID
      が一致する．
    - 9 tests pass．
  - [x] Herdr で実際に `herdr_worktree_move` を実行し，移動先 pane の
        `agent_session.value` を読む．
    - 移動先 JSONL 内の `herdr_worktree_move` に未対応の tool call がない．
    - worktree → worktree の実行で，destination pane `w1W:p1` の copy に
      `chatcmpl-tool-be5f7bd0ac0d8f0e` の成功 result が 1 対 1 で存在した．
- ソースではツール結果が永続化されるまで metadata，コピー，job が公開されない．
  - [x] `node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts`
    - `execute()` 成功直後のソース JSONL に metadata がなく，コピーも job も
      存在しない．
    - 成功 `turn_end` 後にだけ metadata，コピー，job が 1 つずつ存在する．
    - 9 tests pass．
- 移動元のツール行は成功色になり，結果文は job 公開前の状態を正しく表す．
  - [x] 実際の移動でソースの `herdr_worktree_move` 行が成功背景になることを確認
        する．
    - 折りたたみ表示に `Queued` が残らず，expanded 表示でも `Prepared` と表示
      される．
    - source capture `source-capture/008.ansi` の tool 行は background
      `48;2;45;53;41` で，`Queued` を含まなかった．expanded は renderer test で
      `Prepared` を確認した．
  - [x] `node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts`
    - expanded renderer の文言が `Prepared` を含み，`Queued` を含まない．
    - 9 tests pass．
- error result，成功していない move result，重複した `turn_end` では handoff が
  二重に始まらない．
  - [x] `node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts`
    - error result では metadata，コピー，job が作成されない．
    - 同じ成功 result で `turn_end` を 2 回発火しても，metadata，コピー，job は
      1 つずつである．
    - 9 tests pass．
- 同一 `turn_end` に成功した move result が複数ある場合は handoff しない．
  - [x] `node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts`
    - warning が出て，metadata，コピー，job が作成されない．
    - 9 tests pass．
- コピー前に成功 result を確認できない場合は handoff を中止する．
  - [x] `node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts`
    - ソース JSONL から result を消して `turn_end` を発火すると，warning と
      `HANDOFF_DONE` が残り，コピーと job は作成されない．
    - 9 tests pass．
- `turn_end` 後の失敗はソースに残り，再試行を妨げる状態を残さない．
  - [x] `node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts`
    - warning，`HANDOFF_DONE`，job/tmp の削除，空き pane のコピー削除を確認す
      る．
    - 9 tests pass．
- 既存の移動，focus，source cleanup の動作を維持する．
  - [x] 作業用 worktree への移動と `main` への戻りを順に実行する．
    - 移動先で会話が継続し，ソース pane が閉じ，二重に handoff されない．
    - worktree → worktree と worktree → main を別セッションで実行し，どちらも
      source pane/workspace が閉じ，destination agent は done，metadata は 1 つ
      だった．main return 後は main workspace の元の tab `wT:t13` を残した．
  - [x] `nix fmt`
    - formatted 0 files (0 changed)．

## 停止条件

- `turn_end` 時点で移動ツールの結果が永続化されていないことが確認された場合は実
  装
  を止め，イベント順序を再調査する．
- コピー前の検証で成功 result が見つからない場合は handoff を実行せず，原因を
  調査する．
- `turn_end` 後の失敗時に `HANDOFF_DONE` の append または stale job/copy の削除
  を保証できない場合は実装を止め，失敗経路を再設計する．
- 実移動の検証に activation や sudo が必要な場合は実行せず，ユーザーに確認する．
