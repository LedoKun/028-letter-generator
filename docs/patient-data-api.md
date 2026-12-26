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
    "identification_number": "001-AB/9",
    "date_of_birth": "1985-06-15",
    "sex": "female"
  },
  "laboratory": {
    "status": "complete",
    "scope": "clinic_records",
    "results": [{"test":"HIV Viral Load","result":"<20","unit":"copies/mL","date":"2026-11-20"}]
  },
  "medications": {
    "status": "complete",
    "history": [{"date":"2026-11-20","items":[{"name":"SYNTHETIC MEDICATION","quantity":"30","instructions":null}]}]
  },
  "warnings": []
}
```

A partial snapshot may return HTTP 200 with top-level status `partial`. Laboratory and medication status values are `complete`, `partial`, `unavailable` and `unrequested`. The optional laboratory scope `clinic_records` identifies results documented within the clinic’s records. The editor uses that scope for its first-documented CD4 suggestion. The provider preserves the original retrieval timestamp on cache hits. Result strings retain their reported spelling, decimal precision and qualifiers. Specimen and dispensing dates are ISO 8601 Common Era dates. Use an empty string or null for unavailable optional strings, and null for an unavailable DOB. Identification numbers are generic strings with their original leading zeros and punctuation. Omit masked identifiers. The client rejects an unverified identity and any HN that differs from the request.

Medication history supplies reference information. Clinical notes and write operations are outside this contract.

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
