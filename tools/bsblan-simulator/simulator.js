const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const profiles = require("./profiles.json");
const { categories, parameters, enums } = require("./fixtures");

function target(text) {
    const match = /^(\d+)(?:\.(\d+))?(?:!(\d+))?$/.exec(String(text));
    if (!match || Number(match[3] || 0) > 255) {
        throw new Error("Invalid parameter ID");
    }
    return {
        id: String(Number(match[1])) + (Number(match[2] || 0) ? `.${Number(match[2])}` : ""),
        destination: Number(match[3] || 0),
    };
}

function send(res, status, data) {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
}

async function body(req) {
    let data = "";
    for await (const chunk of req) {
        data += chunk;
        if (data.length > 65536) {
            throw new Error("Request body too large");
        }
    }
    return JSON.parse(data);
}

async function createSimulator(options = {}) {
    const host = options.host ?? "127.0.0.1";
    let profile = options.profile ?? "5.1";
    if (!Object.hasOwn(profiles, profile)) {
        throw new Error("Unknown firmware profile");
    }
    let availability = "online";
    let nextResponseDelayMs = 0;
    let nextWriteStatus = null;
    let nextHttpStatus = null;
    const values = new Map();
    const errors = new Map();
    const log = [];
    const sockets = new Set();
    const timers = new Set();
    const started = Date.now();
    let devicePort = options.devicePort ?? 8081;
    const expectedAuth = options.user
        ? `Basic ${Buffer.from(`${options.user}:${options.password ?? ""}`).toString("base64")}`
        : null;

    function definition(id, destination, query) {
        const fixture = parameters[id];
        if (!fixture) {
            return undefined;
        }
        const [name, dataType, initial, unit, readonly] = fixture;
        const possibleValues = (enums[id] || []).map((desc, enumValue) => ({ enumValue, desc }));
        const result = {
            name,
            dataType,
            dataType_name: dataType === 0 ? "VT_TEMP" : dataType === 1 ? "VT_ENUM" : "VT_TIME",
            dataType_family: dataType === 0 ? "VALS" : dataType === 1 ? "ENUM" : "DTTM",
            readwrite: readonly ? 1 : 0,
            unit,
        };
        if (profiles[profile].legacy) {
            result["readonly"] = readonly ? 1 : 0;
        } else {
            result["destination"] = destination;
        }
        if (dataType === 0) {
            result["precision"] = 0.1;
        }
        if (query) {
            result["value"] = values.get(`${id}!${destination}`) ?? initial;
            result["error"] = errors.get(`${id}!${destination}`) ?? 0;
            result["desc"] = possibleValues.find(p => String(p.enumValue) === result["value"])?.desc ?? "";
            if (!profiles[profile].legacy) {
                // No physical bus telegram exists; do not invent raw payload bytes.
                result["payload"] = "";
            }
        } else {
            result["possibleValues"] = possibleValues;
            result["isswitch"] = 0;
        }
        return result;
    }

    async function deviceRequest(req, res) {
        const entry = {
            time: new Date().toISOString(),
            method: req.method,
            url: req.url,
            profile,
            status: 0,
            response: {},
            body: null,
            delivered: false,
        };
        log.push(entry);
        if (log.length > 200) {
            log.shift();
        }
        res.on("finish", () => {
            entry.delivered = true;
        });
        try {
            if (availability === "timeout") {
                return;
            }
            if (expectedAuth && req.headers.authorization !== expectedAuth) {
                res.setHeader("WWW-Authenticate", 'Basic realm="BSB-LAN simulator"');
                entry.status = 401;
                entry.response = { error: "Unauthorized" };
                send(res, 401, entry.response);
                return;
            }
            const delay = nextResponseDelayMs;
            const httpStatus = nextHttpStatus;
            nextResponseDelayMs = 0;
            nextHttpStatus = null;
            let response = {};
            const url = decodeURIComponent(req.url || "");
            if (httpStatus !== null) {
                entry.status = httpStatus;
                response = { error: "Injected HTTP failure" };
            } else if (req.method === "GET" && url === "/JV") {
                response = { api_version: profiles[profile].apiVersion };
            } else if (req.method === "GET" && url === "/JI") {
                response = {
                    name: "BSB-LAN",
                    version: profiles[profile].version,
                    hardware: "ESP32",
                    freeram: 180000,
                    uptime: Date.now() - started,
                    MAC: "02:00:00:00:00:01",
                    freespace: 0,
                    bus: "BSB",
                    buswritable: 1,
                    busaddr: 66,
                    busdest: 0,
                    monitor: 0,
                    verbose: 0,
                    loggingmode: 0,
                    loginterval: 60,
                };
                if (!profiles[profile].legacy) {
                    response["busdevices"] = [0, 8].map(dev_id => ({
                        dev_id,
                        dev_fam: 97,
                        dev_var: 1,
                        dev_name: `Simulated controller ${dev_id}`,
                    }));
                }
            } else if (req.method === "GET" && url === "/JL") {
                response = {
                    13: {
                        parameter: 13,
                        type: 7,
                        format: 1,
                        category: "24h averages",
                        name: "Average parameters",
                        value: "8700,8740",
                        possibleValues: [],
                    },
                };
            } else if (req.method === "GET" && url === "/JK=ALL") {
                response = categories;
            } else if (req.method === "GET" && /^\/JK=\d+$/.test(url)) {
                const category = categories[url.slice(4)];
                if (category) {
                    for (const id of Object.keys(parameters)) {
                        if (Number(id) >= category.min && Number(id) <= category.max) {
                            response[id] = definition(id, 0, false);
                        }
                    }
                }
            } else if (req.method === "GET" && /^\/J[QC]=/.test(url)) {
                for (const token of url.slice(4).split(",").filter(Boolean)) {
                    const { id, destination } = target(token);
                    const data = definition(id, profiles[profile].legacy ? 0 : destination, url[2] === "Q");
                    if (data) {
                        response[id] = data;
                    }
                }
            } else if (req.method === "POST" && url === "/JS") {
                const data = await body(req);
                entry.body = data;
                const { id } = target(data.Parameter);
                const destination = Number(data.Destination ?? 0);
                if (
                    !Number.isInteger(destination) ||
                    destination < 0 ||
                    destination > 255 ||
                    !["0", "1"].includes(String(data.Type)) ||
                    !["string", "number", "boolean"].includes(typeof data.Value)
                ) {
                    throw new Error("Invalid write envelope");
                }
                const fixture = parameters[id];
                const status = nextWriteStatus ?? (!fixture ? 0 : fixture[4] ? 2 : 1);
                nextWriteStatus = null;
                if (status === 1 && fixture) {
                    let value = String(data.Value);
                    if (fixture[1] === 4) {
                        value = value.replace(".", ":");
                    } else if (fixture[1] === 5) {
                        value = value.replace("_", " ");
                    }
                    values.set(`${id}!${destination}`, value);
                }
                response[id] = { status };
                if (!profiles[profile].legacy) {
                    response[id].destination = destination;
                }
            } else {
                entry.status = 404;
                response = { error: "Endpoint not implemented" };
            }
            entry.status ||= 200;
            entry.response = response;
            if (delay) {
                const timer = setTimeout(() => {
                    timers.delete(timer);
                    if (!res.destroyed) {
                        send(res, entry.status, response);
                    }
                }, delay);
                timers.add(timer);
            } else {
                send(res, entry.status, response);
            }
        } catch (error) {
            entry.status = 400;
            entry.response = { error: error.message };
            send(res, 400, entry.response);
        }
    }

    const device = http.createServer((req, res) => {
        void deviceRequest(req, res);
    });
    device.on("connection", socket => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
    });
    async function listen(server, port) {
        await new Promise((resolve, reject) => {
            server.once("error", reject);
            server.listen(port, host, () => {
                server.removeListener("error", reject);
                resolve(undefined);
            });
        });
        return server.address().port;
    }
    async function control(data) {
        // Validate the full patch before applying any changes.
        for (const key of Object.keys(data)) {
            if (
                ![
                    "profile",
                    "availability",
                    "nextResponseDelayMs",
                    "nextWriteStatus",
                    "nextHttpStatus",
                    "values",
                    "errors",
                    "clearLog",
                ].includes(key)
            ) {
                throw new Error(`Unknown control: ${key}`);
            }
        }
        if (data.profile !== undefined && !Object.hasOwn(profiles, data.profile)) {
            throw new Error("Unknown profile");
        }
        if (data.availability !== undefined && !["online", "timeout", "refused"].includes(data.availability)) {
            throw new Error("Invalid availability");
        }
        for (const [key, min, max] of [
            ["nextResponseDelayMs", 0, 120000],
            ["nextWriteStatus", 0, 2],
            ["nextHttpStatus", 400, 599],
        ]) {
            if (
                data[key] !== undefined &&
                data[key] !== null &&
                (!Number.isInteger(data[key]) || data[key] < min || data[key] > max)
            ) {
                throw new Error(`Invalid ${key}`);
            }
        }
        for (const field of ["values", "errors"]) {
            for (const [text, value] of Object.entries(data[field] ?? {})) {
                const { id } = target(text);
                if (!Object.hasOwn(parameters, id)) {
                    throw new Error(`Unknown parameter ${id}`);
                }
                if (field === "errors" && (!Number.isInteger(value) || Number(value) < 0)) {
                    throw new Error("Invalid parameter error");
                }
                if (field === "values" && !["string", "number", "boolean"].includes(typeof value)) {
                    throw new Error("Invalid parameter value");
                }
            }
        }
        if (data.availability !== undefined && data.availability !== availability) {
            if (data.availability === "refused") {
                const closed = new Promise((resolve, reject) =>
                    device.close(error => (error ? reject(error) : resolve(undefined))),
                );
                for (const socket of sockets) {
                    socket.destroy();
                }
                await closed;
            } else if (availability === "refused") {
                await listen(device, devicePort);
            }
            availability = data.availability;
        }
        profile = data.profile ?? profile;
        nextResponseDelayMs = data.nextResponseDelayMs ?? nextResponseDelayMs;
        if (data.nextWriteStatus !== undefined) {
            nextWriteStatus = data.nextWriteStatus;
        }
        if (data.nextHttpStatus !== undefined) {
            nextHttpStatus = data.nextHttpStatus;
        }
        for (const field of ["values", "errors"]) {
            for (const [text, value] of Object.entries(data[field] ?? {})) {
                const { id, destination } = target(text);
                (field === "values" ? values : errors).set(
                    `${id}!${destination}`,
                    field === "values" ? String(value) : value,
                );
            }
        }
        if (data.clearLog) {
            log.length = 0;
        }
    }
    function status() {
        return {
            profile,
            profiles,
            availability,
            nextResponseDelayMs,
            nextWriteStatus,
            nextHttpStatus,
            parameters: Object.keys(parameters).map(id => ({
                id,
                defaultValue: parameters[id][2],
                ...definition(id, 0, true),
            })),
            overrides: Object.fromEntries(values),
            errors: Object.fromEntries(errors),
            log,
        };
    }
    // Serialize control mutations so overlapping HTTP requests cannot race listener changes.
    let controls = Promise.resolve();
    const dashboard = http.createServer(async (req, res) => {
        try {
            if (req.method === "GET" && req.url === "/api/status") {
                send(res, 200, status());
            } else if (req.method === "POST" && req.url === "/api/control") {
                const data = await body(req);
                const operation = controls.then(() => control(data));
                controls = operation.catch(() => {});
                await operation;
                send(res, 200, status());
            } else if (req.method === "GET" && ["/", "/dashboard.js"].includes(req.url || "")) {
                res.setHeader("Cache-Control", "no-store");
                res.setHeader("Content-Type", req.url === "/" ? "text/html; charset=utf-8" : "text/javascript");
                res.end(
                    await fs.readFile(path.join(__dirname, "public", req.url === "/" ? "index.html" : "dashboard.js")),
                );
            } else {
                send(res, 404, { error: "Not found" });
            }
        } catch (error) {
            send(res, 400, { error: error.message });
        }
    });
    try {
        devicePort = await listen(device, devicePort);
        const controlPort = await listen(dashboard, options.controlPort ?? 8080);
        return {
            devicePort,
            controlPort,
            async close() {
                await controls;
                for (const timer of timers) {
                    clearTimeout(timer);
                }
                for (const socket of sockets) {
                    socket.destroy();
                }
                dashboard.closeAllConnections();
                await Promise.all(
                    [device, dashboard]
                        .filter(server => server.listening)
                        .map(server => new Promise(resolve => server.close(resolve))),
                );
            },
        };
    } catch (error) {
        device.close();
        throw error;
    }
}

if (require.main === module) {
    createSimulator({
        host: process.env.SIM_HOST,
        profile: process.env.SIM_PROFILE,
        devicePort: Number(process.env.SIM_DEVICE_PORT || 8081),
        controlPort: Number(process.env.SIM_CONTROL_PORT || 8080),
        user: process.env.SIM_USER,
        password: process.env.SIM_PASSWORD,
    })
        .then(sim => {
            console.log(`BSB-LAN simulator: device port ${sim.devicePort}, dashboard port ${sim.controlPort}`);
            for (const signal of ["SIGINT", "SIGTERM"]) {
                process.once(signal, () => {
                    void sim.close();
                });
            }
        })
        .catch(error => {
            console.error(error);
            process.exitCode = 1;
        });
}
module.exports = { createSimulator };
