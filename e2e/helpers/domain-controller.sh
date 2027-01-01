#!/bin/bash
# Makes this computer a Samba domain controller for the tests. Its passwords are public, so never use it for anything else.
# Needs root on Debian 13, in a container or a virtual machine. Usage: domain-controller.sh <folder for ca.pem>
set -euo pipefail
out=$1
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy --no-install-recommends samba-ad-dc samba-ad-provision samba-dsdb-modules samba-vfs-modules winbind krb5-user openssl ldb-tools attr

mkdir -p /tls "$out"
cd /tls
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Corp Test Root CA" -keyout ca.key -out ca.pem -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"
openssl req -newkey rsa:2048 -nodes -subj "/CN=dc1.corp.example" -keyout dc.key -out dc.csr
openssl x509 -req -in dc.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 365 -out dc.pem -extfile <(printf 'subjectAltName=DNS:dc1.corp.example,DNS:dc2.corp.example\nextendedKeyUsage=serverAuth\n')
chmod 600 dc.key

rm -f /etc/samba/smb.conf
# Without the time in which an old password still works, so that the tests know which one counts
samba-tool domain provision --realm=CORP.EXAMPLE --domain=CORP --server-role=dc --dns-backend=SAMBA_INTERNAL --adminpass='Adm1n-Test-Passw0rd' --host-name=dc1 \
  --option="tls certfile = /tls/dc.pem" --option="tls keyfile = /tls/dc.key" --option="tls cafile = /tls/ca.pem" --option="old password allowed period = 0"
samba-tool domain passwordsettings set --min-pwd-age=0 --account-lockout-threshold=10 --account-lockout-duration=30 --reset-account-lockout-after=30
install -m 644 ca.pem "$out/ca.pem"
