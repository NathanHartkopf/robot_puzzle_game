# Enigmachina — DigitalOcean micro VPC (planned)

Provisions an **isolated micro-tier VPC** so Enigmachina edge assets can leave the shared **nathanh.app** stack.

## What moves

| Today (nathanh.app) | Planned (this VPC) |
|---------------------|--------------------|
| `robot-cam.nathanh.app` nginx → Mac go2rtc / drive proxy | `cam.${var.domain}` on micro droplet |
| Shared personal VPS / nginx | Dedicated droplet in `enigmachina` VPC |
| DNS A/AAAA on nathanh.app zone | A record → reserved floating IP |

Headscale (`ts.nathanh.app`) can stay on personal infra initially; the cam/drive edge is the first cutover. Optionally point a later `ts` hostname at the same VPC once ready.

## Layout

```
Internet ──► floating IP ──► micro droplet (nginx TLS)
                                │  DO VPC 10.110.0.0/20
                                └── Tailscale/Headscale peer ──► Mac go2rtc :1984
                                                              └── Mac drive proxy :8091
```

## Size / cost posture

- VPC: dedicated, non-default, CIDR `10.110.0.0/20` (does not collide with home LAN `192.168.x` or typical DO defaults)
- Droplet: `s-1vcpu-1gb` (Basic / micro tier)
- Optional: disable backups/monitoring to keep the bill at micro

## Usage (do not apply until cutover)

```bash
cd infra
cp terraform.tfvars.example terraform.tfvars
# set do_token via DIGITALOCEAN_TOKEN or tfvars; set ssh_key_ids / domain
terraform init
terraform plan
# terraform apply   # only when ready to provision
```

### Cutover checklist

1. `terraform apply` — VPC + droplet + firewall + floating IP
2. Install nginx (+ certbot or terminate TLS at Cloudflare) mirroring current `robot-cam` upstreams
3. Peer droplet into Headscale/Tailscale; confirm reachability to Mac `100.64.0.1`
4. DNS: `cam.enigmachina.app` → floating IP (or CNAME via Cloudflare)
5. Flip `VITE_LIVE_CAM_URL` / `VITE_ROBOT_DRIVE_URL` (Vercel + local `.env`)
6. Drain `robot-cam.nathanh.app` after verifying streams + drive

## Auth

Set `DIGITALOCEAN_TOKEN` in the environment (preferred) or `do_token` in `terraform.tfvars` (gitignored via `*.tfvars` except the example).
