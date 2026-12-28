# Patient-data provider API version 1

The editor browser sends JSON to its own origin. The editor proxy validates the method and origin and supplies a deployment bearer token to the HTTPS provider. The service requires a trusted provider CA and an identity match for its upstream URL. Unsupported integration configuration leaves the editor usable in standalone mode.

## Request

`POST /api/v1/letter-data` with `Content-Type: application/json` and `Authorization: Bearer <deployment-token>`.

```json
{"hn":"1234/65-28","force_refresh":false}
```

The HN is the complete identifier, including its suffix. The current client requests a complete snapshot. A compatible provider may accept an optional array of sections named `demographics`, `laboratory` and `medications`. Identity verification is always required. Refresh uses `force_refresh: true`.

## Response

Responses use `Cache-Control: no-store`. All examples are synthetic.

```json
{
  "schema_version": 1,
  "status": "complete",
  "retrieved_at": "2026-12-25T10:30:00Z",
  "cached": false,
  "identity_verified": true,
  "patient": {
    "hn": "1234/65-28",
    "full_name": "SYNTHETIC PATIENT",
    "salutation": "MS.",
    "identification_number": "001-AB/9",
    "date_of_birth": "1985-06-15",
    "sex": "female"
  },
  "laboratory": {
    "status": "complete",
    "scope": "clinic_records",
    "results": [
      {
        "id": "lab-0123456789abcdef",
        "test": "CD4",
        "canonical_id": "cd4_absolute",
        "result": "425",
        "unit": "cells/mm3",
        "date": "2025-10-07",
        "reference": "500–1500",
        "report_group": "Immunology"
      },
      {
        "id": "lab-89abcdef01234567",
        "test": "HIV Viral Load",
        "canonical_id": "viral_load",
        "result": "<20",
        "unit": "copies/mL",
        "date": "2025-10-07",
        "reference": "<40",
        "report_group": "Immunology"
      },
      {
        "id": "lab-rpr-synthetic",
        "test": "RPR(สชส)",
        "canonical_id": "rpr",
        "result": "Reactive",
        "date": "2025-10-07",
        "reference": "Non Reactive",
        "report_group": "Immunology"
      },
      {
        "id": "lab-syphilis-ab-synthetic",
        "test": "Syphilis Ab(สชส)",
        "canonical_id": "syphilis_ab",
        "result": "Non Reactive",
        "date": "2025-10-07",
        "reference": "Non Reactive",
        "report_group": "Immunology"
      }
    ],
    "selected": {
      "first_cd4": {"value": "185", "unit": "cells/mm3", "date": "2020-06-15", "percentage": "12", "percentage_date": "2020-06-15"},
      "latest_cd4": {"value": "425", "unit": "cells/mm3", "date": "2025-10-07", "percentage": "23", "percentage_date": "2025-10-07"},
      "latest_viral_load": {"value": "<20", "unit": "copies/mL", "date": "2025-10-07"},
      "creatinine": {"value": "0.9", "unit": "mg/dL", "date": "2025-10-07"},
      "rpr": {"value": "Reactive", "date": "2025-10-07"},
      "tpha": {"value": "Reactive", "date": "2025-10-07"},
      "tb_afb": {"value": "2+", "date": "2025-09-01"},
      "tb_xpert": {"value": "MTB detected", "date": "2025-09-01"},
      "crag": {"value": "Positive", "date": "2025-09-02"}
    },
    "groups": [
      {"name": "Immunology", "order": 0, "ids": ["lab-0123456789abcdef", "lab-89abcdef01234567"]}
    ],
    "review_required": [
      {"field": "alt", "label": "ALT", "message": "Multiple ALT results share the latest date.", "ids": ["lab-alt-1", "lab-alt-2"]}
    ],
    "cumulative": {
      "dates": ["2025-10-07", "2025-01-10"],
      "rows": [
        {
          "id": "cd4_absolute",
          "label": "CD4",
          "unit": "cells/mm3",
          "reference": "500–1500",
          "group": "Immunology",
          "group_order": 0,
          "report_order": 1,
          "review": false,
          "observations": [
            {"id": "lab-0123456789abcdef", "date": "2025-10-07", "value": "425"},
            {"id": "lab-89abcdef01234567", "date": "2025-01-10", "value": "320"}
          ]
        }
      ]
    }
  },
  "medications": {
    "status": "complete",
    "history": [{"date": "2026-11-20", "items": [{"name": "SYNTHETIC MEDICATION", "quantity": "30", "instructions": "1 tablet orally once daily"}]}]
  },
  "warnings": []
}
```

