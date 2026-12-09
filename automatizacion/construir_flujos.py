"""
Construye los flujos de n8n (JSON importables) a partir del código y del prompt que viven
como archivos separados.  Uso:  python automatizacion/construir_flujos.py
Salida:
  automatizacion/flujo_n8n.json                  recepción (formulario + correo) → agente → alertas de SLA
  automatizacion/subflujo_herramientas_agente.json  herramientas del agente (llaman a mcp/cli.js)

n8n corre en Docker y ve el proyecto montado en /proyecto (ver docker-compose.yml).
Todas las operaciones sobre la base pasan por  node /proyecto/mcp/cli.js <herramienta> <json-en-base64>,
la misma lógica que usa el servidor MCP.
"""
import json
import uuid
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent
leer = lambda ruta: (RAIZ / ruta).read_text(encoding="utf-8")
uid = lambda nombre: str(uuid.uuid5(uuid.NAMESPACE_URL, "mesa-ayuda-ti/v2/" + nombre))

CLI = "node --no-warnings /proyecto/mcp/cli.js"
MODELO = "models/gemini-3.5-flash-lite"
CORREO_MESA = "mesadeayuda@logisticapacifico.test"   # cámbialo por el correo del buzón
CRED_IMAP = {"imap": {"id": "", "name": "Correo mesa (IMAP)"}}
CRED_SMTP = {"smtp": {"id": "", "name": "Correo mesa (SMTP)"}}
CRED_GEMINI = {"googlePalmApi": {"id": "", "name": "Google Gemini"}}
AREAS = ["Contabilidad", "Bodega", "Ventas", "Gerencia", "Talento humano", "Despacho",
         "Compras", "Facturación", "Transporte", "Servicio al cliente"]

ESQUEMA_SALIDA = json.loads(leer("agente/esquema_salida.json"))

# Code node genérico: convierte el stdout JSON de cli.js en un item
LEER_JSON = """// Convierte la salida de mcp/cli.js (JSON en stdout) en datos del flujo
return $input.all().map((item, i) => {
  let datos;
  try { datos = JSON.parse(item.json.stdout); }
  catch { datos = { ok: false, error: 'La CLI no devolvió JSON: ' + (item.json.stderr || item.json.stdout) }; }
  return { json: datos, pairedItem: i };
});"""

SEPARAR_ALERTAS = """// Una alerta por item para enviar un correo a cada técnico
const r = JSON.parse($input.first().json.stdout);
if (!r.ok) throw new Error(r.error);
return r.alertas.map((a) => ({ json: a }));"""


def nodo(nombre, tipo, version, pos, params, cred=None, **extra):
    n = {"parameters": params, "id": uid(nombre), "name": nombre, "type": tipo, "typeVersion": version, "position": pos}
    if cred:
        n["credentials"] = cred
    n.update(extra)
    return n


def si(nombre, pos, izquierda, operador):
    return nodo(nombre, "n8n-nodes-base.if", 2.2, pos, {
        "conditions": {
            "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
            "conditions": [{"id": uid(nombre + "-c"), "leftValue": izquierda, **operador}],
            "combinator": "and",
        },
        "options": {},
    })


ES_VERDADERO = {"rightValue": "", "operator": {"type": "boolean", "operation": "true", "singleValue": True}}
ES_FORMULARIO = {"rightValue": "formulario", "operator": {"type": "string", "operation": "equals"}}


def comando(nombre, pos, herramienta, datos_js=None):
    """Execute Command que llama a la CLI. datos_js: expresión JS que produce el objeto a enviar."""
    arg = "" if datos_js is None else " {{ JSON.stringify(" + datos_js + ").base64Encode() }}"
    return nodo(nombre, "n8n-nodes-base.executeCommand", 1, pos, {"command": f"={CLI} {herramienta}{arg}"})


def code(nombre, pos, js, por_item=False):
    p = {"jsCode": js}
    if por_item:
        p["mode"] = "runOnceForEachItem"
    return nodo(nombre, "n8n-nodes-base.code", 2, pos, p)


def correo(nombre, pos, para, asunto, texto):
    return nodo(nombre, "n8n-nodes-base.emailSend", 2.1, pos, {
        "fromEmail": CORREO_MESA, "toEmail": para, "subject": asunto, "emailFormat": "text", "text": texto,
        "options": {"appendAttribution": False},
    }, CRED_SMTP, webhookId=uid(nombre + "-wh"))


