---
description: Gather context with subagents and clarify the problem
argument-hint: "<words to describe the problem...>"
---

$@

First, launch focused context-gathering subagents.

Use one of, or a combination of, researcher, scout, and delegate subagents:

- Use `scout` for local codebase context, existing implementation patterns, repo constraints, and files that would be affected.
- Use `delegate` for `--help` output and `man` pages for the tools involved, or any local probe relying on `bash`.
- Use `researcher` when external docs, recent sources, ecosystem context, or primary evidence would improve the answer.

Give each subagent a specific meta prompt. Ask them to return concise findings plus the remaining clarification questions that matter for confidence in the next step.

After they return, synthesize what we know, and the unresolved questions to reach a shared understanding, if any. Treat the latter as a graph of dependencies, and keep updating it during the following conversation; the discussion should focus on the one whose answer decides the most downstream work. Handle fact-finding yourself; ask the user only when their decision is the last missing piece needed to resolve the node.
