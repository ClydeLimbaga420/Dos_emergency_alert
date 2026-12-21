"""Create a self-signed HTTPS certificate for the server (no OpenSSL needed).

Usage:  python make_cert.py 192.168.10.10 10.10.0.2 dos-server
Pass every IP address and host name that phones/computers will use to reach the server.
Writes certs/server.crt and certs/server.key, enables HTTPS in .env, and prints the
SHA-256 fingerprint (the Android app can pin it so no certificate install is needed).
"""
import ipaddress
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID


def main(names: list[str]) -> int:
    if not names:
        names = ["localhost", "127.0.0.1"]
    names = list(dict.fromkeys(["localhost", "127.0.0.1", *names]))

    sans = []
    for n in names:
        try:
            sans.append(x509.IPAddress(ipaddress.ip_address(n)))
        except ValueError:
            sans.append(x509.DNSName(n))

    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([
        x509.NameAttribute(NameOID.COMMON_NAME, "DOS EMERGENCY Server"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Barangay Poblacion Dos"),
    ])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=825))
        .add_extension(x509.SubjectAlternativeName(sans), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .sign(key, hashes.SHA256())
    )

    certs = Path("certs")
    certs.mkdir(exist_ok=True)
    (certs / "server.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (certs / "server.key").write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.TraditionalOpenSSL,
            serialization.NoEncryption(),
        )
    )

    env = Path(".env")
    if env.exists():
        lines = [l for l in env.read_text(encoding="utf-8").splitlines() if not l.startswith(("SSL_CERTFILE=", "SSL_KEYFILE="))]
        lines += ["SSL_CERTFILE=certs/server.crt", "SSL_KEYFILE=certs/server.key"]
        env.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print("HTTPS enabled in .env")

    fingerprint = ":".join(f"{b:02X}" for b in cert.fingerprint(hashes.SHA256()))
    print("Certificate valid for:", ", ".join(names))
    print("Valid until:", cert.not_valid_after_utc.date())
    print("SHA-256 fingerprint (for the Android app):")
    print(fingerprint)
    print("\nRestart the server and open https://<address>:8000 (accept the warning once on computers).")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
