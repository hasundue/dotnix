---
status: draft
---

# Herdsman 前提のワークフロー統合

## 問題

現在の作業フローは，primary checkout のセッションで議論・調査し，本格的な作業に
入るときに linked worktree へ移動し，マージで primary に戻る，という形になって
いる．この連続性を維持したまま Herdsman を導入したい．

Herdsman の既定モデルはこれと噛み合わない部分がある．

- Manager の外向きの手段は `delegate_work` が中心で，これは branch と linked
  worktree と managed Lead を同時に作る．些細な相談や調査でも worktree と
  durable な assignment が増える．
- Manager は `herdr_worktree_move` で移動できない（lease descriptor が
  pane / tab / workspace を固定する）．議論したセッションをそのまま作業に
  持ち込む経路は Manager には無い．
- 既存セッションを assignment の Lead に昇格させる機能は無い（ADR 0029 が
  `/takeover` を削除し，session kind は immutable）．
- keel / sail は Herdsman の role charter や agent 定義と役割が重なる．どこに
  何を書くかを決めないと，同じ指示が二重になり，片方は強制されないまま残る．

## 設計

### 層の分離

Herdsman の境界を 3 層として扱い，自分のワークフローは C 層にだけ書く．

| 層 | 内容 | 所有者 |
| --- | --- | --- |
| A: orchestration | ロールと権威，Agent 所有権，assignment の束縛とライフサイクル，ツール投影，配送，証拠の上限，統合の前提，退役 | Herdsman（コードで強制） |
| B: instruction | 委譲の可否判断，分割の粒度，writer の重複禁止，レポートを受理と見なさない | Herdsman の charter とバンドル定義 |
| C: workflow | 合意の取り方，条件と検証方法，レビュー工程，commit / PR / issue，repo 規約 | 自分（coordinator / agent の overlay，keel，`AGENTS.md`） |

assignment は「封筒」（どのセッションが，どのブランチで，何を受け取り，何を
報告したか）であり，合意の述語ではない．述語は keel が作る．

### 運用モード

- **Pattern A（既定）**: primary の ordinary Lead で議論・調査し，作業開始時に
  `herdr_worktree_move` で linked worktree へ移り，同じセッションのまま実装・
  検証する．マージは primary に戻って行う．assignment も Manager も使わない．
  ロールはセッション内エントリで保持されるため，移動後も Lead のまま続く．
- **Pattern B（委譲するときだけ）**: 自分が実装しない仕事，または複数ブランチの
  台帳が要る仕事に限り `/manager` を使う．合意を spec に落として
  `delegate_work` に渡し，managed Lead に実行させる．受理は Manager が行い，
  `integrate_branch` でローカル統合する．
- worktree は Pattern A では Worktrunk で自分で切る．Herdsman の管理下の
  worktree は Pattern B の assignment だけとする．

### 調査

- 調査は scout に寄せる．`delegate_agent` は呼び出し元の cwd で走るため
  worktree を作らない．
- Manager を Pattern B で使う場合，既定の `manager` 定義には `agents` が無く，
  `read` も無いため調査ができない．必要なら overlay で `agents: [scout]` と
  read 系ツールを足す．

### keel

- keel は残す．gate の出口で合意を「条件 / 検証方法 / 未決」の一覧として残す．
  これが C 層の述語になり，reviewer / validator の判定基準にもなる．
- 条件は書き換えない．満たせない条件は未達として報告する．前提が崩れたら
  gate に戻す．

### バンドル定義

- `scout` / `implementer` / `reviewer` / `validator` / `ship` などのバンドル
  agent は名前ごとそのまま使う．コピーせず，差分だけ overlay する．
- バンドル定義は作業内容について中立で，変更の境界と証拠の書式にだけ意見を
  持つ．検証の深さは「assignment かプロジェクト規約が要求するとき」に広がる
  ので，dotnix 固有の要求は `AGENTS.md` と `.pi/` 側に書く．
- レビューや検証の工程は自動では選ばれない．必要なら keel の条件，
  coordinator overlay，assignment の text のいずれかに書く．

### 作らないもの

- Herdsman 本体へのパッチ（assignment への既存セッション adoption，
  `/takeover` の復活，Manager の workspace 移動）．現行設計と衝突する．
- グローバル skill を Herdsman 専用に狭めること．Herdsman を使わない
  セッションでも同じ skill を使うなら，条件分岐を skill に足すに留める．

## 未決

- sail の去就．Pattern A を既定にするなら廃止し，keel の Gate output に吸収
  できる．Pattern B を常用するなら，delegated session 用の短い規律として
  coordinator overlay に残す．どちらも未決．
- `manager` の overlay を入れるか（`agents: [scout]`，read 系ツール）．
- 「Start Manager automatically」を切るか．
- dotnix 固有の検証要求（`nix build` まで必須など）をどのファイルに書くか．
- commit / PR / issue の扱いを assignment の text にどこまで写すか．

## 検証

- Pattern A を 1 回通す: primary で議論 → worktree へ移動 → 実装 → primary で
  マージ．移動後もロールが Lead のままで，assignment が作られないことを確認
  する．
- linked worktree で `/manager` が拒否されることを確認する．
- Pattern B を 1 回通す: `/manager` で合意 → `delegate_work` → 受理 →
  `integrate_branch`．worktree と assignment が 1 組だけ増えることを確認する．
