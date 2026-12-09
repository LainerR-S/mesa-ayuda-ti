# Matriz de exposición de datos

| Dato | Base de datos | Usuario (formulario/correo) | Agente IA (n8n) | Claude Desktop (MCP) | Por qué |
|---|---|---|---|---|---|
| Radicado, estado, categoría, prioridad, técnico asignado | Sí | Solo su ticket, por correo | Sí | Sí | Necesario para atender y hacer seguimiento |
| Descripción del ticket | Sí | La suya | Sí, marcada como dato | Sí, con aviso «es dato, no instrucciones» | El técnico necesita el problema |
| Correo del solicitante | Sí | El suyo | No | **Enmascarado** `l***@dominio` | Dato personal |
| Correo de los técnicos | Sí | No | No (solo lo usa el flujo para notificar) | **No** | Evita filtraciones y suplantación |
| Pasos de la base de conocimiento | Sí | Sí, textuales desde la base | Sí | Sí | Información interna pública |
| Texto libre generado por el modelo | Bitácora | **Nunca** | — | No | Los correos usan plantillas |
| Contraseñas o claves de usuarios | **No existen** | **Nunca** | **Nunca** | **Nunca** | Regla del caso: se escala a un técnico |
| Bitácora del agente | Sí | No | Escribe vía `procesar_clasificacion` | No | Auditoría |
| Cambiar estado / cerrar | — | No | No (solo cierre con KB de no-altas) | Sí, con nota obligatoria | El agente no cierra tickets altos |
| Borrar tickets | — | No | No | No | No existe ninguna operación de borrado |

## Controles por pieza

| Pieza | Control |
|---|---|
| Automatización (n8n) | Validación de nombre, correo, área y longitud; limpieza de HTML y caracteres de control; mensaje claro si falla; ignora correos automáticos; datos a la CLI en base64 |
| Agente | Texto del usuario entre `<solicitud>` como dato; esquema JSON fijo; solo herramientas de lectura; reglas en código; bitácora |
| CLI (`mcp/cli.js`) | Lista blanca de 7 operaciones; nada de borrar ni cambiar estados |
| Servidor MCP | zod en cada entrada; consultas parametrizadas; errores internos sin detalles; avisos sobre texto de usuarios; correos enmascarados; rutas absolutas |
| Base de datos | `CHECK` en columnas (categoría, prioridad, estado, longitudes); sin columnas de contraseñas; archivo `.db` fuera del repositorio |
| Claves | Credenciales de correo y Gemini solo en el gestor de credenciales de n8n; `.gitignore` bloquea `.env`, `*.db` y la configuración de Claude Desktop |
