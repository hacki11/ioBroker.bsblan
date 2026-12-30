const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const { execFileSync } = require("node:child_process");

// Keep the existing scripts/.env location; accept root .env for older setups.
function loadSettings(
    env = process.env,
    files = [path.resolve(__dirname, "../../.devcontainer/scripts/.env"), path.resolve(__dirname, "../../.env")],
) {
    const envFile = files.find(file => fs.existsSync(file));
    return { ...(envFile ? parseEnv(fs.readFileSync(envFile, "utf8")) : {}), ...env };
}

function targetConfig(settings, requestedTarget) {
    const target = requestedTarget ?? settings.BSB_TARGET ?? "simulator";
    if (target === "simulator") {
        return { target, host: "bsblan-simulator:8081", user: "", password: "" };
    }
    if (target !== "real") {
        throw new Error("BSB_TARGET must be simulator or real");
    }
    const host = settings.BSB_IP?.trim();
    if (!host) {
        throw new Error("BSB_IP is required for the real target");
    }
    return { target, host, user: settings.BSB_USER ?? "", password: settings.BSB_PASSWORD ?? "" };
}

function configureTarget(
    config,
    run = (command, args, options) => {
        execFileSync(command, args, options);
    },
) {
    // Pass each value as one argument; spaces and shell characters in credentials stay literal.
    // Suppress CLI output because it can contain the configured password.
    for (const [field, value] of [
        ["user", config.user],
        ["password", config.password],
        ["host", config.host],
    ]) {
        run("iob", ["object", "set", "system.adapter.bsblan.0", `native.${field}=${value}`], { stdio: "pipe" });
    }
}

if (require.main === module) {
    let config;
    try {
        if (process.argv.length > 3) {
            throw new Error("Usage: postcreate_ext.sh [simulator|real]");
        }
        config = targetConfig(loadSettings(), process.argv[2]);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
    if (config) {
        try {
            configureTarget(config);
            console.log(`Configured bsblan.0 target: ${config.target}`);
        } catch {
            console.error("Could not configure bsblan.0. Check that ioBroker is running and the instance exists.");
            process.exitCode = 1;
        }
    }
}

module.exports = { loadSettings, targetConfig, configureTarget };