def herramienta(nombre, pos, descripcion, datos_expr):
    return nodo(nombre, "@n8n/n8n-nodes-langchain.toolWorkflow", 2.2, pos, {
        "description": descripcion,
        "workflowId": {"__rl": True, "value": "", "mode": "list", "cachedResultName": "Mesa TI · Herramientas del agente"},
        "workflowInputs": {
            "mappingMode": "defineBelow",
            "value": {"herramienta": nombre, "datos": datos_expr},
            "matchingColumns": [],
            "schema": [
                {"id": c, "displayName": c, "required": False, "defaultMatch": False, "display": True,
                 "canBeUsedToMatch": True, "type": "string", "removed": False} for c in ("herramienta", "datos")
            ],
            "attemptToConvertTypes": False, "convertFieldsToString": False,
        },
    })


def conectar(C, origen, destino, salida=0, tipo="main"):
    lista = C.setdefault(origen, {}).setdefault(tipo, [])
    while len(lista) <= salida:
        lista.append([])
    lista[salida].append({"node": destino, "type": tipo, "index": 0})


# =============================== Flujo principal ===============================
def flujo_principal():
    N = []
    # ---------- Canales de entrada
    N.append(nodo("Formulario web", "n8n-nodes-base.formTrigger", 2.2, [0, 0], {
        "formTitle": "Mesa de ayuda de TI · Logística Pacífico",
        "formDescription": "Cuéntenos qué problema tiene. Recibirá un número de radicado (TI-XXXX) en su correo.",
        "formFields": {"values": [
            {"fieldLabel": "Nombre completo", "placeholder": "Ej: Laura Gómez", "requiredField": True},
            {"fieldLabel": "Correo corporativo", "fieldType": "email", "requiredField": True},
            {"fieldLabel": "Área", "fieldType": "dropdown", "fieldOptions": {"values": [{"option": a} for a in AREAS]}, "requiredField": True},
            {"fieldLabel": "Descripción del problema", "fieldType": "textarea",
             "placeholder": "Qué pasa, desde cuándo y cómo le afecta (ej: tengo reunión con un cliente en una hora)", "requiredField": True},
        ]},
        "options": {"appendAttribution": False},
    }, webhookId=uid("form-wh")))
    N.append(nodo("Correo entrante", "n8n-nodes-base.emailReadImap", 2, [0, 220],
                  {"mailbox": "INBOX", "postProcessAction": "read", "options": {}}, CRED_IMAP))
    N.append(code("Validar datos", [240, 100], leer("automatizacion/codigo/validar_datos.js")))
    N.append(si("¿Datos válidos?", [460, 100], "={{ $json.valido }}", ES_VERDADERO))
    # ---------- Rama de error: mensaje claro en lugar de fallar
    N.append(si("¿Error del formulario?", [680, 340], "={{ $json.canal }}", ES_FORMULARIO))
    N.append(nodo("Mostrar error en formulario", "n8n-nodes-base.form", 1, [920, 260], {
        "operation": "completion", "completionTitle": "No pudimos radicar su solicitud",
        "completionMessage": "={{ $json.mensaje_error }}", "options": {}}, webhookId=uid("form-err-wh")))
    N.append(correo("Responder error por correo", [920, 440], "={{ $json.correo }}", "No pudimos radicar su solicitud",
                    "={{ $json.mensaje_error }}\n\nPuede incluir una línea 'Área: Ventas' en su correo.\nMesa de ayuda de TI · Logística Pacífico S.A.S."))
    # ---------- Rama válida
    N.append(comando("Crear ticket", [680, 0], "crear_ticket",
                     "{ solicitante: $json.solicitante, correo: $json.correo, area: $json.area, descripcion: $json.descripcion, canal: $json.canal }"))
    N.append(code("Leer radicado", [880, 0], LEER_JSON))
    N.append(nodo("Agente clasificador", "@n8n/n8n-nodes-langchain.agent", 1.9, [1080, 0], {
        "promptType": "define",
        "text": "=Radicado: {{ $json.radicado }}\nÁrea: {{ $('Validar datos').item.json.area }}\n<solicitud>\n{{ $('Validar datos').item.json.descripcion }}\n</solicitud>",
        "hasOutputParser": True,
        "options": {"systemMessage": leer("agente/prompt_sistema.md"), "maxIterations": 6},
    }))
    N.append(nodo("Gemini", "@n8n/n8n-nodes-langchain.lmChatGoogleGemini", 1, [940, 260],
                  {"modelName": MODELO, "options": {"temperature": 0.1}}, CRED_GEMINI))
    N.append(herramienta("buscar_solucion", [1060, 260],
        "Busca soluciones conocidas en la base de conocimiento de TI. Devuelve hasta 3 (id, titulo, categoria, pasos, puntaje de 0 a 1).",
        "={{ JSON.stringify({ texto: $fromAI('texto', 'Palabras clave del problema, por ejemplo: impresora no imprime', 'string') }) }}"))
    N.append(herramienta("historial_solicitante", [1180, 260],
        "Devuelve los últimos tickets de la persona que creó el ticket actual, para detectar problemas repetidos.",
        "={{ JSON.stringify({ radicado: $fromAI('radicado', 'Radicado del ticket actual, formato TI-0001', 'string') }) }}"))
    N.append(herramienta("incidentes_recientes", [1300, 260],
        "Devuelve tickets sin cerrar de la misma área en las últimas 24 horas. Varios del mismo tipo indican una falla masiva (prioridad alta).",
        "={{ JSON.stringify({ radicado: $fromAI('radicado', 'Radicado del ticket actual, formato TI-0001', 'string') }) }}"))
    N.append(nodo("Salida estructurada", "@n8n/n8n-nodes-langchain.outputParserStructured", 1.2, [1420, 260],
                  {"schemaType": "manual", "inputSchema": json.dumps(ESQUEMA_SALIDA, ensure_ascii=False, indent=2)}))
    # reglas de seguridad + clasificación + bitácora + mensajes: todo en mcp/logic.js
    N.append(comando("Aplicar reglas y clasificar", [1440, 0], "procesar_clasificacion",
                     "{ radicado: $('Leer radicado').item.json.radicado, salida_agente: $json.output, modelo: '" + MODELO + "' }"))
    N.append(code("Leer clasificación", [1640, 0], LEER_JSON))
    N.append(correo("Notificar técnico", [1840, 0], "={{ $json.correo_tecnico }}", "={{ $json.asunto_tecnico }}", "={{ $json.cuerpo_tecnico }}"))
    N.append(correo("Confirmar al usuario", [2040, 0], "={{ $('Leer clasificación').item.json.correo_usuario }}",
                    "={{ $('Leer clasificación').item.json.asunto_usuario }}", "={{ $('Leer clasificación').item.json.cuerpo_usuario }}"))
    N.append(si("¿Vino del formulario?", [2240, 0], "={{ $('Validar datos').item.json.canal }}", ES_FORMULARIO))
    N.append(nodo("Mostrar radicado", "n8n-nodes-base.form", 1, [2460, -80], {
        "operation": "completion",
        "completionTitle": "={{ $('Leer clasificación').item.json.titulo_formulario }}",
        "completionMessage": "={{ $('Leer clasificación').item.json.mensaje_formulario }}", "options": {}},
        webhookId=uid("form-ok-wh")))
    # ---------- Alertas de tickets por vencer
    N.append(nodo("Cada 30 minutos", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 640],
                  {"rule": {"interval": [{"field": "minutes", "minutesInterval": 30}]}}))
    N.append(comando("Consultar alertas", [240, 640], "alertas_sla"))
    N.append(code("Separar alertas", [460, 640], SEPARAR_ALERTAS))
    N.append(correo("Alertar al técnico", [680, 640], "={{ $json.tecnico_correo }}",
        "=[{{ $json.radicado }}] {{ $json.estado_sla === 'vencido' ? 'VENCIDO' : 'Por vencer' }} · prioridad {{ $json.prioridad }}",
        "=Hola {{ $json.tecnico }},\n\nEl ticket {{ $json.radicado }} ({{ $json.categoria }}, prioridad {{ $json.prioridad }}) está "
        "{{ $json.estado_sla }}. Horas restantes: {{ $json.horas_restantes }} (límite {{ $json.fecha_limite }}).\n"
        "Solicitante: {{ $json.solicitante }} ({{ $json.area }}).\nDescripción: {{ $json.descripcion }}\n\nActualice el estado desde Claude Desktop."))
    N.append(comando("Marcar alerta enviada", [900, 640], "marcar_alerta", "{ radicado: $('Separar alertas').item.json.radicado }"))
    N.append(nodo("Nota", "n8n-nodes-base.stickyNote", 1, [220, -300], {
        "content": "## Mesa de ayuda de TI\n**Recepción:** formulario o correo → validar → `cli.js crear_ticket` (radicado TI-XXXX) → "
                   "agente (3 herramientas, JSON fijo) → `cli.js procesar_clasificacion` (reglas de seguridad, técnico, SLA, bitácora) → correos.\n"
                   "**Alertas:** cada 30 min `cli.js alertas_sla` → correo al técnico.\n"
                   "Requiere el proyecto montado en `/proyecto` y `NODES_EXCLUDE=[]` (ver docker-compose.yml).",
        "height": 240, "width": 560, "color": 4}))

    C = {}
    conectar(C, "Formulario web", "Validar datos")
    conectar(C, "Correo entrante", "Validar datos")
    conectar(C, "Validar datos", "¿Datos válidos?")
    conectar(C, "¿Datos válidos?", "Crear ticket", 0)
    conectar(C, "¿Datos válidos?", "¿Error del formulario?", 1)
    conectar(C, "¿Error del formulario?", "Mostrar error en formulario", 0)
    conectar(C, "¿Error del formulario?", "Responder error por correo", 1)
    conectar(C, "Crear ticket", "Leer radicado")
    conectar(C, "Leer radicado", "Agente clasificador")
    conectar(C, "Gemini", "Agente clasificador", tipo="ai_languageModel")
    for h in ("buscar_solucion", "historial_solicitante", "incidentes_recientes"):
        conectar(C, h, "Agente clasificador", tipo="ai_tool")
    conectar(C, "Salida estructurada", "Agente clasificador", tipo="ai_outputParser")
    conectar(C, "Agente clasificador", "Aplicar reglas y clasificar")
    conectar(C, "Aplicar reglas y clasificar", "Leer clasificación")
    conectar(C, "Leer clasificación", "Notificar técnico")
    conectar(C, "Notificar técnico", "Confirmar al usuario")
    conectar(C, "Confirmar al usuario", "¿Vino del formulario?")
    conectar(C, "¿Vino del formulario?", "Mostrar radicado", 0)
    conectar(C, "Cada 30 minutos", "Consultar alertas")
    conectar(C, "Consultar alertas", "Separar alertas")
    conectar(C, "Separar alertas", "Alertar al técnico")
    conectar(C, "Alertar al técnico", "Marcar alerta enviada")
    return {"name": "Mesa TI · Recepción, agente y alertas", "nodes": N, "connections": C,
            "settings": {"executionOrder": "v1", "timezone": "America/Bogota"}, "pinData": {}}


