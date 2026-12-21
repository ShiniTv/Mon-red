/**
 * Puente local WhatsApp para MON-RED (whatsapp-web.js).
 * Compatible con:
 *   POST /message/sendText/{instance}
 *   body: { number, text|message }
 *   headers: apikey | Authorization: Bearer ...
 */
const path = require('path');
const fs = require('fs');
const express = require('express');
const qrcode = require('qrcode-terminal');
const { Client, LocalAuth } = require('whatsapp-web.js');

function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (!(k in process.env)) process.env[k] = v;
  }
}

loadEnv();

const PORT = Number(process.env.PORT || 3001);
/** Solo localhost por defecto (C4). Override: BIND_HOST=0.0.0.0 solo si hay firewall. */
const BIND_HOST = (process.env.BIND_HOST || '127.0.0.1').trim() || '127.0.0.1';
const API_KEY = (process.env.AUTHENTICATION_API_KEY || '').trim();
if (!API_KEY) {
  console.error(
    '[wwebjs] AUTHENTICATION_API_KEY es obligatoria. Define la clave en .env y la misma en el canal WhatsApp de MON-RED.'
  );
  process.exit(1);
}
const authDir = path.join(__dirname, '.wwebjs_auth');
const hasSession = fs.existsSync(authDir);
// Tras primera vinculación conviene headless; la primera vez muestra ventana para QR.
const HEADLESS =
  process.env.HEADLESS != null
    ? String(process.env.HEADLESS).toLowerCase() === 'true'
    : hasSession;

function findBrowser() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    path.join(process.env['PROGRAMFILES'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['PROGRAMFILES'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || undefined;
}

let ready = false;
let starting = true;
let lastQr = null;
let lastError = null;
let clientInfo = null;
let sendQueue = Promise.resolve();
const startedAt = Date.now();

/** Anti-abuso: pausa entre envíos y tope por destino. */
const SEND_GAP_MS = Math.max(0, Number(process.env.SEND_GAP_MS || 4000));
const RATE_LIMIT_MAX = Math.max(1, Number(process.env.RATE_LIMIT_MAX || 20));
const RATE_LIMIT_WINDOW_MS = Math.max(
  60_000,
  Number(process.env.RATE_LIMIT_WINDOW_MS || 10 * 60 * 1000)
);
const sendTimestampsByDest = new Map();
let lastSendAt = 0;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function assertRateLimit(dest) {
  const now = Date.now();
  let arr = sendTimestampsByDest.get(dest) || [];
  arr = arr.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (arr.length >= RATE_LIMIT_MAX) {
    const err = new Error(
      `Rate limit: máx ${RATE_LIMIT_MAX} msgs / ${Math.round(RATE_LIMIT_WINDOW_MS / 60000)} min`
    );
    err.code = 429;
    throw err;
  }
  arr.push(now);
  sendTimestampsByDest.set(dest, arr);
}

const browserPath = findBrowser();
const puppeteerOpts = {
  headless: HEADLESS,
  timeout: 120000,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-extensions',
  ],
};
if (browserPath) {
  puppeteerOpts.executablePath = browserPath;
  console.log('[wwebjs] Navegador:', browserPath);
} else {
  console.warn('[wwebjs] No se encontró Chrome/Edge; Puppeteer usará su Chromium si está instalado.');
}
console.log('[wwebjs] headless =', HEADLESS, '| sesión previa =', hasSession);

const client = new Client({
  authStrategy: new LocalAuth({
    // Sin clientId: reutiliza la sesión ya vinculada en .wwebjs_auth/session
    dataPath: authDir,
  }),
  puppeteer: puppeteerOpts,
  authTimeoutMs: 120000,
  qrMaxRetries: 8,
  restartOnAuthFail: true,
});

client.on('qr', (qr) => {
  ready = false;
  starting = false;
  lastQr = qr;
  lastError = null;
  console.log('\n=== Escanea este QR con WhatsApp (Dispositivos vinculados) ===\n');
  qrcode.generate(qr, { small: true });
  console.log('\nEstado: http://127.0.0.1:' + PORT + '/status\n');
});

client.on('loading_screen', (percent, message) => {
  console.log(`[wwebjs] Cargando ${percent}% ${message || ''}`);
});

client.on('authenticated', () => {
  console.log('[wwebjs] Autenticado. Guardando sesión…');
});

client.on('ready', () => {
  ready = true;
  starting = false;
  lastQr = null;
  lastError = null;
  clientInfo = client.info || null;
  console.log('[wwebjs] LISTO. WhatsApp conectado.');
  if (clientInfo) {
    console.log('[wwebjs] Cuenta:', clientInfo.pushname || '', clientInfo.wid?.user || '');
  }
});

client.on('auth_failure', (msg) => {
  ready = false;
  starting = false;
  lastError = String(msg || 'auth_failure');
  console.error('[wwebjs] Falló autenticación:', lastError);
});

let reconnectTimer = null;
client.on('disconnected', (reason) => {
  ready = false;
  starting = false;
  lastError = 'disconnected: ' + reason;
  console.warn('[wwebjs] Desconectado:', reason);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    starting = true;
    console.warn('[wwebjs] Reintentando initialize…');
    client.initialize().catch((e) => {
      lastError = String(e);
      console.error(e);
    });
  }, 8000);
});

