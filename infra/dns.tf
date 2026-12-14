# Optional DigitalOcean DNS. Prefer Cloudflare (or existing registrar) for enigmachina.app —
# set manage_dns=true only if the zone is hosted on DO.

resource "digitalocean_domain" "enigmachina" {
  count = var.manage_dns ? 1 : 0

  name = var.domain
}

resource "digitalocean_record" "cam" {
  count = var.manage_dns ? 1 : 0

  domain = digitalocean_domain.enigmachina[0].id
  type   = "A"
  name   = var.cam_hostname
  value  = digitalocean_floating_ip.edge.ip_address
  ttl    = 60
}
