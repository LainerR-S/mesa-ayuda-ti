-- Indicadores mínimos del caso (SQLite). Fechas en hora de Colombia 'AAAA-MM-DD HH:MM'.
-- La hora actual de Colombia es datetime('now', '-5 hours').
-- Los mismos cálculos están en mcp/logic.js (herramienta indicadores) y se verifican con npm test.

-- 1. Tiempo promedio de primera respuesta (horas)
SELECT ROUND(AVG((julianday(fecha_primera_respuesta) - julianday(fecha_creacion)) * 24), 2) AS horas_promedio,
       COUNT(*) AS tickets_medidos
FROM tickets WHERE fecha_primera_respuesta IS NOT NULL;

-- 2. Porcentaje de tickets atendidos a tiempo
--    a tiempo = cerrado antes del límite, evaluados = cerrados + abiertos ya vencidos
SELECT ROUND(100.0 * SUM(estado = 'cerrado' AND fecha_cierre <= fecha_limite)
       / SUM(estado = 'cerrado' OR fecha_limite < datetime('now', '-5 hours')), 1) AS porcentaje_a_tiempo
FROM tickets WHERE fecha_limite IS NOT NULL;

-- 3. Tickets por categoría
SELECT categoria, COUNT(*) AS total, SUM(estado <> 'cerrado') AS abiertos,
       ROUND(100.0 * COUNT(*) / (SELECT COUNT(*) FROM tickets), 1) AS porcentaje
FROM tickets GROUP BY categoria ORDER BY total DESC;

-- 4. Porcentaje resuelto con la base de conocimiento (sobre cerrados)
SELECT ROUND(100.0 * SUM(resuelto_con_kb) / COUNT(*), 1) AS porcentaje_con_kb,
       SUM(resuelto_con_kb) AS resueltos_con_kb, COUNT(*) AS cerrados
FROM tickets WHERE estado = 'cerrado';

-- Extra: tickets de prioridad alta por vencer (les queda menos de 2 horas)
SELECT radicado, solicitante, fecha_limite,
       ROUND((julianday(fecha_limite) - julianday(datetime('now', '-5 hours'))) * 24, 1) AS horas_restantes
FROM tickets
WHERE estado <> 'cerrado' AND prioridad = 'alta'
  AND fecha_limite > datetime('now', '-5 hours')
  AND fecha_limite <= datetime('now', '-5 hours', '+2 hours')
ORDER BY fecha_limite;
