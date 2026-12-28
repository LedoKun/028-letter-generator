# Production deployment and certificate trust guide

This guide covers manual Podman deployment of the public letter generator on the fixed-IP production host `192.168.1.73`, including its authenticated HTTPS integration with the private PatientData companion application. It is a release guide for an administrator who has not followed the development history. The companion private PatientData repository documents the HIS intake configuration and private image build; this guide gives the complete shared-pod deployment, TLS trust, certificate installation and operational procedure.

## 1. Architecture

```text
Clinical user PC
    |
    | Trusted HTTPS (Caddy internal CA, IP SAN 192.168.1.73)
    v
Letter generator  https://192.168.1.73:4000
    |
    | Trusted HTTPS + mandatory shared API token
    | (Caddy reverse proxy, mounted PatientData public root CA)
    v
PatientData       https://192.168.1.73:2828
    |
    | Existing read-only HIS connection
    v
HIS
```

Both applications run on the same production Podman host in one shared-network-namespace Podman pod (`028-clinical`). Both containers share the pod network namespace, so `localhost` inside one container refers to the other container in that pod. `localhost` typed on a clinical user's PC refers only to that PC, not to the production server; clinical users therefore open the production IP address over HTTPS.

Each application has its own independent persistent Caddy internal CA and its own persistent `/data` volume:

| Application | Production container | Production image | Persistent CA volume | Published HTTPS |
| --- | --- | --- | --- | --- |
| PatientData (private) | `028-patientdata` | `localhost/028-patientdata:release-021-<PRIVATE_SHORT_SHA>` | `028-patientdata-caddy` | `192.168.1.73:2828` |
| Letter generator (public) | `028-letter-generator` | `ghcr.io/ledokun/028-letter-generator@sha256:<PUBLIC_IMAGE_DIGEST>` or `localhost/028-letter-generator:release-021-<PUBLIC_SHORT_SHA>` | `028-letter-generator-caddy` | `192.168.1.73:4000` |

The letter generator itself does not use a Rust HTTP client for PatientData. Its Caddy reverse proxy performs upstream TLS verification using the mounted public PatientData root certificate (`PATIENT_DATA_CA_CERT`, and Caddy `tls_trust_pool file`) and adds the shared bearer token server-side. PatientData's Rust `reqwest` client with `rustls` is used for its own outbound connection to the HIS; the public letter-generator image contains only the Caddy runtime and static frontend assets.

## 2. Prerequisites

- **Host:** supported Linux host with Podman. The procedures below were rehearsed with Podman `6.2.1` on a rootless, netavark-backed host with SELinux Enforcing. Podman must support pods, named volumes, `--env-file`, `:U` volume ownership and `:ro,Z` bind mounts. Do not introduce Docker Compose, Kubernetes, Quadlet or a second reverse proxy for this deployment.
- **Rootless Podman:** run the deployment as the owning deployment user. For a rootless user who needs the pod to survive logout or host reboot, configure the user session/restart service and lingering (`loginctl enable-linger <deployment-user>` and `podman-restart.service` where your distribution provides it); verify recovery after an actual reboot before relying on it. The manual commands in this guide do not require automatic restart.
- **Ports:** production host IP `192.168.1.73`; publish only `4000` (letter generator) and `2828` (PatientData direct HTTPS). Never publish PatientData's internal Rust listener `8080`. Check the host firewall and allowed source networks read-only before exposing the service; binding a port to a host IP is not source-network access control.
- **Network:** the production host must be able to reach the HIS read-only endpoint over the restricted clinical network, and clinical PCs must be able to reach `192.168.1.73:4000` (and `192.168.1.73:2828` if direct PatientData access is required). No router change, DHCP reservation, internal DNS, hosts-file entry, public DNS, public certificate or publicly trusted CA is required. The production host and clinical PCs use the fixed IP address directly.
- **Image access:** GHCR access for the public image digest (public package or authenticated user with `read:packages`), and either the private PatientData source repository or a verified private image digest supplied by the owner. Private PatientData source and images must never be published or placed in the public repository.
- **Persistent storage:** two persistent Caddy volumes (`028-patientdata-caddy`, `028-letter-generator-caddy`), a protected configuration directory mounted/read by the deployment user only, and a certificate directory for public root certificates. These must survive container replacement and upgrades.
- **Administrative tools:** `podman`, `openssl`, `curl` and `sha256sum` on the admin host or workstation. Client certificate installation needs operating-system administrator permission on clinical PCs.
- **Shared API token:** one high-entropy token generated by the administrator, configured identically as PatientData `LETTER_API_TOKEN` and letter-generator `PATIENT_DATA_TOKEN`. It is mandatory for integration and must never appear in Git, image labels, command-line arguments, browser JavaScript, audit archives or logs.

## 3. Images and source provenance

Use immutable image digests or explicitly versioned local release tags. Do not rely on a mutable `latest` tag as the only production or rollback reference. The release manifest/handover records the final public and private commit SHAs, image tags, image IDs/digests and GHCR publication result.

### 3.1 Public letter generator

After publication, verify the GHCR digest from the release manifest and pull it by digest:

```sh
podman pull ghcr.io/ledokun/028-letter-generator@sha256:<PUBLIC_IMAGE_DIGEST>
```

If the published image is not used or the package requires registry authentication, build from the verified public source revision instead:

```sh
umask 077
git clone https://github.com/LedoKun/028-letter-generator.git /tmp/028-letter-generator-release
cd /tmp/028-letter-generator-release
git checkout <PUBLIC_MAIN_SHA>
test "$(git rev-parse HEAD)" = "<PUBLIC_MAIN_SHA>"
podman build --format docker \
  --label "org.opencontainers.image.revision=<PUBLIC_MAIN_SHA>" \
  -t localhost/028-letter-generator:release-021-<PUBLIC_SHORT_SHA> .
```

For a local build, verify the image identity and revision label:

```sh
podman image inspect localhost/028-letter-generator:release-021-<PUBLIC_SHORT_SHA> \
  --format '{{.Id}} {{.Digest}} {{json .Config.Labels}}'
```

For the GHCR image, pin the digest recorded in the release manifest; the publication workflow builds from the verified `main` commit. Never pull an unverified tag and call it release-pinned.

### 3.2 Private PatientData

PatientData is a private application and is not published to the public GHCR package. Build natively on the production architecture from the verified private `main` revision (the build is architecture-native; do not cross-build from a different architecture):

```sh
umask 077
git clone https://github.com/LedoKun/028-patientData.git /tmp/028-patientdata-release
cd /tmp/028-patientdata-release
git checkout <PRIVATE_MAIN_SHA>
test "$(git rev-parse HEAD)" = "<PRIVATE_MAIN_SHA>"
podman build --format docker \
  --label "org.opencontainers.image.revision=<PRIVATE_MAIN_SHA>" \
  -t localhost/028-patientdata:release-021-<PRIVATE_SHORT_SHA> .
podman image inspect localhost/028-patientdata:release-021-<PRIVATE_SHORT_SHA> \
  --format '{{.Id}} {{.Digest}} {{json .Config.Labels}}'
```

If the owner provides a verified private registry image, pull it by its immutable digest with authenticated `podman login`; keep registry credentials in Podman's credential store, not in repositories or environment files. Do not expose private PatientData source, images or credentials to unauthorised systems. The private PatientData README documents its HIS environment variables and private build context; its build context is a deny-all allowlist that excludes `.env`, Git history, tests and audit artefacts.

## 4. Protected configuration, token and environment examples

Create the protected directories. The environment files are mode `600`; the public certificate directory contains only public certificates and is readable by the deployment user.

