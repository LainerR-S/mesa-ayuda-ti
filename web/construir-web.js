// Genera web/index.html (demo independiente) a partir de web/plantilla.html, mcp/reglas.js y datos/*.csv.
// Uso: node web/construir-web.js   (o  npm run web  desde mcp/)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leerCsv } from "../mcp/db.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const reglas = fs.readFileSync(path.join(AQUI, "..", "mcp", "reglas.js"), "utf8").replace(/^export /gm, "");
const datos = {
  tecnicos: leerCsv("tecnicos.csv").map((t) => ({ ...t, id: Number(t.id) })),
  kb: leerCsv("base_conocimiento.csv").map((k) => ({ ...k, id: Number(k.id) })),
  tickets: leerCsv("tickets_prueba.csv"),
};
const html = fs.readFileSync(path.join(AQUI, "plantilla.html"), "utf8")
  .replace("/*__REGLAS__*/", () => reglas)
  .replace("/*__DATOS__*/", () => JSON.stringify(datos).replace(/</g, "\\u003c"));
fs.writeFileSync(path.join(AQUI, "index.html"), html, "utf8");
console.log("web/index.html generado");
