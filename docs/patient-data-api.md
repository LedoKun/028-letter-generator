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
    "results": [{"id":"opaque-lab-id","test":"HIV Viral Load","result":"<20","unit":"copies/mL","date":"2026-11-20","reference":null,"flag":null,"titer_reference":null,"titer_note":null}]
  },
  "medications": {
    "status": "complete",
    "history": [{"date":"2026-11-20","items":[{"name":"SYNTHETIC MEDICATION","quantity":"30","instructions":null}]}]
  },
  "warnings": []
}
```

A partial snapshot may return HTTP 200 with top-level status `partial`. Laboratory and medication status values are `complete`, `partial`, `unavailable` and `unrequested`. The optional laboratory scope `clinic_records` identifies results documented within the clinic’s records. The editor uses that scope for its first-documented CD4 suggestion. The provider preserves the original retrieval timestamp on cache hits. Result strings retain their reported spelling, decimal precision and qualifiers. Specimen and dispensing dates are ISO 8601 Common Era dates. Use an empty string or null for unavailable optional strings, and null for an unavailable DOB. Identification numbers are generic strings with their original leading zeros and punctuation. Omit masked identifiers. The client rejects an unverified identity and any HN that differs from the request.

PatientData is authoritative for imported identity parsing. `patient.full_name` has a recognised leading Thai or English salutation removed (`นาย`, `นาง`, `นางสาว`, `น.ส.`, `เด็กชาย`, `ด.ช.`, `เด็กหญิง`, `ด.ญ.`, `Mr.`, `Mrs.`, `Ms.`, `Miss`, `Master`); longer prefixes take precedence and English prefixes require an appropriate word boundary. Optional `patient.salutation` carries the canonical existing document value (for example `MR.`, `MRS.`, `MS.`, `MISS`, `MASTER`, `YOUNG_MISS`). Optional `patient.salutation_conflict: true` means an explicit provider title conflicts with the detected name prefix; the source name is preserved for clinician review. Titles are never inferred from sex or age, and professional or academic prefixes are not inferred from a name.

Laboratory observations keep their original `test`, `result`, `unit` and specimen `date`, plus optional stable opaque `id`, `reference`, `flag`, `titer_reference` and `titer_note`. The editor uses current provider laboratory results to populate matching structured clinical fields automatically and to offer multi-select editable tables; Refresh never rewrites manually inserted tables. Medication history supplies reference information only and never fills prescribed medication fields or infers doses, frequency, adherence or travel quantities. Laboratory and medication selections are scoped to the patient session. Clinical notes and write operations are outside this contract.

## Errors

| HTTP response | Meaning |
| --- | --- |
| 400 | Invalid request or HN |
| 401 | Missing or invalid bearer token |
| 403 | Access refused |
| 404 | Patient not found |
| 409 | Patient identity is ambiguous or conflicts |
| 429 | Retrieval capacity reached |
| 502 | Upstream retrieval failed |
| 503 | Integration disabled or temporarily unavailable |
| 504 | Retrieval timed out |

Use a non-sensitive body such as `{"schema_version":1,"error":{"code":"PATIENT_NOT_FOUND","message":"No matching patient was found."}}`. The browser displays its own bounded messages. The same-origin status endpoint `GET /api/v1/patient-data-status` returns `{"enabled":true}` when the proxy is configured for lookup.
