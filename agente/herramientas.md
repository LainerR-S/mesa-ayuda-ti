# Herramientas

## Herramientas del agente clasificador (n8n, nodo AI Agent)
Cada herramienta llama al sub-flujo `Mesa TI · Herramientas del agente`, que ejecuta `node /proyecto/mcp/cli.js <herramienta> <json-base64>`.

| Herramienta | Qué hace | Para qué la usa el agente |
|---|---|---|
| `buscar_solucion(texto)` | Hasta 3 soluciones de la base de conocimiento con pasos y puntaje (0 a 1) | Responder solo los casos conocidos |
| `historial_solicitante(radicado)` | Últimos 5 tickets de la misma persona | Detectar problemas repetidos |
| `incidentes_recientes(radicado)` | Tickets abiertos de la misma área en 24 h | Detectar fallas masivas (prioridad alta) |

Salida obligatoria del agente: JSON con el esquema fijo de [`esquema_salida.json`](esquema_salida.json).

## Herramientas del servidor MCP (Claude Desktop)

| Herramienta | Tipo | Qué hace | Validación (zod) |
|---|---|---|---|
| `crear_ticket(descripcion, solicitante, area, correo?, categoria?, prioridad?)` | modifica | Registra un ticket y devuelve su radicado | descripción 10–2000, área en lista cerrada, correo válido |
| `consultar_ticket(radicado)` | consulta | Estado, técnico, SLA e historial | radicado `TI-\d{4,6}` |
| `listar_tickets(estado?, prioridad?, categoria?, estado_sla?, limite)` | consulta | Tickets filtrados | enums cerrados, límite 1–50 |
| `actualizar_estado(radicado, estado, nota)` | modifica | Cambia el estado con nota del técnico | estado en lista cerrada, nota 5–500 |
| `buscar_solucion(texto)` | consulta | Busca en la base de conocimiento | texto 3–500 |
| `resumen_tiempos()` | consulta | Dentro y fuera de tiempo por prioridad | — |
| `tickets_por_vencer(prioridad?, horas?, incluir_vencidos)` | consulta | Responde «¿qué tickets están por vencer?» | horas 0,5–72 |
| `indicadores()` | consulta | Los 4 indicadores del caso | — |

## Operaciones de la CLI para n8n (`mcp/cli.js`)
Lista blanca: `crear_ticket`, `procesar_clasificacion`, `buscar_solucion`, `historial_solicitante`, `incidentes_recientes`, `alertas_sla`, `marcar_alerta`. Cualquier otra se rechaza (n8n no puede, por ejemplo, cambiar estados ni cerrar tickets).
