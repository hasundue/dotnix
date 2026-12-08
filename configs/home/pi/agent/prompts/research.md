---
description: Research a target
argument-hint: "<target>"
---

$@

Launch parallel research subagents to build a grounded answer.

Use one of, or a combination of researcher, scout, and delegate subagents:

- Use `researcher` for web, docs, standards, ecosystem, recent changes, benchmarks, and primary-source evidence.
- Use `scout` for local codebase context, existing implementation patterns, repo constraints, and files that would be affected.
- Use `delegate` for `--help` output and `man` pages for the tools involved, or any local probe relying on `bash`.

Ask each subagent to return concise findings with evidence:

- file paths and line ranges for local findings
- source links for external findings
- confidence level and gaps
- recommended next step or decision implication

Do not ask subagents to edit files. This is a research pass only unless I explicitly ask for implementation.

Whenever one of the agents reports new findings, report them briefly, and consider steering the other agents to make their work more efficient or winded up, based on the updated understanding.

If findings disagree, call out the disagreement instead of smoothing it over.
