/// <reference lib="dom" />
/* global document */
// eslint-disable-next-line jsdoc/check-tag-names
const element = id => /** @type {HTMLInputElement} */ (document.getElementById(id));
let initialized = false;
let latestStatus;

async function api(url, data) {
    const response = await fetch(
        url,
        data === undefined
            ? {}
            : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) },
    );
    const result = await response.json();
    if (!response.ok) {
        throw new Error(result.error);
    }
    return result;
}

function selectedDestination() {
    const value = element("destination").value;
    const destination = Number(value);
    if (!/^\d+$/.test(value) || !Number.isInteger(destination) || destination > 255) {
        throw new Error("Destination must be between 0 and 255");
    }
    return destination;
}

function renderDestination(status, resetInputs = false) {
    const destination = selectedDestination();
    element("value-heading").textContent = `Value at destination ${destination}`;
    for (const parameter of status.parameters) {
        const key = `${parameter.id}!${destination}`;
        const value = status.overrides[key] ?? parameter.defaultValue;
        element(`value-${parameter.id}`).textContent = value;
        if (resetInputs) {
            element(`edit-value-${parameter.id}`).value = value;
            element(`edit-error-${parameter.id}`).value = String(status.errors[key] ?? 0);
        }
    }
}

function formatLog(entries) {
    if (!entries.length) {
        return "No requests yet.";
    }
    const headers = ["TIME (UTC)", "FW", "METHOD", "URL", "HTTP", "DELIVERY", "REQUEST BODY", "RESPONSE"];
    const rows = entries
        .slice()
        .reverse()
        .map(entry =>
            [
                entry.time.slice(11, 23),
                entry.profile,
                entry.method,
                entry.url,
                entry.status || "-",
                entry.delivered ? "sent" : "not sent",
                entry.body === null ? "-" : JSON.stringify(entry.body),
                entry.status ? JSON.stringify(entry.response) : "(waiting for response)",
            ].map(value => String(value).replace(/[\r\n\t]/g, " ")),
        );
    const widths = headers.map((header, index) => Math.max(header.length, ...rows.map(row => row[index].length)));
    const line = row =>
        row.map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index]))).join("  ");
    return [line(headers), ...rows.map(line)].join("\n");
}

function renderLog(entries) {
    const log = element("log");
    const scrollTop = log.scrollTop;
    const scrollLeft = log.scrollLeft;
    log.textContent = formatLog(entries);
    log.scrollTop = element("auto-scroll").checked ? 0 : scrollTop;
    log.scrollLeft = scrollLeft;
}

function render(status) {
    const previousStatus = latestStatus;
    latestStatus = status;
    const resetInputs = !initialized;
    if (!initialized) {
        element("profile").value = status.profile;
        element("availability").value = status.availability;
        for (const parameter of status.parameters) {
            const row = document.createElement("tr");
            for (const text of [parameter.id, parameter.name, parameter.value]) {
                const cell = document.createElement("td");
                cell.textContent = text;
                row.append(cell);
            }
            row.children[2].id = `value-${parameter.id}`;
            const value = document.createElement("input");
            value.id = `edit-value-${parameter.id}`;
            value.value = parameter.value;
            value.setAttribute("aria-label", `New value for ${parameter.id}`);
            const error = document.createElement("input");
            error.id = `edit-error-${parameter.id}`;
            error.type = "number";
            error.min = "0";
            error.value = "0";
            error.setAttribute("aria-label", `Query error for ${parameter.id}`);
            const button = document.createElement("button");
            button.textContent = "Set";
            button.onclick = () =>
                run(async () => {
                    const id = `${parameter.id}!${selectedDestination()}`;
                    await control({ values: { [id]: value.value }, errors: { [id]: Number(error.value) } });
                });
            for (const child of [value, error, button]) {
                const cell = document.createElement("td");
                cell.append(child);
                row.append(cell);
            }
            element("parameters").append(row);
        }
        initialized = true;
    }
    for (const field of ["profile", "availability"]) {
        if (previousStatus && element(field).value === previousStatus[field]) {
            element(field).value = status[field];
        }
    }
    element("current").textContent = `Active: ${status.profiles[status.profile].version} · ${status.availability}`;
    element("pending").textContent =
        `Pending delay: ${status.nextResponseDelayMs} ms; write status: ${status.nextWriteStatus ?? "normal"}; HTTP error: ${status.nextHttpStatus ?? "none"}`;
    renderDestination(status, resetInputs);
    renderLog(status.log);
}
async function control(data) {
    render(await api("api/control", data));
}
async function run(action) {
    try {
        await action();
        element("error").textContent = "";
    } catch (error) {
        element("error").textContent = error.message;
    }
}
element("destination").oninput = () =>
    run(() => {
        if (latestStatus) {
            renderDestination(latestStatus, true);
        }
    });
element("apply").onclick = () =>
    run(() => control({ profile: element("profile").value, availability: element("availability").value }));
element("set-delay").onclick = () => run(() => control({ nextResponseDelayMs: Number(element("delay").value) }));
element("set-write").onclick = () =>
    run(() =>
        control({
            nextWriteStatus: element("write-status").value === "" ? null : Number(element("write-status").value),
        }),
    );
element("set-http").onclick = () => run(() => control({ nextHttpStatus: Number(element("http-status").value) }));
element("auto-scroll").onchange = () => {
    if (element("auto-scroll").checked) {
        element("log").scrollTop = 0;
    }
};
element("clear-log").onclick = () => run(() => control({ clearLog: true }));
void run(async () => render(await api("api/status")));
setInterval(() => {
    void run(async () => render(await api("api/status")));
}, 2000);