```sh
install -d -m 700 "$HOME/028-clinical-config" "$HOME/028-clinical-certs"
umask 077
install -m 600 /dev/null "$HOME/028-clinical-config/patientdata.env"
install -m 600 /dev/null "$HOME/028-clinical-config/letter-generator.env"
```

Generate the shared token with a standard tool:

```sh
openssl rand -hex 32
```

Do not paste the token into shell command arguments, tickets, chat, logs or audit records. On the protected administrative session, place the **same** generated value in both files as `<SHARED_TOKEN>` using an editor. Both applications validate 32–256 characters from `[A-Za-z0-9_-]`; the hex output from `openssl rand -hex 32` satisfies this. If a value is pasted into a terminal, clear the terminal scrollback afterwards. To rotate the token, change both files and recreate both containers with the same `/data` volumes.

### 4.1 Letter generator environment (`$HOME/028-clinical-config/letter-generator.env`)

```dotenv
SITE_HOST=192.168.1.73
HTTPS_PORT=4000
PATIENT_DATA_URL=https://192.168.1.73:2828
PATIENT_DATA_TOKEN=<SHARED_TOKEN>
PATIENT_DATA_CA_CERT=/certs/patientdata-root.crt
```

| Variable | Required or optional | Purpose | Expected format | Example placeholder | Security considerations |
| --- | --- | --- | --- | --- | --- |
| `SITE_HOST` | Optional in image (required in production) | Hostname or IP typed in the browser; Caddy certificate identity | Hostname or IP literal; IPv6 in brackets; no scheme or path | `192.168.1.73` | Must match the URL clinical users open and the API `Origin`; changing it requires recreating the pod/container, not rebuilding the image |
| `HTTPS_PORT` | Optional (default `4000`; required in production) | Container/browser HTTPS port | Integer 1–65535 | `4000` | Match the published pod port; do not publish an internal cleartext port |
| `PATIENT_DATA_URL` | Optional (required for integration) | Provider HTTPS origin | `https://` origin, optional port, no path/query | `https://192.168.1.73:2828` | Must match PatientData certificate identity; never use HTTP or disable TLS verification |
| `PATIENT_DATA_TOKEN` | Required when `PATIENT_DATA_URL` is set | Shared bearer token sent by Caddy server-side | 32–256 chars `[A-Za-z0-9_-]` | `<SHARED_TOKEN>` | Must equal PatientData `LETTER_API_TOKEN`; keep file mode `600`; never expose to browser or logs |
| `PATIENT_DATA_CA_CERT` | Optional (default `/certs/patientdata-root.crt`; required for integration) | Container path to mounted public PatientData root CA PEM | Absolute path | `/certs/patientdata-root.crt` | Mount only the public `root.crt`, read-only with `:ro,Z`; never mount a private key or the whole Caddy volume |

`PATIENT_DATA_PROFILE` is an internal entrypoint variable computed by `scripts/start-caddy.sh`; do not set it manually. If `PATIENT_DATA_URL` is empty, the editor runs standalone. If integration configuration is invalid or the mounted CA is unreadable, startup logs a warning, `/api/v1/patient-data-status` returns `{"enabled":false}`, and `/api/v1/letter-data` and `/api/v1/letter-printout` return `503 INTEGRATION_DISABLED`.

### 4.2 PatientData environment (`$HOME/028-clinical-config/patientdata.env`)

```dotenv
HIS_BASE_URL=<HIS_ORIGIN>
HIS_USER=<HIS_USER>
HIS_PASSWORD=<HIS_PASSWORD>
HIS_USER_SID=<HIS_USER_SID>
SITE_HOST=192.168.1.73
HTTPS_PORT=2828
LETTER_API_TOKEN=<SHARED_TOKEN>
CACHE_TTL_SECONDS=300
CACHE_MAX_PATIENTS=20
CACHE_MAX_BYTES=33554432
```

| Variable | Required or optional | Purpose | Expected format | Example placeholder | Security considerations |
| --- | --- | --- | --- | --- | --- |
| `HIS_BASE_URL` | Required | Exact read-only HIS origin | HTTP(S) origin with no path, query, fragment or userinfo | `<HIS_ORIGIN>` | Private HIS detail; keep in protected file only; use the private deployment guide |
| `HIS_USER` | Required | HIS account user name | Non-empty account name | `<HIS_USER>` | Secret operational data; never commit or log |
| `HIS_PASSWORD` | Required | HIS account password | Non-empty password | `<HIS_PASSWORD>` | Secret; keep file mode `600`; never image build arg/label/log |
| `HIS_USER_SID` | Required | Numeric HIS account SID | Numeric string | `<HIS_USER_SID>` | Operational configuration; do not use as public example |
| `BIND_ADDR` | Optional (default `127.0.0.1:8080`) | Internal Axum listener; `start.sh` forces `127.0.0.1:8080` in the container | `IP:port` | `127.0.0.1:8080` | Never publish port `8080`; not needed in the container env file |
| `SITE_HOST` | Optional (default `localhost`; required in production) | Browser/site hostname or IP certificate identity | Hostname or IP literal | `192.168.1.73` | Must match the URL used by clients and the letter generator's `PATIENT_DATA_URL` |
| `HTTPS_PORT` | Optional (default `2828`; required in production) | Container/browser HTTPS port | Integer 1–65535 | `2828` | Match the published pod port |
| `LETTER_API_TOKEN` | Optional (default empty = routes disabled) | Shared bearer token for `POST /api/v1/letter-data` and `POST /api/v1/letter-printout` | 32–256 chars `[A-Za-z0-9_-]`; blank or malformed disables both routes | `<SHARED_TOKEN>` | Must equal letter-generator `PATIENT_DATA_TOKEN`; file mode `600`; never print or commit |
| `CACHE_TTL_SECONDS` | Optional (default `300`) | Bounded RAM cache TTL | Integer 1–86400 | `300` | Cache-only printout fails with Refresh guidance after expiry |
| `CACHE_MAX_PATIENTS` | Optional (default `20`) | Maximum cached patients | Integer 1–10000 | `20` | Bounds memory; no persistent server-side patient database |
| `CACHE_MAX_BYTES` | Optional (default `33554432`) | Maximum cached record bytes | Integer 1–1073741824 | `33554432` | Bounds memory (32 MiB default) |

PatientData validates required `HIS_*` values at startup; missing or invalid required configuration exits the Rust process and stops Caddy. HIS-specific operational details belong in the private PatientData repository. Never place real HIS credentials, actual endpoints or tokens in public documentation, Git, image build arguments, labels, logs or audit evidence.

Verify file permissions after editing:

```sh
stat -c '%a %n' "$HOME/028-clinical-config" "$HOME/028-clinical-certs" \
  "$HOME/028-clinical-config/patientdata.env" \
  "$HOME/028-clinical-config/letter-generator.env"
# Directories must be 700; .env files must be 600.
```

## 5. Direct-IP HTTPS and persistent Caddy CAs

Caddy uses `tls internal` with the site address `https://{$SITE_HOST}:{$HTTPS_PORT}` and persists its local PKI in the `/data` volume (`XDG_DATA_HOME=/data`). On first start each container generates an independent local root CA, intermediate and leaf certificate:

- Public root certificate, verified container path: `/data/caddy/pki/authorities/local/root.crt`
- Private root key (never distribute): `/data/caddy/pki/authorities/local/root.key`
- Intermediate certificate/key: `/data/caddy/pki/authorities/local/intermediate.crt` and `intermediate.key`
- Server leaf certificates are managed automatically by Caddy under `/data/caddy` and renewed automatically.

