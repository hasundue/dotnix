---
name: vault
description: >
  Pi's entry point for ~/vault: follow ~/vault/AGENTS.md and write or read notes
  there. Use when the user wants to jot something down, add a line to an existing
  note, or ask what the vault already knows.
---

# Vault

`~/vault/AGENTS.md` owns the vault-wide rules: layout, names, languages,
ownership, note shapes, quotes, and maintenance. Read it before searching,
writing, moving, or renaming anything here. A local instruction that disagrees
with it loses.

This skill is Pi's side of the work: choosing the mode and reporting the
result. It adds no vault rules of its own.

## Modes

Decide before acting: read or write.

- **capture** -- persist something from the conversation. Whether it starts a
  new note or continues an existing one, and whether it is a fragment or a
  durable note, follows `~/vault/AGENTS.md`. A note Pi writes carries
  `author: pi`.
- **recall** -- read what is already there: find a note, answer from the vault,
  check whether a topic is covered. Do not answer from filenames alone.

When a hit is close but not the same thought, ask: "add to `X`, or start a new
note?" That is the one question worth interrupting for.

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
