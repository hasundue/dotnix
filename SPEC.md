---
status: draft
---

# Herdsman 前提のワークフロー統合

## この文書について

- 対象は dotnix のセッション運用（pi，Herdsman，keel / sail，リポジトリ規範）．
- **Herdsman はまだ dotnix に入っていない**．本 SPEC.md は導入後の運用と，その前提を
  成立させるための規範の整理を決める．
- 本 SPEC.md は，現行の keel / sail（SPEC.md という成果物と status 規約を持つ版）で書いた
  **最後の SPEC.md** であり，マージ前に履歴から除く．
- 承認は `status` を `draft` から `agreed` に変えることによる（現行 keel の規約）．
  実装は `agreed` になってから始める．

用語は次で固定する．

| 語 | 意味 |
|---|---|
| 合意（agreement） | 何を満たせば完了か．条件と検証方法の一覧．文書であるとは限らない |
| SPEC.md | 現行 keel が書く成果物のファイル名．本タスクで廃止する |
| メモ（note） | 合意が会話を超えて残る必要があるときだけ書く自由記述 |
| 本 SPEC.md | この文書自身 |

## 背景

### Herdsman とは

pi の拡張で，ロールと assignment で作業を分配する．本 SPEC.md に関係する範囲だけ
書く（実装は pi-herdsman リポジトリ側にあり，dotnix には無い）．

| 用語 | 意味 |
|---|---|
| ordinary Lead | 通常の pi セッション．既定のロール．Agent を直接持てる |
| managed Lead | Manager が assignment のために起動した Lead．セッション種別は不変 |
| Manager | プロジェクト（1 リポジトリの worktree group）の統括ロール |
| Chief | 複数プロジェクトをまたぐ監督ロール（workspace 非依存） |
| Agent | 1 つの bounded task を所有する子プロセス（reviewer など） |
| assignment | Manager が発行する branch 単位の仕事．`text`（不変，≤1 MiB）と要求証拠を持ち，worktree の退役まで残る |
| worktree group | primary workspace と，その linked worktree の workspace 群 |

本 SPEC.md の判断を拘束する Herdsman の性質:

- `delegate_work` は **Manager 専用**で，呼び出し時に権威を再検証する．1 回の呼び出し
  が branch・linked worktree・managed Lead を同時に作る．
- **Manager は workspace を移動できない**．lease descriptor が pane / tab /
  workspace を固定し，移動すると一致検証に失敗する．
- **既存セッションを assignment の Lead に昇格させる手段は無い**（ADR 0029 が
  `/takeover` を削除し，session kind は immutable）．Lead が自分に assignment する
  こともできない．
- 起動時の資源: バンドル agent と `managed-lead` は `--no-skills` で起動し，
  `read` も持たない（`managed-lead` は `tools: [codemode]`）．プロジェクトの
  `AGENTS.md` は `inheritProjectContext: true` で受け取るが，グローバルの
  `AGENTS.md` は `inheritGlobalContext: false` で受け取らない．
- Manager / Chief は Pi ネイティブの context discovery が有効で，グローバルと
  プロジェクトの両方の `AGENTS.md` を受け取る．
- assignment は Manager の制御面（統合，退役，受理）の単位であり，合意の述語では
  ない．述語（何を満たせば完了か）はこちらのワークフローが持つ．

### 現在のワークフロー（変更前）

- 議論と調査は primary checkout のセッションで行い，本格作業になると
  `herdr_worktree_move` で linked worktree へセッションごと移り，マージで primary
  に戻る．ロールはセッション内エントリで保持されるため，移動後も Lead のまま．
- `keel` は作業前の gate（interview）で合意を作り，大きな作業では SPEC.md に
  書き出す．`status`（`draft` / `agreed` / `blocked`），blocker セクション，
  言語別テンプレートを持つ．
- `sail` はその合意を実行する規律で，SPEC.md を読むこと，条件を書き換えないこと，
  premise が崩れたら gate に戻すことを定める．
- 検証と Git の規範は `.agents/skills/`（プロジェクトスキル。pi が discovery する）
  にあり，3 つとも `disable-model-invocation: true` で手動起動専用になっている．
