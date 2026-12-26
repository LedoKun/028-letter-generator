# Podman deployment

Deploy and verify with synthetic data before enabling the clinical provider. Restrict both published listeners to the approved clinical network and verify the host firewall/source scope; binding to a host interface is not source-network access control. The shared bearer token authenticates the proxy to the provider; it does not identify the clinician.

## Runtime configuration

All settings are runtime environment variables. Changing them requires recreating the container with the same `/data` CA volume, not rebuilding the image. Keep tokens and other secrets out of Git, image build arguments, labels, logs and documentation.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `SITE_HOST` | Optional (required in deployment) | `localhost` | Hostname or IP typed in the browser; must match the URL and certificate identity. Use a bracketed compressed IPv6 literal where applicable. |
| `HTTPS_PORT` | Optional (required in deployment) | `4000` | Container HTTPS listener and browser origin port. Publish the same host port for a consistent origin. |
| `PATIENT_DATA_URL` | Optional; required for integration | empty (standalone) | Provider HTTPS origin, e.g. `https://provider.example.test:2828`. Must be an HTTPS origin without a path. |
| `PATIENT_DATA_TOKEN` | Required when `PATIENT_DATA_URL` is set | empty | Shared bearer token matching the provider's `LETTER_API_TOKEN`; 32–256 characters from `[A-Za-z0-9_-]`. |
| `PATIENT_DATA_CA_CERT` | Optional; required for integration | `/certs/patientdata-root.crt` | Container path to the provider's verified public root CA PEM. Mount the public root only, read-only. |

The entrypoint validates `SITE_HOST`/`HTTPS_PORT` and, when `PATIENT_DATA_URL` is set, requires a valid HTTPS origin, a valid token and a readable CA file. Invalid or missing integration configuration leaves the editor in standalone mode: `/api/v1/patient-data-status` returns `{"enabled":false}` and `/api/v1/letter-data` returns `503`. Caddy terminates HTTPS with its internal CA and writes persistent state to `/data`.

## Build and configure

Build from this repository with its package lock and bundled static assets, or use a verified published immutable image digest. Do not use a mutable tag in production.

```sh
podman build -t letter-generator:local .
# or: podman pull ghcr.io/ledokun/028-letter-generator@sha256:<verified-digest>
IMAGE='letter-generator:local'
podman volume create letter-generator-caddy
umask 077
[ -f .env ] || cp .env.example .env
chmod 600 .env
```

Fill `.env` privately. Never overwrite an existing production `.env`; add only missing entries. Generate a shared token with `openssl rand -hex 32` and use the same value for the provider's `LETTER_API_TOKEN` and the editor's `PATIENT_DATA_TOKEN`.

Deploy the provider independently with its own persistent Caddy volume and HTTPS port. Export its public root from its container at `/data/caddy/pki/authorities/local/root.crt`, verify the fingerprint through an authorised operator, and mount only that public certificate into the editor:

```sh
podman run -d --name letter-generator --restart=unless-stopped --env-file .env \
  -p "$LISTEN_IP:$HTTPS_PORT:$HTTPS_PORT" \
  -v letter-generator-caddy:/data \
  -v "$PROVIDER_PUBLIC_ROOT:/certs/patientdata-root.crt:ro,Z" "$IMAGE"
```

Set `LISTEN_IP`, `SITE_HOST` and `HTTPS_PORT` in the deployment shell before running. Restrict `LISTEN_IP` and the host firewall to authorised clients. Leave `PATIENT_DATA_URL` empty and omit the CA mount for standalone use.

## Local integration testing

`localhost` inside a container refers to that container's network namespace. In ordinary isolated Podman networking, the editor reaches the provider through the provider's published HTTPS origin that is routable from the editor container, and that origin must match the provider certificate's identity. Do not use host networking or expose the provider to the LAN merely to make localhost resolve.

For a loopback-only local integration test, a temporary shared-network-namespace Podman pod lets both containers use `localhost` while publishing only on the host loopback:

```sh
podman pod create --name clinical-test \
  -p 127.0.0.1:2828:2828 -p 127.0.0.1:4000:4000
# Start the provider in the pod with SITE_HOST=localhost, HTTPS_PORT=2828
# (no container-level -p) and export its public root to patientdata-root.crt.
# Start the editor in the same pod with SITE_HOST=localhost, HTTPS_PORT=4000,
# PATIENT_DATA_URL=https://localhost:2828, PATIENT_DATA_CA_CERT=/certs/patientdata-root.crt,
# no container-level -p, and:
#   -v "$PWD/patientdata-root.crt:/certs/patientdata-root.crt:ro,Z"
```

