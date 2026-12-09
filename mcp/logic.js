// Lógica de negocio de la Mesa de ayuda de TI. Única fuente de verdad para las reglas:
// la usan el servidor MCP (server.js), la CLI de n8n (cli.js) y las pruebas (test.js).
// Todas las consultas SQL son parametrizadas (?), nunca se concatena texto del usuario.
import { ahora, sumarHoras, horasEntre, aMs } from "./tiempo.js";
import { aplicarReglas, armarMensajes, rankearSoluciones, CATEGORIAS, PRIORIDADES, SLA_HORAS } from "./reglas.js";

export class ErrorNegocio extends Error {}
const falla = (msg) => { throw new ErrorNegocio(msg); };

export const ESTADOS = ["abierto", "en curso", "cerrado"];
export const AREAS = ["Contabilidad", "Bodega", "Ventas", "Gerencia", "Talento humano", "Despacho",
  "Compras", "Facturación", "Transporte", "Servicio al cliente", "No indicada"];
const RE_CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const RE_RADICADO = /^TI-\d{4,6}$/;

export function crearServicio(db) {
  const uno = (sql, ...p) => db.prepare(sql).get(...p);
  const todos = (sql, ...p) => db.prepare(sql).all(...p);
  const ejecutar = (sql, ...p) => db.prepare(sql).run(...p);

  const enmascarar = (c) => (c ? c.replace(/^(.).*(@.*)$/, "$1***$2") : null);

  /** Estado del SLA: en tiempo, por vencer (< mitad del tiempo), vencido, cumplido, incumplido. */
  function estadoSla(t, momento = ahora()) {
    if (!t.fecha_limite) return "sin clasificar";
    if (t.estado === "cerrado") return aMs(t.fecha_cierre) <= aMs(t.fecha_limite) ? "cumplido" : "incumplido";
    const restantes = horasEntre(momento, t.fecha_limite);
    if (restantes < 0) return "vencido";
    return restantes <= SLA_HORAS[t.prioridad] / 2 ? "por vencer" : "en tiempo";
  }

  /** Vista pública de un ticket: correo enmascarado, sin correo del técnico ni ids internos. */
  function detalle(t) {
    const momento = ahora();
    return {
      radicado: t.radicado, fecha_creacion: t.fecha_creacion, solicitante: t.solicitante,
      correo: enmascarar(t.correo_solicitante), area: t.area, descripcion: t.descripcion, canal: t.canal,
      categoria: t.categoria, prioridad: t.prioridad, estado: t.estado, tecnico: t.tecnico ?? null,
      requiere_humano: !!t.requiere_humano, motivo_escalamiento: t.motivo_escalamiento,
      kb_id: t.kb_id, resuelto_con_kb: !!t.resuelto_con_kb, fecha_limite: t.fecha_limite,
      fecha_primera_respuesta: t.fecha_primera_respuesta, fecha_cierre: t.fecha_cierre,
      horas_restantes: t.estado !== "cerrado" && t.fecha_limite ? Math.round(horasEntre(momento, t.fecha_limite) * 10) / 10 : null,
      estado_sla: estadoSla(t, momento),
    };
  }

  const SELECT_T = "SELECT t.*, tec.nombre AS tecnico, tec.correo AS tecnico_correo FROM tickets t LEFT JOIN tecnicos tec ON tec.id = t.tecnico_id";
  const ticketPorRadicado = (radicado) => {
    const r = String(radicado ?? "").trim().toUpperCase();
    if (!RE_RADICADO.test(r)) falla("El radicado debe tener el formato TI-0001.");
    return uno(`${SELECT_T} WHERE t.radicado = ?`, r) ?? falla(`No existe el ticket ${r}.`);
  };
  const historial = (id, momento, anterior, nuevo, nota, autor) =>
    ejecutar("INSERT INTO historial_ticket (ticket_id, fecha, estado_anterior, estado_nuevo, nota, autor) VALUES (?,?,?,?,?,?)",
      id, momento, anterior, nuevo, nota, autor);

  /** Técnico con la especialidad de la categoría y menos tickets abiertos. */
  function asignarTecnico(categoria) {
    const tecnicos = todos(`SELECT tec.id, tec.nombre, tec.especialidades,
        (SELECT COUNT(*) FROM tickets k WHERE k.tecnico_id = tec.id AND k.estado <> 'cerrado') AS carga
        FROM tecnicos tec WHERE tec.activo = 1`);
    tecnicos.sort((a, b) => {
      const ea = a.especialidades.split("|").includes(categoria) ? 0 : 1;
      const eb = b.especialidades.split("|").includes(categoria) ? 0 : 1;
      return ea - eb || a.carga - b.carga || a.id - b.id;
    });
    return tecnicos[0];
  }

  const svc = {
    // ---------------------------------------------------------------- escritura
    crear_ticket({ solicitante, correo = null, area, descripcion, canal = "formulario" }) {
      solicitante = String(solicitante ?? "").trim();
      area = String(area ?? "").trim();
      descripcion = String(descripcion ?? "").trim();
      correo = correo ? String(correo).trim().toLowerCase() : null;
      const errores = [];
      if (solicitante.length < 3 || solicitante.length > 100) errores.push("El nombre del solicitante debe tener entre 3 y 100 caracteres.");
      if (!AREAS.includes(area)) errores.push(`El área "${area}" no existe. Opciones: ${AREAS.slice(0, -1).join(", ")}.`);
      if (descripcion.length < 10) errores.push("La descripción es obligatoria (mínimo 10 caracteres).");
      if (descripcion.length > 2000) errores.push("La descripción supera 2000 caracteres.");
      if (correo && !RE_CORREO.test(correo)) errores.push(`El correo "${correo}" no es válido.`);
      if (!["formulario", "correo", "claude"].includes(canal)) errores.push(`Canal no permitido: ${canal}.`);
      if (errores.length) falla(errores.join(" "));

      const momento = ahora();
      const siguiente = (uno("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tickets").n);
      const radicado = "TI-" + String(siguiente).padStart(4, "0");
      ejecutar(`INSERT INTO tickets (id, radicado, fecha_creacion, solicitante, correo_solicitante, area, descripcion, canal)
                VALUES (?,?,?,?,?,?,?,?)`, siguiente, radicado, momento, solicitante, correo, area, descripcion, canal);
      historial(siguiente, momento, null, "abierto", `Ticket radicado por canal ${canal}`, "sistema");
      return { ok: true, radicado, fecha_creacion: momento, mensaje: `Ticket ${radicado} radicado.` };
    },

    clasificar_ticket({ radicado, categoria, prioridad, requiere_humano = false, motivo = null, kb_id = null, resuelto_con_kb = false, autor = "agente" }) {
      if (!CATEGORIAS.includes(categoria)) falla(`Categoría no válida: ${categoria}.`);
      if (!PRIORIDADES.includes(prioridad)) falla(`Prioridad no válida: ${prioridad}.`);
      const t = ticketPorRadicado(radicado);
      const momento = ahora();
      let kb = kb_id ? uno("SELECT * FROM base_conocimiento WHERE id = ? AND activa = 1", Number(kb_id)) : null;
      if (!kb) { kb_id = null; resuelto_con_kb = false; } // id inventado por el modelo: se ignora

      // Regla: nunca se cierra solo un ticket de prioridad alta ni uno escalado
      const cerrar = !!resuelto_con_kb && kb !== null && prioridad !== "alta" && !requiere_humano;
      const tec = asignarTecnico(categoria);
      ejecutar(`UPDATE tickets SET categoria = ?, prioridad = ?, fecha_limite = ?, tecnico_id = ?, requiere_humano = ?,
                motivo_escalamiento = ?, kb_id = ? WHERE id = ?`,
        categoria, prioridad, sumarHoras(t.fecha_creacion, SLA_HORAS[prioridad]), tec.id, requiere_humano ? 1 : 0,
        requiere_humano ? motivo : null, kb ? kb.id : null, t.id);
      historial(t.id, momento, t.estado, t.estado,
        `Clasificado: ${categoria} / ${prioridad}. Asignado a ${tec.nombre}.` + (requiere_humano ? ` ESCALADO a persona: ${motivo ?? "sin motivo"}` : ""), autor);

      if (cerrar) {
        ejecutar("UPDATE tickets SET resuelto_con_kb = 1 WHERE id = ?", t.id);
        svc.actualizar_estado({ radicado: t.radicado, estado: "cerrado", nota: `Resuelto automáticamente con la solución KB-${kb.id}: ${kb.titulo}`, autor });
      } else if (kb) {
        // se envían los pasos (primera respuesta), pero el ticket sigue abierto para el técnico
        ejecutar("UPDATE tickets SET fecha_primera_respuesta = COALESCE(fecha_primera_respuesta, ?) WHERE id = ?", momento, t.id);
      }
      const f = uno(`${SELECT_T} WHERE t.id = ?`, t.id);
      return { ok: true, ...f, requiere_humano: !!f.requiere_humano, resuelto_con_kb: !!f.resuelto_con_kb,
               kb_titulo: kb?.titulo ?? null, kb_pasos: kb?.pasos ?? null };
    },

    /** Lo llama n8n con la salida del agente: reglas de seguridad + clasificación + bitácora + mensajes. */
    procesar_clasificacion({ radicado, salida_agente, modelo = "desconocido" }) {
      let salida = salida_agente;
      if (typeof salida === "string") { try { salida = JSON.parse(salida); } catch { salida = null; } }
      const t = ticketPorRadicado(radicado);
      const { decision, reglas } = aplicarReglas(salida, t.descripcion);
      const r = svc.clasificar_ticket({
        radicado: t.radicado, categoria: decision.categoria, prioridad: decision.prioridad,
        requiere_humano: decision.requiere_humano, motivo: decision.motivo_escalamiento,
        kb_id: decision.solucion_kb_id, resuelto_con_kb: decision.resuelto_con_kb, autor: "agente",
      });
      ejecutar(`INSERT INTO bitacora_agente (ticket_id, fecha, entrada, salida_agente, decision_final, reglas_aplicadas, escalado, motivo, modelo)
                VALUES (?,?,?,?,?,?,?,?,?)`, t.id, ahora(), t.descripcion.slice(0, 4000), JSON.stringify(salida ?? null),
        JSON.stringify(decision), reglas.join(","), decision.requiere_humano ? 1 : 0, decision.motivo_escalamiento, String(modelo).slice(0, 60));
      return { ok: true, radicado: r.radicado, decision, reglas, estado: r.estado, canal: r.canal, ...armarMensajes(r, decision, reglas) };
    },

    actualizar_estado({ radicado, estado, nota, autor }) {
      if (!ESTADOS.includes(estado)) falla(`Estado no válido: "${estado}". Use abierto, en curso o cerrado.`);
      nota = String(nota ?? "").trim();
      if (nota.length < 5) falla("La nota es obligatoria (mínimo 5 caracteres).");
      if (!autor) falla("El autor es obligatorio.");
      const t = ticketPorRadicado(radicado);
      if (autor === "agente" && estado === "cerrado" && t.prioridad === "alta") {
        falla(`Regla de seguridad: el agente no puede cerrar el ticket ${t.radicado} porque es de prioridad alta.`);
      }
      const momento = ahora();
      ejecutar(`UPDATE tickets SET estado = ?, fecha_primera_respuesta = COALESCE(fecha_primera_respuesta, ?),
                fecha_cierre = ? WHERE id = ?`, estado, momento, estado === "cerrado" ? momento : null, t.id);
      historial(t.id, momento, t.estado, estado, nota, autor);
      return { ok: true, radicado: t.radicado, estado_anterior: t.estado, estado_nuevo: estado,
               mensaje: `Ticket ${t.radicado} pasó de "${t.estado}" a "${estado}".` };
    },

    marcar_alerta({ radicado }) {
      const t = ticketPorRadicado(radicado);
      ejecutar("UPDATE tickets SET alerta_enviada_en = ? WHERE id = ?", ahora(), t.id);
      return { ok: true, radicado: t.radicado };
    },

    // ---------------------------------------------------------------- consulta
    consultar_ticket({ radicado }) {
      const t = ticketPorRadicado(radicado);
      const hist = todos("SELECT fecha, estado_anterior, estado_nuevo, nota, autor FROM historial_ticket WHERE ticket_id = ? ORDER BY fecha, id", t.id);
      return { ok: true, ...detalle(t), historial: hist };
    },

    listar_tickets({ estado, prioridad, categoria, estado_sla, limite = 20 } = {}) {
      const filas = todos(`${SELECT_T} WHERE (? IS NULL OR t.estado = ?) AND (? IS NULL OR t.prioridad = ?) AND (? IS NULL OR t.categoria = ?)
                           ORDER BY t.fecha_creacion DESC`, estado ?? null, estado ?? null, prioridad ?? null, prioridad ?? null, categoria ?? null, categoria ?? null)
        .map(detalle)
        .filter((t) => !estado_sla || t.estado_sla === estado_sla)
        .slice(0, Math.min(Math.max(Number(limite) || 20, 1), 50))
        .map((t) => ({ ...t, descripcion: t.descripcion.length > 120 ? t.descripcion.slice(0, 119) + "…" : t.descripcion }));
      return { ok: true, total: filas.length, tickets: filas };
    },

    buscar_solucion({ texto }) {
      const soluciones = rankearSoluciones(texto, todos("SELECT id, titulo, categoria, palabras_clave, pasos FROM base_conocimiento WHERE activa = 1"))
        .map(({ palabras_clave, ...k }) => ({ codigo: `KB-${k.id}`, ...k }));
      return { ok: true, total: soluciones.length, soluciones };
    },

    historial_solicitante({ radicado }) {
      const t = ticketPorRadicado(radicado);
      const filas = todos(`SELECT radicado, fecha_creacion, categoria, prioridad, estado, substr(descripcion, 1, 200) AS descripcion
                           FROM tickets WHERE id <> ? AND (solicitante = ? OR (correo_solicitante IS NOT NULL AND correo_solicitante = ?))
                           ORDER BY fecha_creacion DESC LIMIT 5`, t.id, t.solicitante, t.correo_solicitante);
      return { ok: true, total: filas.length, tickets: filas };
    },

    incidentes_recientes({ radicado }) {
      const t = ticketPorRadicado(radicado);
      const filas = todos(`SELECT radicado, fecha_creacion, categoria, prioridad, substr(descripcion, 1, 200) AS descripcion
                           FROM tickets WHERE id <> ? AND area = ? AND estado <> 'cerrado' AND fecha_creacion >= ?
                           ORDER BY fecha_creacion DESC LIMIT 10`, t.id, t.area, sumarHoras(t.fecha_creacion, -24));
      return { ok: true, total: filas.length, tickets: filas };
    },

    tickets_por_vencer({ prioridad, horas, incluir_vencidos = true } = {}) {
      const momento = ahora();
      const filas = todos(`${SELECT_T} WHERE t.estado <> 'cerrado' AND t.fecha_limite IS NOT NULL AND (? IS NULL OR t.prioridad = ?)
                           ORDER BY t.fecha_limite`, prioridad ?? null, prioridad ?? null)
        .map(detalle)
        .filter((t) => (t.estado_sla === "vencido" ? incluir_vencidos
          : horas ? t.horas_restantes <= horas : t.estado_sla === "por vencer"));
      const porVencer = filas.filter((t) => t.estado_sla !== "vencido").length;
      return { ok: true, momento, por_vencer: porVencer, vencidos: filas.length - porVencer, tickets: filas };
    },

    resumen_tiempos() {
      const lista = todos(SELECT_T).map(detalle);
      const resumen = PRIORIDADES.map((p) => {
        const d = lista.filter((t) => t.prioridad === p);
        const c = (e) => d.filter((t) => t.estado_sla === e).length;
        const evaluados = c("cumplido") + c("incumplido") + c("vencido");
        return { prioridad: p, sla_horas: SLA_HORAS[p], total: d.length, cerrados_a_tiempo: c("cumplido"),
          cerrados_fuera_de_tiempo: c("incumplido"), abiertos_en_tiempo: c("en tiempo"), abiertos_por_vencer: c("por vencer"),
          abiertos_vencidos: c("vencido"), porcentaje_cumplimiento: evaluados ? Math.round((1000 * c("cumplido")) / evaluados) / 10 : null };
      });
      return { ok: true, resumen };
    },

    indicadores() {
      const lista = todos(SELECT_T).map(detalle);
      const conRespuesta = lista.filter((t) => t.fecha_primera_respuesta);
      const promedio = conRespuesta.reduce((s, t) => s + horasEntre(t.fecha_creacion, t.fecha_primera_respuesta), 0) / (conRespuesta.length || 1);
      const evaluados = lista.filter((t) => ["cumplido", "incumplido", "vencido"].includes(t.estado_sla));
      const aTiempo = evaluados.filter((t) => t.estado_sla === "cumplido").length;
      const cerrados = lista.filter((t) => t.estado === "cerrado");
      const conKb = cerrados.filter((t) => t.resuelto_con_kb).length;
      const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
      const porCategoria = CATEGORIAS.map((c) => {
        const d = lista.filter((t) => t.categoria === c);
        return { categoria: c, total: d.length, abiertos: d.filter((t) => t.estado !== "cerrado").length, porcentaje: pct(d.length, lista.length) };
      }).filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
      return {
        ok: true,
        total_tickets: lista.length,
        tiempo_promedio_primera_respuesta_horas: { valor: Math.round(promedio * 100) / 100, tickets_medidos: conRespuesta.length },
        porcentaje_atendidos_a_tiempo: { valor: pct(aTiempo, evaluados.length), a_tiempo: aTiempo, evaluados: evaluados.length },
        tickets_por_categoria: porCategoria,
        porcentaje_resuelto_con_base_conocimiento: { valor: pct(conKb, cerrados.length), resueltos_con_kb: conKb, cerrados: cerrados.length },
      };
    },

    /** Solo para n8n (incluye el correo del técnico; NO se expone en el servidor MCP). */
    alertas_sla() {
      const momento = ahora();
      const filas = todos(`${SELECT_T} WHERE t.estado <> 'cerrado' AND t.fecha_limite IS NOT NULL
                           AND (t.alerta_enviada_en IS NULL OR t.alerta_enviada_en < ?) ORDER BY t.fecha_limite`, sumarHoras(momento, -2))
        .map((t) => ({ ...detalle(t), tecnico_correo: t.tecnico_correo }))
        .filter((t) => ["por vencer", "vencido"].includes(t.estado_sla))
        .map((t) => ({ ...t, descripcion: t.descripcion.slice(0, 200) }));
      return { ok: true, total: filas.length, alertas: filas };
    },
  };
  return svc;
}
