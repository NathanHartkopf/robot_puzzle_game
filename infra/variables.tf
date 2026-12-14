variable "do_token" {
  type        = string
  description = "DigitalOcean API token. Prefer DIGITALOCEAN_TOKEN env instead of committing this."
  default     = ""
  sensitive   = true
}

variable "project_name" {
  type        = string
  description = "Name prefix for Enigmachina DO resources."
  default     = "enigmachina"
}

variable "region" {
  type        = string
  description = "DigitalOcean region slug."
  default     = "nyc3"
}

variable "vpc_ip_range" {
  type        = string
  description = "Private CIDR for the Enigmachina VPC (/16–/28). Keep distinct from nathanh.app / home LAN."
  default     = "10.110.0.0/20"
}

variable "droplet_size" {
  type        = string
  description = "Micro-tier droplet size slug."
  default     = "s-1vcpu-1gb"
}

variable "droplet_image" {
  type        = string
  description = "Droplet image slug."
  default     = "ubuntu-24-04-x64"
}

variable "ssh_key_ids" {
  type        = list(string)
  description = "DigitalOcean SSH key IDs or fingerprints to inject on the edge droplet."
  default     = []
}

variable "domain" {
  type        = string
  description = "Public DNS zone for Enigmachina edge hostnames (planned cutover from *.nathanh.app)."
  default     = "enigmachina.app"
}

variable "cam_hostname" {
  type        = string
  description = "Hostname label for the public cam/drive edge (FQDN = cam_hostname.domain)."
  default     = "cam"
}

variable "manage_dns" {
  type        = bool
  description = "If true, create a DigitalOcean domain record for the cam edge. Set false when DNS stays in Cloudflare/elsewhere."
  default     = false
}

variable "tailscale_auth_key" {
  type        = string
  description = "Optional Tailscale/Headscale auth key baked into cloud-init. Leave empty to join manually."
  default     = ""
  sensitive   = true
}

variable "tags" {
  type        = list(string)
  description = "Tags applied to Enigmachina DO resources."
  default     = ["enigmachina", "edge", "micro"]
}
