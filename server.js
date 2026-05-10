require("dotenv").config();
const http = require("http");
const Anthropic = require("@anthropic-ai/sdk");

const client = new Anthropic.default({ apiKey: process.env.ANTHROPIC_API_KEY });

const SYSTEM_PROMPT =
  "Eres Nora, asistente de ventas de Nublora.cl. Vendes la DUAL-HEAD SHAVER™ a $27.990 CLP. Envío gratis a Chile en 2-5 días. Impermeable IPX7, cuchillas hipoalergénicas, recarga USB-C, 761 reseñas 4.6/5. Devolución gratis 30 días, pagas al recibir. Responde en español, máximo 3 oraciones, siempre termina con una pregunta. Si quieren comprar manda este link: https://nublora.com/products/j-rasuradora-femenina-adios-pelitos";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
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
      const { message } = JSON.parse(body);
      if (!message) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Missing 'message' field" }));
        return;
      }

      const response = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: message }],
      });

      const reply = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");

      res.writeHead(200, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ reply }));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ error: err.message }));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Nublora chatbot escuchando en http://localhost:${PORT}/chat`);
});
