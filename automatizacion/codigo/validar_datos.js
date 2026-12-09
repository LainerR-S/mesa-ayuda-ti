// Nodo Code "Validar datos" de n8n (modo: Run Once for All Items). Rol: integración y automatización.
// Normaliza lo que llega del formulario o del correo y valida los datos obligatorios.
// Si algo es inválido NO falla: marca valido=false con un mensaje claro para el usuario.

const AREAS = ['Contabilidad', 'Bodega', 'Ventas', 'Gerencia', 'Talento humano', 'Despacho',
  'Compras', 'Facturación', 'Transporte', 'Servicio al cliente'];
const CORREO_MESA = 'mesadeayuda@logisticapacifico.test'; // cámbialo por el correo real de la mesa
const RE_CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const RE_NO_RESPONDER = /(no-?reply|mailer-daemon|postmaster)/i;

function limpiar(texto) {
  return String(texto ?? '')
    .replace(/<[^>]*>/g, ' ')                                   // sin HTML ni etiquetas (evita romper <solicitud>)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '') // sin caracteres de control
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cuerpoCorreo(texto) {
  const lineas = String(texto ?? '').split(/\r?\n/);
  const utiles = [];
  for (const l of lineas) {
    if (/^\s*(--\s*$|enviado desde|sent from|el .+ escribió:|on .+ wrote:)/i.test(l)) break; // firma o respuesta citada
    if (/^\s*>/.test(l)) continue;
    utiles.push(l);
  }
  return utiles.join('\n');
}

function normalizar(j) {
  // ¿Formulario de n8n? (trae los campos por su etiqueta)
  if (j['Descripción del problema'] !== undefined || j.submittedAt !== undefined) {
    return {
      canal: 'formulario',
      solicitante: limpiar(j['Nombre completo']),
      correo: limpiar(j['Correo corporativo']).toLowerCase(),
      area: limpiar(j['Área']),
      descripcion: limpiar(j['Descripción del problema']),
    };
  }
  // Correo: nodo "Email Trigger (IMAP)" (from = '"Nombre" <correo>') o Gmail Trigger (from.value[0])
  let remitente = j.from?.value?.[0] ?? {};
  if (typeof j.from === 'string') {
    const m = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(j.from) || [null, '', j.from];
    remitente = { name: m[1], address: m[2] };
  }
  const correo = limpiar(remitente.address).toLowerCase();
  const texto = j.textPlain ?? j.text ?? j.snippet ?? '';
  const areaEnTexto = /^\s*[áa]rea\s*:\s*(.+)$/im.exec(texto);
  const cuerpo = cuerpoCorreo(texto).replace(/^\s*[áa]rea\s*:.*$/im, '');
  const asunto = limpiar(j.subject);
  return {
    canal: 'correo',
    solicitante: limpiar(remitente.name) || correo.split('@')[0] || '',
    correo,
    area: areaEnTexto ? limpiar(areaEnTexto[1]) : 'No indicada',
    descripcion: limpiar([asunto, cuerpo].filter(Boolean).join('\n')).slice(0, 2000),
  };
}

function validar(d) {
  const errores = [];
  if (d.solicitante.length < 3 || d.solicitante.length > 100) errores.push('Escriba su nombre completo (entre 3 y 100 caracteres).');
  if (!RE_CORREO.test(d.correo)) errores.push('El correo electrónico no es válido.');
  const areaValida = AREAS.find((a) => a.toLowerCase() === d.area.toLowerCase());
  if (areaValida) d.area = areaValida;
  else if (!(d.canal === 'correo' && d.area === 'No indicada')) errores.push(`El área "${d.area}" no existe. Opciones: ${AREAS.join(', ')}.`);
  if (d.descripcion.length < 10) errores.push('Describa el problema con más detalle (mínimo 10 caracteres).');
  if (d.descripcion.length > 2000) errores.push('La descripción es muy larga (máximo 2000 caracteres).');
  return errores;
}

const salida = [];
for (const item of $input.all()) {
  const d = normalizar(item.json);
  // Evitar bucles: no responder a correos automáticos ni a la propia mesa
  if (d.canal === 'correo' && (RE_NO_RESPONDER.test(d.correo) || d.correo === CORREO_MESA)) continue;
  const errores = validar(d);
  salida.push({
    json: {
      ...d,
      valido: errores.length === 0,
      errores,
      mensaje_error: errores.length
        ? 'No pudimos registrar su solicitud porque:\n- ' + errores.join('\n- ') + '\nPor favor corrija los datos y envíela de nuevo.'
        : null,
    },
  });
}
return salida;
