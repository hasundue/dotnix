---
description: Research a target
argument-hint: "<target>"
---

$@

Launch research subagents in parallel to build a well-supported answer.

Use one or more of the `researcher`, `scout`, and `delegate` subagents:

- Use `researcher` for external documentation, standards, ecosystem information, recent developments, benchmarks, and primary-source evidence.
- Use `scout` to gather local codebase context, identify existing implementation patterns and repository constraints, and locate files that would be affected.
- Use `delegate` to inspect `--help` output and `man` pages for the relevant tools or run local probes with `bash`.

Ask each subagent to return concise findings supported by evidence:

- file paths and line ranges for local findings
- source links for external findings
- confidence level and remaining gaps
- recommended next step or implications for decisions

Do not ask subagents to edit files. This is a research-only pass unless I explicitly request implementation.

When an agent reports new findings, summarize them briefly. Based on the updated understanding, consider redirecting the other agents to work more efficiently or wrapping up their tasks.

If findings disagree, highlight the disagreement rather than smoothing it over.
