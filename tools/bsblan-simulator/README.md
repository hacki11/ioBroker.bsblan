# Local BSB-LAN simulator

One HTTP gateway with firmware profiles **2.2.1-20221101122308** and **5.1**.
Uses Node.js 22+ built-ins; no additional dependencies. The dashboard switches
firmware without restarting the service and controls values, failures and outages.
Only the JSON endpoints used by this adapter are implemented.
`tools/` is excluded from the published adapter package.

## Devcontainer

Run **Dev Containers: Rebuild Container** once. Compose starts one service named
`bsblan-simulator` alongside ioBroker and nginx. The simulator starts in **5.1**
and post-create setup configures ioBroker to use it by default. These settings are
applied automatically; they can also be entered manually:

| Setting | Value |
| --- | --- |
| BSB-LAN host/address | `bsblan-simulator:8081` |
| Username/password | empty |
| Example parameters | `700,710,712,720,8700,8740,8743,20200.1` |

Open the VS Code Ports entry **BSB-LAN simulator**. The dashboard keeps port
8080 inside the environment; Docker assigns an available host port on loopback.
VS Code also selects an available local forwarding port. Use the URL shown in
its Ports panel. To find the port published by Docker, run on the Docker host:

```sh
docker compose -f .devcontainer/docker-compose.yml port bsblan-simulator 8080
```

Open `http://<reported-address>` in your browser. The assigned host port may
change when the container is recreated. Inside the devcontainer, the dashboard
always uses `http://bsblan-simulator:8080`. The adapter connects directly to
`bsblan-simulator:8081` for the device API; that port stays internal.

To rebuild/start just the simulator from the repository root on the Docker host:

```sh
docker compose -f .devcontainer/docker-compose.yml up -d --build bsblan-simulator
```

When joining an already running devcontainer, add `-p NAME` with its existing
Compose project name (shown by `docker compose ls`), so the simulator joins the
same network. Stop it with the same project arguments and `stop bsblan-simulator`.

## Switch ioBroker between simulator and real hardware

Run these inside the ioBroker devcontainer, from the repository root:

```sh
# Configure simulator host and empty credentials.
sh .devcontainer/scripts/postcreate_ext.sh simulator

# Configure the real host and credentials from .env.
sh .devcontainer/scripts/postcreate_ext.sh real

# Restart the adapter after changing its target.
iob restart bsblan.0
```

For persistent selection, copy `.devcontainer/scripts/.env.example` to
`.devcontainer/scripts/.env` if you do not already have that file. Set
`BSB_TARGET=simulator` (default) or `BSB_TARGET=real`. Configure `BSB_IP`, `BSB_USER`
and `BSB_PASSWORD` for the real target. `BSB_IP` is a host/address, optionally with a
port, without `http://`. Quote values containing spaces or `#` in the `.env` file.

The setup reads `.devcontainer/scripts/.env` regardless of the current directory;
root `.env` is accepted as a fallback if the scripts file does not exist. Explicit
process environment variables override the file, and the optional command argument
overrides `BSB_TARGET` for that invocation. Simulator selection always clears the
real credentials. The file is ignored by Git; `.env.example` contains no secrets.
After editing the file, run the script without an argument and restart the adapter:

```sh
sh .devcontainer/scripts/postcreate_ext.sh
iob restart bsblan.0
```

Changing targets does not rebuild containers or change the simulator profile.
The simulator starts in 5.1 after each restart; use its dashboard to select 2.2.1.

## Editing during development

Compose mounts the simulator sources read-only into the container. After editing
files under `public/`, refresh the dashboard (use Ctrl+Shift+R if needed). No image
rebuild or service restart is needed for HTML, CSS, or dashboard JavaScript changes.
For server code, fixtures or profile changes, restart the simulator:

```sh
docker compose -f .devcontainer/docker-compose.yml restart bsblan-simulator
```

To apply the source mount to a container created before it was added, recreate it
once using the existing image, without rebuilding:

```sh
docker compose -f .devcontainer/docker-compose.yml up -d --force-recreate --no-deps bsblan-simulator
```

Use the devcontainer's existing `-p NAME` project argument where applicable.
Changes to the Dockerfile still require an image rebuild. Recreating or restarting
the simulator clears its in-memory settings and log.

## Standalone

```sh
npm run simulator
```

Device: `127.0.0.1:8081`; dashboard: <http://127.0.0.1:8080>.
Configure the adapter address as `127.0.0.1:8081` when it runs on the same host.
A container has its own loopback interface; use Compose for the devcontainer.

| Environment variable | Default |
| --- | --- |
| `SIM_PROFILE` | `5.1` (or `2.2.1`) |
| `SIM_HOST` | `127.0.0.1` (`0.0.0.0` in Docker) |
| `SIM_DEVICE_PORT` | `8081` |
| `SIM_CONTROL_PORT` | `8080` |
| `SIM_USER`, `SIM_PASSWORD` | empty; optional Basic authentication for device requests |

Select **Destination** in the dashboard to view its current readings and edit values
and query errors. Destinations without an override show the fixture defaults.

Firmware switches retain all overrides. Restarting resets everything. The control
server remains reachable during device outages and has no authentication; keep it
on loopback or a private development network.

## Protocol profiles

