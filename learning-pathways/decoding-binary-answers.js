"use strict";

(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.DecodingBinaryAnswers = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    const places = [128, 64, 32, 16, 8, 4, 2, 1];
    const words = ["I", "CAN", "CODE"];
    const letters = words.join("").split("");
    const valueOf = (letter) => letter.charCodeAt(0) - 64;
    const patternOf = (letter) => valueOf(letter).toString(2).padStart(8, "0");

    function sanitizeAnswer(input) {
        const total = typeof input?.total === "string" && /^\d{1,3}$/.test(input.total) ? input.total : "";
        const letter = typeof input?.letter === "string" && /^[a-z]$/i.test(input.letter) ? input.letter.toUpperCase() : "";
        return { total, letter, checked: input?.checked === true };
    }

    function correct(answer, letter) {
        return /^\d{1,3}$/.test(answer?.total || "") &&
            Number(answer.total) === valueOf(letter) &&
            String(answer.letter || "").toUpperCase() === letter;
    }

    function sanitize(input) {
        const source = input && typeof input === "object" ? input : {};
        const practice = sanitizeAnswer(source.practice);
        practice.checked = practice.checked && correct(practice, "E");
        const answers = letters.map((letter, index) => {
            const answer = sanitizeAnswer(source.answers?.[index]);
            answer.checked = answer.checked && correct(answer, letter);
            return answer;
        });
        return { practice, answers };
    }

    function missing(responses) {
        return letters.map((letter, index) => ({ letter, index }))
            .filter(({ letter, index }) => !responses.answers?.[index]?.checked || !correct(responses.answers[index], letter))
            .map(({ index }) => `Letter ${index + 1}`);
    }

    return { places, words, letters, valueOf, patternOf, correct, sanitize, missing };
});
