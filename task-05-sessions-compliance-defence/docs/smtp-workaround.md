# SMTP Direct-IP Routing & TLS Workaround Note

## 1. Local Workaround Context
During local development in this environment, Node.js / Nodemailer hostname lookups for `smtp.gmail.com` encountered an `EDNS` lookup failure, even though the host resolved cleanly through the OS network layer.

To allow local development and testing to proceed without disabling security, a direct-IP routing mechanism was implemented:
- `SMTP_CONNECT_HOST`: Connects the underlying TCP socket directly to Gmail's verified IP address on port 465.
- `SMTP_TLS_SERVERNAME`: Explicitly sets the TLS Server Name Indication (SNI) to `smtp.gmail.com`.

## 2. TLS Security & Certificate Validation
Certificate validation is **strictly preserved**:
- `rejectUnauthorized: false` is never used.
- Because `tls.servername` is explicitly set to `smtp.gmail.com`, the TLS handshake matches the certificate presented by Google for `smtp.gmail.com`.
- Traffic is encrypted over TLS from socket initialization (port 465, `secure: true`), preventing plaintext exposure.

## 3. Production Deployment Constraints
- **Dynamic IP Addresses:** Gmail's IPv4 endpoints are dynamic and subject to change without notice by Google infrastructure. Hardcoding an IP address in `.env` is only a local development workaround.
- **Production Standard:** Production deployments must run in a containerized or cloud environment with stable DNS resolution, configuring `SMTP_HOST=smtp.gmail.com` without `SMTP_CONNECT_HOST`.