- `AGENTS.md` は 2 つある．リポジトリ直下のものと，`~/.pi/agent/AGENTS.md` に
  展開される `configs/home/pi/agent/AGENTS.md`．

### 現在のブランチ状態

- このブランチには SPEC.md の追加・削除・再追加のコミットと，
  `pi: add pi-web-access`（本 SPEC.md とは独立した変更）が入っている．
- SPEC.md を扱うコミットはマージ時の再編成で落とし，main には載せない．

## 問題

- Manager の外向きの手段は `delegate_work` が中心で，些細な相談や調査でも branch・
  linked worktree・durable な assignment が増える．既定の Manager は `read` も
  `agents` も持たないため，「少し調べる」の出口が委譲しかない．
- Manager は移動できず，既存セッションの adoption も無い．したがって
  「議論したセッションをそのまま作業に持ち込む」現在の流れは Manager では実現
  できない．
- keel が書く SPEC.md は，合意の永続化という役割を Herdsman の assignment
  （`text` と要求証拠）と commit body に譲れる．残るのは status 規約，
  blocker セクション，テンプレートの維持であり，内容に対して過剰な儀式になって
  いる．
- 検証と Git の規範は `.agents/skills/` にあるが，バンドル agent と managed Lead は
  `--no-skills` で起動するため，委譲した作業では規範が届かない．

## 設計

### 層の分離

- Herdsman が強制する層（権威，Agent 所有権，assignment の束縛と配送，統合の
  前提），チャーターと定義が指示する層，こちらのワークフロー（合意，レビュー，
  Git，repo 規約）を混ぜない．assignment は封筒，合意は述語，という区別を保つ．

### 運用モード

- **Pattern A（既定）**: primary の ordinary Lead で議論・調査し，作業開始時に
  `herdr_worktree_move` で linked worktree へ移り，同じセッションのまま実装・
  検証し，primary に戻ってマージする．assignment も Manager も使わない．
- **Pattern B（委譲するときだけ）**: 自分が実装しない仕事，または複数 branch の
  台帳が要る仕事に限り `/manager` を使う．合意を渡して `delegate_work` し，
  managed Lead に実行させる．受理は Manager，統合は `integrate_branch`．
- worktree は A では Worktrunk で自分で切る．Herdsman 管理下の worktree は B の
  assignment だけ．
- 「Start Manager automatically」を無効にする．primary の新規セッションが Manager
  になると linked worktree へ移動できなくなるため．

### A から B への遷移

- gate は実行主体を決める前に終える．keel を executor 非依存に保ち，Manager に
  同じ interview をやり直させないため．
- 合意は**メッセージ本文**で Manager に渡す．`files` は任意であり，Manager 自身は
  `read` を持たず，一時ファイルの後始末も要るため．
- assignment の `text` には安定した合意だけを置き，後続の詳細は `message_staff` と
  `retain` で足す．`text` は不変で，scope の再交渉を招かないため．

### 記録

- SPEC.md とその status 規約を廃止する．合意の永続化先が Herdsman 側にあるため
  （B は assignment の `text` と要求証拠，恒久記録は commit body）．A は会話と
  commit body で足りる．status 規約と blocker セクションが維持の儀式を生んでいた
  ことも重なる．
- メモは必要になったときだけ作る．長い作業で条件がコンテキストから落ちる場合は，
  そのとき書く．
- 待ちの表現は持たない．止まった理由は会話とレポートに残す．

### 規範の置き場所

| 内容 | 置き場所 | 届け方 |
|---|---|---|
| 規則（activation はユーザー実行，未検証で成功と言わない） | リポジトリ `AGENTS.md` | 全ロールに常時 |
| minimum 表（下記 4 行） | リポジトリ `AGENTS.md` | 全ロールに常時 |
| 手順（ビルドアプリの挙動，hook 回復，merge の再編成） | `docs/validation.md`，`docs/git-workflow.md` | `AGENTS.md` から参照し，`read` で必要なとき読む |
| 合意の実行規律 | coordinator の charter（下記） | 対象ロールに常時 |