Only `root.crt` is distributed to clients or mounted as an upstream trust anchor. Never distribute `root.key`, `intermediate.key`, a leaf private key, the `/data/caddy` directory or the whole volume. The persistent volume `028-patientdata-caddy` is attached to `/data` of PatientData and `028-letter-generator-caddy` to `/data` of the letter generator. Preserve these volumes across container replacement and upgrades. Do not copy local-test CA volumes into production; production must generate its own persistent CA material.

To change the deployment IP, update `SITE_HOST` in both environment files, update `PATIENT_DATA_URL` (for example to `https://<new-ip>:2828`) and recreate the pod/containers with the same volumes. No image rebuild is required. The certificate leaf SAN and the browser URL must both use the new IP. If you omit direct PatientData publication and keep PatientData internal-only, use `SITE_HOST=localhost`, `HTTPS_PORT=2828`, omit its `-p` publication and set `PATIENT_DATA_URL=https://localhost:2828`; both containers share the pod network namespace. That alternative makes direct `https://192.168.1.73:2828` browser access unavailable.

## 6. Manual Podman production deployment

Run every command as the deployment user. Use production-specific names distinct from the local test environment: pod `028-clinical`, containers `028-patientdata` and `028-letter-generator`, volumes `028-patientdata-caddy` and `028-letter-generator-caddy`.

### 6.1 Prepare directories, token and images

Complete sections 3 and 4 first. Then verify the two environment files are mode `600` and contain matching `<SHARED_TOKEN>` values without printing the token.

### 6.2 Create persistent CA volumes

```sh
podman volume create 028-patientdata-caddy
podman volume create 028-letter-generator-caddy
```

`podman volume create` prints the volume name if successful. Do not remove or recreate these volumes during routine deployment.

### 6.3 Create the production pod and publish ports

```sh
podman pod create --name 028-clinical \
  -p 192.168.1.73:4000:4000 \
  -p 192.168.1.73:2828:2828
```

The pod publishes only the two HTTPS ports on the production IP. Containers in the pod use no `-p` flag; the pod shares the network namespace. If direct PatientData access is not required, omit `-p 192.168.1.73:2828:2828` and apply the internal-only localhost configuration described in section 5.

### 6.4 Start PatientData first (initialises its CA)

```sh
podman run -d --name 028-patientdata --pod 028-clinical \
  --env-file "$HOME/028-clinical-config/patientdata.env" \
  -v 028-patientdata-caddy:/data:U \
  localhost/028-patientdata:release-021-<PRIVATE_SHORT_SHA>
```

`:U` gives the dedicated `/data` volume the ownership required by PatientData's UID `10001`. Wait for the internal health check and export its public root only after the container has generated it. `podman cp` copies only the named public file; never replace it with `root.key` or a directory:

```sh
until podman cp 028-patientdata:/data/caddy/pki/authorities/local/root.crt \
  "$HOME/028-clinical-certs/patientdata-root-ca.crt" 2>/dev/null; do sleep 1; done
chmod 644 "$HOME/028-clinical-certs/patientdata-root-ca.crt"
```

Verify the public certificate before using it (section 7). Then verify PatientData over trusted HTTPS:

```sh
curl --fail --silent --show-error --connect-timeout 3 --max-time 10 \
  --cacert "$HOME/028-clinical-certs/patientdata-root-ca.crt" \
  https://192.168.1.73:2828/health
# Expected output: ok
```

`GET /health` is the existing non-patient health endpoint; Axum also serves it internally at `127.0.0.1:8080`, which must never be published.

### 6.5 Start the letter generator with the public PatientData root mounted

The certificate file must be readable by the container (mode `644`) and the bind mount must carry the SELinux label option `:ro,Z`. A mode-`600` bind mount or an unlabelled file causes Caddy's CA validation to fail; the container then starts standalone with `{"enabled":false}`. This was verified in the local deployment rehearsal.

```sh
podman run -d --name 028-letter-generator --pod 028-clinical \
  --env-file "$HOME/028-clinical-config/letter-generator.env" \
  -v 028-letter-generator-caddy:/data:U \
  -v "$HOME/028-clinical-certs/patientdata-root-ca.crt:/certs/patientdata-root.crt:ro,Z" \
  ghcr.io/ledokun/028-letter-generator@sha256:<PUBLIC_IMAGE_DIGEST>
# Or use: localhost/028-letter-generator:release-021-<PUBLIC_SHORT_SHA>
```

`PATIENT_DATA_CA_CERT=/certs/patientdata-root.crt` matches the mount destination. The letter generator starts Caddy with its own persistent internal CA in `028-letter-generator-caddy`; no PatientData private key or HIS credential is mounted into it.

### 6.6 Export and verify the letter-generator public root

```sh
until podman cp 028-letter-generator:/data/caddy/pki/authorities/local/root.crt \
  "$HOME/028-clinical-certs/letter-generator-root-ca.crt" 2>/dev/null; do sleep 1; done
chmod 644 "$HOME/028-clinical-certs/letter-generator-root-ca.crt"
```

Verify both certificates and their distinct identities (section 7):

```sh
openssl x509 -in "$HOME/028-clinical-certs/patientdata-root-ca.crt" \
  -noout -subject -issuer -dates -fingerprint -sha256
openssl x509 -in "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  -noout -subject -issuer -dates -fingerprint -sha256
sha256sum "$HOME/028-clinical-certs/patientdata-root-ca.crt" \
  "$HOME/028-clinical-certs/letter-generator-root-ca.crt"
```

The two applications have independent CAs; the two fingerprints will differ. Do not assume one root certifies both services.

### 6.7 Verify services, trusted HTTPS, SAN and upstream integration

Run these from the admin host; they use explicit CA files and never `-k`/insecure verification:

```sh
# PatientData HTTPS health
curl --fail --silent --show-error --connect-timeout 3 --max-time 10 \
  --cacert "$HOME/028-clinical-certs/patientdata-root-ca.crt" \
  https://192.168.1.73:2828/health

# Letter-generator local integration status
curl --fail --silent --show-error --connect-timeout 3 --max-time 10 \
  --cacert "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  https://192.168.1.73:4000/api/v1/patient-data-status
# Expected: {"enabled":true}

# Letter-generator static frontend
curl --fail --silent --show-error --connect-timeout 3 --max-time 10 \
  --cacert "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  -o /dev/null https://192.168.1.73:4000/

# Cache-only upstream probe: proves proxy TLS + token reach PatientData without contacting HIS.
# It uses a synthetic HN and a timestamp that is not in cache. Expected HTTP 409 SNAPSHOT_UNAVAILABLE.
curl --silent --show-error \
  --cacert "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  -o /dev/null -w '%{http_code}\n' \
  -X POST -H 'Origin: https://192.168.1.73:4000' \
  -H 'Content-Type: application/json' \
  -d '{"hn":"1234/65-28","retrieved_at":"2000-01-01T00:00:00Z"}' \
  https://192.168.1.73:4000/api/v1/letter-printout

# Proxied existing static print asset
curl --fail --silent --show-error --connect-timeout 3 --max-time 10 \
  --cacert "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  -o /dev/null https://192.168.1.73:4000/patient-printout/static/print.js
```

The cache-only printout probe must return `409` with `SNAPSHOT_UNAVAILABLE` for a valid-format synthetic HN that is not cached; it never starts a retrieval or contacts the HIS. A `401` means the token differs; `403` means the `Origin` header does not exactly match the configured HTTPS origin; `503 INTEGRATION_DISABLED` means the letter generator is running standalone (check CA mount/permissions and startup log); `502` usually indicates upstream TLS/connection failure.

Verify certificate identity and IP SAN with OpenSSL (repeat for port `2828` with the PatientData CA):

