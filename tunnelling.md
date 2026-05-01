# Cloudflare Tunnel Setup

This guide walks through exposing a local service (e.g. the Q Remote Lab server) to the public internet using a Cloudflare Tunnel. Follow the steps in order for easy reproducibility.

## Prerequisites

- A domain managed by Cloudflare (DNS records editable in the Cloudflare dashboard).
- A local service running on a known port (referenced below as `<port_number>`).

---

## Step 1: Install Cloudflared and Authenticate

Install `cloudflared` on your system. Pick the command for your platform:

**Linux (Debian/Ubuntu):**

```bash
curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb && sudo dpkg -i cloudflared.deb
```

**macOS (Homebrew):**

```bash
brew install cloudflared
```

**Windows (winget):**

```bash
winget install --id Cloudflare.cloudflared
```

Then authenticate:

```bash
cloudflared tunnel login
```

This will prompt you to authorize in the browser. After authorization, a `cert.pem` file will be downloaded to your system (typically into `~/.cloudflared/`).

---

## Step 2: Create the Tunnel

Run the following command to create a tunnel:

```bash
cloudflared tunnel create <tunnel_name>
```

This will:

- Create a JSON credentials file in the `~/.cloudflared/` directory (we'll reference this in Step 4).
- Return a `tunnel_id` — **copy this**, you'll need it in the next steps.

---

## Step 3: Add a DNS Record for the Tunnel

In your Cloudflare dashboard, add a DNS record pointing your hostname to the tunnel:

| Field  | Value                          |
| ------ | ------------------------------ |
| Host   | `qremotelab`                   |
| Type   | `CNAME`                        |
| Target | `<tunnel_id>.cfargotunnel.com` |

---

## Step 4: Create the Config File

Create a `config.yml` file at `~/.cloudflared/config.yml` with the following content:

```yaml
tunnel: qremotelab
credentials-file: /home/<user>/.cloudflared/<tunnel_id>.json

ingress:
  - hostname: qremotelab.<your_domain>.<your_domain_ext>
    service: http://localhost:<port_number>
  - service: http_status:404
```

Replace:

- `<user>` with your system username.
- `<tunnel_id>` with the ID returned in Step 2.
- `<your_domain>.<your_domain_ext>` with your Cloudflare-managed domain (e.g. `example.com`).
- `<port_number>` with the local port your service is running on.

---

## Step 5: Start the Tunnel

Start the tunnel with:

```bash
cloudflared tunnel run qremotelab
```

Your local service should now be reachable at `https://qremotelab.<your_domain>.<your_domain_ext>`.