- 検証規則をグローバルの `configs/home/pi/agent/AGENTS.md` に置かない．バンドル
  agent は `inheritGlobalContext: false` で受け取らないため．
- skill を配達手段にしない（`--no-skills` のロールに届かない）．overlay も使わない
  （ロール数だけ増え，ユーザー設定がリポジトリの内容を指す形になる）．
- `.agents/skills/nix-build`，`.agents/skills/nix-activation`，
  `.agents/skills/git-workflow` を削除する．内容は `docs/` と `AGENTS.md` に移す．

### keel の変更

`configs/home/pi/agent/skills/keel/SKILL.md` の `## Spec` 節を次で置き換える．
`references/spec-authoring.md` と `references/templates/` は削除する．

```markdown
## Gate output

Before handing control back, state the agreement: each condition, how it will
be verified, and what remains undecided. Keep it in the conversation unless the
agreement has to outlive it; a written note is the fallback, and project
convention decides its form.
```

### sail の変更

`configs/home/pi/agent/skills/sail/` を削除し，同じ内容を coordinator の charter に
常時注入する共有フラグメントにする（毎ターン効く規律なので charter が適所）．
`references/written-spec.md` と `references/spec-changes.md` は削除する．

`configs/home/pi/agent/coordinators/shared/agreement.md` の本文:

```markdown
## Agreement

The agreement is the assignment text and its attached evidence, the written
note that recorded it, or the conversation that produced this session. If none
is present or verifiable, stop and ask. Your direct owner is the human, or the
Manager when this session was assigned.

Work through its conditions using each condition's verification method. An
unmet condition stays unmet; do not reword it to pass. Silence on a local
detail is not permission to change the agreed outcome.

If a premise fails, stop, report which premise failed to your direct owner,
and return to the gate instead of editing the agreement.

Evidence is the observed value that decides a condition, not a restatement of
it. Report what changed, what passed with evidence, and what is unmet; add
nothing the agreement already says.
```

### overlay の形

`configs/home/pi/agent/coordinators/leads/flexible-lead.md`:

```markdown
---
name: flexible-lead
bodyMode: append
---

@../shared/agreement.md
```

`configs/home/pi/agent/coordinators/leads/managed-lead.md` も同じ（`name` だけ
`managed-lead`）．`@` は定義ファイル基準で本文に展開される（pi-herdsman の
body file reference）．

`shared/` は `coordinators/` の直下に置く．Herdsman は `coordinators/leads/` と
`coordinators/managers/` 配下の `.md` をすべて定義として読むため，そこには置けない
（`chief.md` だけは root 直下の 1 ファイルを見る）．

### AGENTS.md に足す文面

`## Validate` の冒頭に次を挿入する．

```markdown
### Minimum validation

A change is not validated until the check for its class passes. Report the
exact command and its outcome; do not report success for a check you did not
run.

| Change | Minimum |
| --- | --- |
| `configs/nixos/`, `configs/hosts/`, `flake.nix`, `overlays/`, or a package change | `nix run .#nixos-build` |
| `configs/home/` only | `nix run .#home-build` |
| One option's value, when a full build is disproportionate | `nix eval .#...` |
| Formatting | `nix fmt` |