```sh
openssl s_client -connect 192.168.1.73:4000 \
  -verify_ip 192.168.1.73 \
  -CAfile "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  -verify_return_error </dev/null
# Expected in output: Verification: OK and Verify return code: 0 (ok)

openssl s_client -connect 192.168.1.73:2828 \
  -verify_ip 192.168.1.73 \
  -CAfile "$HOME/028-clinical-certs/patientdata-root-ca.crt" \
  -verify_return_error </dev/null
```

Inspect the served leaf SAN if needed:

```sh
openssl s_client -connect 192.168.1.73:4000 -servername 192.168.1.73 -showcerts </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates -ext subjectAltName
```

Expected SAN contains `IP Address:192.168.1.73`. Never verify with `curl -k` or permanently bypass browser certificate warnings.

Verify listeners and exposure:

```sh
podman pod ps
podman ps -a --filter name=028-
# On Linux: ss -lnt should show only 192.168.1.73:4000 and 192.168.1.73:2828;
# 8080 and other internal application ports must not be published.
ss -lnt | grep -E ':(4000|2828|8080)\b' || true
```

Restrict source access to the approved clinical network using the host firewall and network controls; binding to `192.168.1.73` alone does not restrict which clients can connect. Do not modify production firewall rules as part of development verification.

## 7. Certificate export, verification and clinical-PC installation

This section is the mandatory certificate-trust deliverable. Trusting a certificate on a clinical PC does not configure trust inside the server-side letter-generator container; configuring the container's mounted CA does not install trust on any browser.

### 7.1 Which public root certificates are required and where

| Public root certificate | Where it must be trusted | Why |
| --- | --- | --- |
| `letter-generator-root-ca.crt` | Every clinical PC/browser that opens `https://192.168.1.73:4000` | Validates the letter-generator TLS certificate (IP SAN `192.168.1.73`) |
| `patientdata-root-ca.crt` | The **letter-generator container**, via read-only `/certs/patientdata-root.crt` bound to `PATIENT_DATA_CA_CERT` | Validates patient-data upstream HTTPS and authenticates the proxy TLS connection |
| `patientdata-root-ca.crt` | Clinical PC/browsers **only if** they open `https://192.168.1.73:2828` directly | Validates PatientData dashboard/printout direct HTTPS access |
| Either `root.key`, `intermediate.key` or a leaf private key | **Never** distribute to clinical PCs | Private key compromise; keep only in protected Caddy volume |

The two CAs are independent. A client PC that accesses only the letter generator does not need the PatientData root for normal letter editing, although installing both verified roots on clinical PC trust stores is harmless when direct PatientData access is used. The letter-generator container needs the PatientData public root even when no clinical PC ever opens port `2828` directly.

### 7.2 Export only the public root certificates

The verified container path for both Caddy internal CAs is:

```text
/data/caddy/pki/authorities/local/root.crt   Public root certificate (distribute this)
/data/caddy/pki/authorities/local/root.key   Private root key (never distribute)
```

Export commands are already given in sections 6.4 and 6.6. They copy only the named public file to `$HOME/028-clinical-certs/`; they do not export `root.key`, `intermediate.key`, server keys, a directory or a volume. Confirm an exported file is a PEM public certificate and not a private key before distribution:

```sh
grep -q 'BEGIN CERTIFICATE' "$HOME/028-clinical-certs/letter-generator-root-ca.crt"
! grep -q 'PRIVATE KEY' "$HOME/028-clinical-certs/letter-generator-root-ca.crt"
grep -q 'BEGIN CERTIFICATE' "$HOME/028-clinical-certs/patientdata-root-ca.crt"
! grep -q 'PRIVATE KEY' "$HOME/028-clinical-certs/patientdata-root-ca.crt"
```

If the admin copies certificates to removable media or a client-PC deployment share, copy only these two `.crt` files (or one when direct PatientData access is not used) through a trusted administrative channel. Do not ask users to download/trust a certificate from an HTTPS warning page.

### 7.3 Verify certificates before distribution

On the admin host:

```sh
openssl x509 -in "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  -noout -subject -issuer -dates -fingerprint -sha256
openssl x509 -in "$HOME/028-clinical-certs/patientdata-root-ca.crt" \
  -noout -subject -issuer -dates -fingerprint -sha256
sha256sum "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  "$HOME/028-clinical-certs/patientdata-root-ca.crt"
```

Record the SHA-256 certificate fingerprints and file checksums in the protected deployment record. **A certificate fingerprint is not a file checksum:**

- `openssl x509 ... -fingerprint -sha256` hashes the DER-encoded X.509 certificate itself (printed as colon-separated uppercase hex). It identifies the certificate independent of PEM formatting, comments or line endings.
- `sha256sum file.crt` hashes the exact PEM file bytes. Use it to verify that the file transferred to a client is byte-identical to the exported file. A re-saved/reformatted PEM can have a different file checksum while still containing the same certificate fingerprint.

Before distributing or installing, the administrator should compare the fingerprint printed from the exported file with the value recorded when the Caddy volume was first initialised (and confirm the `subject`/`issuer`/`notBefore`/`notAfter` dates). If the fingerprint differs from the recorded production value, stop and determine whether the wrong file or a replaced volume is being used; do not install it until identity is re-established. Installers on client PCs should verify the certificate fingerprint/checksum against the administrator-supplied value before installing.

### 7.4 Windows 10/11 client PCs

Windows steps below are syntax-reviewed only in this Linux environment; they were not executed on a Windows host. Use an elevated account for Local Machine trust.

#### Graphical installation (all Windows 10/11 clients)

1. Obtain the verified public root certificate file (`letter-generator-root-ca.crt`; also `patientdata-root-ca.crt` if direct PatientData access is required) from the administrator through the trusted channel.
2. Open the certificate installation wizard: double-click the `.crt` file in File Explorer, or run `certlm.msc` / `certmgr.msc`. For a `.crt` file, select **Install Certificate**.
3. Select the store location: choose **Local Machine** for machine-wide trust (recommended for shared clinical PCs), or **Current User** for one Windows user profile only. Select **Local Machine** → **Next** and approve the UAC administrator prompt if prompted.
4. Select **Place all certificates in the following store** → **Browse** → **Trusted Root Certification Authorities** → **OK** → **Next** → **Finish**. Do not install into Personal or Intermediate Certification Authorities as a substitute for root trust.
5. Verify the import succeeded (wizard confirmation) and close the wizard. Restart affected browsers (and any running certificate-using applications) if they were open.
6. Open `https://192.168.1.73:4000` in Edge/Chrome (and `https://192.168.1.73:2828` if using direct PatientData access). Confirm there is no certificate warning and the address bar shows trusted HTTPS.
7. Repeat for `patientdata-root-ca.crt` only if the PC accesses PatientData directly. Do not remove or modify unrelated trusted roots.

**Local Machine vs Current User:** Local Machine (`Cert:\LocalMachine\Root`) applies to every user and service on that PC and is the appropriate choice for shared clinical workstations; Current User (`Cert:\CurrentUser\Root`) applies only to that Windows profile. If only one profile is supported, Current User is sufficient for that user but not for other profiles.

#### Administrator command-line installation (elevated Command Prompt or PowerShell)

For Local Machine trust on the computer (run elevated):

```powershell
certutil -addstore -f Root "C:\028-clinical-certs\letter-generator-root-ca.crt"
# If clinical PCs access PatientData directly:
certutil -addstore -f Root "C:\028-clinical-certs\patientdata-root-ca.crt"
```

Or with PowerShell `Import-Certificate` (also elevated for LocalMachine):

