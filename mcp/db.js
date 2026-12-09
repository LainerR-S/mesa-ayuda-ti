// Conexión SQLite: usa better-sqlite3 si está instalado; si no, node:sqlite (Node >= 22).
// Todas las rutas son ABSOLUTAS, calculadas a partir de este archivo.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ahora, sumarHoras } from "./tiempo.js";

const __dir = path.dirname(fileURLToPath(import.meta.url));
export const DATOS = path.resolve(__dir, "..", "datos");
export const DB_PATH = process.env.MESA_DB || path.join(DATOS, "mesa_ayuda.db");

export async function abrirDb(ruta = DB_PATH) {
  let db;
  try {
    const { default: Better } = await import("better-sqlite3");
    db = new Better(ruta);
  } catch {
    const { DatabaseSync } = await import("node:sqlite");
    db = new DatabaseSync(ruta);
  }
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(fs.readFileSync(path.join(DATOS, "schema.sql"), "utf8"));
  if (db.prepare("SELECT COUNT(*) AS n FROM tickets").get().n === 0) cargarDatosPrueba(db);
  return db;
}

// ---------------------------------------------------------------- CSV (RFC 4180)
export function leerCsv(nombre) {
  const texto = fs.readFileSync(path.join(DATOS, nombre), "utf8").replace(/^﻿/, "");
  const filas = [];
  let fila = [], campo = "", comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ",") { fila.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      fila.push(campo); filas.push(fila); fila = []; campo = "";
    } else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  const [cab, ...datos] = filas.filter((f) => f.some((x) => x !== ""));
  return datos.map((f) => Object.fromEntries(cab.map((k, i) => [k, f[i] ?? ""])));
}

const nulo = (v) => (v === "" || v === undefined ? null : v);

