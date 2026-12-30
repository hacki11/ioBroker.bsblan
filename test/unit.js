const { expect } = require("chai");
const { describe, it } = require("mocha");
const { EventEmitter } = require("node:events");
const proxyquire = require("proxyquire");
const BSB = require("../lib/bsb");
const Parameter = require("../lib/parameter");
const bsbutils = require("../lib/bsb_utils");

describe("Parameter", () => {
    /** @type {[string, string, string, (string | undefined)][]} */
    const cases = [
        ["100", "100", "0", undefined],
        ["100.0", "100", "0", undefined],
        ["100!0", "100", "0", "0"],
        ["100.0!8", "100", "0", "8"],
        ["100.1!10", "100.1", "1", "10"],
        ["100.01!8", "100.01", "01", "8"],
    ];
    for (const [input, id, address, destination] of cases) {
        it(`parses and serializes ${input}`, () => {
            const parameter = Parameter.parse(input);
            expect(parameter.id).to.equal(id);
            expect(parameter.destination).to.equal(destination);
            expect(parameter.baseId).to.equal("100");
            expect(parameter.address).to.equal(address);
            expect(String(parameter)).to.equal(id + (destination === undefined ? "" : `!${destination}`));
            expect(Parameter.isValid(input)).to.equal(true);
        });
    }

    it("derives API representations from explicitly constructed parts", () => {
        const parameter = new Parameter("20200", "1", "8");
        expect(parameter).to.include({ baseId: "20200", address: "1", destination: "8" });
        expect(parameter.id).to.equal("20200.1");
        expect(String(parameter)).to.equal("20200.1!8");
        expect(bsbutils.bsbcode(parameter)).to.equal("820200.1");
        expect(new Parameter("20200").id).to.equal("20200");
    });

    for (const input of ["", "20000.9.", "20000.a.", "2000a", "a", "1a1", "710!", "710!-1"]) {
        it(`rejects invalid parameter ${JSON.stringify(input)}`, () => {
            expect(() => Parameter.parse(input)).to.throw("invalid");
            expect(Parameter.isValid(input)).to.equal(false);
        });
    }

    it("uses the base ID for inclusive category boundaries", () => {
        const parameter = Parameter.parse("100.1!6");
        expect(parameter.isInCategory({ min: 1, max: 100 })).to.equal(true);
        expect(parameter.isInCategory({ min: 100, max: 200 })).to.equal(true);
        expect(parameter.isInCategory({ min: 1, max: 99 })).to.equal(false);
    });
});

// Exercise the real client and adapter together, stubbing only HTTP and ioBroker.
function createHarness(values = "") {
    const requests = [];
    const errors = [];
    const StubbedBSB = proxyquire("../lib/bsb", {
        "promise-request-retry": async options => {
            requests.push(JSON.parse(JSON.stringify(options)));
            if (options.method === "POST") return { [options.body.Parameter]: { status: 1 } };
            return { "710": { name: "Temperature", value: "20", dataType: 0 } };
        },
    });
    const makeAdapter = proxyquire("../main", {
        "@iobroker/adapter-core": {
            "@noCallThru": true,
            Adapter: class extends EventEmitter {
                constructor() {
                    super();
                    this.config = { values };
                    this.log = { info() {}, debug() {}, error(message) { errors.push(message); } };
                }
            },
        },
    });
    const adapter = makeAdapter();
    adapter.bsb = new StubbedBSB("host", "", "");
    adapter.parametersById = adapter.resolveConfigValues();
    return { adapter, bsb: adapter.bsb, requests, errors };
}

describe("BSB parameter requests", () => {
    /** @type {[string, (string | undefined)][]} */
    const cases = [["710", undefined], ["710!8", "8"], ["710!0", "0"], ["710.1!10", "10"]];
    for (const [input, destination] of cases) {
        it(`writes ${input} using separate ID and destination fields`, async () => {
            const { bsb, requests } = createHarness();
            const parameter = Parameter.parse(input);
            await bsb.write(parameter, 20, 0);
            const expected = { Parameter: parameter.id, Value: 20, Type: "1" };
            if (destination !== undefined) expected.Destination = destination;
            expect(requests[0].body).to.deep.equal(expected);
        });
    }

    it("serializes parameter objects for reads and definitions", async () => {
        const { bsb, requests } = createHarness();
        const parameters = ["700", "710.0!0", "20200.1!8"].map(Parameter.parse);
        await bsb.getParameter(parameters);
        await bsb.getParameterDefinitionAsync(parameters);
        expect(requests.map(request => request.uri)).to.deep.equal([
            "http://host/JQ=700,710!0,20200.1!8",
            "http://host/JC=700,710!0,20200.1!8",
        ]);
    });

    it("retains destinations across query batches", async () => {
        const { bsb, requests } = createHarness();
        const parameters = Array.from({ length: 31 }, (_, i) => new Parameter(String(700 + i), "0", "8"));
        await bsb.getParameter(parameters);
        expect(requests).to.have.length(2);
        expect(requests[0].uri.split("=")[1].split(",")).to.have.length(30);
        expect(requests[1].uri).to.equal("http://host/JQ=730!8");
    });

    it("uses parameter objects for generated 24-hour average queries", async () => {
        const { bsb, requests } = createHarness();
        bsb.query24AverageCount = async () => 2;
        await bsb.query24AveragesV2();
        expect(requests[0].uri).to.equal("http://host/JQ=20050,20051");
    });
});