```powershell
Import-Certificate -FilePath "C:\028-clinical-certs\letter-generator-root-ca.crt" -CertStoreLocation "Cert:\LocalMachine\Root"
Import-Certificate -FilePath "C:\028-clinical-certs\patientdata-root-ca.crt" -CertStoreLocation "Cert:\LocalMachine\Root"
```

For per-user trust, use a non-elevated Current User command (only if per-user trust is intended):

```powershell
certutil -user -addstore -f Root "C:\028-clinical-certs\letter-generator-root-ca.crt"
Import-Certificate -FilePath "C:\028-clinical-certs\letter-generator-root-ca.crt" -CertStoreLocation "Cert:\CurrentUser\Root"
```

Verification commands:

```powershell
# List Caddy roots in the machine store; verify Subject, Issuer, NotAfter and Thumbprint
Get-ChildItem Cert:\LocalMachine\Root |
  Where-Object { $_.Subject -like '*Caddy Local Authority*' } |
  Format-List Subject,Issuer,NotBefore,NotAfter,Thumbprint

# Same for the current-user store
Get-ChildItem Cert:\CurrentUser\Root |
  Where-Object { $_.Subject -like '*Caddy Local Authority*' } |
  Format-List Subject,Issuer,NotBefore,NotAfter,Thumbprint

# Inspect the certificate file's SHA-256 hash to compare with the recorded fingerprint/checksum
certutil -dump "C:\028-clinical-certs\letter-generator-root-ca.crt" | findstr /I "Cert Hash"
```

Windows `Thumbprint` shown by `Get-ChildItem` is the certificate SHA-1 thumbprint by default; compare the certificate identity using `Subject`, `Issuer`, `NotBefore`, `NotAfter` and the `certutil -dump` SHA-256 value / file checksum with the recorded admin values. Do not remove unrelated trusted roots. Do not use `certutil -delstore` on unrelated certificates.

#### Windows browsers

- **Microsoft Edge** and **Google Chrome** on Windows normally honour the operating-system/enterprise trust store; after installing into Local Machine or Current User `Trusted Root Certification Authorities`, fully restart the browser and reopen the HTTPS URL.
- **Mozilla Firefox** may use its own NSS certificate store depending on version, platform and enterprise configuration. If Firefox alone shows a certificate warning while Edge/Chrome works, use the Firefox Authorities import below (or an organisation-approved enterprise-roots policy). Do not disable certificate validation or permanently bypass the warning.

### 7.5 Firefox-specific trust (all platforms when Firefox does not use the OS store)

1. Open Firefox **Settings**.
2. Go to **Privacy & Security** → **Certificates** → **View Certificates**.
3. Select the **Authorities** tab → **Import…**.
4. Select the verified `letter-generator-root-ca.crt` (and `patientdata-root-ca.crt` only if direct PatientData access is needed).
5. In the trust dialog, enable **Trust this CA to identify websites** (website identification trust) and confirm with **OK**.
6. Restart Firefox and open the production HTTPS URL. Confirm there is no warning and no exception was added.

Where an organisation manages Firefox centrally, the approved enterprise-roots policy/preference can be used instead of per-profile import. Do not set `security.enterprise_roots.enabled` unless your organisation approves it, and never disable certificate validation or instruct users to click through warnings.

### 7.6 Linux client PCs

Use the distribution trust-store commands on each client PC (run as administrator/root). These steps were not executed on a client host in the build environment; only explicit `--cacert`/`openssl -CAfile` verification was runtime-executed.

Debian/Ubuntu-style distributions:

```sh
sudo install -m 0644 letter-generator-root-ca.crt \
  /usr/local/share/ca-certificates/letter-generator-root-ca.crt
sudo update-ca-certificates
# If direct PatientData access is required:
sudo install -m 0644 patientdata-root-ca.crt \
  /usr/local/share/ca-certificates/patientdata-root-ca.crt
sudo update-ca-certificates
```

Fedora/RHEL-style distributions:

```sh
sudo install -m 0644 letter-generator-root-ca.crt \
  /etc/pki/ca-trust/source/anchors/letter-generator-root-ca.crt
sudo update-ca-trust extract
# If direct PatientData access is required:
sudo install -m 0644 patientdata-root-ca.crt \
  /etc/pki/ca-trust/source/anchors/patientdata-root-ca.crt
sudo update-ca-trust extract
```

Verify OS trust on the client with `curl --fail --silent --show-error https://192.168.1.73:4000/api/v1/patient-data-status` (without `--cacert`). Browser-specific limitations: Firefox may use its own NSS store (use the Firefox Authorities import in 7.5); Chromium/Chrome on Linux may use their own NSS store (`~/.pki/nssdb`) rather than the system store depending on distribution/version. If the browser still warns while `curl` works, import the same verified public root into that browser's NSS store (for Firefox use the UI in 7.5; for Chromium/NSS, use the distribution's `certutil` against the relevant profile database) and restart the browser. Do not assume all Linux browsers share one trust store.

### 7.7 macOS client PCs

These steps apply only if macOS clients are supported and were not executed in the Linux build environment (syntax reviewed only). Using Keychain Access (administrator approval required for the System keychain):

1. Double-click the verified `letter-generator-root-ca.crt` (and `patientdata-root-ca.crt` if direct PatientData access is required) in Finder to open Keychain Access.
2. Add the certificate to the **System** keychain (or **login** keychain for a single user), approving the administrator prompt for System.
3. Locate the imported certificate in Keychain Access, open its details, expand **Trust**, and set **When using this certificate** to **Always Trust** (SSL trust). Close and save the change with administrator authorisation.
4. Restart browsers and open the production HTTPS URL; verify no warning appears. If Firefox still warns, use the Firefox Authorities import in 7.5.

Command-line alternative for the System keychain (administrator):

```sh
sudo security add-trusted-cert -d -r trustRoot \
  -k /Library/Keychains/System.keychain /path/to/letter-generator-root-ca.crt
```

Repeat for `patientdata-root-ca.crt` only when needed for direct PatientData access. Do not disable TLS verification in browsers.

### 7.8 Letter-generator upstream TLS trust (server side)

This is separate from client-PC trust. The letter generator trusts the PatientData public root through the existing Caddy configuration, not through the client OS trust store and not through a Rust TLS root setting:

| Item | Verified value |
| --- | --- |
| Required certificate | PatientData public root CA (`patientdata-root-ca.crt`) |
| Host-side file location | `$HOME/028-clinical-certs/patientdata-root-ca.crt` |
| Container-side mount location | `/certs/patientdata-root.crt` |
| Required environment variable | `PATIENT_DATA_CA_CERT=/certs/patientdata-root.crt` (default when omitted) |
| Mount permissions | Read-only plus SELinux private label: `/certs/patientdata-root.crt:ro,Z`; host file mode `644` |
| Expected upstream URL | `PATIENT_DATA_URL=https://192.168.1.73:2828` |
| TLS mechanism | Caddy `reverse_proxy` `transport http { tls_trust_pool file {$PATIENT_DATA_CA_CERT} }`; no `insecure_skip_verify`; letter generator is not a Rust client |
| TLS verification command | `openssl s_client -connect 192.168.1.73:2828 -verify_ip 192.168.1.73 -CAfile "$HOME/028-clinical-certs/patientdata-root-ca.crt" -verify_return_error </dev/null` |
| Application upstream check | Cache-only printout probe in 6.7 returning `409 SNAPSHOT_UNAVAILABLE` with `GET /api/v1/patient-data-status` returning `{"enabled":true}` |

