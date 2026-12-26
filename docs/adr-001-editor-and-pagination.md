# ADR 001 — Clinical editor and PDF layout

Status — Tiptap, ProseMirror and pdfmake retained. Pagination acceptance remains open for oversized table rows and renderer parity.

## Decision

Use a ProseMirror document for editable content, field occurrences, the session-linked values and layout instructions. Keep pagination breaks and formatting indicators in view decorations. Template definitions use the same editor schema and exclude patient sessions. The PDF renderer consumes a snapshot using the same field and conditional-content rules. It applies Sarabun metrics and its own line-breaking rules. PDF Preview shows the generated PDF.

Use the version-matched MIT Tiptap Table extension for cell editing and basic column sizing. Use Caddy for local HTTPS and provider trust. The editor needs no hosted document-processing service and includes fonts, PDF code and templates in its static build.

## Alternatives

| Candidate | Observed fit | Decision |
| --- | --- | --- |
| Tiptap 3 and ProseMirror | Existing clinical schema, browser text composition, undo, lists, tables and local deployment | Retain |
| ProseMirror directly | MIT core with the same underlying editor model | Retain the existing Tiptap API to reduce schema and toolbar migration |
| Tiptap community pagination | Earlier local proof found an inaccurate page count after fonts loaded. Review the [recorded experiment](pagination-evaluation.md). | Prior experiment informs the decision. Latest behaviour was not independently exercised. |
| Tiptap Pages | Published implementation uses private `@tiptap-pro` packages. [Tiptap Pages documentation](https://tiptap.dev/docs/pages/overview) | Exclude under the project licensing and runtime requirements |
| CKEditor 5 | Pagination uses premium credentials and its documented PDF converter uses a service. [Pagination integration](https://ckeditor.com/docs/ckeditor5/latest/features/pagination/pagination-integration.html) | Exclude that configuration |
| Lexical | MIT editor with extensible nodes, lists and tables. [Lexical repository](https://github.com/meta/lexical) | The project would have to reimplement clinical nodes, history and A4 editing layout |
| TinyMCE and ONLYOFFICE | Evaluated as a migration. The available project evidence does not show equivalent local static editing, clinical field extensibility and PDF/download behaviour. | Retain current editor |
| Paged.js and Vivliostyle | Paged-media rendering candidates require a separate editable surface and a validated route to downloadable PDFs. [Paged.js repository](https://github.com/pagedjs/pagedjs) | Remain rendering alternatives |
| Browser print | Can print HTML with local fonts. Browser pagination and native-dialog behaviour vary across engines. | Retain the searchable PDF pipeline that also supports direct download |

## Reproduced issues

The handed-over build called a legacy global after the date module removed the import that defined it. Chromium and Firefox reported the resulting startup exception. The committed revision opened successfully. The recovered editor uses an explicit date-module function to remove obsolete patient storage.

The earlier paste handler took the plain-text path even for rich clipboard content. Sanitised rich paste, plain-text blank lines and undo were exercised in both browsers. New templates use ordinary writing paragraphs, and the empty-body hint is visual. Localized suffixes preserve punctuation while switching language. The empty field geometry and composition deferral were exercised with Chromium's native composition protocol.

The original paginator measured every grapheme and used repeated spacer refinements. The refined paginator searches line boundaries inside single DOM text runs and measures normal table rows as units. It keeps bounded spacer refinement and suppresses it during active composition.

## Independent proof

A single run per engine and revision inserted 220 repetitions of mixed Thai and English into a clinical history field in the same five-page referral stress fixture. The viewport was 1440×1000 with Asia/Bangkok local time.

| Browser | Committed range measurements | Recovered range measurements | Update to stable layout |
| --- | ---: | ---: | ---: |
| Chromium | 30,510 | 4,225 | 282 ms → 68 ms |
| Firefox | 30,510 | 4,219 | 128 ms → 43 ms |

The result measures this fixture. It does not establish equivalent page breaks across PDF and editor. Forward/backward A4 pagination, zoom, view switching, manual breaks and normal table editing have separate behaviour tests. Large rows that individually exceed one page and device-specific text input require further validation.

## Rendering contract

Shared inputs are content order, styles, explicit breaks, table cells, picture dimensions, field values and optional phrase rules. The renderers use the same A4 body area and bundled Sarabun family. Searchable PDF text, printable headers, footers and signing groups are checked using synthetic examples and pinned legacy reference geometry. Automatic page breaks may differ because the browser and pdfmake shape and wrap lines independently.
