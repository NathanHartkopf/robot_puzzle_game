locals {
  cam_fqdn = "${var.cam_hostname}.${var.domain}"

  # Minimal bootstrap: refresh packages, install nginx + fail2ban; Tailscale optional.
  # Upstream wiring to Mac go2rtc/drive still mirrors today's robot-cam.nathanh.app nginx.
  edge_user_data = <<-EOT
    #cloud-config
    hostname: ${var.project_name}-edge
    package_update: true
    packages:
      - nginx
      - fail2ban
      - curl
      - ca-certificates
    write_files:
      - path: /etc/nginx/sites-available/enigmachina-cam
        permissions: "0644"
        content: |
          # Planned stand-in for robot-cam.nathanh.app
          # Replace 100.64.0.1 with the Mac Headscale IP once peered.
          server {
            listen 80 default_server;
            server_name ${local.cam_fqdn};

            location /api/ {
              proxy_pass http://100.64.0.1:1984;
              proxy_http_version 1.1;
              proxy_set_header Host $host;
              proxy_set_header X-Real-IP $remote_addr;
              proxy_buffering off;
            }

            location /robot/ {
              proxy_pass http://100.64.0.1:8091/;
              proxy_http_version 1.1;
              proxy_set_header Host $host;
              proxy_set_header X-Real-IP $remote_addr;
            }

            location / {
              return 200 'Enigmachina edge — configure TLS + upstreams\n';
              add_header Content-Type text/plain;
            }
          }
    runcmd:
      - |
        if [ -n "${var.tailscale_auth_key}" ]; then
          curl -fsSL https://tailscale.com/install.sh | sh
          tailscale up --auth-key="${var.tailscale_auth_key}" --hostname="${var.project_name}-edge" --accept-routes
        fi
      - ln -sfn /etc/nginx/sites-available/enigmachina-cam /etc/nginx/sites-enabled/enigmachina-cam
      - rm -f /etc/nginx/sites-enabled/default
      - systemctl enable --now nginx
      - nginx -t && systemctl reload nginx
    final_message: "Enigmachina edge cloud-init finished"
  EOT
}

resource "digitalocean_droplet" "edge" {
  name     = "${var.project_name}-edge"
  region   = var.region
  size     = var.droplet_size
  image    = var.droplet_image
  vpc_uuid = digitalocean_vpc.enigmachina.id

  ssh_keys = var.ssh_key_ids

  ipv6              = true
  monitoring        = false
  backups           = false
  tags              = var.tags
  user_data         = local.edge_user_data
  graceful_shutdown = true

  lifecycle {
    ignore_changes = [user_data]
  }
}

resource "digitalocean_floating_ip" "edge" {
  region = var.region
}

resource "digitalocean_floating_ip_assignment" "edge" {
  ip_address = digitalocean_floating_ip.edge.ip_address
  droplet_id = digitalocean_droplet.edge.id
}
