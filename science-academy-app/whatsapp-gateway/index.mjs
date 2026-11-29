// Science Academy WhatsApp gateway.
// Logs in to the academy's WhatsApp number like WhatsApp Web (scan the QR once),
// then picks up messages from the app's outbox and sends them slowly.
// Settings: config.json in this folder (download it from the app: Admin → WhatsApp).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import makeWASocket, { Browsers, DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from "@whiskeysockets/baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = {
  dailyLimit: 250, // most messages in one day (protects the number)
  minGapSeconds: 10, // wait between two messages, at least...
  maxGapSeconds: 25, // ...and at most
  autoReply: "",
  ...JSON.parse(fs.readFileSync(path.join(here, "config.json"), "utf8")),
};
const appUrl = String(cfg.appUrl).replace(/\/+$/, "");
const headers = { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" };
const authDir = path.join(here, "auth");
const countFile = path.join(here, "sent-today.json");

let sock = null;
let connected = false;
let number = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString("en-IN"), ...a);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function sentToday() {
  try {
    const c = JSON.parse(fs.readFileSync(countFile, "utf8"));
    return c.date === today() ? c.n : 0;
  } catch {
    return 0;
  }
}
function countOne() {
  fs.writeFileSync(countFile, JSON.stringify({ date: today(), n: sentToday() + 1 }));
}

async function report(state, extra = {}) {
  try {
    await fetch(`${appUrl}/api/wa/gateway`, { method: "POST", headers, body: JSON.stringify({ state, number, ...extra }) });
  } catch (e) {
    log("Could not reach the app:", e.message);
  }
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const latest = await fetchLatestBaileysVersion().catch(() => null);
  sock = makeWASocket({
    auth: state,
    version: latest?.version,
    logger: pino({ level: "silent" }),
    browser: Browsers.windows("Science Academy"),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async (u) => {
    if (u.qr) {
      log("Scan this QR: WhatsApp on the academy phone → Linked devices → Link a device. (Also shown in the app: Admin → WhatsApp.)");
      qrcode.generate(u.qr, { small: true });
      await report("qr", { qr: u.qr });
    }
    if (u.connection === "open") {
      connected = true;
      number = (sock.user?.id ?? "").split(":")[0].split("@")[0] || null;
      log(`Connected as ${number}. Sending messages from the app.`);
      await report("connected");
    }
    if (u.connection === "close") {
      connected = false;
      const code = u.lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        log("Logged out from the phone. Starting again: scan the new QR.");
        fs.rmSync(authDir, { recursive: true, force: true });
        number = null;
        await report("logged_out");
      } else {
        log("Connection closed, reconnecting...");
      }
      setTimeout(() => start().catch((e) => log("Start failed:", e.message)), 3000);
    }
  });

  // Optional: a polite automatic reply (once a day per person) to anyone who writes to this number.
  const replied = new Map();
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (!cfg.autoReply || type !== "notify") return;
    for (const m of messages) {
      const jid = m.key?.remoteJid ?? "";
      if (m.key?.fromMe || !jid.endsWith("@s.whatsapp.net")) continue;
      if (replied.get(jid) === today()) continue;
      replied.set(jid, today());
      await sleep(3000);
      await sock.sendMessage(jid, { text: cfg.autoReply }).catch(() => null);
    }
  });
}

async function work() {
  for (;;) {
    let busy = false;
    try {
      const limit = connected && sentToday() < cfg.dailyLimit ? 3 : 0;
      const res = await fetch(`${appUrl}/api/wa/outbox?limit=${limit}`, { headers });
      if (res.status === 401) log("The app refused the key. Download a fresh config.json from Admin → WhatsApp.");
      const { messages = [] } = res.ok ? await res.json() : {};
      for (const m of messages) {
        busy = true;
        let ok = false;
        let error = null;
        try {
          const [found] = (await sock.onWhatsApp(`${m.to}@s.whatsapp.net`)) ?? [];
          if (!found?.exists) error = "This number is not on WhatsApp";
          else {
            await sock.sendMessage(found.jid, { text: m.text });
            ok = true;
            countOne();
          }
        } catch (e) {
          error = String(e?.message ?? e).slice(0, 200);
        }
        log(ok ? `Sent to ${m.to}` : `Not sent to ${m.to}: ${error}`);
        await fetch(`${appUrl}/api/wa/outbox`, { method: "POST", headers, body: JSON.stringify({ id: m.id, ok, error }) }).catch(() => null);
        const gap = cfg.minGapSeconds + Math.random() * Math.max(0, cfg.maxGapSeconds - cfg.minGapSeconds);
        await sleep(gap * 1000);
      }
      if (connected && sentToday() >= cfg.dailyLimit) log(`Daily limit of ${cfg.dailyLimit} reached; the rest go tomorrow.`);
    } catch (e) {
      log("Could not reach the app:", e.message);
    }
    await sleep(busy ? 1000 : 20000);
  }
}

log("Science Academy WhatsApp gateway starting. Keep this window open.");
await report("starting");
await start();
await work();