A verified partial snapshot returns HTTP 200 with top-level status `partial` (not HTTP 206/207). Laboratory and medication status values are `complete`, `partial`, `unavailable` and `unrequested`:

- `complete`: the requested section was retrieved successfully; an empty result is a verified absence for that section, not a retrieval failure.
- `partial`: some records were retrieved but the section is incomplete; valid records are retained and a section-specific warning is returned.
- `unavailable`: the requested section could not be retrieved; this must never be presented as a verified absence, and a section-specific warning is returned.
- `unrequested`: the section was not requested.

Safe section-specific messages are returned in `warnings` (bounded, deduplicated strings derived from known outcomes/categories; raw HIS errors, URLs, credentials, tokens, stack traces, notes and upstream responses are excluded). Missing optional demographic fields such as DOB or identification number do not invalidate a verified identity; a failed mandatory registration identity lookup is not a verified partial snapshot and returns an error instead. Complete-failure and timeout responses use the error table below; a partial section timeout retains already-collected verified records when the retrieval deadline permits. The optional laboratory scope `clinic_records` identifies results documented within the clinic’s records. The provider preserves the original retrieval timestamp on cache hits. Result strings retain their reported spelling, decimal precision and qualifiers. Specimen and dispensing dates are ISO 8601 Common Era dates. Use an empty string or null for unavailable optional strings, and null for an unavailable DOB. Identification numbers are generic strings with their original leading zeros and punctuation. Omit masked identifiers. The client rejects an unverified identity and any HN that differs from the request.

When PatientData returns one available clinical section with the other partial or unavailable, the editor treats the lookup as successful for the verified available information and permits import after identity confirmation. Independent section failures do not discard the other section: complete labs remain usable when medications are incomplete/unavailable, and available medication history remains usable when labs are incomplete/unavailable. The confirmation dialog lists all retrieval warnings; the editor shows a non-blocking partial-retrieval notification and a compact persistent **Partial data (N)** indicator that opens the safe warning list. **Labs**, **Cumulative labs** and **Medications** display relevant warnings and distinguish unavailable retrieval from an empty section. A refresh can keep previously retrieved laboratory or medication data visible with its original timestamp and the latest warning; clinician-edited document values are preserved. Warnings are not inserted into the clinical letter, and malformed individual nonessential records are isolated with a validation warning rather than rejecting the entire verified snapshot; a selected value whose source observation is invalid or cannot be reliably associated is omitted. Invalid identity/HN and structurally unsafe responses are still rejected.

Partial snapshots may be retained in the existing bounded RAM cache with their accurate partial status, but they never satisfy a complete full-snapshot lookup; ordinary lookup re-retrieves missing sections while **Refresh** (`force_refresh: true`) bypasses the cache. Cached printout responses remain bound to the exact snapshot timestamp and report `complete: false` with incomplete section states for a partial snapshot; printout never performs a HIS scrape.

Medication history items preserve the original documented `name`, original dispensed `quantity` (and unit when present in the source string), and original `instructions` directions when available; omitted or unavailable directions are absent/null, and the provider never translates directions or converts dispensed quantity into a prescribed dose or treatment duration. The dashboard displays non-empty directions beside the medication name and quantity.

PatientData is authoritative for imported identity parsing. `patient.full_name` has a recognised leading Thai or English salutation removed (`นาย`, `นาง`, `นางสาว`, `น.ส.`, `เด็กชาย`, `ด.ช.`, `เด็กหญิง`, `ด.ญ.`, `Mr.`, `Mrs.`, `Ms.`, `Miss`, `Master`); longer prefixes take precedence and English prefixes require an appropriate word boundary. Optional `patient.salutation` carries the canonical existing document value (for example `MR.`, `MRS.`, `MS.`, `MISS`, `MASTER`, `YOUNG_MISS`). Optional `patient.salutation_conflict: true` means an explicit provider title conflicts with the detected name prefix; the source name is preserved for clinician review. Titles are never inferred from sex or age, and professional or academic prefixes are not inferred from a name.

## Authoritative laboratory selection