The implementation is based on the tagged firmware JSON handlers:
[v2.2.1](https://github.com/fredlcore/BSB-LAN/blob/v2.2.1/BSB_LAN/BSB_LAN.ino)
and [v5.1](https://github.com/fredlcore/BSB-LAN/blob/v5.1/BSB_LAN/BSB_LAN.ino).
The 2.2.1 profile reports the user's firmware build string. The 5.1 tag's
[`bsb-version.h`](https://github.com/fredlcore/BSB-LAN/blob/v5.1/BSB_LAN/bsb-version.h)
reports `5.1.1-20260316232429`, which this profile also reports.

| Behavior | 2.2.1 | 5.1 |
| --- | --- | --- |
| `/JV` JSON API version | `2.0` | `2.0` |
| Access metadata | `readonly` and `readwrite` | `readwrite` only |
| `/JQ` and `/JC` GET `!destination` | ignored (firmware uses `atof`) | honored |
| Parameter response `destination` | absent | present |
| `/JQ` raw `payload` field | absent | present, empty (no bus telegram) |
| `/JS` body `Destination` | honored | honored; echoed in response |
| `/JI` bus device list | absent | representative devices 0 and 8 |

These distinctions intentionally expose compatibility gaps in the adapter; the
simulator does not adapt responses to make the client pass. In particular, a
client that relies only on `readonly` may offer writes to a 5.1 read-only sensor;
the device still returns status 2.

Supported endpoints:

- `GET /JV`, `GET /JI`, `GET /JL`: API version, device info, representative average configuration.
- `GET /JK=ALL`, `GET /JK=<id>`: category ranges and definitions.
- `GET /JC=<ids>`, `GET /JQ=<ids>`: definitions and current readings, respectively.
- `POST /JS`: adapter envelope `{ "Parameter":"710", "Value":22, "Type":"1", "Destination":"8" }`.

`Type` accepts SET (`1`) and INF (`0`). Writes return firmware statuses 0 (failure),
1 (success), or 2 (read-only). Reads return string values. IDs such as `710.0`
normalize to `710`; decimal IDs such as `20200.1` remain distinct. Response keys
omit the destination. Values at different destinations are independent. If a batch
contains the same ID for several destinations, its last entry wins in the JSON map.
Unsupported parameter IDs are omitted; unsupported routes return HTTP 404.
`/JA` is a firmware 1.x route and is not implemented: both requested profiles use
`/JL` and `/JQ=20050,20051` for the adapter's average-reading workflow.

`fixtures.js` provides a small representative heating controller, enum choices,
read-only sensors, date/time, a decimal sensor ID, and two fixed 24h averages.
Category IDs/ranges and telemetry are illustrative, not a complete captured
controller. Extend fixtures for more parameters without adding unused APIs.
No physical heating model, bus transport, MQTT, discovery, TLS or firmware UI is
simulated. Raw payload bytes are not synthesized; sensor values and averages do
not evolve automatically. Numeric range constraints for specific heaters are not
modeled. Requests are processed by Node's HTTP server without emulating firmware
bus timing or its single-client webserver scheduling.

## Controls and repeatable failures

The dark dashboard log spans the browser width and uses aligned text columns with
one request/response pair per line, newest first. Scroll horizontally to inspect
full JSON payloads. **Auto-scroll** follows the latest entries at the top; disable
it to inspect older requests.

`GET /api/status` on the dashboard port shows profiles, parameters, destination
overrides, errors, pending injections and the last 200 device requests/responses.
`POST /api/control` applies a JSON patch. Replace `<dashboard-port>` below with
the port shown by VS Code or Docker:

```sh
curl 'http://localhost:<dashboard-port>/api/control' -H 'Content-Type: application/json' \
  -d '{"profile":"5.1","availability":"online"}'

curl 'http://localhost:<dashboard-port>/api/control' -H 'Content-Type: application/json' \
  -d '{"values":{"710!8":"23.5","8700":"---"},"errors":{"8700":7}}'
```

| Control | Behavior |
| --- | --- |
| `profile` | `2.2.1` or `5.1` |
| `availability` | `online`, `timeout` (accept, never answer), `refused` (close listener and active connections) |
| `values` | Map of parameter IDs, optionally `!destination`, to new readings, including read-only sensors |
| `errors` | Map of IDs to nonnegative query error codes; 0 clears an error |
| `nextResponseDelayMs` | Delay the next authenticated device response, 0–120000; 0 cancels |
| `nextWriteStatus` | One-shot `/JS` status 0, 1 or 2; `null` cancels |
| `nextHttpStatus` | One-shot HTTP error 400–599; `null` cancels |
| `clearLog` | Clear the request log when true |

One-shot controls are consumed by the next matching request, including background
polls. Delaying a write delays only its response: the setting may already have
changed when the client times out. The request log records whether a response was
delivered. HTTP errors are consumed per attempt, so adapter retries may succeed.
For a sustained outage use availability instead. With the adapter's 15-second
request timeout, use a 20000 ms delay to exercise timeout/retry behavior.

To reproduce an upgrade, select 2.2.1, poll/write through ioBroker, select
`refused`, then apply profile 5.1 with availability `online`. Existing values
survive the switch. No scheduled scenarios or extra simulator services are needed.

## Verification

```sh
npm run test:simulator
npm run test:js
npm run check
npm run lint
```

Socket tests use the adapter client from the default branch, without depending on
the separate destination refactor. Destination writes use explicit `/JS` envelopes;
the main adapter's destination-write support is separate work. The tests cover
both profiles, batching,
category/definition reads, averages, writes, date/time conversion, destination
isolation, profile switching, read-only errors, timeouts, refusal/recovery, response
delays, invalid controls and Basic authentication. Target-selection tests check
`.env` loading, credentials, command overrides and the post-create wrapper. They do not boot a full ioBroker
instance or claim parity with hardware captures.
