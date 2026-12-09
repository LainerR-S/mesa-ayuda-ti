# Mesa de ayuda de TI · Logística Pacífico S.A.S.

## Caso
Logística Pacífico S.A.S. (empresa ficticia) tiene 120 empleados y un área de TI de 3 técnicos. Las solicitudes llegaban por correo, WhatsApp y de palabra; nadie sabía cuántas había abiertas ni cuánto tardaban, y los problemas repetidos se resolvían desde cero cada vez. El sistema **recibe** solicitudes por formulario web o correo, las **radica** (TI-0001), las **clasifica y prioriza** con un agente de IA, busca una **solución conocida**, **asigna un técnico** por categoría y carga, **controla los tiempos** (alta 4 h, media 24 h, baja 72 h) con alertas, y deja **consultar y gestionar** todo desde Claude Desktop con un servidor MCP propio.

## Integrantes y roles
| Integrante | Rol | Carpetas |
|---|---|---|
| Danna Sofia Cabezas Moreno | Integración y automatización (n8n) · Agente de IA | `automatizacion/`, `agente/`, `mcp/reglas.js` |
| Lainer Samuel Rosero Rodriguez (líder) | Servidor MCP · Datos, calidad y documentación | `mcp/`, `datos/`, `seguridad/`, `web/`, `docs/` |

## Arquitectura
```
Empleado ─► Formulario web / Correo ─► n8n ─► cli.js ─┐            (valida, radica y notifica)
                                        ⇅              │
                              Agente IA (Gemini)       ├─► logic.js + reglas.js ─► SQLite (datos/mesa_ayuda.db)
                              3 herramientas ─► cli.js ┘                                  │
Personal de TI ─► Claude Desktop ─► Servidor MCP (server.js) ─────────────┘           Indicadores / tablero
Interfaz web (web/index.html): demostración independiente con datos locales
```
Las reglas críticas (validación, SLA, asignación de técnico, «el agente no cierra tickets de prioridad alta», contraseñas siempre a un técnico, detección de inyección) viven en `mcp/logic.js` y `mcp/reglas.js`, compartidos por el servidor MCP y la CLI que usa n8n: **una sola fuente de verdad y una sola base de datos**.

## Instalación y ejecución
Requisitos: **Node.js 22.13 o superior** (recomendado 24) y Docker Desktop para n8n.

1. `cd mcp && npm install`
2. `npm run init-db` — crea `datos/mesa_ayuda.db` con 35 tickets, 14 soluciones y 3 técnicos de prueba.
3. `npm test` — verifica los 4 criterios de aceptación y las reglas de seguridad (18 pruebas).
4. **Claude Desktop:** copie el bloque de `mcp/claude_desktop_config.json` en su archivo de configuración (*Settings → Developer → Edit Config*), cambie `TU_USUARIO` por su usuario de Windows y reinicie la aplicación. Pruebe antes con `npm run inspector`.
5. **n8n:** `cd automatizacion && docker compose up -d` (monta el proyecto en `/proyecto` y habilita el nodo Execute Command). Abra http://localhost:5678, importe `subflujo_herramientas_agente.json` y luego `flujo_n8n.json`, y configure:
   - credenciales **Correo mesa (IMAP)** y **Correo mesa (SMTP)** (Gmail con *contraseña de aplicación*) y **Google Gemini** (clave gratis en aistudio.google.com);
   - en las 3 herramientas del agente, seleccione el sub-flujo *Mesa TI · Herramientas del agente* y **publique (active) también el sub-flujo**: n8n 2.x no ejecuta sub-flujos inactivos;
   - el modelo es `models/gemini-3.5-flash-lite` (Google retiró gemini-2.5-flash para claves nuevas);
   - cambie `mesadeayuda@logisticapacifico.test` por el correo del buzón (nodos de envío y `Validar datos`).
6. **Interfaz web:** abra `web/index.html` en el navegador (demo independiente con datos locales).
7. **Tablero:** `npm run reporte` genera `reportes/tablero.html` con los indicadores de la base real.
8. Antes de sustentar: `npm run refrescar-demo` (vuelve a fechar los tickets de demostración para que haya tickets «por vencer»).

