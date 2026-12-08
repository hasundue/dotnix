---
description: Gather context with subagents and clarify the problem
argument-hint: "<words to describe the problem...>"
---

$@

First, launch focused context-gathering subagents.

Use one or more of the `scout`, `delegate`, and `researcher` subagents:

- Use `scout` to gather local codebase context, identify existing implementation patterns and repository constraints, and locate files that would be affected.
- Use `delegate` to inspect `--help` output and `man` pages for the relevant tools or run local probes with `bash`.
- Use `researcher` when external documentation, recent sources, ecosystem context, or primary evidence would improve the answer.

Give each subagent a focused, task-specific prompt. Ask it to return concise findings and any remaining clarification questions needed to proceed confidently.

After the subagents return, synthesize the findings and any unresolved questions to establish a shared understanding. Treat the unresolved questions as a dependency graph and update it throughout the conversation. Focus the discussion on the question whose answer unlocks the most downstream work. Investigate factual questions yourself; ask the user only when their decision is the final input needed to resolve that question.
