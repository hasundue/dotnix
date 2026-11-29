---
name: vault
description: >
  Pi's entry point for ~/vault: decide whether a request is a fragment, a
  durable note, or a recall, then follow ~/vault/AGENTS.md for the vault-wide
  rules. Use when the user wants to jot something down or add a line to a
  fragment that already exists, when they ask what is already in the vault, or
  when they want a decision, research, or handoff written up. A fragment stays
  a fragment; a note written for a cold reader is a durable note.
---

# Vault

`~/vault/AGENTS.md` owns the vault-wide rules: layout, names, languages,
ownership, note shapes, quotes, and maintenance. Read it before searching,
writing, moving, or renaming anything here. A local instruction that disagrees
with it loses.

This skill is Pi's side of the work: choosing the mode and reporting the
result. It adds no vault rules of its own.

## Modes

Decide before acting.

- **fragment** -- capture an idea, a question, a name, a line of thought, or add
  one line to a fragment that already exists. The reader is the author, days
  later; being readable cold is not the standard, and adding structure to
  compensate is a regression. A note Pi writes carries `author: pi`.
- **capture** -- persist something durable from the conversation: a decision, a
  discussion, a piece of research, a handoff. Write a new note, or append to
  one Pi wrote.
- **recall** -- read what is already there: find a note, answer from the vault,
  check whether a topic is covered. Do not answer from filenames alone.

A request to add to a note is a fragment when the target is a fragment and a
durable append when it is a durable note. When a hit is close but not the same
thought, ask: "add to `X`, or start a new one?" That is the one question worth
interrupting for.

## Reporting

After writing, name the path and what the note says. Do not paste the note back
unless asked. Zero hits is an answer too: say nothing is there, and offer the
note that should have existed.

## Verification

Mark an item N/A rather than ticking it when it does not apply.

- [ ] Mode chosen before acting; a fragment request stayed a fragment
- [ ] `~/vault/AGENTS.md` read before searching or writing
- [ ] Searched the vault before creating a note
- [ ] New note carries `author: pi`; an existing `author:` was left alone
- [ ] Appended: the diff is the added lines and nothing else
- [ ] The reply names the path and what the note says
