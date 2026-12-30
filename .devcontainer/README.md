# Devcontainer readme
This directory allows you to develop your adapter in a dedicated Docker container. To get started and for requirements, please read the getting started section at https://code.visualstudio.com/docs/remote/containers#_getting-started

Once you're done with that, VSCode will prompt you to reopen the adapter directory in a container. This takes a while. Afterward, you can access the admin UI by the forwarded port **Ports** panel in VS Code. 

1. Open the **Ports** panel in VS Code (look for the "Ports" tab in the bottom panel or use the Command Palette with `Ctrl+Shift+P` and search for "Ports: Focus on Ports View").
2. Locate the forwarded port for the admin UI (usually dynamically assigned).
3. Click the link in the **Ports** panel to open the admin UI in your browser.

By default, the admin UI is available at `http://localhost:<forwarded-port>`.
To change the port, edit `devcontainer.json` to have a different `forwardPorts` configuration for `nginx`.

The devcontainer also starts one [BSB-LAN simulator](../tools/bsblan-simulator/README.md).
Configure the adapter address as `bsblan-simulator:8081`. Open the **BSB-LAN simulator**
Ports entry for its dashboard. Container ports stay fixed; host ports are assigned
dynamically. To find the Docker host port, run
`docker compose -f .devcontainer/docker-compose.yml port bsblan-simulator 8080`.
Switch between firmware 2.2.1 and 5.1 there without adding another service.

The simulator starts with firmware **5.1**, and post-create setup selects it as the
adapter target. To switch targets, edit `BSB_TARGET=simulator` or `BSB_TARGET=real`
in `.devcontainer/scripts/.env` (see `.env.example`), then run inside the devcontainer:

```sh
sh .devcontainer/scripts/postcreate_ext.sh
iob restart bsblan.0
```

You can also pass `simulator` or `real` to the script for a one-time override.
Real hardware uses `BSB_IP`, `BSB_USER` and `BSB_PASSWORD`; selecting the simulator
clears those credentials from the adapter configuration.