Use separate test CA volumes and `--restart=no` for test containers. Verify the actual listeners with `ss -lnt` and `podman ps`; only loopback endpoints should be published, and provider/internal HTTP ports must not be exposed. The provider documentation defines its own container name, image and runtime variables.

## Trust and verify

Export only the public root certificate (never the CA private key or the whole PKI directory), record its SHA-256 fingerprint and verify the certificate identity/SAN:

```sh
podman cp letter-generator:/data/caddy/pki/authorities/local/root.crt letter-root.crt
openssl x509 -in letter-root.crt -noout -subject -issuer -fingerprint -sha256
curl --fail --silent --show-error --connect-timeout 3 --max-time 10 \
  --cacert letter-root.crt -o /dev/null "https://$SITE_HOST:$HTTPS_PORT/"
curl --fail --silent --show-error --connect-timeout 3 --max-time 10 \
  --cacert letter-root.crt "https://$SITE_HOST:$HTTPS_PORT/api/v1/patient-data-status"
```

Install each verified public root on authorised workstations through the operating-system trust store (Linux: `update-ca-trust` or `update-ca-certificates`; Windows: Local Computer Trusted Root store via `certutil -addstore -f "Root" <file>`). Chromium-based browsers normally use the OS store. If Firefox uses its own store, import the verified public root under **Settings → Privacy & Security → Certificates → View Certificates → Authorities**. Never bypass certificate warnings or use `curl -k`.

The status endpoint returning `{"enabled":true}` confirms local integration configuration only; it is not proof of upstream connectivity. Verify the non-patient upstream health endpoint from the editor container's network context with its mounted public CA and bounded timeouts:

```sh
timeout 15 podman exec letter-generator /usr/bin/curl --fail --silent --show-error \
  --connect-timeout 3 --max-time 10 --cacert /certs/patientdata-root.crt \
  "https://<provider-host>:<provider-port>/health"
```

Open the editor over trusted HTTPS and confirm the service worker installs, offline editing and PDF Preview work, and template lookup/import behaves as expected. Use synthetic data for integration checks. Do not send an arbitrary or fabricated HN to a live HIS; test live patient retrieval only under an authorised clinical procedure.

## Production deployment safeguards

Before live clinical use, verify the production host identity and read-only network/firewall/listener state. Confirm that only authorised clients can reach each HTTPS port, that the internal provider HTTP listener is not published, and that guest or unrelated networks are blocked. Do not assume a subnet without verification.

Pin a verified image digest or record the exact source revision and image ID of a local build. Preserve existing environment files and persistent CA volumes. Before replacing an existing container, record its image, running state, restart policy, mounts and current public root fingerprint; stop or rename it only after the replacement image and rollback image are verified. Set retained backup containers to `--restart=no` so they cannot compete for ports. Verify CA fingerprint continuity after replacement and stop/roll back on an unexpected root change. Roll back by restoring the previous container/image with its original environment, restart policy, published ports and persistent `/data` volume; verify trusted HTTPS before accepting rollback.

## Verification and maintenance

Source checks:

```sh
npm ci
npm run build
npm test
npx playwright install chromium firefox
npm run test:browser
npm run test:pdf
```

Browser PDF-content checks require Poppler's `pdftotext`; full PDF regression also needs Python 3 and Poppler (`pdfinfo`, `pdftotext`, `pdftoppm`). Fourteen regression samples cover all four document categories in Thai/English; synthetic samples and fixtures contain no real patient data.

Accepted PDF limitations: browser and pdfmake automatic page breaks can differ slightly; compatibility-decomposed Thai Unicode representations remain valid; extractor-specific spacing differences are documented. PDF Preview is the final layout reference. DOCX export is not supported.

For updates, tag the current image for rollback, keep its container stopped as a backup with a recorded original restart policy, and keep the existing `/data` volume and `.env` file. Start the verified replacement, repeat the CA fingerprint and bounded HTTPS/upstream checks, then accept or roll back. Rotate a shared token in both environments and recreate both containers. Do not delete CA volumes after rollout or clear browser IndexedDB; export custom templates before changing the browser origin. If the provider is unreachable, check the PEM mount, allowed token, published listeners and certificate SAN before changing anything. [Caddy upstream TLS configuration](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#the-http-transport)