PatientData is the single authority for laboratory deduplication, selection and grouping. The editor does not maintain a parallel selection algorithm: it validates the response, maps `laboratory.selected` into the existing structured fields, formats dates and displays the grouped observations.

- `results` contains canonical reported observations after identical comparison/detailed copies are reconciled. Each keeps its original `test` (including any original administrative annotation), original `result`, `unit`, specimen `date` and observation-specific `reference`, plus an optional stable opaque `id`, `canonical_id`, `report_group`, `flag`, `titer_reference` and `titer_note`. Pending, empty and masked results are omitted. Identical repeated readings become one observation and produce no review warning; when identical readings carry different original reference ranges, separate observations preserve each range.
- `canonical_id` identifies the recognised investigation independently of its displayed/original name: `cd4_absolute`, `cd4_percent`, `viral_load`, `creatinine`, `egfr`, `phosphate`, `alt`, `hbsag`, `anti_hbs`, `anti_hcv`, `hcv_ag`, `rpr`, `tpha`, `syphilis_ab`, `tb_afb`, `tb_xpert`, `tb_culture`, `tb_dst`, `tb_lpa` and `crag`. Recognition reuses PatientData’s existing dashboard normalisation: administrative Thai text/punctuation and empty parentheses are stripped for matching, trailing lab annotations such as `(from lab…)` or `- lab` are handled, and common explicit aliases are consolidated, while the original name is preserved for review. Matching does not remove clinically meaningful parenthetical qualifiers or conflate distinct investigations (RPR versus Syphilis Ab versus TPHA, CD4 count versus percentage, HBsAg versus Anti-HBs, Anti-HCV versus HCV Ag, and distinct TB tests). Unknown tests still appear in `results` without a `canonical_id`.
- `groups` lists PatientData’s HCIS report groups in authoritative `order`, each referencing the canonical `results` IDs (`ids`). Unmapped tests are grouped under an empty name (rendered as other reported tests). No duplicate payload is sent inside groups.
- `selected` contains the authoritative latest (and first clinic-record) selection for all existing structured document fields: `first_cd4`, `latest_cd4`, `latest_viral_load`, `rpr`, `tpha`, `creatinine`, `egfr`, `phosphate`, `alt`, `hbsag`, `anti_hbs`, `anti_hcv`, `hcv_ag`, `tb_afb`, `tb_xpert`, `tb_culture`, `tb_dst`, `tb_lpa` and `crag`. Each entry has optional `value`, `unit`, `date`, `percentage` and `percentage_date`. CrAg selection uses reported positive observations only; negative results remain in `results` but do not set a positive date. Missing entries or fields mean no authoritative value is available; the editor leaves those fields empty for clinician entry.
- `review_required` lists only genuine unresolved conflicts (`field`, human `label`, concise `message` and affected observation `ids`), never resolved identical duplicates. When a field is listed here, its selected value is omitted, unrelated valid fields still populate, conflicting observations remain visible with a review marker, and the reference window shows one compact expandable summary instead of repetitive warnings.

Selection and recognition rules are shared with PatientData’s existing dashboard processing: identical repeated observations collapse; different components of a panel and distinct historical observations remain separate; absolute CD4 count takes precedence for the primary CD4 date, and a percentage is paired only on the exact same specimen date (never with an unrelated newer date); latest selections use the latest reported date; genuine same-date conflicts are reported rather than resolved by arbitrary first/last choice. Original quantitative strings, below-limit values such as `<20`, qualitative serology strings, units and each observation’s original reference range are preserved unmodified and are never converted between units or complemented with hardcoded clinical ranges. Combined HCV Ag/Ab tests expose explicit Ag and Ab components for `hcv_ag`/`anti_hcv`; RPR selection keeps the qualitative source result and does not auto-fill or infer the clinician-controlled manual titer, and a documented result titer is not duplicated. The integration `results` preserve observation-specific references; the existing dashboard comparison tables retain their newest-range-per-row presentation for the same shared recognition output.

