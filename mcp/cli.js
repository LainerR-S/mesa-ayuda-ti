// CLI para n8n (nodo Execute Command):  node cli.js <herramienta> <datos-en-base64>
// Los datos van como JSON codificado en base64 para que ningún texto del usuario llegue a la
// línea de comandos (evita inyección de comandos). Imprime SIEMPRE un JSON en stdout.
import { abrirDb } from "./db.js";
import { crearServicio, ErrorNegocio } from "./logic.js";

// Lista blanca: n8n solo puede usar estas operaciones (permisos mínimos).
const PERMITIDAS = ["crear_ticket", "procesar_clasificacion", "buscar_solucion", "historial_solicitante",
  "incidentes_recientes", "alertas_sla", "marcar_alerta"];

const [, , herramienta, b64 = ""] = process.argv;
const responder = (obj) => { process.stdout.write(JSON.stringify(obj) + "\n"); };

try {
  if (!PERMITIDAS.includes(herramienta)) throw new ErrorNegocio(`Herramienta no permitida para n8n: ${herramienta}`);
  if (b64 && !/^[A-Za-z0-9+/=_-]+$/.test(b64)) throw new ErrorNegocio("Los datos deben venir en base64.");
  const datos = b64 ? JSON.parse(Buffer.from(b64, "base64").toString("utf8")) : {};
  const svc = crearServicio(await abrirDb());
  responder(svc[herramienta](datos));
} catch (err) {
  if (!(err instanceof ErrorNegocio)) console.error(err);
  responder({ ok: false, error: err instanceof ErrorNegocio ? err.message : "Error interno de la CLI." });
}
