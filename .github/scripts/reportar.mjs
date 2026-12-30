#!/usr/bin/env node
// Cuenta a la app (Sistemas → Mejora continua) cómo va una ejecución automática.
//
// Uso: node reportar.mjs <idPropuesta> <EVENTO>
// Entorno: MEJORA_KEY (secreto del repo MEJORA_CONTINUA_KEY), BASE_URL, y opcionales
//          PR_URL, MOTIVO, RIESGO_ALTO ("true"), MOTIVOS_RIESGO (JSON).
// Sale con 0 solo si la app respondió 200. La clave NUNCA se imprime.
// Con LISTA_PARA_FUSIONAR la app responde 403 si ninguna persona aprobó la propuesta con el botón:
// en ese caso el flujo NO fusiona.
const [id, evento] = process.argv.slice(2);
const { MEJORA_KEY, BASE_URL, PR_URL, MOTIVO, RIESGO_ALTO, MOTIVOS_RIESGO } = process.env;

if (!id || !evento) {
  console.log('Uso: reportar.mjs <idPropuesta> <EVENTO>');
  process.exit(2);
}
if (!MEJORA_KEY) {
  console.log('Falta el secreto MEJORA_CONTINUA_KEY en el repositorio: no se puede avisar a la app.');
  process.exit(1);
}

let motivosRiesgo = [];
try {
  motivosRiesgo = JSON.parse(MOTIVOS_RIESGO || '[]');
} catch {
  motivosRiesgo = [];
}
const cuerpo = JSON.stringify({
  evento,
  prUrl: PR_URL || undefined,
  motivo: MOTIVO || undefined,
  riesgoAlto: RIESGO_ALTO === 'true',
  motivosRiesgo,
});
const url = `${(BASE_URL || 'https://app.gemeseg.com').replace(/\/$/, '')}/api/mejora-continua/propuestas/${encodeURIComponent(id)}/reporte`;

// El servidor duerme tras un rato sin uso (Cloud Run): se reintenta ante errores de red o 5xx.
for (let intento = 1; intento <= 3; intento++) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mejora-key': MEJORA_KEY },
      body: cuerpo,
      signal: AbortSignal.timeout(60000),
    });
    const texto = await res.text();
    console.log(`HTTP ${res.status} ${texto.slice(0, 300)}`);
    if (res.ok) process.exit(0);
    if (res.status < 500) process.exit(1);
  } catch (err) {
    console.log(`Intento ${intento}: sin respuesta (${err?.name ?? 'error'})`);
  }
  if (intento < 3) await new Promise((r) => setTimeout(r, 5000 * intento));
}
process.exit(1);
