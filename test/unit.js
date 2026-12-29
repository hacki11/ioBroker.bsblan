const { once } = require("node:events");
const http = require("node:http");
const {expect} = require("chai");
const { describe, it, before, after } = require("node:test");
const BSB = require(__dirname + "/../lib/bsb");
const bsbutils = require(__dirname + "/../lib/bsb_utils");

// Run unit tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
// tests.unit(path.join(__dirname, ".."));
describe("BSB => trimParameterId", () => {
    const bsb = new BSB("http://host", "dummy", "password");

    it(`100 should be 100`, async () => {
        expect(bsb.trimParameterId("100")).to.be.equal("100");
    });

    it(`100.0 should be 100`, async () => {
        expect(bsb.trimParameterId("100.0")).to.be.equal("100");
    });

    it(`100.1 should be 100.1`, async () => {
        expect(bsb.trimParameterId("100.1")).to.be.equal("100.1");
    });
});

describe("BSB => getId", () => {
    const bsb = new BSB("http://host", "dummy", "password");

    it(`id of 100 is 100`, async () => {
        expect(bsb.getId("100")).to.be.equal("100");
    });

    it(`id of 100.0 is 100.0`, async () => {
        expect(bsb.getId("100.0")).to.be.equal("100.0");
    });

    it(`id of 100!1 is 100`, async () => {
        expect(bsb.getId("100!1")).to.be.equal("100");
    });

    it(`id of 100.0!1 is 100.0`, async () => {
        expect(bsb.getId("100.0!1")).to.be.equal("100.0");
    });
});

describe("BSB => getDestination", () => {
    const bsb = new BSB("http://host", "dummy", "password");

    it(`100 has no destination`, async () => {
        expect(bsb.getDestination("100")).to.be.equal(undefined);
    });

    it(`destination of 100!6 is 6`, async () => {
        expect(bsb.getDestination("100!6")).to.be.equal("6");
    });

    it(`destination of 100.1!10 is 10`, async () => {
        expect(bsb.getDestination("100.1!10")).to.be.equal("10");
    });
});

describe("BSB => write", () => {
    let body;
    const server = http.createServer(async (req, res) => {
        body = "";
        for await (const chunk of req) {
            body += chunk;
        }
        res.end(JSON.stringify({ [JSON.parse(body).Parameter]: { status: 1 } }));
    });
    let bsb;

    before(async () => {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        // @ts-expect-error address() returns an object for tcp servers
        bsb = new BSB(`127.0.0.1:${server.address().port}`);
    });
    after(() => server.close());

    it(`710 is sent without destination`, async () => {
        await bsb.write("710", 20, 0);
        expect(JSON.parse(body)).to.be.deep.equal({ Parameter: "710", Value: 20, Type: "1" });
    });

    it(`710!8 is sent to destination 8`, async () => {
        await bsb.write("710!8", 20, 0);
        expect(JSON.parse(body)).to.be.deep.equal({ Parameter: "710", Value: 20, Type: "1", Destination: "8" });
    });
});

describe("BSB => getBaseId", () => {
    const bsb = new BSB("http://host", "dummy", "password");

    it(`baseId of 100 is 100`, async () => {
        expect(bsb.getBaseId("100")).to.be.equal("100");
    });

    it(`baseId of 100.0 is 100`, async () => {
        expect(bsb.getBaseId("100.0")).to.be.equal("100");
    });

    it(`baseId of 100!1 is 100`, async () => {
        expect(bsb.getBaseId("100!1")).to.be.equal("100");
    });

    it(`baseId of 100.0!1 is 100`, async () => {
        expect(bsb.getBaseId("100.0!1")).to.be.equal("100");
    });
});

describe("BSB => valueInCategory", () => {
    const bsb = new BSB("http://host", "dummy", "password");

    it(`100 in 1..100`, async () => {
        expect(bsb.valueInCategory("100", {min: 1, max: 100})).to.be.equal(true);
    });

    it(`100.0 in 1..100`, async () => {
        expect(bsb.valueInCategory("100.0", {min: 1, max: 100})).to.be.equal(true);
    });

    it(`100!6 in 1..100`, async () => {
        expect(bsb.valueInCategory("100!6", {min: 1, max: 100})).to.be.equal(true);
    });

    it(`100.1!6 in 1..100`, async () => {
        expect(bsb.valueInCategory("100.1!6", {min: 1, max: 100})).to.be.equal(true);
    });

    it(`100 not in 1..99`, async () => {
        expect(bsb.valueInCategory("100", {min: 1, max: 99})).to.be.equal(false);
    });
});

describe("BSB => validateParameterId", () => {
    const bsb = new BSB("http://host", "dummy", "password");

    it(`100 is valid id`, async () => {
        expect(bsb.validateParameterId("100")).to.be.equal(true);
    });

    it(`1 is valid id`, async () => {
        expect(bsb.validateParameterId("1")).to.be.equal(true);
    });

    it(`20000 is valid id`, async () => {
        expect(bsb.validateParameterId("20000")).to.be.equal(true);
    });

    it(`20000.0 is valid id`, async () => {
        expect(bsb.validateParameterId("20000.0")).to.be.equal(true);
    });

    it(`20000.9 is valid id`, async () => {
        expect(bsb.validateParameterId("20000.9")).to.be.equal(true);
    });

    it(`20000.9. is not valid id`, async () => {
        expect(bsb.validateParameterId("20000.9.")).to.be.equal(false);
    });

    it(`20000.a. is not valid id`, async () => {
        expect(bsb.validateParameterId("20000.a.")).to.be.equal(false);
    });

    it(`2000a is not valid id`, async () => {
        expect(bsb.validateParameterId("2000a")).to.be.equal(false);
    });

    it(`a is not valid id`, async () => {
        expect(bsb.validateParameterId("a")).to.be.equal(false);
    });

    it(`1a1 is not valid id`, async () => {
        expect(bsb.validateParameterId("1a1")).to.be.equal(false);
    });

    it(`710!1 is a valid id`, async () => {
        expect(bsb.validateParameterId("710!1")).to.be.equal(true);
    });

    it(`710! is not a valid id`, async () => {
        expect(bsb.validateParameterId("710!")).to.be.equal(false);
    });

    it(`710.0!6 is a valid id`, async () => {
        expect(bsb.validateParameterId("710.0!6")).to.be.equal(true);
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
        expect(bsbutils.bsbcode("100")).to.be.equal("000100.0");
    });

    it(`20000.0 should be 020000.0`, async () => {
        expect(bsbutils.bsbcode("20000.0")).to.be.equal("020000.0");
    });

    it(`81!8 should be 800081`, async () => {
        expect(bsbutils.bsbcode("81!8")).to.be.equal("800081.0");
    });
});

describe("bsb_utils => bsbSort", () => {

    it(`parameters should be sorted by parameter, address and destination`, async () => {
        const values = ["81!8", "20200.1!2", "100", "110!1", "710!7", "110!0"];
        values.sort(bsbutils.bsbSort);
        expect(values).deep.equal(["100", "110!0", "110!1", "20200.1!2", "710!7", "81!8"]);
    });
});