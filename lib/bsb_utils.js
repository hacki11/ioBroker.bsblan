const bsbSort = (a, b) => {
    return bsbcode(a).localeCompare(bsbcode(b));
};

/**
 * @param {import("./parameter")} param
 */
function bsbcode(param) {
    const dest = param.destination ?? "0";
    const address = param.address;
    const parameter = param.baseId;

    return `${dest + parameter.padStart(5, "0")}.${address}`;
}

module.exports = {
    bsbSort,
    bsbcode,
};
