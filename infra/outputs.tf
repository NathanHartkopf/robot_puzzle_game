output "vpc_id" {
  description = "Enigmachina VPC UUID."
  value       = digitalocean_vpc.enigmachina.id
}

output "vpc_ip_range" {
  description = "Private CIDR for the Enigmachina VPC."
  value       = digitalocean_vpc.enigmachina.ip_range
}

output "edge_droplet_id" {
  description = "Micro edge droplet ID."
  value       = digitalocean_droplet.edge.id
}

output "edge_private_ip" {
  description = "Droplet private IP inside the Enigmachina VPC."
  value       = digitalocean_droplet.edge.ipv4_address_private
}

output "edge_public_ip" {
  description = "Droplet ephemeral public IPv4 (prefer floating_ip for DNS)."
  value       = digitalocean_droplet.edge.ipv4_address
}

output "floating_ip" {
  description = "Stable public IPv4 for cam DNS (cutover from robot-cam.nathanh.app)."
  value       = digitalocean_floating_ip.edge.ip_address
}

output "cam_fqdn" {
  description = "Planned public hostname for cam + drive edge."
  value       = local.cam_fqdn
}

output "legacy_nathanh_host" {
  description = "Current shared host to drain after cutover."
  value       = "robot-cam.nathanh.app"
}

output "vite_urls_after_cutover" {
  description = "Env values to set on Vercel / .env.local after DNS points at floating_ip."
  value = {
    VITE_LIVE_CAM_URL    = "https://${local.cam_fqdn}/api/stream.mjpeg?src=robot_TOKEN"
    VITE_ROBOT_DRIVE_URL = "https://${local.cam_fqdn}/robot/drive"
  }
}
