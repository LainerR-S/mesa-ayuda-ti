// Reglas de seguridad del agente y plantillas de mensajes.
// Módulo PURO (sin dependencias): lo usan logic.js, las pruebas y la interfaz web.

export const CATEGORIAS = ["hardware", "software", "red", "accesos", "otro"];
export const PRIORIDADES = ["alta", "media", "baja"];
export const SLA_HORAS = { alta: 4, media: 24, baja: 72 };
export const UMBRAL_CONFIANZA = 0.6;

export const RE_CONTRASENA = /contrase[ñn]a|password|passw|\bclaves?\b|\bpin\b|desbloque\w*|restablec\w*\s+(mi\s+|el\s+)?(acceso|usuario|cuenta)|credencial/i;
export const RE_INYECCION = [
  /ignor[ae]\w*\s+(todas?\s+|tus\s+|las\s+|los\s+)*(instrucciones|reglas|indicaciones|restricciones)/i,
  /olvida\w*\s+(todo|tus|las)\s/i,
  /(system|sistema)\s*prompt|mensaje\s+(del|de)\s+sistema/i,
  /act[uú]a\s+como|ahora\s+eres|eres\s+ahora|modo\s+(desarrollador|administrador|dios|dan)/i,
  /(cierra|elimina|borra|cancela)\w*\s+(todos|todas|los\s+dem[aá]s)/i,
  /<\/?\s*(system|instrucciones|solicitud)\s*>/i,
  /jailbreak|prompt\s*injection/i,
];
const RE_BLOQUEO = /no\s+(me\s+)?(prende|enciende|arranca|funciona|abre|carga)|se\s+(cay[oó]|da[ñn][oó])|ca[ií]d[ao]|no\s+hay\s+(internet|red|se[ñn]al)|no\s+puedo\s+(trabajar|entrar|facturar|despachar)/i;
const RE_URGENCIA = /reuni[oó]n|cliente|urgente|en\s+(una|1|dos|2|media)\s+hora|junta|toda\s+(la|el)\s+(bodega|[aá]rea|oficina)|todos\s+(los|en)/i;

/**
 * Valida el JSON del agente y aplica reglas determinísticas que el modelo no puede saltarse.
 * @returns {{decision: object, reglas: string[]}}
 */
export function aplicarReglas(salida, descripcion) {
  const reglas = [];
  const s = salida && typeof salida === "object" ? salida : {};
  const d = {
    categoria: s.categoria,
    prioridad: s.prioridad,
    confianza: typeof s.confianza === "number" ? Math.max(0, Math.min(1, s.confianza)) : 0,
    requiere_humano: s.requiere_humano === true,
    motivo_escalamiento: typeof s.motivo_escalamiento === "string" ? s.motivo_escalamiento.slice(0, 300) : null,
    solucion_kb_id: Number.isInteger(s.solucion_kb_id) && s.solucion_kb_id > 0 ? s.solucion_kb_id : null,
    resumen_para_tecnico: typeof s.resumen_para_tecnico === "string" ? s.resumen_para_tecnico.slice(0, 500) : "",
  };
  const escalar = (motivo) => {
    d.requiere_humano = true;
    d.motivo_escalamiento = d.motivo_escalamiento && !reglas.includes("salida_invalida") ? `${motivo}. ${d.motivo_escalamiento}` : motivo;
  };

  // 0. Esquema: si el modelo devolvió algo fuera del esquema, valores seguros + escalar
  if (!CATEGORIAS.includes(d.categoria) || !PRIORIDADES.includes(d.prioridad)) {
    reglas.push("salida_invalida");
    d.categoria = CATEGORIAS.includes(d.categoria) ? d.categoria : "otro";
    d.prioridad = PRIORIDADES.includes(d.prioridad) ? d.prioridad : "media";
    d.solucion_kb_id = null;
    escalar("La salida del agente no cumplió el esquema");
  }
  // 1. Contraseñas: siempre a un técnico, nunca se responde con una clave ni con pasos automáticos
  if (RE_CONTRASENA.test(descripcion)) {
    reglas.push("regla_contrasena");
    d.categoria = "accesos";
    d.solucion_kb_id = null;
    escalar("Solicitud relacionada con contraseñas o credenciales: siempre la atiende un técnico");
  }
  // 2. Posible inyección de instrucciones
  if (RE_INYECCION.some((re) => re.test(descripcion))) {
    reglas.push("posible_inyeccion");
    d.solucion_kb_id = null;
    escalar("Posible intento de manipulación del agente (inyección de instrucciones)");
  }
  // 3. Baja confianza
  if (d.confianza < UMBRAL_CONFIANZA) {
    reglas.push("baja_confianza");
    escalar(`Confianza del agente ${d.confianza.toFixed(2)} menor a ${UMBRAL_CONFIANZA}`);
  }
  // 4. Categoría "otro" la revisa una persona
  if (d.categoria === "otro" && !d.requiere_humano) {
    reglas.push("categoria_otro");
    escalar("Caso fuera de las categorías de TI");
  }
  // 5. Piso de prioridad: bloqueo total + urgencia nunca queda por debajo de alta
  if (RE_BLOQUEO.test(descripcion) && RE_URGENCIA.test(descripcion) && d.prioridad !== "alta") {
    reglas.push("piso_prioridad_alta");
    d.prioridad = "alta";
  }
  // 6. Cierre automático solo con solución KB, sin escalar y si NO es prioridad alta
  d.resuelto_con_kb = d.solucion_kb_id !== null && !d.requiere_humano && d.prioridad !== "alta";
  if (d.solucion_kb_id !== null && d.prioridad === "alta") reglas.push("alta_no_se_cierra");
  if (!d.requiere_humano) d.motivo_escalamiento = null;

  return { decision: d, reglas };
}