describe("Adapter parameter handling", () => {
    it("normalizes and deduplicates IDs before enforcing a single destination", () => {
        const { adapter, errors } = createHarness("710.0!8, 710!8, 710!9, invalid\n700, 710.1!8");
        expect([...adapter.parametersById.values()].map(String)).to.deep.equal(["700", "710!8", "710.1!8"]);
        expect(errors).to.have.length(2);
        expect(adapter.resolveConfiguredParameter("710")).to.equal(adapter.parametersById.get("710"));
    });

    it("uses the map's destination order for polling and parameter definitions", async () => {
        const { adapter, requests } = createHarness("710!8, 700, 20200.1!2, 701!0");
        adapter.getAdapterObjectsAsync = async () => ({});
        adapter.updateDefaultStates = async () => {};
        adapter.initializeParameters = async () => {};
        adapter.connectionHandler = () => {};
        adapter.bsb.query24hAverages = async () => ({});
        adapter.set24hAverages = async () => {};
        adapter.setStates = () => {};
        adapter.refreshTimer = () => {};

        await adapter.update();
        await adapter.updateNativeData();

        expect(requests.map(request => request.uri)).to.deep.equal([
            "http://host/JQ=700,701!0,20200.1!2,710!8",
            "http://host/JC=700,701!0,20200.1!2,710!8",
        ]);
        expect(adapter.resolveConfiguredParameter("710").destination).to.equal("8");
    });

    for (const input of ["710", "710!8", "710!0", "710.0!8", "710.1!10"]) {
        it(`writes an existing bare-ID object and reads back the same target for ${input}`, async () => {
            const { adapter, requests, errors } = createHarness(input);
            const parameter = adapter.parametersById.values().next().value;
            adapter.getObjectAsync = async () => ({ native: { id: parameter.id, bsb: { dataType: 0 } } });
            let updated;
            adapter.setStates = result => { updated = result; };
            await adapter.onStateChange("bsblan.0.temperature", { val: 20, ack: false });
            expect(errors).to.deep.equal([]);
            expect(requests).to.have.length(2);
            expect(requests[0].body.Parameter).to.equal(parameter.id);
            expect(requests[0].body.Destination).to.equal(parameter.destination);
            expect(requests[1].uri).to.equal(`http://host/JQ=${parameter}`);
            expect(updated).to.have.property("710");
        });
    }

    it("preserves destinations while detecting and initializing new objects", async () => {
        const { adapter, requests } = createHarness("700, 710!8");
        adapter.getAdapterObjectsAsync = async () => ({ existing: { native: { id: "700" } } });
        const newValues = await adapter.detectNewObjects();
        expect([...newValues]).to.deep.equal([adapter.parametersById.get("710")]);
        adapter.bsb.categories = async () => ({ "1": { name: "Heating", min: 700, max: 799 } });
        adapter.bsb.category = async () => ({ "710": { name: "Temperature" } });
        const created = [];
        adapter.setupObject = async (id, definition, value) => { created.push({ id, definition, value }); };
        const initialized = await adapter.initializeParameters(newValues);
        expect(requests[0].uri).to.equal("http://host/JQ=710!8");
        expect([...initialized]).to.deep.equal([...newValues]);
        expect(created[0].id).to.equal("710");
    });

    it("keeps default-destination behavior for objects no longer configured", async () => {
        const { adapter, requests } = createHarness("700");
        adapter.getObjectAsync = async () => ({ native: { id: "710", bsb: { dataType: 0 } } });
        adapter.setStates = () => {};
        await adapter.onStateChange("bsblan.0.temperature", { val: 20, ack: false });
        expect(requests[0].body).not.to.have.property("Destination");
        expect(requests[1].uri).to.equal("http://host/JQ=710");
    });

    it("only acknowledges an addressed write when readback confirms the destination", async () => {
        const { adapter, requests } = createHarness("710!8");
        const warnings = [];
        const updates = [];
        adapter.log.warn = message => warnings.push(message);
        adapter.getObjectAsync = async () => ({ native: { id: "710", bsb: { dataType: 0 } } });
        adapter.setStateAsync = async (id, state) => { updates.push({ id, state }); };

        // The stub returns a legacy response with no destination after the write.
        await adapter.onStateChange("bsblan.0.Temperature_(710)", { val: 25, ack: false });
        expect(requests[0].body.Destination).to.equal("8");
        expect(requests[1].uri).to.equal("http://host/JQ=710!8");
        expect(updates).to.be.empty;

        // Polling must also ignore a response from the default controller.
        adapter.setStates({ "710": { name: "Temperature", value: "20", dataType: 0, destination: 0 } });
        expect(updates).to.be.empty;
        expect(warnings).to.have.length(1);
        expect(warnings[0]).to.include("710!8");

        // Firmware 3.1 reports the destination as a string.
        adapter.setStates({ "710": { name: "Temperature", value: "25", dataType: 0, destination: "8" } });
        expect(updates).to.deep.equal([{ id: "Temperature_(710)", state: { val: 25, ack: true } }]);
    });

    it("does not read back a rejected write", async () => {
        const { adapter, requests, errors } = createHarness("710!8");
        adapter.getObjectAsync = async () => ({ native: { id: "710", bsb: { dataType: 0 } } });
        adapter.bsb.write = async () => {
            throw { name: "BSBWriteError", message: "Read-only parameter" };
        };
        await adapter.onStateChange("bsblan.0.temperature", { val: 20, ack: false });
        expect(requests).to.deep.equal([]);
        expect(errors).to.deep.equal(["Error writing value: Read-only parameter"]);
    });

    it("ignores acknowledged state updates", async () => {
        const { adapter, requests } = createHarness("710!8");
        await adapter.onStateChange("bsblan.0.temperature", { val: 20, ack: true });
        expect(requests).to.deep.equal([]);
    });
});

