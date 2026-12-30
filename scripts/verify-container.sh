#!/usr/bin/env bash
set -euo pipefail
# Only synthetic requests; never use production credentials or deploy this mock.
work=$(mktemp -d)
network="bank-ui-smoke-$$"
backend="bank-ui-mock-$$"
frontend="bank-ui-smoke-$$"
cleanup() {
 docker rm -f "$frontend" "$backend" >/dev/null 2>&1 || true
 docker network rm "$network" >/dev/null 2>&1 || true
 rm -rf "$work"
}
trap cleanup EXIT
trap 'echo "Gateway smoke test failed at line $LINENO"; if [[ -f "$work/headers" ]]; then cat "$work/headers"; fi; docker logs "$frontend" 2>&1 | tail -20 || true; docker logs "$backend" 2>&1 | tail -20 || true' ERR
set -E
cat > "$work/mock.conf" <<'NGINX'
server {
 listen 8080;
 location /api/probe {
  add_header Cache-Control "public, max-age=3600" always;
  add_header Expires "Wed, 01 Jan 2030 00:00:00 GMT" always;
  default_type text/plain;
  return 200 "$request_method|$http_authorization|$http_idempotency_key|$http_forwarded|$http_x_forwarded_for|$http_x_real_ip";
 }
 location /api/denied { return 403; }
 location /api/bad { return 500; }
}
NGINX
chmod 755 "$work"
chmod 644 "$work/mock.conf"
docker network create "$network" >/dev/null
# Reuse the already-built frontend image as a disposable HTTP fixture.
docker run --detach --name "$backend" --network "$network" --network-alias backend \
 --mount "type=bind,src=$work/mock.conf,dst=/etc/nginx/conf.d/default.conf,readonly" \
 bank-frontend:test >/dev/null
docker run --detach --name "$frontend" --network "$network" -p 127.0.0.1::8080 bank-frontend:test >/dev/null
port=$(docker port "$frontend" 8080/tcp | sed -n 's/^127\.0\.0\.1://p')
[[ "$port" =~ ^[0-9]+$ ]]
base="http://127.0.0.1:$port"
ready=false
for i in $(seq 1 30); do
 if curl -fsS --max-time 2 "$base/healthz" > "$work/health" 2>/dev/null; then ready=true; break; fi
 sleep 1
done
[[ "$ready" == true ]]
grep -qx ok "$work/health"
fetch() {
 local path="$1" expected="$2"; shift 2
 local code
 code=$(curl -sS --max-time 10 -D "$work/headers" -o "$work/body" -w '%{http_code}' "$@" "$base$path")
 if ! [[ "$code" =~ ^($expected)$ ]]; then echo "Unexpected HTTP $code for $path (expected $expected)"; return 1; fi
 grep -qi '^X-Content-Type-Options: nosniff' "$work/headers"
 grep -qi '^X-Frame-Options: DENY' "$work/headers"
 grep -qi '^Content-Security-Policy:.*frame-ancestors' "$work/headers"
}
no_store() {
 [[ "$(grep -ic '^Cache-Control:' "$work/headers")" == 1 ]]
 grep -qi '^Cache-Control: no-store' "$work/headers"
}
fetch / 200
no_store
cp "$work/body" "$work/index"
asset=$(grep -oE '/assets/[^" ]+\.js' "$work/index" | head -n 1)
[[ -n "$asset" ]]
fetch '/accounts/123456789012?marker=synthetic-query-628' 200 -H 'Referer: https://example.invalid/synthetic-referer-628' -H 'User-Agent: synthetic-agent-628'
no_store
cmp "$work/body" "$work/index"
fetch "$asset" 200
grep -qi '^Cache-Control: public, max-age=31536000, immutable' "$work/headers"
fetch /assets/missing-abcdefgh.js 404
no_store
fetch /api 404
no_store
fetch /api/probe 200 -X POST -H 'Authorization: Bearer synthetic-only' -H 'Idempotency-Key: synthetic-test' -H 'Forwarded: for=spoof' -H 'X-Forwarded-For: spoof' -H 'X-Real-IP: spoof'
no_store
[[ "$(cat "$work/body")" == 'POST|Bearer synthetic-only|synthetic-test|||' ]]
! grep -qi '^Expires:' "$work/headers"
fetch /api/denied 403
no_store
fetch /api/bad 500
no_store
docker stop "$backend" >/dev/null
fetch /api/probe "502|504"
no_store
docker logs "$frontend" > "$work/gateway.log" 2>&1
grep -q 'bank_gateway status=200 bytes=' "$work/gateway.log"
if grep -Eq '123456789012|synthetic-(query|referer|agent)-628|synthetic-only|synthetic-test' "$work/gateway.log"; then
  echo "Unexpected synthetic request data in gateway logs"
  exit 1
fi
echo "GATEWAY_LOG_VERIFIED aggregateOnly=true"
echo "FRONTEND_CONTAINER_VERIFIED spaNoStore=true assetsImmutable=true apiNoStore=true authAndIdempotencyForwarded=true spoofedForwardingRemoved=true upstreamFailureNoStore=true"
