# Clinical Document Editor

A Word-like, local clinical editor for four built-in documents: Patient Referral Letter, Medical Certificate, Medication Certificate for Travel, and Free-form / Custom Letter.

The application opens directly into a referral. The interface is light and English; letter content can be Thai or British English. The document-template and letter-language dropdowns sit together in the main toolbar. Sarabun is bundled for both scripts.

On wide desktop screens the toolbar uses two primary rows. The first row contains the document-template, letter-language and Templates controls plus, when a patient provider is configured, the HN field, Fetch, Refresh, Laboratory and Medication History controls and retrieval status. The second row contains Undo/Redo, formatting, Insert, document view, zoom and the icon actions Clear Form, PDF Preview, Print and Download PDF. Logical groups wrap naturally on narrower screens without horizontal overflow, and every icon action keeps an accessible label and tooltip.

## Use

1. Start typing in the automatically focused field; initial focus skips the document date. **Tab** / **Shift+Tab** follow document order through fields and **Add…** buttons. Fields select their values for replacement; insertion buttons open their block choices, except direct medicine/TMX/SMP commands. Tab from the last stop focuses **PDF Preview**; Tab from Preview returns to the document date.
2. Choice dropdowns open automatically beside the focused field and float over the document without changing pagination. Use **Up/Down** to highlight an option, **Enter** to apply and close, or **Tab** to apply and advance. Without a highlighted choice, Enter only closes and Tab advances without replacing the value. **Space** toggles multiple choices; mouse checkboxes/radios and **Apply selection** remain available. **Alt+Down** focuses catalogue search, and **Escape** cancels pending selections. Thai letters use the original Thai choice phrases; clinical terms and medicine names retain their original wording.
3. Tab to an **Add…** point, click it, or use **Insert** to insert whole related groups. Use **Up/Down**, **Space** for multiple blocks, and **Enter/Tab** to add and focus the first new editable field. With no selected block, Enter closes and Tab moves on. Fieldless blocks advance to the next stop when added with Tab. Tabbing to **Add medicine** or **Add TMX/SMP 80/400 mg** does not insert content; Enter, Space or a click adds it. TMX/SMP inserts directly without a selection menu. Add buttons disappear when every available block is included and return when a block is removed or insertion is undone; hidden buttons are skipped by Tab. Referrals start with no diagnosis or history block selected.
4. Use **×** to remove an occurrence and its associated phrase. Values remain in session memory; Undo or **Restore occurrence** restores it. Blocks and medicines can also be removed, restored and reordered.
5. Switch document type in place. Common facts carry across; each document retains its prose, formatting, pictures, sections, omissions and overrides. Unused information remains available when returning. When first opening the travel certificate, active named referral medicines are reused; other clinical details stay available in their original context.
6. Insert a local PNG/JPEG picture. Drag a bottom corner, use its Arrow keys, or choose a width to resize proportionally. Files are validated and re-encoded locally to remove metadata.
7. Preview, print or download a searchable PDF. Empty optional phrases disappear; final exports require applicable valid information. Export never clears any retained document.
8. The canvas keeps only the relevant insertion controls. Other medicines and whole identity/administrative blocks remain available through the toolbar’s **Insert** menu. The referral closing point offers admission and financial requests; the medical-certificate point excludes attendance and identity/physician blocks. Travel and free-form letters have no closing insertion button.
9. **Clear Form** intentionally clears the whole patient session after confirmation, including inactive documents. It preserves the current document type/language and permitted doctor preferences.
10. Use a field’s **⋯** field-actions control to edit related values (for example CD4 related fields or Identification type) or to omit, remove, convert, clear or recalculate that field. The sidebar lists section controls and omitted/removed restores; the former selected-field panel is removed.

