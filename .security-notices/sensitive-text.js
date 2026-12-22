"use strict";

const secretPattern = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:password|passwd|api[_ -]?key|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token|recovery[_ -]?code)\s*[:=]\s*\S+|\bBearer\s+[A-Za-z0-9._~+\/-]{12,}|\bAIza[0-9A-Za-z_-]{30,}/i;

module.exports = (value) => secretPattern.test(value);
