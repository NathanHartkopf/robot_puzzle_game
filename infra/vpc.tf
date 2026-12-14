resource "digitalocean_vpc" "enigmachina" {
  name        = "${var.project_name}-vpc"
  region      = var.region
  description = "Isolated micro-tier VPC for Enigmachina (migrating robot-cam / edge off nathanh.app)."
  ip_range    = var.vpc_ip_range
}

resource "digitalocean_project" "enigmachina" {
  name        = var.project_name
  description = "Enigmachina — robot puzzle live drive edge (split from nathanh.app)."
  purpose     = "Web Application"
  environment = "Production"
  resources = [
    digitalocean_droplet.edge.urn,
    digitalocean_floating_ip.edge.urn,
  ]
}
