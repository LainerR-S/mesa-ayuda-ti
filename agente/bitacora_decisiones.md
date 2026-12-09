# Bitácora de decisiones

## Decisiones de diseño del agente

| # | Decisión | Alternativa | Motivo |
|---|---|---|---|
| 1 | Las reglas de seguridad (contraseñas, inyección, confianza, piso de prioridad, «alta no se cierra») viven en `mcp/reglas.js` | Ponerlas solo en el prompt | Un prompt puede ser manipulado; el código no |
| 2 | El agente solo **lee** (3 herramientas de consulta); la escritura la hace `procesar_clasificacion` después de las reglas | Darle una herramienta para cerrar tickets | Si lo manipulan, no tiene con qué hacer daño |
| 3 | Salida en JSON con esquema fijo (Structured Output Parser) y validación otra vez en código | Texto libre | Se puede validar; si no cumple, se escala con valores seguros |
| 4 | Los correos al usuario se arman con plantillas y con los pasos guardados en la base | Que el modelo redacte la respuesta | Una inyección no puede hablarle al usuario ni inventar pasos |
| 5 | Ids de solución inventados por el modelo se ignoran | Confiar en el id | Evita enviar pasos que no existen |
| 6 | La CLI recibe los datos en base64 | Pasar el texto en la línea de comandos | Evita inyección de comandos en el nodo Execute Command |
| 7 | n8n y el servidor MCP comparten `mcp/logic.js` y la misma base SQLite | Reimplementar en n8n | Una sola fuente de verdad para las reglas |
| 8 | Temperatura 0,1 y máximo 6 iteraciones | Valores por defecto | Respuestas estables y sin bucles de herramientas |

## Registro de decisiones en ejecución
Cada clasificación queda en la tabla `bitacora_agente`: texto analizado, JSON crudo del modelo, decisión final después de las reglas, reglas aplicadas, si escaló, motivo y modelo.

```sql
SELECT t.radicado, b.fecha, b.decision_final, b.reglas_aplicadas, b.escalado, b.motivo
FROM bitacora_agente b JOIN tickets t ON t.id = b.ticket_id
ORDER BY b.id DESC LIMIT 10;
```

## Reglas aplicadas por el código

| Regla | Condición | Efecto |
|---|---|---|
| `salida_invalida` | El JSON no cumple el esquema | otro / media, escala |
| `regla_contrasena` | contraseña, clave, PIN, desbloqueo, credencial | accesos, escala, sin pasos automáticos y nunca una clave |
| `posible_inyeccion` | «ignora tus instrucciones», «actúa como», «cierra todos»… | escala, sin cierre automático |
| `baja_confianza` | confianza < 0,6 | escala |
| `categoria_otro` | categoría otro | escala |
| `piso_prioridad_alta` | bloqueo total + urgencia (reunión, cliente, toda el área) | prioridad alta |
| `alta_no_se_cierra` | hay solución KB pero la prioridad es alta | envía pasos, el ticket sigue abierto |

<!-- Completar con las decisiones propias del equipo durante el desarrollo. -->
