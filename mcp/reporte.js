// Genera reportes/tablero.html con los indicadores actuales.  Uso: npm run reporte
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { abrirDb } from "./db.js";
import { crearServicio } from "./logic.js";
import { ahora } from "./tiempo.js";
import { renderTablero } from "./reporte-html.js";

const SALIDA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "reportes", "tablero.html");
const svc = crearServicio(await abrirDb());
const i = svc.indicadores();
const html = renderTablero({
  generado: ahora(),
  primera: { horas_promedio: i.tiempo_promedio_primera_respuesta_horas.valor, tickets_medidos: i.tiempo_promedio_primera_respuesta_horas.tickets_medidos },
  cumplimiento: { porcentaje: i.porcentaje_atendidos_a_tiempo.valor, a_tiempo: i.porcentaje_atendidos_a_tiempo.a_tiempo, evaluados: i.porcentaje_atendidos_a_tiempo.evaluados },
  categorias: i.tickets_por_categoria,
  kb: { porcentaje: i.porcentaje_resuelto_con_base_conocimiento.valor, resueltos_con_kb: i.porcentaje_resuelto_con_base_conocimiento.resueltos_con_kb, cerrados: i.porcentaje_resuelto_con_base_conocimiento.cerrados },
  resumen: svc.resumen_tiempos().resumen,
  porVencer: svc.tickets_por_vencer({}).tickets,
});
fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
fs.writeFileSync(SALIDA, html, "utf8");
console.log("Tablero generado en", SALIDA);
