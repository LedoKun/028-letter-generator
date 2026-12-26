#!/bin/sh
set -eu

matches() {
    [ "$(printf '%s' "$1" | wc -l)" -eq 0 ] &&
        printf '%s\n' "$1" | grep -Eq "$2"
}

host='([A-Za-z0-9][A-Za-z0-9.-]*|\[[0-9A-Fa-f:.]+\])'
port='[1-9][0-9]{0,4}'
: "${SITE_HOST:=localhost}" "${HTTPS_PORT:=4000}"

if ! matches "$SITE_HOST" "^${host}$" ||
   ! matches "$HTTPS_PORT" "^${port}$" || [ "$HTTPS_PORT" -gt 65535 ]; then
    echo "Invalid SITE_HOST or HTTPS_PORT" >&2
    exit 64
fi

SITE_ORIGIN="https://$SITE_HOST"
[ "$HTTPS_PORT" -eq 443 ] || SITE_ORIGIN="$SITE_ORIGIN:$HTTPS_PORT"
SITE_TLS_NAME=$(printf '%s' "$SITE_HOST" | tr -d '[]')
PATIENT_DATA_PROFILE=patient_data_disabled
export SITE_HOST HTTPS_PORT SITE_ORIGIN SITE_TLS_NAME PATIENT_DATA_PROFILE

if [ -n "${PATIENT_DATA_URL:-}" ]; then
    : "${PATIENT_DATA_CA_CERT:=/certs/patientdata-root.crt}"
    export PATIENT_DATA_CA_CERT
    token=${PATIENT_DATA_TOKEN:-}
    if matches "$PATIENT_DATA_URL" "^https://${host}(:${port})?$" &&
       [ "${#token}" -ge 32 ] && [ "${#token}" -le 256 ] &&
       matches "$token" '^[A-Za-z0-9_-]+$' &&
       matches "$PATIENT_DATA_CA_CERT" '^/[A-Za-z0-9_./-]+$' &&
       [ -f "$PATIENT_DATA_CA_CERT" ] && [ -r "$PATIENT_DATA_CA_CERT" ]; then
        PATIENT_DATA_PROFILE=patient_data_enabled
        if ! caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
            PATIENT_DATA_PROFILE=patient_data_disabled
        fi
    fi
    if [ "$PATIENT_DATA_PROFILE" = patient_data_disabled ]; then
        echo "Patient lookup disabled because upstream configuration or CA validation failed" >&2
    fi
fi

exec caddy run --config /etc/caddy/Caddyfile