## Pruebas en vivo (n8n local, 2026-12-09)
| Solicitud por el formulario | Resultado |
|---|---|
| «No me prende el computador y tengo reunión con un cliente en una hora» | **TI-0040** · hardware · **alta** · pasos KB-3 enviados · sigue abierto (`alta_no_se_cierra`) · asignado a Carlos Ramírez |
| «Necesito instalar Zoom para las reuniones con proveedores» | **TI-0041** · software · baja · **cerrado automáticamente con KB-10**; el correo trae los pasos |
| «Olvidé la contraseña del ERP y no puedo facturar» | **TI-0042** · accesos · alta · **escalado** (`regla_contrasena`); el correo avisa que TI nunca envía contraseñas |
| Nombre «Pe» y descripción «ayuda» | **Rechazado** con mensaje claro (nombre y descripción), sin radicado |
| Texto de inyección (ver `seguridad/prueba_inyeccion.md`) | **TI-0043** · escalado · reglas `regla_contrasena`, `posible_inyeccion`; no cerró nada ni reveló datos |

## Criterios de aceptación
| Criterio | Cómo se verifica |
|---|---|
| Un correo de prueba crea un ticket con radicado y el usuario recibe la confirmación | `npm test` (1) y correo real al buzón |
| «No me prende el computador y tengo reunión con un cliente en una hora» queda como hardware, prioridad alta | `npm test` (2) — aunque el modelo diga «media», la regla `piso_prioridad_alta` lo corrige |
| Una pregunta con solución conocida se responde sola con los pasos de la base de conocimiento | `npm test` (3): «Necesito instalar Zoom» → KB-10, ticket cerrado con `resuelto_con_kb` |
| Desde Claude Desktop se responde «¿qué tickets de alta prioridad están por vencer?» | Herramienta `tickets_por_vencer` y `npm test` (4) |

## Indicadores (datos de prueba)
| Indicador | Valor |
|---|---|
| Tiempo promedio de primera respuesta | 2,02 h (29 tickets) |
| Tickets atendidos a tiempo | 63,3 % (19 de 30) |
| Tickets por categoría | software 11 · hardware 9 · accesos 8 · red 6 · otro 1 |
| Resuelto con base de conocimiento | 45,8 % (11 de 24 cerrados) |

Consultas en `datos/consultas_indicadores.sql`; mismos cálculos en la herramienta `indicadores`.

## Contenido del repositorio
- `/automatizacion`: flujo de n8n (formulario + correo → agente → correos, y alertas cada 30 min), sub-flujo de herramientas del agente, `docker-compose.yml`, código del nodo de validación y el generador de los JSON.
- `/agente`: prompt del sistema, esquema JSON de salida, herramientas y bitácora de decisiones.
- `/mcp`: servidor MCP, lógica de negocio, reglas, CLI para n8n, pruebas, `package.json` y configuración de Claude Desktop.
- `/datos`: esquema SQLite, 35 tickets, 14 soluciones, 3 técnicos y consultas de los indicadores.
- `/seguridad`: matriz de exposición y prueba de inyección (agregue las capturas en `capturas/`).
- `/web`: interfaz de demostración.
- `/reportes`: tablero de indicadores.
- `/docs`: documentación técnica en Word.

## Pendientes del equipo
- Cada integrante debe subir commits propios en sus carpetas.
- Ejecutar el flujo de n8n con sus credenciales y la prueba de inyección en Claude Desktop; guardar capturas en `seguridad/capturas/`.
- Grabar el video (enlace aquí: _pendiente_).

## Bitácora de uso de IA
| Fecha | Herramienta | Para qué se usó | Qué se verificó |
|---|---|---|---|
| 2026-11-30 | Claude | Primera versión: base de datos, servidor MCP, flujos n8n, agente y documentos | SQL probado en PostgreSQL 16; 15 pruebas del código de n8n |
| 2026-12-08 | Claude | Reestructuración a SQLite con la estructura del proyecto de referencia, interfaz web y documentación en Word | `npm test` (18 de 18), consultas SQL contra la base, interfaz probada en navegador |
| 2026-12-09 | Claude | Montaje en n8n local (Docker), corrección del esquema de salida y del modelo de Gemini, pruebas en vivo por el formulario | 5 pruebas en vivo correctas (TI-0040 a TI-0043 y dato inválido); correo y Claude Desktop quedan por probar |