The editor populates matching structured clinical fields automatically after confirmed patient import, when a clinical module is added later, and when another compatible template is loaded in the same patient session, without another HIS request. It offers multi-select editable tables from the reference window; Refresh never rewrites manually inserted tables and reconciles selection against current IDs. Laboratory results never diagnose disease, add disease modules, infer treatment eligibility/completion or replace clinician interpretation. Older provider responses that return raw results without `laboratory.selected`, `laboratory.groups` and `laboratory.review_required` are rejected with a clear compatibility error instead of silently using former local selection rules. Medication history supplies reference information only and never fills prescribed medication fields or infers doses, frequency, adherence or travel quantities. Laboratory and medication selections are scoped to the patient session. Clinical notes, raw memos and write operations are outside this contract.

## Errors

| HTTP response | Meaning |
| --- | --- |
| 400 | Invalid request or HN |
| 401 | Missing or invalid bearer token |
| 403 | Access refused |
| 404 | Patient not found |
| 409 | Patient identity conflict, or cached printout snapshot unavailable/changed (`SNAPSHOT_UNAVAILABLE`/`SNAPSHOT_CHANGED`) |
| 429 | Retrieval capacity reached (`BUSY`) |
| 502 | Complete upstream retrieval failure or mandatory identity verification could not be established (`RETRIEVAL_FAILED`) |
| 503 | Integration disabled (`INTEGRATION_DISABLED`) or retrieval cancelled (`CANCELLED`) |
| 504 | Complete retrieval timeout (`RETRIEVAL_TIMEOUT`) |

HTTP 200 with `status: "complete"` or `status: "partial"` is used whenever a verified patient snapshot is available, including when a clinical section is partial/unavailable or optional demographic fields are missing. Use a non-sensitive body such as `{"schema_version":1,"error":{"code":"PATIENT_NOT_FOUND","message":"No matching patient was found."}}`. The browser displays its own bounded messages and never shows raw provider errors, HNs or names in transient notifications. The same-origin status endpoint `GET /api/v1/patient-data-status` returns `{"enabled":true}` when the proxy is configured for lookup.

## Authoritative cumulative laboratory data and printout endpoint

`laboratory.cumulative` is an additive schema-version-1 field derived by PatientData from the same processed observations as `results`/`selected`; older clients that ignore it remain compatible, and when laboratory was not requested it is returned as `{"dates":[],"rows":[]}`. `dates` contains distinct specimen dates in newest-first order. Each row groups observations by canonical investigation identity (`canonical_id`, or a stable `test:<normalised name>` for unrecognised investigations), unit key and reference range, preserving PatientData's authoritative label, unit, original reference range, report group and group/report/item ordering. Row `id` is the canonical investigation identity; multiple rows with the same `id` are intentional when unit or reference range differs, so an observation-specific range is never attached to unrelated observations. `observations` carry the stable opaque observation `id`, ISO date and authoritative display value (documented titer reference when present, otherwise the original result string). Missing observations are absent and are rendered neutrally by the client; identical duplicates are reconciled before this table and conflicting same-date values are preserved for clinician review (`review: true` on rows containing review observations). The letter generator does no laboratory recognition, grouping or interpretation of its own.

In the letter generator UI the authenticated printout action is labelled **Print patient summary** (printer icon); the endpoint and PatientData printout implementation retain their existing names and content. `POST /api/v1/letter-printout` accepts JSON `{"hn":"1234/65-28","retrieved_at":"<exact cached retrieved_at>"}` and requires the same `Authorization: Bearer <LETTER_API_TOKEN>` (absent/wrong token: `401 UNAUTHORIZED`; blank/malformed configured token: `503 INTEGRATION_DISABLED`). It is strictly cache-only: it never contacts the HIS and never starts a retrieval. A missing, expired or identity-invalid cached snapshot returns `409 SNAPSHOT_UNAVAILABLE` with a message to refresh patient data; a snapshot whose `retrieved_at` no longer matches returns `409 SNAPSHOT_CHANGED` so a stale or different session cannot print another snapshot. Success returns HTTP 200 `Cache-Control: no-store` with schema version 1, the exact `hn`/`retrieved_at`, `cached: true`, `identity_verified`, patient identity fields, original laboratories (without raw memos/comments/notes), visit medications and section readiness states shaped for PatientData's existing `static/print.js` print definition; `complete` reflects whether all sections were complete. The browser receives no API token and no patient identifiers are placed in URLs. The endpoint is additive for coordinated releases: the letter generator calls it only when configured through the same trusted HTTPS proxy, and older PatientData revisions without it return a clear unavailable message without affecting the letter.
