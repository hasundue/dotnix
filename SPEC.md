---
status: agreed
---

# ditty を vault に寄せ，境界を Pi 固有と vault 全体に分ける

## 問題

fragment の capture が `ditty` と `vault` の両方の description に一致し，どちら
が動くかが依頼の言い方に依存している．`vault` は `~/vault/AGENTS.md` のルールを
重複して抱え，`AGENTS.md` には rework 済みの keel / sail を指す古い task note 記
述が残っている．fragment と durable note の境界，および Pi 側と vault 側のルール
の置き場所が曖昧なままになっている．

## 設計

- `configs/home/pi/agent/skills/ditty/` を削除し，fragment の capture と追記を
  `vault/SKILL.md` が受ける．trigger の重複を消すため．
- `vault/SKILL.md` は Pi 固有の手順だけを持つ．すなわち mode 判定，`author: pi`
  の扱い，報告と verification，`AGENTS.md` への導線だけを残す．
- Modes は `capture` と `recall` だけにする．新規・追記と note 種別は
  `AGENTS.md` に委譲する．
- description は trigger と `AGENTS.md` への導線だけにする．
- 「書く前に読む」は明示しない．search first は `AGENTS.md` と
  verification が所持する．
- `~/vault/AGENTS.md` は vault 全体の約束だけを持ち，Pi 固有の話を書かない．権威
  を一つにするため．
- `author: pi` の意味づけは「Pi が書いた」という抽象度で書く．`skill` という語は
  Pi 側のファイルだけに置く．
- `AGENTS.md` と `vault/SKILL.md` から旧 task note の記述を一切消す．説明のない
  `status` 付きノートが現役ディレクトリに残ると混乱するため．
- 現役 19 件と既 archive 29 件，計 48 件の Markdown と同梱の 6 ファイルを
  `~/vault/_archive/development/<project>/` にフラット統合し，`development/` を
  taxonomy から外す．移動は Obsidian CLI で行う．
- capture / research の見出しセットと dated append を `AGENTS.md` に移
  し，`vault/references/templates.md` を削除する．見出しセットは書き手によらず共
  通の約束だから．
- fragment の昇格ルールは作らない．`fragments/_archive/` は layout に載せるだけ
  にする．
- keel / sail 自身のファイルは変更しない．vault 側の記述だけを現在の workflow に
  合わせるため．

## 対象外

- keel / sail 自身のファイル
- ノート内容の書き換え（パス参照の更新は除く）
- fragment の昇格ルール
- `research/_archive/` の再編
- home-manager の switch とその他の activation

## 受け入れ条件

- `ditty` が存在せず，fragment の capture と追記が `vault` の description と本文
  から読める
  - [x] `rg --files configs/home/pi/agent/skills | rg '/ditty/'` の結果が空
        `rg` の出力は空
  - [x] description と Modes が `capture` / `recall` だけ
        `jot something down` と Modes を確認
- `vault/SKILL.md` が Pi 固有の話だけを持ち，`AGENTS.md` が vault 全体の約束だけ
  を持つ
  - [x] `AGENTS.md` に `skill`，`keel`，`sail`，`SPEC.md`，task note の記述が無
        い
        `grep -nE '\bskill\b|keel|sail|SPEC\.md|task note'` の出力は空
  - [x] `vault/SKILL.md` に重複した検索・所有権・追記ルールが無く，`AGENTS.md`
        への導線がある
        本文は mode 判定・報告・verification と `AGENTS.md` への参照のみ
- note shape が `AGENTS.md` に一本化されている
  - [x] `vault/references/templates.md` が無く，`vault/SKILL.md` からの参照も無
        い
        ファイルは削除済みで，`rg 'references/templates\.md'` の出力は空
  - [x] `AGENTS.md` に capture / research の見出しセット，dated
        append，`fragments/_archive/` がある
        `## Note shapes` と layout の `fragments/_archive/` を確認
- 旧 task note がルートの `_archive` に集約されている
  - [x] `~/vault/development/` が無く，`~/vault/_archive/development/` に 48 件
        の Markdown と 6 件の同梱ファイルがある
        `development/` は削除，`_archive/development/` は Markdown 48 件と同梱 6
        件
  - [x] `obsidian unresolved` の件数が増えず，`research/` の 2 件の wikilink が
        移動先を指している
        移動前 2 件，移動後 1 件（旧 wikilink を修正して改善）；両方の backlinks
        が 1
  - [x] `research/dotnix/keel-sail-spec-gate.md` の `source:` と本文のパスが
        `_archive/development/` を指している
        `source:` と 2026-11-02 の note へのパスを更新
- repo 側の変更が format と build を通る
  - [x] `nix fmt` が成功し，`git diff --check` が空
        両方成功；`nix run .#home-build` も成功

## 停止条件

- Obsidian CLI が使えない，または移動後に unresolved link が増える
- 人のノートの本文を書き換える必要が出る
- 実行中に keel / sail 自身の変更が必要と判明する
- ファイル名の衝突が見つかる
