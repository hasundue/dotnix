---
status: draft
---

# Herdsman 前提のワークフロー統合

## 問題

作業は primary checkout のセッションで議論・調査し，本格作業で linked worktree へ
移動し，マージで primary に戻る流れで行っている．この連続性を保ったまま Herdsman
を導入したいが，既定モデルと噛み合わない点がある．

- Manager の外向きの手段は `delegate_work` が中心で，branch と linked worktree と
  managed Lead を同時に作る．些細な相談や調査でも worktree と durable な
  assignment が増える．
- Manager は移動できない．lease descriptor が pane / tab / workspace を固定する
  ためで，assignment への既存セッション adoption も無い（ADR 0029 が
  `/takeover` を削除）．Lead の自己 assignment もできない（`delegate_work` は
  Manager 専用で，呼び出し時に権威を再検証する）．
- keel は spec 成果物と status 規約を持ち，sail はそれを前提にした実行規律を持つ．
  合意の永続化は Herdsman の assignment（`text` と要求証拠）と commit body が
  担えるため，spec という別の永続化形式は重複になる．加えて status 規約と
  blocker セクションが維持のための儀式を生んでいる．
- 検証と Git の規範は `.agents/skills/` に置かれているが，Herdsman のバンドル
  agent と managed Lead は `--no-skills` で起動するため，Pattern B では届かない．

## 設計

### 層の分離

- Herdsman の強制（権威，Agent 所有権，assignment の束縛と配送，統合の前提），
  指示（charter と定義），自分のワークフロー（合意，レビュー，Git，repo 規約）
  を別の層として扱う．assignment は封筒であり合意の述語ではない，という区別を
  保つため．

### 運用モード

- Pattern A を既定とする．primary の ordinary Lead で議論・調査し，作業開始時に
  `herdr_worktree_move` で linked worktree へ移り，同じセッションのまま実装・
  検証し，primary に戻ってマージする．ロールはセッション内エントリで保持され，
  移動後も Lead のまま続くため．
- Manager は自分が実装しない仕事だけに使う．Manager は移動できず，assignment は
  branch と worktree と Lead を同時に作るため．
- 「Start Manager automatically」を無効にする．primary の新規セッションが Manager
  になると worktree へ移動できないため．

### A から B への遷移

- gate は実行主体を決める前に終える．keel を executor 非依存に保ち，Manager に
  同じ interview をやり直させないため．
- 合意はメッセージ本文で Manager に渡す．`files` は任意であり，Manager 自身は
  `read` を持たず，一時ファイルの後始末も要るため．
- assignment の `text` には安定した合意だけを置き，後続の詳細は `message_staff`
  と `retain` で足す．`text` は不変（1 MiB 上限）で，scope の再交渉を招かない
  ため．

### 記録

- SPEC.md とその status 規約を廃止する．合意の永続化先が Herdsman 側にあるため
  （Pattern B は assignment の `text` と要求証拠，恒久記録は commit body）．
  Pattern A は会話と commit body で足りる．形式（status，blocker セクション，
  テンプレート）が内容に対して過剰で維持の儀式を生んでいたことも重なる．
- メモは必要になったときだけ作る．本 spec は現行 keel / sail による最後の成果物
  であり，マージ前に履歴から除く．
- 長い作業で条件がコンテキストから落ちる場合は，そのときメモを書く．

### 規範の置き場所

- 規則と minimum 表はリポジトリの `AGENTS.md` に置く．リポジトリの `AGENTS.md`
  は全ロールに届くため（coordinators は Pi ネイティブの context discovery，
  バンドル agent は `inheritProjectContext: true`）．
- グローバルの `configs/home/pi/agent/AGENTS.md` は対象外とする．バンドル agent は
  `inheritGlobalContext: false` でこれを受け取らないため．
- minimum 表は `nix run .#nixos-build`，`nix run .#home-build`，単一オプションの
  `nix eval`，`nix fmt` の 4 行とし，自己完結させる．
- 詳細と手順は `docs/validation.md` と `docs/git-workflow.md` に置き，
  `AGENTS.md` から参照する．参照を依存にせず，規則と表だけで検証が成立するため．
- `.agents/skills/nix-build`，`.agents/skills/nix-activation`，
  `.agents/skills/git-workflow` を削除する．`--no-skills` のロールに届かず，
  `docs/` と重複するため．
- overlay も `noSkills` の変更も使わない．ロール数だけ overlay が増え，ユーザー
  設定がリポジトリの内容を指す形になるため．

### keel と sail

- keel から spec 関連を削除する（`## Spec` 節，`references/spec-authoring.md`，
  `references/templates/`）．合意は会話で完結し，必要なメモは自由記述で足りる
  ため．
- sail を skill から，coordinator の charter に常時注入する共有フラグメントへ
  移す．内容は合意の同定，条件の書き換え禁止，premise 失敗時の差し戻し，証拠は
  観測値の 4 点に絞る．サブエージェントは `--no-skills` で skill を読めず，
  毎ターン必要な規律は charter が適所のため．
- `flexible-lead` と `managed-lead` の overlay から `@` で参照する．配備先は
  `configs/home/pi/agent/coordinators/` とし，`configs/home/pi/default.nix` の
  `home.file` に加える．
- sail の `references/written-spec.md` と `references/spec-changes.md` を削除する．
  `blocked` は使わない．

## 対象外

- Herdsman 本体へのパッチ（assignment への既存セッション adoption，`/takeover` の
  復活，Manager の workspace 移動，Lead の自己 assignment）
- `manager` の overlay（`agents` と read 系ツール）
- グローバルの `configs/home/pi/agent/AGENTS.md` への検証規則の追加
- バンドル agent の `noSkills` 変更
- `/skill:` の手動入口を残すための skill stub
- skiff の無効化と reviewer への移行（Herdsman を配備した後に行う．`disable-model-invocation`
  で既定の自動選択から外し，`/skill:skiff` は残す）
- 本タスク以降の SPEC.md 運用（本 spec が最後）

## 受け入れ条件

- Herdsman と Home Manager の構成が壊れていない
  - [ ] `nix run .#home-build`
    - ビルドが成功する
- 規範が意図した場所にだけ存在する
  - [ ] `test ! -e .agents/skills/nix-build && test ! -e .agents/skills/nix-activation && test ! -e .agents/skills/git-workflow`
  - [ ] `grep -n "SPEC.md\|skills/nix-\|skills/git-workflow" AGENTS.md` が何も返さない
  - [ ] `test ! -e configs/home/pi/agent/skills/sail`
  - [ ] `test ! -e configs/home/pi/agent/skills/keel/references/spec-authoring.md && test ! -e configs/home/pi/agent/skills/keel/references/templates`
- 記録の新しい置き場所が存在する
  - [ ] `test -f docs/validation.md && test -f docs/git-workflow.md`
- coordinator overlay が配備される
  - [ ] `nix eval --raw '.#homeConfigurations."hasundue@x1carbon".config.home.file.".pi/agent/coordinators".source'`
    - ストアパスが返り，その配下に `leads/flexible-lead.md` と `leads/managed-lead.md` と共有フラグメントがある
- フォーマット
  - [ ] `nix fmt` が差分を残さない

## 停止条件

- Herdsman が overlay 本文の `@` 参照を展開しない，または `flexible-lead` /
  `managed-lead` に overlay を置けないと判明した時点で止める
- 検証に `noSkills` の変更か activation が必要になった時点で止める
- `nix run .#home-build` が失敗し，原因がこの変更にある場合は止める