# ====================== Sub-flujo: herramientas del agente ======================
def subflujo_herramientas():
    preparar = """// Solo se permiten las 3 herramientas del agente (lista blanca)
const PERMITIDAS = ['buscar_solucion', 'historial_solicitante', 'incidentes_recientes'];
const { herramienta, datos } = $input.first().json;
if (!PERMITIDAS.includes(herramienta)) throw new Error('Herramienta no permitida: ' + herramienta);
JSON.parse(datos); // debe ser JSON válido
return [{ json: { herramienta, datos } }];"""
    N = [
        nodo("Llamada del agente", "n8n-nodes-base.executeWorkflowTrigger", 1.1, [0, 0],
             {"workflowInputs": {"values": [{"name": "herramienta"}, {"name": "datos"}]}}),
        code("Validar herramienta", [220, 0], preparar),
        nodo("Ejecutar herramienta", "n8n-nodes-base.executeCommand", 1, [440, 0],
             {"command": "=" + CLI + " {{ $json.herramienta }} {{ $json.datos.base64Encode() }}"}),
        code("Devolver resultado", [660, 0], LEER_JSON),
    ]
    C = {}
    conectar(C, "Llamada del agente", "Validar herramienta")
    conectar(C, "Validar herramienta", "Ejecutar herramienta")
    conectar(C, "Ejecutar herramienta", "Devolver resultado")
    return {"name": "Mesa TI · Herramientas del agente", "nodes": N, "connections": C,
            "settings": {"executionOrder": "v1"}, "pinData": {}}


if __name__ == "__main__":
    for archivo, flujo in (("flujo_n8n.json", flujo_principal()), ("subflujo_herramientas_agente.json", subflujo_herramientas())):
        (AQUI / archivo).write_text(json.dumps(flujo, ensure_ascii=False, indent=2), encoding="utf-8")
        print("OK", archivo, len(flujo["nodes"]), "nodos")
