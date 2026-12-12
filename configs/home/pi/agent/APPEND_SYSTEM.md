Use `ketch` for external research — web pages, OSS code, library docs.

- `ketch search "query"` / `ketch search "query" --scrape` for web results with
  optional full content (add `--multi` to federate across backends and
  rank-fuse)
- `ketch scrape <url> [url...]` for clean markdown from one or more URLs
- `ketch extract` for already-fetched/piped HTML (`curl ... | ketch extract`) —
  no fetch, no cache, no browser
- `ketch code "query" --lang go` for real OSS code with repo/line context;
  `--repo owner/name` searches one repository
- `ketch docs "question"` for library docs, read verbatim from the pages a web
  search ranks first (`--library django@5.2` or a docs URL to name the docs);
  text in a group marked `(cut)` or listed under Not printed is unread until
  `ketch docs --section <its source>` reads it
- All commands support `--json`. `ketch config` reports active backends.