Details are in `docs/validation.md`. Activation is separate; the user runs it.
```

あわせて，`AGENTS.md` から SPEC.md と `.agents/skills/` への参照を削除し，
`docs/validation.md` と `docs/git-workflow.md` への参照に差し替える．Git の不変条件
（commit 形式，main へ直接 commit しない，remote branch を残す）は `AGENTS.md` に
残す．

## 変更するファイル

| パス | 変更 |
|---|---|
| `AGENTS.md` | SPEC.md 規約を削除，Minimum validation を追加，skill 参照を `docs/` に差し替え，A / B の運用を追記 |
| `docs/validation.md` | 新規．`.agents/skills/nix-build` と `nix-activation` の内容を移す |
| `docs/git-workflow.md` | 新規．`.agents/skills/git-workflow` の手順部分を移す |
| `.agents/skills/nix-build/` | 削除 |
| `.agents/skills/nix-activation/` | 削除 |
| `.agents/skills/git-workflow/` | 削除 |
| `configs/home/pi/agent/skills/keel/SKILL.md` | `## Spec` 節を Gate output に置換 |
| `configs/home/pi/agent/skills/keel/references/spec-authoring.md` | 削除 |
| `configs/home/pi/agent/skills/keel/references/templates/` | 削除 |
| `configs/home/pi/agent/skills/sail/` | 削除 |
| `configs/home/pi/agent/coordinators/shared/agreement.md` | 新規（上の本文） |
| `configs/home/pi/agent/coordinators/leads/flexible-lead.md` | 新規（上の overlay） |
| `configs/home/pi/agent/coordinators/leads/managed-lead.md` | 新規（上の overlay） |
| `configs/home/pi/default.nix` | `home.file` に `".pi/agent/coordinators".source = ./agent/coordinators;` を追加 |

## 対象外

- Herdsman 本体へのパッチ（assignment への既存セッション adoption，`/takeover` の
  復活，Manager の workspace 移動，Lead の自己 assignment）
- `manager` の overlay（`agents` と read 系ツール）．gate は A 側で回すため不要
- グローバルの `configs/home/pi/agent/AGENTS.md` への検証規則の追加
- バンドル agent の `noSkills` 変更
- `/skill:` の手動入口を残すための skill stub
- skiff の無効化と reviewer への移行（Herdsman 配備後に行う．`disable-model-invocation`
  で既定の自動選択から外し，`/skill:skiff` は残す）
- Herdsman 配備そのものと，配備後の実挙動確認（overlay の `@` 展開，charter への
  注入）．本 SPEC.md の範囲は静的検証までとする
- 本タスク以降の SPEC.md 運用（本 SPEC.md が最後）

## 受け入れ条件

- Home Manager の構成が壊れていない
  - [ ] `nix run .#home-build`
    - ビルドが成功し，`result-home` が生成される
- 規範が意図した場所にだけ存在する
  - [ ] `test ! -e .agents/skills/nix-build && test ! -e .agents/skills/nix-activation && test ! -e .agents/skills/git-workflow`
  - [ ] `grep -nE "SPEC\.md|\.agents/skills/(nix-|git-workflow)" AGENTS.md` が何も返さない
  - [ ] `test ! -e configs/home/pi/agent/skills/sail`
  - [ ] `test ! -e configs/home/pi/agent/skills/keel/references/spec-authoring.md && test ! -e configs/home/pi/agent/skills/keel/references/templates`
  - [ ] `grep -n "spec-authoring\|templates/" configs/home/pi/agent/skills/keel/SKILL.md` が何も返さない
- 新しい置き場所が存在する
  - [ ] `test -f docs/validation.md && test -f docs/git-workflow.md`
  - [ ] `test -f configs/home/pi/agent/coordinators/shared/agreement.md`
- overlay が共有フラグメントを参照している
  - [ ] `grep -qx "@../shared/agreement.md" configs/home/pi/agent/coordinators/leads/flexible-lead.md`
  - [ ] `grep -qx "@../shared/agreement.md" configs/home/pi/agent/coordinators/leads/managed-lead.md`
- coordinator が配備される
  - [ ] `nix eval --raw '.#homeConfigurations."hasundue@x1carbon".config.home.file.".pi/agent/coordinators".source'`
    - ストアパスが返り，その配下に `leads/flexible-lead.md`，`leads/managed-lead.md`，
      `shared/agreement.md` がある
- フォーマット
  - [ ] `nix fmt` が差分を残さない

## 停止条件

- Herdsman が overlay 本文の `@` 参照を展開しない，または `flexible-lead` /
  `managed-lead` に overlay を置けないと判明した時点で止める（実配備前なので，
  判明したら設計を見直す）
- 検証に `noSkills` の変更か activation が必要になった時点で止める
- `nix run .#home-build` が失敗し，原因がこの変更にある場合は止める