Installing PatientData's root in a Linux system trust store does not automatically configure the Caddy container; the container must have the public PEM mounted read-only at the configured path and `:ro,Z` on SELinux hosts. Conversely, mounting the public root into the container does not configure client browsers. Never mount PatientData's entire Caddy volume, its private keys or its credentials into the letter generator. Do not use `insecure_skip_verify`, `danger_accept_invalid_certs` or `curl -k` as a workaround. PatientData's outbound HIS TLS uses its Rust `reqwest` stack with `rustls` and the image's CA certificates; configure the private HIS endpoint per the private guide and do not disable HIS certificate verification.

### 7.9 Certificate continuity during upgrades

- Caddy automatically manages server leaf certificates. Normal leaf renewal under the same trusted root CA does not require reinstalling the root certificate on every clinical PC.
- The persistent volumes `028-patientdata-caddy` and `028-letter-generator-caddy` hold the root CA material. Preserve them across container stop/remove/recreate and image upgrades.
- Recreating or deleting a CA volume can generate a new root CA. A new root CA changes the certificate fingerprint and requires updating all affected clinical PC trust stores and the letter-generator's mounted PatientData root.
- Before replacing containers, record both public root fingerprints. After replacement, export/inspect the root certificate again (or compare the persisted cert in the same volume) and verify both fingerprints are unchanged before accepting the upgrade. If either changed, stop immediately and restore the original volume/container/image; do not ask users to trust a changed root without investigation.
- If the volume is preserved, client certificate reinstallation is only necessary when the CA root actually changes or a client PC's trust store is rebuilt/reset.

### 7.10 Backup and recovery of persistent CA material

Unlike client distribution, a CA recovery backup may contain private keys (`root.key`, `intermediate.key`). Treat it as highly sensitive:

- Keep backups restricted to authorised administrators, protected against unauthorised access, encrypted or otherwise securely protected, stored outside both repositories and outside ordinary audit archives, and never distributed to clinical PCs.
- Example volume export (contains private keys; immediately encrypt and protect, never include in audit output):

```sh
umask 077
podman volume export 028-patientdata-caddy -o "$HOME/028-patientdata-caddy-secret.tar"
podman volume export 028-letter-generator-caddy -o "$HOME/028-letter-generator-caddy-secret.tar"
# Encrypt with your organisation-approved tool, e.g.:
gpg --symmetric --cipher-algo AES256 "$HOME/028-patientdata-caddy-secret.tar"
gpg --symmetric --cipher-algo AES256 "$HOME/028-letter-generator-caddy-secret.tar"
# Move the encrypted archives to the protected admin backup location and remove the plaintext tars securely.
```

Restoration procedure (only after an approved backup recovery event): stop and remove the affected container, create/import into a fresh volume with the saved tar (using `podman volume create <name>` then `podman volume import <name> <backup.tar>`), start PatientData first, verify its root fingerprint matches the pre-backup value and `/health` works, then start the letter generator and verify its fingerprint and trusted HTTPS. If a production CA is lost without backup, a new root CA is generated on the next start; you must redistribute the new public root to all clinical PCs and replace the letter-generator's mounted PatientData root (and recreate the letter generator), because existing client trust and upstream trust no longer match. Never delete production CA volumes as a routine troubleshooting step.

### 7.11 Certificate troubleshooting

| Symptom | Investigation |
| --- | --- |
| Unknown certificate authority (`ERR_CERT_AUTHORITY_INVALID`, `curl: (60)`) | Verify the correct public root is installed in the client OS store (and Firefox Authorities if used); compare `openssl x509 ... -fingerprint -sha256` on the exported root with the recorded deployment fingerprint and `certutil -store Root`/`Get-ChildItem Cert:\...`. Verify the client URL uses the exact production IP/port; check `curl --cacert <root> ...` separately from system trust. Never disable validation. |
| Certificate name mismatch (`ERR_CERT_COMMON_NAME_INVALID`, `no alternative certificate subject name`) | Verify the accessed URL exactly matches `SITE_HOST`/`HTTPS_PORT` and certificate SAN (`openssl s_client ... -verify_ip 192.168.1.73 -showcerts` → `-ext subjectAltName`). If IP changed, update `SITE_HOST`/`PATIENT_DATA_URL` and recreate pod/containers; no image rebuild. |
| Browser works but upstream request fails (`/api/v1/patient-data-status` false, printout 503/502) | Verify `patientdata-root-ca.crt` is mounted at `/certs/patientdata-root.crt`, mode `644`, mount `:ro,Z`, and `PATIENT_DATA_CA_CERT` matches; inspect `podman logs 028-letter-generator` for "Patient lookup disabled" or Caddy CA permission errors; compare PatientData root fingerprint with mounted file; use `openssl s_client` with the PatientData CA. Ensure token matches server-side. |
| Letter generator works but direct PatientData access fails | Install/verify `patientdata-root-ca.crt` on the client PC; verify `https://192.168.1.73:2828` SAN and that pod publishes `192.168.1.73:2828:2828`. If direct publication was intentionally omitted, use only the letter generator URL. |
| HTTPS stopped working after an upgrade | Compare CA fingerprints before/after; verify both persistent volumes still exist and are mounted at `/data`; inspect `podman ps -a`, `podman logs` and mounts; restore previous image/container/volume if root changed unexpectedly. Do not create a new volume to "fix" it. |
| Certificate expired or not yet valid | Check `openssl x509 -noout -dates` for root and `openssl s_client ... -showcerts | openssl x509 -noout -dates` for leaf; check host/client clock (`timedatectl` on Linux, Windows time settings); Caddy renews leaf certificates automatically; fix clock and restart Caddy/container. |
| Firefox alone shows a warning | Import the verified public root in Firefox Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import and enable website identification trust; restart Firefox. If organisation policy uses enterprise roots, apply policy; never bypass warnings. |
| Connection refused/timeout | Check `podman pod ps`, `podman ps -a --filter name=028-`, `podman pod start 028-clinical`, `podman logs`, `ss -lnt`, and host firewall/network restrictions. Confirm port published on `192.168.1.73`, not only `127.0.0.1`. |
| API authentication failure (`401 UNAUTHORIZED` or `503 INTEGRATION_DISABLED`) | Without printing secret values, compare token hashes from both container environments or protected env files; verify 32–256 chars `[A-Za-z0-9_-]`, same `LETTER_API_TOKEN`/`PATIENT_DATA_TOKEN`; recreate both containers with same volumes. Check Origin header matches exact `https://192.168.1.73:4000`. |
| Letter generator status false (`{"enabled":false}`) | Validate `PATIENT_DATA_URL` is `https://` origin, token valid, CA path readable/mode 644 with `:ro,Z`, Caddy config valid; inspect sanitised `podman logs 028-letter-generator`. |
| Upstream printout probe returns wrong code | `401` token mismatch; `403` Origin mismatch; `409 SNAPSHOT_UNAVAILABLE` is expected for an uncached synthetic probe; `503` integration disabled; `502` TLS/upstream connection. Check section 6.7 and logs; never run `letter-data` with a real/fabricated HN against live HIS as a diagnostic. |
| Lookup shows HTTP 200 `partial` | Available verified information was imported; the UI lists safe section warnings, shows **Patient data partially retrieved**, and keeps a compact **Partial data (N)** indicator. Check the affected Labs/Cumulative/Medications dialog; unavailable and partial sections are not verified absence. No deployment action is needed unless the warning persists. |
| Lookup fails with HTTP 502 | Investigate complete upstream failure, gateway/TLS failure, or mandatory registration identity verification failure. Individual lab/medication failures should normally return HTTP 200 `partial` when identity is verified; a 502 with no partial data means the complete retrieval or required identity check failed. Check sanitised PatientData logs and upstream connectivity. |
| Lookup fails with HTTP 504 | Complete retrieval timed out before a verified snapshot could be produced; check HIS responsiveness and retrieval deadlines (20 s per-attempt, 30 s demographics, 90 s full). A partial section timeout can return HTTP 200 partial when other verified sections completed. |
| Lookup fails with HTTP 409 | Patient identity conflict/ambiguous registration (or printout snapshot conflict `SNAPSHOT_UNAVAILABLE`/`SNAPSHOT_CHANGED`). For lookup, verify the HN and HIS registration record; do not bypass identity verification. For printout, use **Refresh** after confirming identity. |
| Failed or partial **Refresh** | A failed Refresh preserves the current confirmed patient session, letter and manual edits and reports the failure; a partial Refresh imports available valid values and retains prior section data with a **Previously retrieved** timestamp when appropriate. Confirm identity and review warnings; do not clear browser storage or recreate containers to “fix” a partial refresh. |

