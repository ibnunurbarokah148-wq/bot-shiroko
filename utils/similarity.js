// ==========================================
// TEXT SIMILARITY — Pencocokan Jawaban Game
// ==========================================

function normalizeAnswer(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function compact(value) {
    return normalizeAnswer(value).replace(/[\s-]+/g, '');
}

function bigrams(value) {
    const text = compact(value);
    const result = [];
    for (let i = 0; i < text.length - 1; i++) result.push(text.slice(i, i + 2));
    return result;
}

function similarity(a, b) {
    const first = bigrams(a);
    const second = bigrams(b);
    if (!first.length || !second.length) return normalizeAnswer(a) === normalizeAnswer(b) ? 1 : 0;

    const counts = new Map();
    for (const gram of first) counts.set(gram, (counts.get(gram) || 0) + 1);

    let matches = 0;
    for (const gram of second) {
        const count = counts.get(gram) || 0;
        if (count > 0) {
            matches++;
            counts.set(gram, count - 1);
        }
    }
    return (2 * matches) / (first.length + second.length);
}

function checkAnswer(input, expected, threshold = 0.72) {
    const normalizedInput = normalizeAnswer(input);
    const normalizedExpected = normalizeAnswer(expected);
    if (!normalizedInput) return 'wrong';

    if (normalizedInput === normalizedExpected || compact(normalizedInput) === compact(normalizedExpected)) {
        return 'correct';
    }
    return similarity(normalizedInput, normalizedExpected) >= threshold ? 'close' : 'wrong';
}

module.exports = {
    normalizeAnswer,
    similarity,
    checkAnswer
};
