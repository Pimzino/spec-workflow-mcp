#!/bin/bash
# Starts the domain controller for the tests in a container, and waits until it answers.
# Usage: start-domain-controller.sh <folder for ca.pem> [more options for docker run]
set -euo pipefail
out=$1
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
docker run --detach --name spec-workflow-dc --hostname dc1 --privileged --volume "$here:/helpers:ro" --volume "$out:/out" "${@:2}" \
  debian:trixie-20261218-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 \
  bash -c 'bash /helpers/domain-controller.sh /out && exec samba --foreground --no-process-group'
for _ in $(seq 90); do
  if docker exec spec-workflow-dc openssl s_client -connect localhost:636 -CAfile /tls/ca.pem -verify_return_error < /dev/null > /dev/null 2>&1; then exit 0; fi
  sleep 2
done
docker logs --tail 60 spec-workflow-dc
exit 1