function checkApiKey(req, res, next) {
  const hdr =
    req.header('apikey') ||
    (req.header('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!hdr || hdr !== API_KEY) {
    return res.status(401).json({ error: 'API key inválida o ausente' });
  }
  next();
}

/** Normaliza destino a chatId de whatsapp-web.js */
function normalizeRaw(raw) {
  let s = String(raw || '').trim();
  if (!s) throw new Error('Falta number/destino');
  if (s.includes('@')) return s;
  s = s.replace(/[^\d]/g, '');
  if (!s) throw new Error('Número inválido');
  // Venezuela local 04xx… → 58…
  if (s.startsWith('0') && s.length >= 10) {
    s = '58' + s.slice(1);
  }
  return s;
}

async function resolveChatId(raw) {
  const norm = normalizeRaw(raw);
  if (norm.includes('@g.us') || norm.includes('@c.us') || norm.includes('@lid')) {
    return norm;
  }
  // Número puro: resolver ID real (mejor que asumir @c.us)
  const digits = norm.replace(/[^\d]/g, '');
  try {
    const id = await client.getNumberId(digits);
    if (id && id._serialized) return id._serialized;
  } catch (_) {
    // fallback abajo
  }
  return `${digits}@c.us`;
}

async function sendText(number, text) {
  if (!ready) {
    const err = new Error(
      lastQr
        ? 'WhatsApp no listo: escanea el QR (mira la consola o /status)'
        : starting
          ? 'WhatsApp iniciando, espera unos segundos'
          : lastError || 'WhatsApp no conectado aún'
    );
    err.code = 503;
    throw err;
  }
  const body = String(text || '').trim();
  if (!body) throw new Error('Mensaje vacío');

  const chatId = await resolveChatId(number);
  // Cola serial + pacing: evita ráfagas que puedan bloquear el número
  const job = sendQueue.then(async () => {
    assertRateLimit(chatId);
    const wait = lastSendAt > 0 ? Math.max(0, SEND_GAP_MS - (Date.now() - lastSendAt)) : 0;
    if (wait > 0) await sleep(wait);
    const result = await client.sendMessage(chatId, body);
    lastSendAt = Date.now();
    return {
      ok: true,
      id: result?.id?._serialized || null,
      to: chatId,
    };
  });
  sendQueue = job.catch(() => {});
  return job;
}

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/status', checkApiKey, (req, res) => {
  res.json({
    ready,
    starting,
    has_qr: Boolean(lastQr),
    last_error: lastError,
    uptime_sec: Math.floor((Date.now() - startedAt) / 1000),
    send_gap_ms: SEND_GAP_MS,
    rate_limit_max: RATE_LIMIT_MAX,
    rate_limit_window_ms: RATE_LIMIT_WINDOW_MS,
    account: clientInfo
      ? { pushname: clientInfo.pushname, user: clientInfo.wid?.user }
      : null,
    mon_red_url: `http://127.0.0.1:${PORT}/message/sendText/monred`,
  });
});

app.get('/health', (_req, res) => {
  if (!ready) return res.status(503).json({ ok: false, ready, starting });
  res.json({ ok: true, ready });
});

app.get('/groups', checkApiKey, async (_req, res) => {
  try {
    if (!ready) {
      return res.status(503).json({ error: 'WhatsApp no listo: escanea el QR' });
    }
    const chats = await client.getChats();
    const groups = chats
      .filter((chat) => chat.isGroup)
      .map((chat) => ({
        id: chat.id?._serialized || String(chat.id || ''),
        name: chat.name || 'Grupo sin nombre',
      }))
      .filter((group) => group.id)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    res.json({ groups });
  } catch (e) {
    console.error('[wwebjs] groups error:', e.message || e);
    res.status(500).json({ error: e.message || String(e) });
  }
});

async function handleSend(req, res) {
  try {
    const number = req.body?.number || req.body?.phone || req.body?.to;
    const text = req.body?.text || req.body?.message || '';
    const out = await sendText(number, text);
    res.json(out);
  } catch (e) {
    const code = e.code === 503 ? 503 : e.code === 429 ? 429 : 400;
    console.error('[wwebjs] send error:', e.message || e);
    res.status(code).json({ error: e.message || String(e) });
  }
}

app.post('/message/sendText/:instance', checkApiKey, handleSend);
app.post('/send', checkApiKey, handleSend);

const server = app.listen(PORT, BIND_HOST, () => {
  console.log(`[wwebjs] Escuchando http://${BIND_HOST}:${PORT} (solo local por defecto)`);
  console.log(`[wwebjs] URL para MON-RED: http://127.0.0.1:${PORT}/message/sendText/monred`);
  console.log('[wwebjs] API key obligatoria (header apikey o Authorization: Bearer)');
  starting = true;
  client.initialize().catch((e) => {
    starting = false;
    lastError = String(e);
    console.error('[wwebjs] No se pudo iniciar cliente:', e);
  });
});

async function shutdown(signal) {
  console.log(`[wwebjs] ${signal}: cerrando…`);
  try {
    server.close();
  } catch (_) {}
  try {
    await client.destroy();
  } catch (_) {}
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