describe("BSB => convert", () => {
    const bsb = new BSB("http://host", "dummy", "password");

    it(`VALS should return input value`, async () => {
        const input = "20.5";
        const expected = "20.5";
        expect(bsb.convertToBsb(input, 0)).to.be.equal(expected);
    });


    it(`ENUM should return input value`, async () => {
        const input = "3";
        const expected = "3";
        expect(bsb.convertToBsb(input, 1)).to.be.equal(expected);
    });

    it(`BITS should return input value`, async () => {
        const input = "00110011";
        const expected = "00110011";
        expect(bsb.convertToBsb(input, 2)).to.be.equal(expected);
    });

    it(`HHMM should return converted value`, async () => {
        const input = "07:00";
        const expected = "07.00";
        expect(bsb.convertToBsb(input, 4)).to.be.equal(expected);
    });

    it(`DTTM should return converted value`, async () => {
        const input = "25.03.2021 20:47:53";
        const expected = "25.03.2021_20:47:53";
        expect(bsb.convertToBsb(input, 5)).to.be.equal(expected);
    });

    it(`DTTM should return input value`, async () => {
        const input = "25.03.";
        const expected = "25.03.";
        expect(bsb.convertToBsb(input, 6)).to.be.equal(expected);
    });

    it(`DTTM should return input value`, async () => {
        const input = "string";
        const expected = "string";
        expect(bsb.convertToBsb(input, 6)).to.be.equal(expected);
    });

    it(`TIMEPROG should return converted value`, async () => {
        const expected = "04:12-21:00_xx:xx-xx:xx_xx:xx-xx:xx";
        const input = "1. 04:12-21:00 2. --:-- - --:-- 3. --:-- - --:--";
        expect(bsb.convertToBsb(input, 9)).to.be.equal(expected);
    });
});

describe("bsb_utils => bsbcode", () => {

    it(`100 should be 000100`, async () => {
        expect(bsbutils.bsbcode(Parameter.parse("100"))).to.be.equal("000100.0");
    });

    it(`20000.0 should be 020000.0`, async () => {
        expect(bsbutils.bsbcode(Parameter.parse("20000.0"))).to.be.equal("020000.0");
    });

    it(`81!8 should be 800081`, async () => {
        expect(bsbutils.bsbcode(Parameter.parse("81!8"))).to.be.equal("800081.0");
    });
});

describe("bsb_utils => bsbSort", () => {

    it(`parameters should be sorted by parameter, address and destination`, async () => {
        const values = ["81!8", "20200.1!2", "100", "110!1", "710!7", "110!0"].map(Parameter.parse);
        values.sort(bsbutils.bsbSort);
        expect(values.map(String)).deep.equal(["100", "110!0", "110!1", "20200.1!2", "710!7", "81!8"]);
    });
});