Never recommend disabling TLS verification as a permanent fix. Do not print environment files, tokens, HIS credentials or patient identifiers into logs/tickets.

## 8. Operations

### 8.1 First deployment checklist

- [ ] Prepare production host: verify identity, Podman/rootless prerequisites, host firewall scope and read-only listeners/ports.
- [ ] Obtain verified application images: public GHCR digest or local public build from verified SHA; private PatientData native build from verified private SHA. Record image tags, IDs/digests and revision labels.
- [ ] Prepare protected environment files (`patientdata.env`, `letter-generator.env`, mode `600`, directory `700`).
- [ ] Generate the shared API token with `openssl rand -hex 32`; place the same token in both files without printing it to logs.
- [ ] Create persistent CA volumes `028-patientdata-caddy` and `028-letter-generator-caddy`.
- [ ] Create production pod `028-clinical` publishing `192.168.1.73:4000:4000` and (if direct access needed) `192.168.1.73:2828:2828`.
- [ ] Start PatientData (`028-patientdata`) in the pod.
- [ ] Wait for PatientData CA generation and verify trusted HTTPS: export `patientdata-root-ca.crt`, verify fingerprint, `curl --cacert .../health` returns `ok`.
- [ ] Configure letter-generator upstream trust: place the public PatientData root at `$HOME/028-clinical-certs/patientdata-root-ca.crt` mode `644`, mount at `/certs/patientdata-root.crt:ro,Z`, and set `PATIENT_DATA_CA_CERT`.
- [ ] Start letter generator (`028-letter-generator`) in the pod.
- [ ] Wait for letter-generator CA generation, export `letter-generator-root-ca.crt`, verify fingerprint, verify `https://192.168.1.73:4000/api/v1/patient-data-status` returns `{"enabled":true}` and `POST /api/v1/letter-printout` cache-only probe returns `409 SNAPSHOT_UNAVAILABLE`.
- [ ] Install required public root certificates on clinical PCs (`letter-generator-root-ca.crt` for all; `patientdata-root-ca.crt` only for PCs using direct PatientData access), using section 7.
- [ ] Verify browser access to `https://192.168.1.73:4000` (and `https://192.168.1.73:2828` if used) with no certificate warning.
- [ ] Perform an owner-authorised patient acceptance test from a clinical PC (owner/clinician only; not an automated agent): retrieve a real patient, confirm identity, verify automatic laboratory field population, insert ordinary and cumulative laboratory tables, insert medication table, render **Print patient summary** from cache, preview/export PDF.
- [ ] Verify **Cumulative labs** investigation/date/preview scrollbars and `Print patient summary` label/order in the production UI.
- [ ] Record deployed image digests and both CA fingerprints in the protected release record; keep rollback images and CA volumes.

### 8.2 Start, stop, restart, status and logs

```sh
# Start/stop the whole production pod (starts/stops both applications and infra)
podman pod start 028-clinical
podman pod stop 028-clinical

# Start/stop individual containers when the pod is already running
podman start 028-patientdata 028-letter-generator
podman stop 028-letter-generator 028-patientdata

# Restart PatientData only (verify trusted /health afterwards)
podman restart 028-patientdata

# Restart the letter generator only (verify status and upstream probe afterwards)
podman restart 028-letter-generator

# Status
podman pod ps
podman ps -a --filter name=028-

# Sanitised logs (do not copy tokens/patient identifiers)
podman logs --tail 100 028-patientdata
podman logs --tail 100 028-letter-generator

# Health checks
curl --fail --silent --show-error --cacert "$HOME/028-clinical-certs/patientdata-root-ca.crt" \
  https://192.168.1.73:2828/health
curl --fail --silent --show-error --cacert "$HOME/028-clinical-certs/letter-generator-root-ca.crt" \
  https://192.168.1.73:4000/api/v1/patient-data-status
```

When restarting for maintenance, start PatientData first and verify `/health`, then start the letter generator. Stop the letter generator first to avoid avoidable transient upstream errors.

### 8.3 Upgrade procedure

1. Record currently deployed image references/IDs and revision labels:
   ```sh
   podman inspect 028-letter-generator --format '{{.ImageName}} {{.Image}} {{json .Config.Labels}}'
   podman inspect 028-patientdata --format '{{.ImageName}} {{.Image}} {{json .Config.Labels}}'
   ```
2. Record current public root fingerprints using `openssl x509 ... -fingerprint -sha256` on the exported certificates (or re-export to a temporary admin file and compare; never export private keys).
3. Obtain verified replacement images from the final `main` revisions / immutable digests and record their image IDs and provenance.
4. Verify both application versions' compatibility (API contract/schema version); for coordinated releases update both together. Audit 023 is a coordinated pair: PatientData adds safe section-specific warnings and the letter generator consumes/isolates partial snapshots, retains warnings and preserves Refresh state. Deploy both immutable images from the same Audit 023 release pair; roll both back together if needed. The API remains `schema_version: 1` and no new environment variables are required, so existing protected configuration and CA volumes are preserved.
5. Preserve protected configuration files and persistent CA volumes; do not delete or rename them.
6. Stop and replace only the intended containers (keep pod and volumes):
   ```sh
   podman stop 028-letter-generator 028-patientdata
   podman rm 028-letter-generator 028-patientdata
   # Start replacement PatientData first
   podman run -d --name 028-patientdata --pod 028-clinical \
     --env-file "$HOME/028-clinical-config/patientdata.env" \
     -v 028-patientdata-caddy:/data:U \
     localhost/028-patientdata:release-021-<PRIVATE_SHORT_SHA>
   ```
7. Wait for PatientData health and verify trusted HTTPS; re-export/inspect the public root fingerprint and compare it with the pre-upgrade value. It must be unchanged.
8. Start replacement letter generator:
   ```sh
   podman run -d --name 028-letter-generator --pod 028-clinical \
     --env-file "$HOME/028-clinical-config/letter-generator.env" \
     -v 028-letter-generator-caddy:/data:U \
     -v "$HOME/028-clinical-certs/patientdata-root-ca.crt:/certs/patientdata-root.crt:ro,Z" \
     ghcr.io/ledokun/028-letter-generator@sha256:<PUBLIC_IMAGE_DIGEST>
   ```
9. Verify trusted HTTPS, `{"enabled":true}`, upstream printout probe `409 SNAPSHOT_UNAVAILABLE`, proxied static print asset `200`, and served frontend assets (HTML/JS/CSS names/hashes from the release manifest; use trusted `curl --cacert`).
10. Verify both CA fingerprints remain unchanged. If either changed unexpectedly, stop and restore the previous container/volume state before proceeding.
11. Perform owner/clinician acceptance testing on a clinical PC. Do not clear browser IndexedDB or browser-local custom templates during routine upgrades. Do not remove CA volumes.

### 8.4 Rollback procedure

