# Deployment

The current live installation and update procedure are documented in ../../docs/DEPLOYMENT.md.

`deploy-caddy.py` is the first-install script for the existing Hoster VPS. It deliberately refuses to run when `/opt/one-standart` already exists; do not use it to update the live deployment. It preserves the existing ERP/Qaz Caddy configuration, validates the new configuration and checks the existing sites before and after reload.

For a fresh installation, first build the portable release, prepare the ZIP named in `manifest.json`, and update its SHA-256 and file count. The release ZIP is generated and is not committed to Git. Review the actual server configuration before using the script. No SSH credentials are included.

For routine updates, create a new release directory and switch the `www/current` symlink as described in the deployment document. Do not restart or recreate ERP services.
