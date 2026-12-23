"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const tls = require("node:tls");
const vm = require("node:vm");
const nodemailer = require("nodemailer");

const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
function extract(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, start);
  return source.slice(first, last);
}

async function smtpFixture(t, { rejectAuth = false, tlsOptions = null, startTlsOptions = null } = {}) {
  const messages = [];
  const sockets = new Set();
  const onConnection = (socket, greeting = true) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.setTimeout(5000, () => socket.destroy());
    if (greeting) socket.write("220 localhost test SMTP\r\n");
    let input = "";
    let data = null;
    let mail = null;
    const handleData = (chunk) => {
      input += chunk.toString("utf8");
      let end;
      while ((end = input.indexOf("\r\n")) !== -1) {
        const line = input.slice(0, end);
        input = input.slice(end + 2);
        if (data) {
          if (line === ".") {
            mail.data = data.join("\r\n");
            messages.push(mail);
            data = null;
            socket.write("250 queued\r\n");
          } else {
            data.push(line);
          }
        } else if (/^EHLO /i.test(line)) {
          const startTls = startTlsOptions && !socket.encrypted ? "250-STARTTLS\r\n" : "";
          socket.write(`250-localhost\r\n${startTls}250-AUTH PLAIN\r\n250 SIZE 1000000\r\n`);
        } else if (line === "STARTTLS" && startTlsOptions && !socket.encrypted) {
          socket.write("220 ready for TLS\r\n");
          socket.removeListener("data", handleData);
          const secure = new tls.TLSSocket(socket, {
            isServer: true, secureContext: tls.createSecureContext(startTlsOptions)
          });
          onConnection(secure, false);
          return;
        } else if (/^AUTH PLAIN /i.test(line)) {
          const credentials = Buffer.from(line.slice("AUTH PLAIN ".length), "base64").toString("utf8");
          socket.write(rejectAuth || credentials !== "\0synthetic\0synthetic"
            ? "535 authentication failed\r\n" : "235 authenticated\r\n");
        } else if (/^MAIL FROM:/i.test(line)) {
          mail = { from: line, recipients: [] };
          socket.write("250 sender accepted\r\n");
        } else if (/^RCPT TO:/i.test(line)) {
          mail.recipients.push(line);
          socket.write("250 recipient accepted\r\n");
        } else if (line === "DATA") {
          data = [];
          socket.write("354 send message\r\n");
        } else if (line === "QUIT") {
          socket.end("221 goodbye\r\n");
        } else {
          socket.write("500 unsupported command\r\n");
        }
      }
    };
    socket.on("data", handleData);
  };
  const server = tlsOptions
    ? tls.createServer(tlsOptions, (socket) => onConnection(socket))
    : net.createServer((socket) => onConnection(socket));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve, reject) => {
    for (const socket of sockets) socket.destroy();
    server.close((error) => error ? reject(error) : resolve());
  }));
  return { port: server.address().port, messages };
}

function mailFixture(port, tlsOptions = null, startTls = false) {
  const memoryEmailLogs = [];
  const smtpTransporter = nodemailer.createTransport({
    host: "127.0.0.1",
    port,
    secure: Boolean(tlsOptions) && !startTls,
    ...(tlsOptions ? { tls: tlsOptions, requireTLS: startTls } : { ignoreTLS: true }),
    auth: { user: "synthetic", pass: "synthetic" },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 5000
  });
  const context = vm.createContext({
    smtpTransporter,
    SMTP_FROM: "hub@example.invalid",
    hasDatabase: false,
    memoryEmailLogs,
    normalizeEmail: (value) => String(value || "").trim().toLowerCase()
  });
  vm.runInContext([
    extract("async function sendConfiguredHubEmail(", "\nasync function ensureEmailLogsSchema("),
    extract("function getHubEmailErrorMessage(", "\nfunction buildAllocationApprovalEmailHtml(")
  ].join("\n"), context);
  return { ...context, memoryEmailLogs };
}

