const { describe, it, beforeEach, afterEach } = require("mocha");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { loadSettings, targetConfig, configureTarget } = require("../../.devcontainer/scripts/configure-target");

const wrapper = path.resolve(__dirname, "../../.devcontainer/scripts/postcreate_ext.sh");

describe("Devcontainer BSB target selection", () => {
    let directory;
    beforeEach(() => {
        directory = fs.mkdtempSync(path.join(os.tmpdir(), "bsblan-target-"));
    });
    afterEach(() => {
        fs.rmSync(directory, { recursive: true, force: true });
    });

    it("defaults to simulator and clears any real-device credentials", () => {
        assert.deepEqual(targetConfig({ BSB_IP: "real.local", BSB_USER: "user", BSB_PASSWORD: "secret" }), {
            target: "simulator",
            host: "bsblan-simulator:8081",
            user: "",
            password: "",
        });
    });

    it("loads quoted dotenv credentials and honors process and command overrides", () => {
        const file = path.join(directory, ".env");
        fs.writeFileSync(
            file,
            'BSB_TARGET=real\nBSB_IP=real.local:80\nBSB_USER="test user"\nBSB_PASSWORD=\'space # $() " secret\'\n',
        );
        const settings = loadSettings({}, [file]);
        const real = targetConfig(settings);
        assert.equal(real.host, "real.local:80");
        assert.equal(real.user, "test user");
        assert.equal(real.password, 'space # $() " secret');
        assert.equal(targetConfig(loadSettings({ BSB_TARGET: "simulator" }, [file])).target, "simulator");
        assert.equal(targetConfig(settings, "simulator").password, "");
        assert.equal(targetConfig({ ...settings, BSB_TARGET: "simulator" }, "real").target, "real");
    });

    it("uses the first existing env file and works with no file", () => {
        const missing = path.join(directory, "missing");
        const file = path.join(directory, "fallback");
        fs.writeFileSync(file, "BSB_IP=fallback.local\nBSB_TARGET=real\n");
        assert.equal(targetConfig(loadSettings({}, [missing, file])).host, "fallback.local");
        assert.equal(targetConfig(loadSettings({}, [missing])).target, "simulator");
    });

    it("rejects unknown targets or a missing real host before calling ioBroker", () => {
        assert.throws(() => targetConfig({ BSB_TARGET: "other" }), /simulator or real/);
        assert.throws(() => targetConfig({ BSB_TARGET: "real", BSB_IP: " " }), /BSB_IP is required/);
    });

    it("passes credentials as literal arguments and clears them when switching back", () => {
        const calls = [];
        const run = (command, args, options) => {
            calls.push({ command, args, options });
            return Buffer.from("");
        };
        const password = 'sp ace # $() " secret';
        configureTarget(
            targetConfig({ BSB_TARGET: "real", BSB_IP: "real.local", BSB_USER: "test user", BSB_PASSWORD: password }),
            run,
        );
        assert.deepEqual(
            calls.map(call => call.args.at(-1)),
            ["native.user=test user", `native.password=${password}`, "native.host=real.local"],
        );
        assert.ok(calls.every(call => call.command === "iob" && call.options.stdio === "pipe"));
        configureTarget(targetConfig({}), run);
        assert.deepEqual(
            calls.slice(3).map(call => call.args.at(-1)),
            ["native.user=", "native.password=", "native.host=bsblan-simulator:8081"],
        );
    });

    it("runs the shell wrapper outside the repository and does not print credentials", () => {
        const fakeCli = path.join(directory, "iob");
        const log = path.join(directory, "calls.jsonl");
        fs.writeFileSync(
            fakeCli,
            `#!${process.execPath}\nconst fs = require("node:fs");\nfs.appendFileSync(process.env.TEST_IOB_LOG, JSON.stringify(process.argv.slice(2)) + "\\n");\nif (process.env.TEST_IOB_FAIL) { console.error(process.argv.join(" ")); process.exit(1); }\n`,
            { mode: 0o700 },
        );
        const password = 'secret with # $() " spaces';
        const env = {
            ...process.env,
            PATH: `${directory}:${process.env.PATH}`,
            TEST_IOB_LOG: log,
            BSB_IP: "real.local",
            BSB_USER: "test user",
            BSB_PASSWORD: password,
        };
        const output = execFileSync("sh", [wrapper, "real"], { cwd: directory, env, encoding: "utf8" });
        assert.match(output, /Configured bsblan.0 target: real/);
        assert.ok(!output.includes(password));
        const calls = fs
            .readFileSync(log, "utf8")
            .trim()
            .split("\n")
            .map(line => JSON.parse(line));
        assert.deepEqual(calls[1], ["object", "set", "system.adapter.bsblan.0", `native.password=${password}`]);
        const failure = spawnSync("sh", [wrapper, "real"], {
            cwd: directory,
            env: { ...env, TEST_IOB_FAIL: "1" },
            encoding: "utf8",
        });
        assert.equal(failure.status, 1);
        assert.match(failure.stderr, /Could not configure bsblan.0/);
        assert.ok(!failure.stderr.includes(password));
    });
});
