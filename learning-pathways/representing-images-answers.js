"use strict";

(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.RepresentingImagesAnswers = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    const patterns = [
        ["10001", "10001", "10101", "10101", "01010"],
        ["10001", "10001", "11111", "10001", "10001"],
        ["01111", "10000", "01110", "00001", "11110"]
    ];
    const row = (value, fallback = "00000") => typeof value === "string" && /^[01]{5}$/.test(value) ? value : fallback;
    const correctGrid = (rows, index) => patterns[index].every((bits, position) => rows[position] === bits);

    function sanitize(input) {
        const source = input && typeof input === "object" ? input : {};
        const practice = { bits: row(source.practice?.bits), checked: source.practice?.checked === true };
        practice.checked = practice.checked && practice.bits === "11000";
        const grids = patterns.map((_pattern, index) => {
            const grid = source.grids?.[index];
            const rows = Array.from({ length: 5 }, (_, position) => row(grid?.rows?.[position]));
            return { rows, checked: grid?.checked === true && correctGrid(rows, index) };
        });
        const prediction = {
            square: typeof source.prediction?.square === "string" && /^[1-5]$/.test(source.prediction.square) ? source.prediction.square : "",
            colour: ["black", "white"].includes(source.prediction?.colour) ? source.prediction.colour : "",
            test: row(source.prediction?.test, "11111")
        };
        return { practice, grids, prediction };
    }

    function missing(responses) {
        return patterns.map((_pattern, index) => index)
            .filter((index) => !responses.grids?.[index]?.checked || !correctGrid(responses.grids[index].rows, index))
            .map((index) => `Grid ${index + 1}`);
    }

    return { patterns, correctGrid, sanitize, missing };
});