Use **Enter** to write ordinary prose inside a section or between blocks. Use **Insert** to add a paragraph, table, image, page break or clinical module. Type **/** in an empty paragraph to open the same insertion menu. **Shift+Enter** adds a line break. Use **¶** to show paragraph endings, spaces, field boundaries and manual page breaks. **Formatting** includes **Clear Formatting** and **Reset Paragraph**. Use **Editor view** to switch between **Page Layout** and **Continuous View**. The document and its undo history stay available in either view.

Structured dates are stored canonically and displayed with abbreviated months: Thai complete dates use `26 ธ.ค. 2569`, English `26 Dec 2026`; month/year (`ธ.ค. 2569` / `Dec 2026`) and year-only precision are preserved. Numeric entry remains available (`26022569` → `26 ก.พ. 2569`, `26022026` → `26 Feb 2026`), retaining CE/BE detection, leading-zero days, leap-year validation, partial dates and date-only timezone stability. TPT dates support month and year. The bilingual PDF footer uses `พิมพ์เมื่อ / Printed on: 26 ธ.ค. 2569 (26 Dec 2026)` without a CE: label; page numbers and other approved footer content are unchanged. PatientData API dates remain ISO 8601 Common Era.

The identification field preserves alphanumeric values, punctuation and leading zeros. The Thai label is **เลขที่เอกสารแสดงตน** and the English label remains **Identification No.** The value may be a national ID, passport, work permit or other legal identifier; the type is never inferred from the value. Choose **Identification type** in the field actions when the document type is known. Selecting **Thai National ID** enables standard hyphenation.

Date and NAP ID separators format automatically. Exact DOB supports completed-year Age; Age remains editable with explicit recalculation. Scheduled Benzathine penicillin G dates have separate fields from documented administration. Medical leave includes both calendar dates. Doxycycline’s duration is already in its regimen choice; no second duration line is printed. TPT month/year precision is retained.

Referral wording uses the original GitHub templates and the user's saved legacy PDFs, with the requested opening and signature adjustments. Referral purposes are inline in the opening paragraph, before patient identification; there is no separate Additional details block. Diagnosis/history modules share one clinical summary, using outer diagnosis bullets and nested clinical facts, medicines and injection dates. Its insertion point offers ten modules, with Other Medical History excluded. Original diagnosis names, canonical choice values and applicable validation remain. **First documented CD4 at our clinic** describes the earliest result documented in clinic records. Thai labels use spacing rather than English colons, semicolons or sentence-ending full stops; entered prose, medical abbreviations, decimal doses and times are preserved. Inserting Retroviral Infection includes an editable medication-continuity bullet, defaulting collection to today and supply to 60 days. The optional prophylaxis command is labelled TMX/SMP 80/400 mg; additional prophylaxis text has no printed label. Active Syphilis starts with today and the original Benzathine penicillin G option; dates remain explicitly scheduled, with manual overrides and recalculation. Existing entered values take priority. Original pick-up validation applies within HIV unless the date is explicitly omitted for duration-only wording.

Patient identification uses three compact rows in the editor and PDF: full name; date of birth, age and sex (nationality on travel certificates); Identification No. / เลขที่เอกสารแสดงตน and passport number. Optional fields still disappear independently when empty or omitted.

Adding the medical-certificate examination block defaults its examination date to today, with CE/BE display and editable replacement selection. Entered or deliberately cleared dates survive removal/restoration; starting that block afresh explicitly restores the today default. An examination is not added automatically.

The formatting toolbar includes **− / +**, a horizontal zoom slider and a percentage readout from **50% to 200%**. **Ctrl/Cmd + / −** zoom the document in 10% steps; the slider allows 1% steps. Trackpad pinch and two-finger touchscreen pinch zoom around the gesture point, with scrolling preserved. On wide screens, the sidebar floats above the enlarged page; horizontal scrolling reveals the page edge beneath it. On narrow screens, the sidebar follows the canvas. Zoom changes only the view: A4 layout, field values, formatting, Undo and PDF output stay unchanged. Picture dragging compensates for zoom. Zoom is held in page memory and follows template/language changes.

The **?** help control contains keyboard shortcuts, the current page count/A4/session-memory information and the PDF printed-layout note. The separate shortcut-hint and status bars are removed.

The medical-certificate title always stays **Medical Certificate** / **ใบรับรองแพทย์**, regardless of the selected examination, leave or actual-treatment sections. A manually edited title is preserved. Treatment history does not certify disease clearance; the tuberculosis date remains the documented completion date. English treatment statements spell out **tuberculosis**. Clinician-entered diagnoses and prose are never machine translated.

All four documents have one blank line after their title and one blank line before **Yours faithfully,** / **ขอแสดงความนับถือ**, followed by blank signing space, the plain physician name and medical licence number. The default signature stays together when it fits; manual page breaks remain available. Certificates use plain examination, leave and actual-treatment sentences. English introductions add **Dr** when the entered name has no recognised title, while retaining the original name in session data and the signature.

Referrals keep diagnoses together and other medicines, closing requests and enclosures separate. Latest laboratory results is included by default as an editable inline field; Tab, × removal and restoration work just like patient/addressee fields. Untouched default wording follows the letter language; manually entered wording stays unchanged. Redundant Notes / Additional Notes blocks and child note placeholders are removed; ordinary text stays freely editable, with medical-certificate physician comments available. Other Medical History is excluded from block selection; existing entered history remains editable. Legacy note definitions/values remain compatible in memory. Modules remain separate and can be removed, restored and reordered within their group. Thai enclosures are numbered; English enclosures use bullets. Other-medication quantities can include an explicitly selected tablet/capsule/bottle/unit; no unit is assumed when none is entered. The clinic name is **Public Health Center 28 Krung Thon Buri** in the letterhead and body. The supplied Public Health Center 28 logo replaces the previous header logo, with its display height preserved and width proportional. The PNG copy is bundled for offline PDF support; the user removed the source WebP. The original Health Department logo matches the footer text block’s full height on the right, retaining its proportions without increasing footer height or moving the existing text. Historical assets and samples remain available. Thai referral documents default to **บันทึกข้อความ** and English referral documents to **Referral Letter**; the title remains editable and no other document title is changed. Referral-purpose choices preserve **HIV care and treatment** acronym casing.

Multiple-choice fields retain canonical options without empty leading entries, so mpox/TB lists and validation stay consistent. Default bullet paragraphs/lists use 2 pt after-spacing; ordinary paragraph spacing and deliberate formatting remain supported.

The optional financial-assistance paragraph politely requests consideration of available support, is OFF by default, and is inserted before the closing/signature. It does not promise coordination, funding or eligibility.

Patient values, pictures and all retained documents stay in page memory. Reloading/closing discards them. Only doctor names, licence and the letter-language preference use persistent browser storage. There are no saved patient drafts, patient databases or external writing/translation services.

## Development and production

Use Node 24 or a compatible version (Vite requires 20.19+ or 22.12+).

```bash
npm ci
npm run dev
```

```bash
npm run build
npm run preview -- --port 4000
```

Deploy `dist`. Source pages should be served through Vite. Fonts, editor code, templates and PDF libraries are local. Offline use requires an initial successful service-worker installation over HTTPS or localhost. Only static assets are cached; working documents and inserted pictures are not.

## Reusable templates and patient lookup

Use **Templates → Edit Template** to open a patient-free definition in the same editor. Edit its wording and insert fields or modules, then choose **Save Template** or **Save as New Template**. Change the template name in the same menu before saving. Use **Return to Document** to resume the patient document. Use **Export Template** and **Import Template** to transfer JSON between profiles or origins. Browser IndexedDB belongs to an origin. Export templates before changing HTTP to HTTPS or changing the address or port.

When a provider is configured, enter the full HN and select **Fetch**. Review the verified identity before importing; PatientData is authoritative for the patient identity and laboratory selection. A recognised Thai or English salutation prefix at the start of the imported name is separated into the salutation field and removed from the patient name to prevent duplication. Recognised prefixes include นาย, นาง, นางสาว, น.ส., เด็กชาย, ด.ช., เด็กหญิง, ด.ญ., Mr., Mrs., Ms., Miss and Master; no title is inferred from sex, age, marital status, or professional or academic status. An explicit provider title that conflicts with a detected prefix is preserved and flagged for clinician review. The salutation remains editable.

Import also populates matching structured laboratory fields automatically from current observations, including first documented CD4 at our clinic (count, percentage and dates), latest CD4, latest HIV viral load and available RPR fields, preserving original result strings and units. Ambiguous same-date results are reported for review. **Refresh** retains manual edits and lets you explicitly accept conflicting updated values; an incomplete refreshed laboratory or medication section keeps previously retrieved data.

**Laboratory** and **Medication History** open centered multi-select dialogs. Select observations individually or with **Select all displayed** / **Clear selection**, then use the single **Insert table (N)** action. Laboratory tables use `Investigation | Result | Date` with original result strings and units; medication tables use `Medication | Dispensing date` in the existing newest-to-oldest date groups. Tables are inserted as ordinary native editable document tables at the current editor position (or the nearest valid block position), close the dialog, restore editor focus, and are one undoable insertion. Inserted tables are detached from retrieved data: Refresh never rewrites them, and normal cell editing, formatting, row/column changes, deletion and Undo/Redo apply. **Medication History** remains reference-only and never fills the document’s medication fields or infers current prescriptions, doses, frequency, adherence or travel quantities.

Laboratory and medication selections are scoped to the current patient session. Switching patients clears them, previous-patient observations cannot be inserted, and custom templates remain patient-free. Select **Clear Form** to remove the current patient's documents, images and reference information from application memory. The provider manages the expiry of its separate RAM cache.

## Podman and HTTPS

Use a separate build context and persistent `/data` Caddy volume for each application. The editor image serves HTTPS on `SITE_HOST:HTTPS_PORT` (defaults `localhost:4000`) using Caddy's internal CA and persists its CA under `/data/caddy/pki/authorities/local/`. Export only the public root certificate, verify its fingerprint and SAN, and install it in authorised workstation trust stores (and Firefox's separate store if used); never bypass certificate warnings or use `curl -k`.

Runtime ENV is validated by `scripts/start-caddy.sh`: `SITE_HOST`, `HTTPS_PORT`, `PATIENT_DATA_URL`, `PATIENT_DATA_TOKEN` (32–256 characters from `[A-Za-z0-9_-]`) and `PATIENT_DATA_CA_CERT` (default `/certs/patientdata-root.crt`). Leave `PATIENT_DATA_URL` empty for standalone editing. For integration, set it to the provider's HTTPS origin, mount only the provider's public root read-only at `/certs/patientdata-root.crt`, use a matching shared token, and verify the non-patient upstream health endpoint from the editor container independently of the local status endpoint. Changing ENV requires recreating the container with the same CA volume, not rebuilding the image. Keep secrets out of Git, build arguments, labels, logs and audit evidence.

For loopback-only local integration, both containers can share a temporary Podman pod network namespace (`SITE_HOST=localhost`, `PATIENT_DATA_URL=https://localhost:2828`). In ordinary Podman networking, container-local `localhost` is not the other container: use the provider's published HTTPS origin and matching certificate identity, without host networking or exposing the provider to the LAN.

See the [Podman deployment guide](docs/deployment.md) for runtime configuration, build/run examples, local test topology, HTTPS verification, production safeguards, safe update/rollback and the [generic version 1 provider API](docs/patient-data-api.md).

Accepted PDF limitations: browser and pdfmake automatic page breaks can differ slightly; compatibility-decomposed Thai Unicode representations are valid; extractor-specific spacing differences are documented; DOCX export is not supported. PDF Preview is the final layout reference.

## Verification

```bash
npm test
npx playwright install chromium firefox
npm run test:browser
npm run test:pdf
```

Browser PDF-content checks require Poppler's `pdftotext`. Full PDF regression also needs Python 3 and Poppler (`pdfinfo`, `pdftotext`, `pdftoppm`). It preserves historical samples and compares every current PDF page against the original logo and an authorised typography reference. Fourteen regression samples include all four document categories, treatment-only medical certificates and compact referral wording samples in Thai/English. Medical certificates keep the same title in every sample. Its ignored raster output uses `pdf-results`, separately from Playwright's temporary files. To recapture original samples, run `node scripts/capture-legacy.mjs http://localhost:4001` against the original app: it checks served source, fonts, PDF library and logo against the pinned GitHub commit before generation. User-supplied PDFs are preserved and recorded separately.

[Original GitHub / legacy sample provenance](docs/legacy-sample-provenance.json) · [Master plan](docs/master-plan.md) · [Field migration](docs/field-migration-map.md) · [Section migration](docs/section-migration-map.md) · [Dependency audit](docs/dependency-audit.md) · [Language review](docs/template-language-review.md) · [PDF regression](docs/pdf-regression.md) · [Verification report](docs/verification.md)

The official logo, wording, contact details, margins and printed-date/page-number formats remain protected. Approved typography uses 9 pt clinic-name lines and 6.5 pt institutional/footer text. Body layout may differ between editor and pdfmake; PDF Preview is the final layout reference.

## Licence and clinical review

Project code is MIT. Packages and fonts retain their own licences; [distributed notices](public/third-party-notices.txt) and the [dependency ledger](docs/dependency-licenses.json) record them. No proprietary editor or paid runtime service is used.

Engineering tests do not constitute clinical approval. A qualified clinician should review the final wording and retained original medication/regimen catalogue before official deployment. Safari/WebKit and physical printer checks are reported separately in verification.