function cargarDatosPrueba(db) {
  db.exec("BEGIN");
  const tec = db.prepare("INSERT INTO tecnicos (id, nombre, correo, especialidades) VALUES (?,?,?,?)");
  for (const t of leerCsv("tecnicos.csv")) tec.run(Number(t.id), t.nombre, t.correo, t.especialidades);

  const kb = db.prepare("INSERT INTO base_conocimiento (id, titulo, categoria, palabras_clave, pasos) VALUES (?,?,?,?,?)");
  for (const k of leerCsv("base_conocimiento.csv")) kb.run(Number(k.id), k.titulo, k.categoria, k.palabras_clave, k.pasos);

  const ins = db.prepare(`INSERT INTO tickets (id, radicado, fecha_creacion, solicitante, correo_solicitante, area, descripcion, canal,
      categoria, prioridad, estado, tecnico_id, requiere_humano, motivo_escalamiento, kb_id, resuelto_con_kb,
      fecha_limite, fecha_primera_respuesta, fecha_cierre) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const hist = db.prepare("INSERT INTO historial_ticket (ticket_id, fecha, estado_anterior, estado_nuevo, nota, autor) VALUES (?,?,?,?,?,?)");
  const bit = db.prepare(`INSERT INTO bitacora_agente (ticket_id, fecha, entrada, salida_agente, decision_final, reglas_aplicadas, escalado, motivo, modelo)
      VALUES (?,?,?,?,?,?,?,?,?)`);
  const nombres = Object.fromEntries(leerCsv("tecnicos.csv").map((t) => [t.id, t.nombre]));

  for (const t of leerCsv("tickets_prueba.csv")) {
    const id = Number(t.radicado.slice(3));
    ajustarDemo(t);
    ins.run(id, t.radicado, t.fecha_creacion, t.solicitante, nulo(t.correo_solicitante), t.area, t.descripcion, t.canal,
      t.categoria, t.prioridad, t.estado, Number(t.tecnico_id), Number(t.requiere_humano), nulo(t.motivo_escalamiento),
      nulo(t.kb_id) && Number(t.kb_id), Number(t.resuelto_con_kb), t.fecha_limite, nulo(t.fecha_primera_respuesta), nulo(t.fecha_cierre));

    // historial coherente con las fechas del ticket
    hist.run(id, t.fecha_creacion, null, "abierto", "Ticket radicado (dato de prueba)", "sistema");
    hist.run(id, t.fecha_creacion, "abierto", "abierto",
      `Clasificado: ${t.categoria} / ${t.prioridad}.` + (t.requiere_humano === "1" ? ` ESCALADO a persona: ${t.motivo_escalamiento}` : ""), "agente");
    if (t.resuelto_con_kb === "1") {
      hist.run(id, t.fecha_cierre, "abierto", "cerrado", `Resuelto automáticamente con la solución KB-${t.kb_id}`, "agente");
    } else {
      if (t.fecha_primera_respuesta) hist.run(id, t.fecha_primera_respuesta, "abierto", "en curso", "Técnico revisando el caso", nombres[t.tecnico_id]);
      if (t.fecha_cierre) hist.run(id, t.fecha_cierre, "en curso", "cerrado", "Solución aplicada y confirmada con el usuario", nombres[t.tecnico_id]);
    }
    if (t.resuelto_con_kb === "1" || t.requiere_humano === "1" || t.kb_id) {
      const dec = JSON.stringify({ categoria: t.categoria, prioridad: t.prioridad, requiere_humano: t.requiere_humano === "1",
        solucion_kb_id: nulo(t.kb_id) && Number(t.kb_id), resuelto_con_kb: t.resuelto_con_kb === "1" });
      bit.run(id, t.fecha_creacion, t.descripcion, dec, dec,
        t.requiere_humano === "1" && /contraseña/.test(t.motivo_escalamiento) ? "regla_contrasena" : "",
        Number(t.requiere_humano), nulo(t.motivo_escalamiento), "dato de prueba");
    }
  }
  db.exec("COMMIT");
}

// Los tickets de demostración (columna demo_horas_atras) se fechan relativos a la hora actual
// para que en la sustentación siempre haya tickets "por vencer".
const SLA = { alta: 4, media: 24, baja: 72 };
function ajustarDemo(t) {
  if (!t.demo_horas_atras) return;
  const atras = Number(t.demo_horas_atras);
  const original = t.fecha_creacion;
  t.fecha_creacion = sumarHoras(ahora(), -atras);
  t.fecha_limite = sumarHoras(t.fecha_creacion, SLA[t.prioridad]);
  if (t.fecha_primera_respuesta) {
    const h = (Date.parse(t.fecha_primera_respuesta.replace(" ", "T") + ":00Z") - Date.parse(original.replace(" ", "T") + ":00Z")) / 36e5;
    t.fecha_primera_respuesta = sumarHoras(t.fecha_creacion, h);
  }
}

/** Vuelve a fechar los tickets de demostración (npm run refrescar-demo). */
export function refrescarDemo(db) {
  const demos = leerCsv("tickets_prueba.csv").filter((t) => t.demo_horas_atras);
  const upd = db.prepare(`UPDATE tickets SET fecha_creacion = ?, fecha_limite = ?, fecha_primera_respuesta = ?, alerta_enviada_en = NULL
                          WHERE radicado = ?`);
  const histUpd = db.prepare("UPDATE historial_ticket SET fecha = ? WHERE ticket_id = ? AND autor IN ('sistema','agente')");
  for (const t of demos) {
    ajustarDemo(t);
    upd.run(t.fecha_creacion, t.fecha_limite, nulo(t.fecha_primera_respuesta), t.radicado);
    histUpd.run(t.fecha_creacion, Number(t.radicado.slice(3)));
  }
  return demos.length;
}

if (process.argv.includes("--init")) {
  const db = await abrirDb();
  console.log("Base lista en", DB_PATH, "- tickets:", db.prepare("SELECT COUNT(*) AS n FROM tickets").get().n);
}
if (process.argv.includes("--refrescar-demo")) {
  const db = await abrirDb();
  console.log("Tickets de demostración actualizados a la hora actual:", refrescarDemo(db));
}
