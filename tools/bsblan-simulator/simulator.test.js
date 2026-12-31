const { describe, it, beforeEach, afterEach } = require("mocha");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createSimulator } = require("./simulator");
const BSB = require("../../lib/bsb");
const Parameter = require("../../lib/parameter");

// A real socket client so transport failures are exercised too.
function request(port, path, data, timeout = 1000, auth) {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: "127.0.0.1",
                port,
                path,
                method: data === undefined ? "GET" : "POST",
                headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) },
            },
            res => {
                let text = "";
                res.on("data", chunk => {
                    text += chunk;
                });
                res.on("end", () => {
                    resolve({ status: res.statusCode, data: JSON.parse(text) });
                });
            },
        );
        req.on("error", reject);
        req.setTimeout(timeout, () => req.destroy(new Error("Client timeout")));
        req.end(data === undefined ? undefined : JSON.stringify(data));
    });
}

describe("BSB-LAN simulator", function () {
    this.timeout(10000);
    let sim;
    const control = data => request(sim.controlPort, "/api/control", data);
    const get = path => request(sim.devicePort, path);
    beforeEach(async () => {
        sim = await createSimulator({ devicePort: 0, controlPort: 0, profile: "2.2.1" });
    });
    afterEach(async () => {
        if (sim) {
            await sim.close();
        }
    });

    it("defaults to firmware 5.1 without explicit options", async () => {
        await sim.close();
        sim = await createSimulator({ devicePort: 0, controlPort: 0 });
        assert.equal((await request(sim.controlPort, "/api/status")).data.profile, "5.1");
        assert.match((await get("/JI")).data.version, /^5\.1/);
    });

    for (const profile of ["2.2.1", "5.1"]) {
        it(`supports the real adapter client on ${profile}`, async () => {
            await control({ profile });
            const client = new BSB(`127.0.0.1:${sim.devicePort}`);
            assert.equal(await client.queryVersion(), "2.0");
            assert.match(
                (await client.queryInfo()).version,
                profile === "2.2.1" ? /^2\.2\.1-20221101122308$/ : /^5\.1/,
            );
            const categories = await client.categories();
            assert.equal(categories[6].min, 700);
            assert.equal((await client.category(6))[700].possibleValues[1].desc, "Automatic");
            const p = Parameter.parse("710");
            assert.equal((await client.getParameterDefinitionAsync([p]))[710].dataType, 0);
            await client.write(p, 22.5, 0);
            assert.equal((await client.getParameter([p]))[710].value, "22.5");
            await assert.rejects(client.write(Parameter.parse("8700"), 99, 0), { name: "BSBWriteError" });
            const averages = await client.query24hAverages();
            assert.deepEqual(Object.keys(averages), ["20050", "20051"]);
            const values = await client.getParameter(Array.from({ length: 65 }, () => p));
            assert.equal(values[710].value, "22.5");
        });
    }

    it("preserves version-specific metadata, GET destinations, and destination writes", async () => {
        await control({ values: { "710!8": 24 } });
        let data = (await get("/JQ=710.0!8,20200.1!8")).data;
        assert.equal(data[710].value, "21.0");
        assert.equal(data[710].readonly, 0);
        assert.equal(data[710].destination, undefined);
        assert.equal(data[710].payload, undefined);
        await control({ profile: "5.1" });
        data = (await get("/JQ=710.0!8,20200.1!8")).data;
        assert.equal(data[710].value, "24");
        assert.equal(data[710].readonly, undefined);
        assert.equal(data[710].destination, 8);
        assert.equal(data[710].payload, "");
        assert.equal(data["20200.1"].destination, 8);
        const client = new BSB(`127.0.0.1:${sim.devicePort}`);
        const parameter = Parameter.parse("710!8");
        const write = await client.write(parameter, 25, 0);
        assert.equal(write[710].status, 1);
        assert.equal(write[710].destination, 8);
        assert.equal((await client.getParameter([parameter]))[710].value, "25");
        assert.equal((await get("/JQ=710")).data[710].value, "21.0");
        await control({ profile: "2.2.1" });
        assert.equal((await get("/JQ=710!8")).data[710].value, "21.0");
        await control({ profile: "5.1" });
        assert.equal((await get("/JQ=710!8")).data[710].value, "25");
    });

    it("distinguishes definitions from queries and omits unsupported parameters", async () => {
        assert.deepEqual((await get("/JQ=999999")).data, {});
        assert.equal((await get("/JC=710")).data[710].value, undefined);
        assert.equal((await get("/JQ=700")).data[700].possibleValues, undefined);
        assert.equal((await get("/JA")).status, 404);
        assert.equal((await get("/JB")).status, 404);
        assert.equal((await get("/JQ=garbage")).status, 400);
    });

    it("models write failures, value conversions and read-only values", async () => {
        const client = new BSB(`127.0.0.1:${sim.devicePort}`);
        await client.write(Parameter.parse("501"), "07:30", 4);
        assert.equal((await get("/JQ=501")).data[501].value, "07:30");
        await client.write(Parameter.parse("0"), "30.12.2026 14:30:00", 5);
        assert.equal((await get("/JQ=0")).data[0].value, "30.12.2026 14:30:00");
        await control({ nextWriteStatus: 0 });
        await assert.rejects(client.write(Parameter.parse("710"), 99, 0), { name: "BSBWriteError" });
        assert.equal((await get("/JQ=710")).data[710].value, "21.0");
        await client.write(Parameter.parse("710"), 22, 0);
        assert.equal((await get("/JQ=710")).data[710].value, "22");
        await control({ values: { 8700: "---" }, errors: { 8700: 7 } });
        assert.equal((await get("/JQ=8700")).data[8700].error, 7);
        assert.equal((await get("/JQ=8700")).data[8700].value, "---");
    });

    it("reproduces timeout, refusal, upgrade and recovery while controls stay reachable", async () => {
        await control({ availability: "timeout" });
        await assert.rejects(request(sim.devicePort, "/JV", undefined, 60), /Client timeout/);
        assert.equal((await request(sim.controlPort, "/api/status")).data.availability, "timeout");
        await control({ availability: "refused" });
        await assert.rejects(get("/JV"), { code: "ECONNREFUSED" });
        await control({ profile: "5.1", availability: "online" });
        assert.equal((await get("/JV")).status, 200);
        assert.match((await get("/JI")).data.version, /^5\.1/);
    });

    it("injects one-shot HTTP errors and delays without blocking controls", async () => {
        await control({ nextHttpStatus: 503 });
        assert.equal((await get("/JV")).status, 503);
        assert.equal((await get("/JV")).status, 200);
        await control({ nextResponseDelayMs: 200 });
        const pending = request(sim.devicePort, "/JS", { Parameter: "710", Value: 23, Type: "1" }, 60);
        await assert.rejects(pending, /Client timeout/);
        assert.equal((await get("/JQ=710")).data[710].value, "23");
        const status = (await request(sim.controlPort, "/api/status")).data;
        assert.equal(status.nextResponseDelayMs, 0);
        assert.equal(status.log.find(entry => entry.url === "/JS").delivered, false);
        await control({ clearLog: true });
        assert.equal((await request(sim.controlPort, "/api/status")).data.log.length, 0);
    });

    it("rejects invalid patches atomically and invalid write envelopes", async () => {
        assert.equal((await control({ profile: "5.1", nextWriteStatus: 8 })).status, 400);
        assert.equal((await request(sim.controlPort, "/api/status")).data.profile, "2.2.1");
        for (const patch of [
            { unknown: true },
            { values: { 99999: 1 } },
            { values: { "710!999": 1 } },
            { availability: "broken" },
        ]) {
            assert.equal((await control(patch)).status, 400);
        }
        assert.equal((await request(sim.devicePort, "/JS", { Parameter: "710", Value: 22, Type: "9" })).status, 400);
    });

    it("supports optional HTTP Basic authentication on device endpoints", async () => {
        await sim.close();
        sim = await createSimulator({ devicePort: 0, controlPort: 0, user: "user", password: "secret" });
        assert.equal((await get("/JV")).status, 401);
        const client = new BSB(`127.0.0.1:${sim.devicePort}`, "user", "secret");
        assert.equal(await client.queryVersion(), "2.0");
        assert.equal((await request(sim.controlPort, "/api/status")).status, 200);
    });
});
