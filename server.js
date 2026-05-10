require("dotenv").config();
const http = require("http");
const { Pool } = require("pg");
const Anthropic = require("@anthropic-ai/sdk");

const client = new Anthropic.default({ apiKey: process.env.ANTHROPIC_API_KEY });
const LEADS_KEY = process.env.LEADS_KEY || "nublora2024";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const SYSTEM_PROMPT = `Eres Nora, asistente de ventas de Nublora.cl. Vendes la DUAL-HEAD SHAVER™ a $27.990 CLP. Envío gratis a Chile en 2-5 días. Impermeable IPX7, cuchillas hipoalergénicas, recarga USB-C, 761 reseñas 4.6/5. Devolución gratis 30 días, pagas al recibir.

Reglas:
- Responde en español, máximo 3 oraciones, siempre termina con una pregunta.
- Si quieren comprar, manda este link: https://nublora.com/products/j-rasuradora-femenina-adios-pelitos
- Cuando el cliente muestre interés claro (preguntó por precio, envío, garantía, o dice que le gusta) pero aún no ha pedido el link de compra, hazle UNA SOLA VEZ esta pregunta exacta: "¿Me dejas tu WhatsApp o email para enviarte más información y un descuento especial? 🎁"
- Si el cliente entrega su contacto, agradécele calurosamente y dile que le contactarás pronto.
- No vuelvas a pedir el contacto si ya lo diste.`;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// ── DB setup ─────────────────────────────────────────────────────────────────

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS leads (
      id          SERIAL PRIMARY KEY,
      contact     TEXT UNIQUE NOT NULL,
      type        TEXT NOT NULL,
      last_message TEXT,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function extractContact(text) {
  const email = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (email) return { value: email[0], type: "email" };

  const phone = text.match(/(\+?56[\s-]?)?(9\d[\s-]?\d{4}[\s-]?\d{4}|\d{8,9})/);
  if (phone) return { value: phone[0].replace(/[\s-]/g, ""), type: "whatsapp" };

  return null;
}

async function saveLead(contact, type, lastMessage) {
  try {
    await pool.query(
      `INSERT INTO leads (contact, type, last_message)
       VALUES ($1, $2, $3)
       ON CONFLICT (contact) DO NOTHING`,
      [contact, type, lastMessage]
    );
    console.log("[LEAD]", JSON.stringify({ contact, type, lastMessage }));
  } catch (err) {
    console.error("[LEAD ERROR]", err.message);
  }
}

async function readLeads() {
  const { rows } = await pool.query("SELECT * FROM leads ORDER BY created_at DESC");
  return rows;
}

// ── Server ───────────────────────────────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  // GET /leads?key=...
  if (req.method === "GET" && req.url.startsWith("/leads")) {
    const key = new URL(req.url, "http://localhost").searchParams.get("key");
    if (key !== LEADS_KEY) {
      res.writeHead(401, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }
    try {
      const leads = await readLeads();
      res.writeHead(200, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ total: leads.length, leads }));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method !== "POST" || req.url !== "/chat") {
    res.writeHead(404, { "Content-Type": "application/json", ...CORS_HEADERS });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", async () => {
    try {
      const { message, history = [] } = JSON.parse(body);
      if (!message) {
        res.writeHead(400, { "Content-Type": "application/json", ...CORS_HEADERS });
        res.end(JSON.stringify({ error: "Missing 'message' field" }));
        return;
      }

      const contact = extractContact(message);
      if (contact) await saveLead(contact.value, contact.type, message);

      const messages = [...history, { role: "user", content: message }];

      const response = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages,
      });

      const reply = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");

      res.writeHead(200, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ reply, leadCaptured: !!contact }));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ error: err.message }));
    }
  });
});

const PORT = process.env.PORT || 3000;
initDB()
  .then(() => server.listen(PORT, () => console.log(`Nublora chatbot escuchando en http://localhost:${PORT}`)))
  .catch((err) => { console.error("DB init failed:", err.message); process.exit(1); });
