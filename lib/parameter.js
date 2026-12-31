const PARAMETER_PATTERN = /^(\d+)(?:\.(\d+))?(?:!(\d+))?$/;

module.exports = class Parameter {
    /**
     * @param {string} baseId Integer parameter number, without an address or destination.
     * @param {string} [address="0"] Subparameter address.
     * @param {string} [destination] Omitted for the controller's default destination.
     */
    constructor(baseId, address = "0", destination) {
        this.baseId = baseId;
        this.address = address;
        this.destination = destination;
    }

    /**
     * @param {string} value Configured parameter, e.g. "20200.1!8".
     * @returns {Parameter} Parsed base ID, address, and optional destination.
     */
    static parse(value) {
        const match = PARAMETER_PATTERN.exec(value);
        if (!match) {
            throw new Error(`Parameter "${value}" is invalid.`);
        }
        return new Parameter(match[1], match[2], match[3]);
    }

    static isValid(value) {
        return PARAMETER_PATTERN.test(value);
    }

    get id() {
        // The API omits a trailing .0 from response keys.
        return this.baseId + (this.address === "0" ? "" : `.${this.address}`);
    }

    isInCategory(category) {
        return Number(this.baseId) >= category.min && Number(this.baseId) <= category.max;
    }

    toString() {
        return this.id + (this.destination === undefined ? "" : `!${this.destination}`);
    }
};
