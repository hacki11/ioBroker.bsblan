// Representative controller data, independent of the adapter implementation.
const categories = {
    0: { name: "Time of day and date", min: 0, max: 6 },
    1: { name: "Operator section", min: 20, max: 70 },
    3: { name: "Time program heating circuit 1", min: 500, max: 516 },
    6: { name: "Heating circuit 1", min: 700, max: 900 },
    26: { name: "Diagnostics consumers", min: 8700, max: 9099 },
    44: { name: "User sensors", min: 20000, max: 20999 },
};

const parameters = {
    0: ["Time of day", 5, "30.12.2026 12:00:00", "", false],
    20: ["Language", 1, "0", "", false],
    500: ["Preselection", 1, "0", "", false],
    501: ["1st phase on", 4, "06:00", "", false],
    502: ["1st phase off", 4, "22:00", "", false],
    700: ["Operating mode", 1, "1", "", false],
    710: ["Comfort setpoint", 0, "21.0", "&deg;C", false],
    712: ["Reduced setpoint", 0, "18.0", "&deg;C", false],
    720: ["Heating curve slope", 0, "1.5", "", false],
    8700: ["Outside temperature", 0, "5.5", "&deg;C", true],
    8740: ["Room temperature 1", 0, "20.5", "&deg;C", true],
    8743: ["Flow temperature 1", 0, "35.0", "&deg;C", true],
    20050: ["24h average outside temperature", 0, "6.2", "&deg;C", true],
    20051: ["24h average room temperature", 0, "20.1", "&deg;C", true],
    20200.1: ["OneWire sensor 1", 0, "22.5", "&deg;C", true],
};

const enums = {
    20: ["English", "German"],
    500: ["Monday to Sunday", "Monday to Friday", "Saturday to Sunday"],
    700: ["Protection", "Automatic", "Reduced", "Comfort"],
};

module.exports = { categories, parameters, enums };
