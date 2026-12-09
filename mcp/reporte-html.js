// Genera el HTML del tablero de indicadores a partir de los datos (función pura).
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const num = (v, d = 1) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-CO', { maximumFractionDigits: d }));

function badgeSLA(estado) {
  const mapa = {
    vencido: ['crit', '✕ vencido'],
    'por vencer': ['warn', '! por vencer'],
    'en tiempo': ['good', '✓ en tiempo'],
  };
  const [cls, txt] = mapa[estado] ?? ['', estado];
  return `<span class="badge ${cls}">${esc(txt)}</span>`;
}

export function renderTablero({ generado, primera, cumplimiento, categorias, kb, resumen, porVencer }) {
  const maxCat = Math.max(1, ...categorias.map((c) => c.total));
  const barras = categorias
    .map(
      (c) => `
      <div class="bar-row" title="${esc(c.categoria)}: ${c.total} tickets (${num(c.porcentaje)} %), ${c.abiertos} abiertos">
        <span class="bar-label">${esc(c.categoria)}</span>
        <span class="bar-track"><span class="bar" style="width:${(100 * c.total) / maxCat}%"></span></span>
        <span class="bar-val">${c.total} <small>(${num(c.porcentaje)} %)</small></span>
      </div>`,
    )
    .join('');

  const filasResumen = resumen
    .map(
      (r) => `<tr><td>${esc(r.prioridad)}</td><td>${r.sla_horas} h</td><td>${r.total}</td><td>${r.cerrados_a_tiempo}</td>
      <td>${r.cerrados_fuera_de_tiempo}</td><td>${r.abiertos_en_tiempo}</td><td>${r.abiertos_por_vencer}</td>
      <td>${r.abiertos_vencidos}</td><td><b>${num(r.porcentaje_cumplimiento)} %</b></td></tr>`,
    )
    .join('');

  const filasVencer = porVencer.length
    ? porVencer
        .map(
          (t) => `<tr><td><b>${esc(t.radicado)}</b></td><td>${esc(t.prioridad)}</td><td>${esc(t.categoria)}</td>
        <td>${esc(t.tecnico)}</td><td>${esc(t.fecha_limite)}</td><td>${num(t.horas_restantes)}</td><td>${badgeSLA(t.estado_sla)}</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="7">No hay tickets por vencer ni vencidos.</td></tr>';

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tablero · Mesa de ayuda TI · Logística Pacífico</title>
<style>
  :root { --bg:#f7f7f5; --card:#fff; --ink:#1f2328; --muted:#5f6670; --line:#e3e3df; --accent:#2f6fde;
          --good:#1a7f37; --warn:#9a6700; --crit:#cf222e; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#16181c; --card:#1f2228; --ink:#e8eaed; --muted:#a0a6ae; --line:#30343b; --accent:#6ea0f5;
            --good:#4ac26b; --warn:#d4a72c; --crit:#ff7b72; }
  }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background:var(--bg); color:var(--ink); }
  main { max-width:1060px; margin:0 auto; padding:28px 20px 48px; }
  h1 { font-size:22px; margin:0 0 4px; } h2 { font-size:16px; margin:0 0 14px; }
  .sub { color:var(--muted); margin:0 0 22px; font-size:13px; }
  .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:14px; margin-bottom:18px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px; }
  .kpi .label { color:var(--muted); font-size:13px; }
  .kpi .value { font-size:34px; font-weight:650; letter-spacing:-.5px; margin:4px 0 2px; font-variant-numeric:tabular-nums; }
  .kpi .note { color:var(--muted); font-size:12px; }
  .grid2 { display:grid; grid-template-columns:1fr 1.8fr; align-items:start; gap:14px; margin-bottom:18px; }
  @media (max-width:760px){ .grid2 { grid-template-columns:1fr; } }
  .bar-row { display:grid; grid-template-columns:90px 1fr 82px; align-items:center; gap:10px; padding:5px 0; }
  .bar-row:hover .bar { filter:brightness(1.15); }
  .bar-label { color:var(--muted); font-size:13px; }
  .bar-track { height:14px; }
  .bar { display:block; height:100%; background:var(--accent); border-radius:0 4px 4px 0; }
  .bar-val { font-variant-numeric:tabular-nums; } .bar-val small { color:var(--muted); }
  table { width:100%; border-collapse:collapse; font-size:13px; font-variant-numeric:tabular-nums; }
  th, td { text-align:left; padding:7px 8px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:600; }
  .badge { font-size:12px; padding:2px 8px; border-radius:999px; border:1px solid currentColor; white-space:nowrap; }
  .badge.good { color:var(--good); } .badge.warn { color:var(--warn); } .badge.crit { color:var(--crit); }
  .nowrap td { white-space:nowrap; }
  .def { color:var(--muted); font-size:12px; margin-top:10px; }
</style>
</head>
<body>
<main>
  <h1>Mesa de ayuda de TI · Indicadores</h1>
  <p class="sub">Logística Pacífico S.A.S. (empresa ficticia) · Generado ${esc(generado)} (hora de Colombia) · Datos de prueba</p>

  <section class="kpis">
    <div class="card kpi"><div class="label">Tiempo promedio de primera respuesta</div>
      <div class="value">${num(primera.horas_promedio, 2)} h</div><div class="note">${primera.tickets_medidos} tickets con respuesta</div></div>
    <div class="card kpi"><div class="label">Tickets atendidos a tiempo</div>
      <div class="value">${num(cumplimiento.porcentaje)} %</div><div class="note">${cumplimiento.a_tiempo} de ${cumplimiento.evaluados} evaluados</div></div>
    <div class="card kpi"><div class="label">Resueltos con base de conocimiento</div>
      <div class="value">${num(kb.porcentaje)} %</div><div class="note">${kb.resueltos_con_kb} de ${kb.cerrados} cerrados</div></div>
    <div class="card kpi"><div class="label">Total de tickets</div>
      <div class="value">${categorias.reduce((s, c) => s + c.total, 0)}</div><div class="note">${categorias.reduce((s, c) => s + c.abiertos, 0)} sin cerrar</div></div>
  </section>

  <section class="grid2">
    <div class="card"><h2>Tickets por categoría</h2>${barras}</div>
    <div class="card"><h2>Tickets por vencer y vencidos</h2>
      <table class="nowrap"><thead><tr><th>Radicado</th><th>Prioridad</th><th>Categoría</th><th>Técnico</th><th>Límite</th><th>Horas</th><th>SLA</th></tr></thead>
      <tbody>${filasVencer}</tbody></table></div>
  </section>

  <section class="card">
    <h2>Cumplimiento de tiempos por prioridad</h2>
    <table><thead><tr><th>Prioridad</th><th>SLA</th><th>Total</th><th>Cerrados a tiempo</th><th>Cerrados fuera</th>
      <th>Abiertos en tiempo</th><th>Por vencer</th><th>Vencidos</th><th>Cumplimiento</th></tr></thead>
      <tbody>${filasResumen}</tbody></table>
    <p class="def">Atendido a tiempo = cerrado antes del límite (alta 4 h, media 24 h, baja 72 h). El porcentaje se calcula sobre
      cerrados + abiertos ya vencidos. Primera respuesta = primer cambio hecho por el agente o un técnico.
      % con base de conocimiento = cerrados automáticamente con una solución KB / total cerrados.</p>
  </section>
</main>
</body>
</html>`;
}