test("authenticated SMTP sends synthetic summary and certificate attachments", async (t) => {
  const server = await smtpFixture(t);
  const client = mailFixture(server.port);
  await client.sendConfiguredHubEmail({
    to: "student@example.invalid",
    cc: ["teacher@example.invalid"],
    subject: "[DTECH HUB] Progress Summary",
    html: "<p>Synthetic progress</p>"
  });
  const pdf = Buffer.from("%PDF-synthetic");
  await client.sendConfiguredHubEmail({
    to: "student@example.invalid",
    subject: "Synthetic certificate",
    html: "<p>Synthetic certificate</p>",
    attachment: { buffer: pdf, originalname: "certificate.pdf", mimetype: "application/pdf" },
    emailType: "kit_certificate"
  });
  assert.equal(server.messages.length, 2);
  assert.match(server.messages[0].from, /hub@example\.invalid/i);
  assert.deepEqual(server.messages[0].recipients, [
    "RCPT TO:<student@example.invalid>", "RCPT TO:<teacher@example.invalid>"
  ]);
  assert.match(server.messages[0].data, /Synthetic progress/);
  assert.match(server.messages[1].data, /filename=certificate\.pdf/);
  assert.ok(server.messages[1].data.includes(pdf.toString("base64")));
  assert.equal(client.memoryEmailLogs.length, 2);
  assert.equal(client.memoryEmailLogs[0].email_type, "progress_summary");
  assert.equal(client.memoryEmailLogs[1].email_type, "kit_certificate");
});

test("SMTP authentication failures propagate without recording a sent email", async (t) => {
  const server = await smtpFixture(t, { rejectAuth: true });
  const client = mailFixture(server.port);
  await assert.rejects(client.sendConfiguredHubEmail({
    to: "student@example.invalid", subject: "Synthetic", html: "<p>Test</p>"
  }), (error) => {
    assert.equal(error.code, "EAUTH");
    assert.match(client.getHubEmailErrorMessage(error), /could not authenticate/i);
    return true;
  });
  assert.equal(server.messages.length, 0);
  assert.equal(client.memoryEmailLogs.length, 0);
});

test("authenticated SMTP works over certificate-verified local TLS", async (t) => {
  const keyPath = process.env.SMTP_TEST_TLS_KEY;
  const certPath = process.env.SMTP_TEST_TLS_CERT;
  if (!keyPath || !certPath) {
    t.skip("Set SMTP_TEST_TLS_KEY and SMTP_TEST_TLS_CERT to a synthetic localhost certificate.");
    return;
  }
  const key = fs.readFileSync(keyPath);
  const cert = fs.readFileSync(certPath);
  const server = await smtpFixture(t, { tlsOptions: { key, cert } });
  const client = mailFixture(server.port, { ca: cert, servername: "localhost" });
  await client.sendConfiguredHubEmail({
    to: "student@example.invalid", subject: "Synthetic TLS", html: "<p>TLS test</p>"
  });
  assert.equal(server.messages.length, 1);
  assert.match(server.messages[0].data, /TLS test/);
});

test("authenticated SMTP upgrades to certificate-verified local STARTTLS", async (t) => {
  const keyPath = process.env.SMTP_TEST_TLS_KEY;
  const certPath = process.env.SMTP_TEST_TLS_CERT;
  if (!keyPath || !certPath) {
    t.skip("Set SMTP_TEST_TLS_KEY and SMTP_TEST_TLS_CERT to a synthetic localhost certificate.");
    return;
  }
  const key = fs.readFileSync(keyPath);
  const cert = fs.readFileSync(certPath);
  const server = await smtpFixture(t, { startTlsOptions: { key, cert } });
  const client = mailFixture(server.port, { ca: cert, servername: "localhost" }, true);
  await client.sendConfiguredHubEmail({
    to: "student@example.invalid", subject: "Synthetic STARTTLS", html: "<p>STARTTLS test</p>"
  });
  assert.equal(server.messages.length, 1);
  assert.match(server.messages[0].data, /STARTTLS test/);
});