Keep the previous verified compatible image references (for example Audit 020 `localhost/028-letter-generator:test-020-...` and `localhost/028-patientdata:test-020-...`, or your recorded release images) and do not rely only on a mutable `latest` tag as the rollback reference. Preserve environment files and both `/data` volumes. If an API contract changed between versions, roll back PatientData and the letter generator together.

```sh
# 1. Record the failed image references and CA fingerprints for incident evidence.
# 2. Stop and remove the current containers only; keep pod, volumes and env files.
podman stop 028-letter-generator 028-patientdata
podman rm 028-letter-generator 028-patientdata

# 3. Start the previous PatientData image with the same env file and CA volume.
podman run -d --name 028-patientdata --pod 028-clinical \
  --env-file "$HOME/028-clinical-config/patientdata.env" \
  -v 028-patientdata-caddy:/data:U \
  <PREVIOUS_PATIENTDATA_IMAGE>

# 4. Verify PatientData /health and unchanged public root fingerprint.

# 5. Start the previous letter-generator image with the same env file, CA volume and PatientData root mount.
podman run -d --name 028-letter-generator --pod 028-clinical \
  --env-file "$HOME/028-clinical-config/letter-generator.env" \
  -v 028-letter-generator-caddy:/data:U \
  -v "$HOME/028-clinical-certs/patientdata-root-ca.crt:/certs/patientdata-root.crt:ro,Z" \
  <PREVIOUS_LETTER_GENERATOR_IMAGE>

# 6. Verify trusted HTTPS, status enabled, upstream probe 409 and unchanged CA fingerprints.
```

Rollback does not require Git history rewriting and must not remove persistent CA volumes. If the previous container was retained stopped as a backup, ensure it is not competing for ports and set its restart policy consistently before starting the replacement.

### 8.5 Troubleshooting beyond certificates

| Symptom | Investigation |
| --- | --- |
| Page shows `INTEGRATION_DISABLED` (HTTP 503) | Letter generator is in standalone mode: verify `PATIENT_DATA_URL`, `PATIENT_DATA_TOKEN` valid length/charset, mounted `PATIENT_DATA_CA_CERT` exists/readable mode 644 with `:ro,Z`, and Caddy startup logs. |
| Browser lookup fails but `curl` from admin works | Verify clinical PC trust installation (section 7), exact URL/IP/port and network access; check browser console for same-origin/CSP errors; do not bypass TLS. |
| Print patient summary returns Refresh guidance | The cached PatientData snapshot expired, changed or is unavailable (HTTP 409). Use **Refresh** in the letter generator after confirming patient identity; no extra HIS scrape is performed by printout. |
| Cumulative preview has a wide-table warning | Six or more dates selected; reduce selected dates to five or fewer before insertion. Scrollbars in the dialog are native; horizontal/vertical preview scrolling appears when content overflows. |
| Custom templates appear missing after changing URL/IP/port/browser | Browser IndexedDB is origin-specific. Export custom templates from the old origin (**Templates → Export Template**) before changing origins, then import them at the new origin. Do not clear browser storage routinely. |
| Container exits at startup | Inspect `podman logs 028-patientdata` / `028-letter-generator`; PatientData exits 1 if required HIS config is invalid or missing; check configuration variable names/values without printing secrets. |
| Local resource pressure / cache | PatientData uses bounded RAM defaults `CACHE_TTL_SECONDS=300`, `CACHE_MAX_PATIENTS=20`, `CACHE_MAX_BYTES=33554432`; keep bounds configured and restart containers with same env/volumes if changed. |

## 9. Browser-local custom templates and origin changes

Custom templates are stored only in browser-local IndexedDB and are patient-free. That storage is scoped to the exact application origin: scheme, host/IP, port, browser and browser profile. Moving from localhost testing (`https://localhost:4000`) or a temporary IP to the production origin (`https://192.168.1.73:4000`) creates a different browser storage origin, so custom templates created under one origin are not visible under another. Export custom templates from the **Templates** menu (Export Template, flat JSON) before changing origins, browser profiles or moving to production, and import them through **Templates → Import Template** on the intended origin. Built-in templates are immutable and need no export. There is no server-side template storage. Do not clear browser storage as a routine troubleshooting step; preserve existing browser IndexedDB contents during upgrades.

## 10. Security and privacy operational notes

- Deploy on the restricted clinical network only; restrict host ports/firewall to intended authorised clients; never publish PatientData internal port `8080`.
- Use trusted HTTPS with the persistent Caddy internal CAs; distribute only public root certificates; protect CA private keys and encrypted backups.
- Keep the shared API token mandatory and server-side only; rotate by changing both env files and recreating both containers with the same volumes. Never expose the token to browser JavaScript, URLs, logs or Git.
- HIS integration is read-only; no HIS write-back and no clinical-note import. PatientData does not expose raw memos/comments/notes through the integration API.
- PatientData uses its existing bounded RAM cache; there is no persistent server-side patient database. **Print patient summary**/printout is cache-only, binds to the confirmed HN and cached snapshot timestamp, returns `no-store`, and never performs an additional HIS scrape.
- Patient data responses use no-store; downloaded/exported patient PDFs and summaries must be protected like clinical records on clinical PCs.
- Custom templates are browser-local and patient-free; inserted patient tables are rejected when saving templates. Do not store credentials, tokens or patient data in templates, repositories, image builds or audit archives.
- Keep environment files mode `600` and directories mode `700`; do not include protected runtime files, CA private keys or actual credentials in repositories, images or support tickets. Never log raw tokens, patient identifiers or clinical notes.

## 11. Local integration testing arrangement

The existing local test environment uses a shared-network-namespace pod with loopback-only publication:

```sh
podman pod create --name 028-clinical-test \
  -p 127.0.0.1:4000:4000 -p 127.0.0.1:2828:2828
# Start PatientData in the pod with SITE_HOST=localhost, HTTPS_PORT=2828,
# its own persistent test CA volume mounted at /data:U, and no container -p.
# Export its public root to <root.crt>, chmod 644, then start the letter generator
# in the same pod with SITE_HOST=localhost, HTTPS_PORT=4000,
# PATIENT_DATA_URL=https://localhost:2828, PATIENT_DATA_CA_CERT=/certs/patientdata-root.crt,
# its own CA volume at /data:U, and:
#   -v "$PWD/patientdata-root.crt:/certs/patientdata-root.crt:ro,Z"
```

Use separate test CA volumes and test container names; never copy test CA volumes or test configuration into production. Keep publication loopback-only for local tests and verify with `python`/`ss`/`podman ps`; do not expose test ports to the LAN. In ordinary Podman networking, container-local `localhost` is not another container; use the provider's published HTTPS origin with matching certificate identity, without host networking. The accepted local test URLs are `https://localhost:4000` and `https://localhost:2828`.

## 12. Build and regression checks

For development verification of the public letter generator:

```sh
npm ci
npm audit
npm run build
npm test
npx playwright install chromium firefox
npm run test:browser
npm run test:pdf
```

Poppler (`pdfinfo`, `pdftotext`, `pdftoppm`) and Python 3 are required for PDF checks; tests use synthetic fixtures only and never query the live HIS. PatientData regression commands (`cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked`, `npm test`, `npm run test:browser`) are documented in the private repository. Audit 023 updates PatientData's partial-retrieval warning response and tests, so deploy both applications as the compatible Audit 023 release pair and preserve the existing CA volumes/configuration.

## 13. Related documentation

- [Generic version 1 provider API](patient-data-api.md)
- [README](../README.md)
- Companion private PatientData repository README: HIS environment variables, private image build, PatientData API/health and private deployment specifics. Keep private HIS details there; this public guide intentionally uses placeholders only.
