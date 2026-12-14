provider "digitalocean" {
  token = var.do_token != "" ? var.do_token : null
}
