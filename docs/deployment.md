# Podman deployment

Deploy and verify with synthetic data before enabling the clinical provider. Restrict both published listeners to the approved clinical network. The shared bearer token authenticates the proxy to the provider. It does not identify the clinician.

## Build and configure

Build each application from its own repository. The editor build uses its package lock and bundled static assets.

```sh
podman build -t letter-generator .
podman volume create letter-generator-caddy
cp .env.example .env
```

Set `SITE_HOST` in `.env` to the IP address or hostname typed in the browser. Use a bracketed, compressed IPv6 literal where applicable. Set `HTTPS_PORT` to the chosen container listener port. The examples publish the same host port for a consistent browser origin. `LISTEN_IP` in the deployment shell selects the host interface for port publishing. Caddy listens on its container interfaces. Its certificate and route match the configured site identity.

Deploy the provider independently with its own Caddy volume and HTTPS port. Generate a shared token with `openssl rand -hex 32`. Store the value as `PATIENT_DATA_TOKEN` in the editor's runtime environment and as the API token required by the provider. Leave `PATIENT_DATA_URL` empty for standalone operation.

For integration, set `PATIENT_DATA_URL` to the provider's published HTTPS origin on the host. Export its public Caddy root certificate from its own container's `/data/caddy/pki/authorities/local/root.crt` and verify the fingerprint through an authorised operator. Set `PATIENT_DATA_CA_CERT=/certs/patientdata-root.crt`. The PEM file must be readable by the editor container. Mount the public root alone.

```sh
podman run -d --name letter-generator --env-file .env \
  -p "$LISTEN_IP:$HTTPS_PORT:$HTTPS_PORT" \
  -v letter-generator-caddy:/data \
  -v "$PROVIDER_PUBLIC_ROOT:/certs/patientdata-root.crt:ro,Z" letter-generator
```

For standalone operation, omit the certificate mount. Set the shell variables shown in the command before running it. Use Podman's ordinary isolated networking for both containers. The configured upstream address is the host's published HTTPS address.

## Trust and verify

Export the editor's public root and record its SHA-256 fingerprint.

```sh
podman cp letter-generator:/data/caddy/pki/authorities/local/root.crt letter-root.crt
openssl x509 -in letter-root.crt -noout -fingerprint -sha256
curl --cacert letter-root.crt "https://$SITE_HOST:$HTTPS_PORT/api/v1/patient-data-status"
```

Install the editor's public root on authorised workstations through the operating-system root store. Install the provider's public root for direct dashboard access. If Firefox uses a separate store, import each verified public certificate from **Settings → Privacy & Security → Certificates → View Certificates → Authorities**. Use the exact IP or hostname in `SITE_HOST`.

Open the editor over trusted HTTPS. Confirm the service worker installs, an offline letter opens, and PDF Preview works. With a synthetic provider, test verified HN lookup, cancellation, Refresh and Clear Form. Verify the mounted provider root and server identity independently of browser trust. Confirm an incorrect CA and an unauthorised token fail.

## Maintenance

Recreate the affected container when addresses, ports, tokens or certificate mounts change. Keep its original `/data` volume. Verify the new leaf certificate after changing an address. Rotate a shared token in both environments and recreate both containers. Check the published listeners and firewall for any deployment change. Export reusable templates before changing the browser origin.

If the provider is unreachable, verify the published host address from the editor container and inspect the Caddy service logs. If trust fails, check the PEM mount and fingerprint and compare the URL identity with the upstream certificate SAN. A failed provider configuration leaves standalone editing available. [Caddy upstream TLS configuration](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#the-http-transport)