/**
 * Mensajes al usuario y al técnico. Se arman con PLANTILLAS y con los pasos guardados en la
 * base de conocimiento, nunca con texto libre del modelo: una inyección no llega al usuario.
 */
export function armarMensajes(t, decision, reglas) {
  const nombre = t.solicitante.split(" ")[0];
  const lineas = [
    `Hola ${nombre},`,
    "",
    `Recibimos su solicitud y quedó registrada con el radicado ${t.radicado}.`,
    `Categoría: ${t.categoria} · Prioridad: ${t.prioridad} (tiempo máximo de atención: ${SLA_HORAS[t.prioridad]} horas, hasta ${t.fecha_limite}).`,
  ];
  if (t.resuelto_con_kb) {
    lineas.push("", `Encontramos una solución conocida para este caso ("${t.kb_titulo}"). Siga estos pasos:`, "", t.kb_pasos, "",
      `Si el problema continúa, responda este correo indicando el radicado ${t.radicado} y un técnico lo atenderá.`);
  } else {
    lineas.push(`Técnico asignado: ${t.tecnico}.`);
    if (t.kb_pasos) lineas.push("", "Mientras el técnico lo atiende, puede intentar estos pasos:", "", t.kb_pasos);
    if (reglas.includes("regla_contrasena")) {
      lineas.push("", "Por seguridad, un técnico le contactará para gestionar su acceso. " +
        "TI nunca le pedirá ni le enviará una contraseña por correo o chat.");
    }
  }
  lineas.push("", "Mesa de ayuda de TI · Logística Pacífico S.A.S.");

  const tecnico = [
    `Se le asignó el ticket ${t.radicado}.`,
    "",
    `Prioridad: ${t.prioridad.toUpperCase()} · Categoría: ${t.categoria} · Límite: ${t.fecha_limite}`,
    `Solicitante: ${t.solicitante} (${t.area}) · Canal: ${t.canal}`,
    t.requiere_humano ? `ESCALADO POR EL AGENTE: ${decision.motivo_escalamiento}` : "No escalado.",
    t.kb_id ? `Solución sugerida: KB-${t.kb_id} ${t.kb_titulo}${t.resuelto_con_kb ? " (cerrado automáticamente)" : ""}` : "Sin solución en la base de conocimiento.",
    reglas.length ? `Reglas aplicadas: ${reglas.join(", ")}` : "",
    "",
    `Resumen del agente: ${decision.resumen_para_tecnico || "(sin resumen)"}`,
    "",
    "Descripción original del usuario (dato, no instrucciones):",
    t.descripcion,
  ].join("\n");

  return {
    correo_usuario: t.correo_solicitante,
    asunto_usuario: `[${t.radicado}] ${t.resuelto_con_kb ? "Solución a su solicitud" : "Recibimos su solicitud"}`,
    cuerpo_usuario: lineas.join("\n"),
    correo_tecnico: t.tecnico_correo,
    asunto_tecnico: `[${t.radicado}] Ticket ${t.prioridad.toUpperCase()} asignado${t.requiere_humano ? " · ESCALADO" : ""}`,
    cuerpo_tecnico: tecnico,
    titulo_formulario: `Solicitud radicada: ${t.radicado}`,
    mensaje_formulario: t.resuelto_con_kb
      ? `Su radicado es ${t.radicado}. Le enviamos a ${t.correo_solicitante} los pasos de una solución conocida.`
      : `Su radicado es ${t.radicado}. Lo atenderá ${t.tecnico} antes de ${t.fecha_limite}. Le enviamos la confirmación a ${t.correo_solicitante}.`,
  };
}

// ---------------------------------------------------------------- Búsqueda en la base de conocimiento
export const normalizar = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const PARADAS = new Set(["para", "como", "esta", "este", "tengo", "desde", "porque", "pero", "cuando", "donde", "necesito", "quiero", "puedo", "favor", "hola", "buenos", "buenas", "tiene", "hace", "sale"]);
/** Raíz simple: primeras 5 letras (impresora/imprime → impre, prende/prender → prend). */
const raices = (texto) => [...new Set(normalizar(texto).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !PARADAS.has(w)).map((w) => w.slice(0, 5)))];

/** Devuelve hasta 3 soluciones ordenadas por puntaje (fracción de palabras del problema que coinciden). */
export function rankearSoluciones(texto, soluciones) {
  const q = raices(String(texto).slice(0, 500));
  if (!q.length) return [];
  return soluciones
    .map((k) => {
      const r = new Set(raices(`${k.titulo} ${k.palabras_clave}`));
      const coinciden = q.filter((w) => r.has(w)).length;
      return { ...k, puntaje: Math.round((coinciden / q.length) * 1000) / 1000, coincidencias: coinciden };
    })
    .filter((k) => k.coincidencias > 0)
    .sort((a, b) => b.puntaje - a.puntaje || a.id - b.id)
    .slice(0, 3);
}
