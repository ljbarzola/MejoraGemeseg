// Dibujo compartido de la «Oficina de agentes»: el puesto de trabajo (personita + escritorio)
// y el estilo de cada sala. Lo usan la app (OficinaAgentes.tsx) y el monitor local de desarrollo
// (monitor-agentes, que sirve este mismo archivo). Un solo dibujo para las dos oficinas.
//
// Solo recibe números y estados conocidos (nunca texto del usuario), así que el SVG es seguro
// de insertar como HTML. Las animaciones viven en oficina-dibujo.css.

/**
 * Color de uniforme, piso, forma de la sala y detalle de cada área. Las formas viven en
 * oficina-dibujo.css (`data-forma`); el detalle es un dibujo pequeño (ver DETALLES).
 */
export const ESTILO_AREA = {
  Ventas: { color: '#3B6FB6', piso: 'madera', forma: 'mirador', detalle: 'pizarra' },
  Operaciones: { color: '#3E7C74', piso: 'baldosa', forma: 'chaflan', detalle: 'casillero' },
  Custodias: { color: '#5E4FA2', piso: 'baldosa', forma: 'recta', detalle: 'mapa' },
  Cacao: { color: '#7A4E2D', piso: 'madera', forma: 'redondeada', detalle: 'sacos' },
  RRHH: { color: '#C0607A', piso: 'alfombra', forma: 'curva', detalle: 'plantas' },
  Contabilidad: { color: '#5B7A3A', piso: 'alfombra', forma: 'recta', detalle: 'archivador' },
  'Contratación pública': { color: '#2F5D7C', piso: 'baldosa', forma: 'ele', detalle: 'estante' },
  Marketing: { color: '#B5568F', piso: 'alfombra', forma: 'redondeada', detalle: 'banner' },
  Sistemas: { color: '#1E3A5F', piso: 'alfombra', forma: 'chaflan', detalle: 'rack' },
  Coordinación: { color: '#5A6270', piso: 'madera', forma: 'ovalada', detalle: 'plantas' },
};

const ESTILO_OTRA = { color: '#5A6270', piso: 'baldosa', forma: 'recta', detalle: 'planta' };

export function estiloArea(area) {
  return ESTILO_AREA[area] || ESTILO_OTRA;
}

const PIELES = ['#F3CDB0', '#E5B08A', '#C98E68', '#9A6544', '#6B4429'];
const PELOS = ['#2B2118', '#5A3A22', '#9C5A2E', '#D6AE6B', '#8A8A8A', '#1E2433'];

/** Número estable a partir de un texto (el mismo agente siempre se ve igual). */
export function semillaDe(texto) {
  let h = 2166136261;
  for (const ch of String(texto)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pelo(estilo, c) {
  switch (estilo) {
    case 1: // moño
      return `<circle cx="23" cy="16" r="5.5" fill="${c}"/><path d="M23 26 Q22 13 34 13 Q46 13 45.5 22 Q38 18.5 30.5 21.5 Q27 25 26.5 30 Z" fill="${c}"/>`;
    case 2: // largo
      return `<path d="M21.5 42 Q18 17 34 13 Q46.5 13 45.5 23 Q38 18.5 31 21.5 Q27.5 30 30 42 Z" fill="${c}"/>`;
    case 3: // rizado
      return `<g fill="${c}"><circle cx="25" cy="19" r="5.5"/><circle cx="31" cy="15" r="5.5"/><circle cx="38" cy="14.5" r="5"/><circle cx="43.5" cy="18.5" r="4"/><circle cx="23.5" cy="25.5" r="4.5"/></g>`;
    case 4: // corto con barba
      return `<path d="M24 25 Q23.5 15 34 15 Q44 15 44.5 20 Q37 18 30 21 Q27 24 26.5 28 Z" fill="${c}"/><path d="M29 31 Q34 40.5 43 33.5 L43 30.5 Q35.5 35 31 30 Z" fill="${c}"/>`;
    default: // corto
      return `<path d="M23 26 Q22 13.5 34 13.5 Q45.5 13.5 45.5 22 Q38 18.5 30.5 21.5 Q27 25 26.5 30 Z" fill="${c}"/>`;
  }
}

function objeto(tipo) {
  switch (tipo) {
    case 0: // taza humeante
      return `<g class="pz-taza"><rect x="113" y="50" width="7" height="9" rx="1.5" fill="#F4F6F8" stroke="#9AA4B2" stroke-width="0.8"/><path d="M120 52.5 q3 0 3 2.5 t-3 2.5" fill="none" stroke="#9AA4B2" stroke-width="0.9"/><path class="pz-vapor" d="M115.5 47 q-1.5 -2 0 -4 t0 -4" fill="none" stroke="#B8C2CE" stroke-width="0.9" stroke-linecap="round"/></g>`;
    case 1: // planta
      return `<g><path d="M112 59 l1.5 -7 h7 l1.5 7 z" fill="#C46A3C"/><path d="M117 52 q-6 -4 -5 -11 q4 3 5 8 q0 -7 5 -10 q1 7 -3 12" fill="#4F8A4B"/></g>`;
    case 2: // lámpara
      return `<g><rect x="113" y="57" width="9" height="2.2" rx="1" fill="#4A5260"/><path d="M117.5 57 L114.5 46 L120 40" fill="none" stroke="#4A5260" stroke-width="1.6" stroke-linecap="round"/><path d="M117 37.5 l7 3 l-3.5 5 z" fill="#E7B84A"/></g>`;
    default: // libros
      return `<g><rect x="112" y="51" width="3.5" height="8" fill="#6C8EBF"/><rect x="115.8" y="49" width="3.5" height="10" fill="#C0607A"/><rect x="119.6" y="52" width="3.5" height="7" fill="#7FA36B"/></g>`;
  }
}

function pantalla(estado) {
  const clip = '<clipPath id="CLIP"><rect x="77" y="25" width="30" height="21" rx="1.5"/></clipPath>';
  if (estado === 'trabajando') {
    const lineas = [];
    const anchos = [18, 11, 22, 8, 15, 20, 10, 16, 6, 19];
    for (let i = 0; i < 20; i++) {
      const w = anchos[i % anchos.length];
      const sangria = i % 3 === 1 ? 4 : i % 5 === 3 ? 8 : 0;
      lineas.push(`<rect x="${80 + sangria}" y="${27 + i * 3}" width="${w}" height="1.4" rx="0.7" fill="${i % 4 === 0 ? '#7DD3C0' : '#C8F2E3'}"/>`);
    }
    return `${clip}<rect x="77" y="25" width="30" height="21" rx="1.5" fill="#0F2E28"/><g clip-path="url(#CLIP)"><g class="pz-codigo">${lineas.join('')}</g></g><rect x="77" y="25" width="30" height="21" rx="1.5" fill="url(#BRILLO)"/>`;
  }
  if (estado === 'espera') {
    return `<rect x="77" y="25" width="30" height="21" rx="1.5" fill="#3A2A0E"/><rect x="82" y="29" width="20" height="13" rx="2" fill="#FFF4DC"/><rect x="82" y="29" width="20" height="3" rx="1.5" fill="#E2A33B"/><text x="92" y="40.5" text-anchor="middle" font-size="8" font-weight="700" fill="#B5701A" font-family="system-ui,sans-serif">?</text>`;
  }
  if (estado === 'fallo') {
    return `<rect class="pz-pantalla-alerta" x="77" y="25" width="30" height="21" rx="1.5" fill="#4A1010"/><path d="M92 28.5 L100 42 H84 Z" fill="#F05A57"/><rect x="91.2" y="32.5" width="1.6" height="5" rx="0.8" fill="#fff"/><circle cx="92" cy="39.6" r="0.95" fill="#fff"/>`;
  }
  // libre: pantalla apagada con una luna
  return `<rect x="77" y="25" width="30" height="21" rx="1.5" fill="#1A2130"/><path d="M95 31 a5 5 0 1 0 4 7.5 a4 4 0 1 1 -4 -7.5 z" fill="#5B6B86"/>`;
}

function brazo(estado, camisa, piel) {
  if (estado === 'espera') {
    // mano levantada, saluda
    return `<g class="pz-mano-alzada"><path d="M39 45 Q46 34 45 18" fill="none" stroke="${camisa}" stroke-width="6.5" stroke-linecap="round"/><circle cx="45" cy="15.5" r="3.6" fill="${piel}"/></g>`;
  }
  if (estado === 'fallo') {
    // mano en la cabeza
    return `<g><path d="M39 45 Q50 38 44 21" fill="none" stroke="${camisa}" stroke-width="6.5" stroke-linecap="round"/><circle cx="42.5" cy="19" r="3.6" fill="${piel}"/></g>`;
  }
  if (estado === 'libre') {
    // brazo descansando sobre el escritorio
    return `<g><path d="M39 45 Q46 56 58 58" fill="none" stroke="${camisa}" stroke-width="6.5" stroke-linecap="round"/><circle cx="60" cy="58" r="3.4" fill="${piel}"/></g>`;
  }
  // trabajando: teclea
  return `<g><path d="M39 45 Q45 53 50 55" fill="none" stroke="${camisa}" stroke-width="6.5" stroke-linecap="round"/><g class="pz-antebrazo"><path d="M50 55 L63 56" fill="none" stroke="${camisa}" stroke-width="6" stroke-linecap="round"/><circle cx="65" cy="56" r="3.3" fill="${piel}"/></g></g>`;
}

function cara(estado, glasses) {
  const ojo =
    estado === 'libre'
      ? '<path d="M38.4 26.6 q1.6 1.2 3.2 0" fill="none" stroke="#2A2320" stroke-width="1.1" stroke-linecap="round"/>'
      : estado === 'fallo'
        ? '<circle cx="40.2" cy="26.4" r="1.5" fill="#2A2320"/><path d="M37.8 22.6 l4.4 1.2" stroke="#2A2320" stroke-width="1" stroke-linecap="round"/>'
        : '<circle cx="40.2" cy="26.2" r="1.5" fill="#2A2320"/><circle cx="40.7" cy="25.7" r="0.45" fill="#fff"/>';
  const boca =
    estado === 'fallo'
      ? '<path d="M39.4 33.2 q1.8 -1.4 3.4 0" fill="none" stroke="#7A3B2E" stroke-width="1" stroke-linecap="round"/>'
      : estado === 'libre'
        ? '<circle cx="41.4" cy="32.6" r="0.9" fill="#7A3B2E"/>'
        : '<path d="M39.2 31.8 q1.8 1.6 3.6 0" fill="none" stroke="#7A3B2E" stroke-width="1" stroke-linecap="round"/>';
  const lentes = glasses
    ? '<rect x="37" y="23.2" width="7.2" height="5.4" rx="1.8" fill="rgba(255,255,255,.25)" stroke="#2A2320" stroke-width="0.9"/><path d="M37 25.2 L30.5 26" stroke="#2A2320" stroke-width="0.8"/>'
    : '';
  return ojo + boca + lentes;
}

function globo(estado) {
  if (estado === 'espera') {
    return `<g class="pz-burbuja"><path d="M52 3 h14 a4 4 0 0 1 4 4 v6 a4 4 0 0 1 -4 4 h-8 l-4 3.5 l0.5 -3.5 h-2.5 a4 4 0 0 1 -4 -4 v-6 a4 4 0 0 1 4 -4 z" fill="#FFF4DC" stroke="#E2A33B" stroke-width="1"/><text x="59" y="14.2" text-anchor="middle" font-size="9" font-weight="800" fill="#B5701A" font-family="system-ui,sans-serif">?</text></g>`;
  }
  if (estado === 'libre') {
    return `<g class="pz-zetas" font-family="system-ui,sans-serif" font-weight="700" fill="#7C8799"><text class="pz-zeta pz-zeta-1" x="46" y="12" font-size="7">z</text><text class="pz-zeta pz-zeta-2" x="51" y="7" font-size="9">Z</text></g>`;
  }
  if (estado === 'fallo') {
    return `<g class="pz-humo" fill="#AEB6C2"><circle cx="88" cy="18" r="2.6"/><circle cx="94" cy="17" r="3.2"/><circle cx="99" cy="18.5" r="2.4"/></g>`;
  }
  return '';
}

/**
 * SVG del puesto. `semilla` decide piel, peinado, lentes y objeto del escritorio;
 * `color` es el uniforme (color del área).
 */
export function puestoSvg({ estado = 'libre', semilla = 0, color = '#5A6270', ancho = 98 } = {}) {
  const est = ['trabajando', 'espera', 'fallo', 'libre'].includes(estado) ? estado : 'libre';
  const s = semilla >>> 0;
  const piel = PIELES[s % PIELES.length];
  const peloColor = PELOS[(s >>> 3) % PELOS.length];
  const peinado = (s >>> 6) % 5;
  const lentes = ((s >>> 9) & 3) === 0;
  const obj = (s >>> 11) % 4;
  const id = `pz${s.toString(36)}${est[0]}`;
  const alto = Math.round((ancho * 100) / 130);
  const inclinado = est === 'libre' ? ' transform="rotate(-9 34 38)"' : '';

  const svg = `<svg class="pz pz-${est}" viewBox="0 0 130 100" width="${ancho}" height="${alto}" aria-hidden="true" focusable="false">
<defs><linearGradient id="BRILLO" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<ellipse cx="66" cy="93" rx="56" ry="5" fill="rgba(30,36,48,.13)"/>
<g class="pz-silla"><rect x="13" y="33" width="9" height="36" rx="4.5" fill="#3D4655"/><rect x="15" y="63" width="32" height="7" rx="3.5" fill="#4A5363"/><rect x="29" y="70" width="4" height="12" fill="#3D4655"/><rect x="17" y="82" width="28" height="3" rx="1.5" fill="#3D4655"/><circle cx="19" cy="88" r="2.6" fill="#2C333F"/><circle cx="43" cy="88" r="2.6" fill="#2C333F"/></g>
<g class="pz-cuerpo">
<path d="M27 61 h22 a4 4 0 0 1 4 4 v1 h-26 z" fill="#2F3747"/><rect x="47" y="63" width="8" height="21" rx="3.5" fill="#2F3747"/><ellipse cx="54" cy="86" rx="6.5" ry="3" fill="#1E2430"/>
<path d="M21 66 Q19 47 28 40 Q34 36 40.5 40 Q47 46.5 45 66 Z" fill="${color}"/>
<path d="M30 39.5 l4 5 l4 -5" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.3" stroke-linejoin="round"/>
<g class="pz-cabeza"${inclinado}><rect x="31" y="34" width="6" height="6" rx="2" fill="${piel}"/><circle cx="34" cy="26" r="11" fill="${piel}"/><circle cx="29.5" cy="27.5" r="2.6" fill="${piel}" stroke="rgba(0,0,0,.08)" stroke-width="0.6"/><circle cx="38.5" cy="30.4" r="2.1" fill="#E98C7B" opacity=".35"/>${pelo(peinado, peloColor)}${cara(est, lentes)}</g>
</g>
<g class="pz-escritorio"><rect x="50" y="60" width="76" height="6" rx="2" fill="#C49A6C"/><rect x="50" y="60" width="76" height="1.6" rx="0.8" fill="#D8B48A"/><rect x="56" y="66" width="64" height="13" fill="#A9825A" opacity=".55"/><rect x="54" y="66" width="4.5" height="23" rx="1" fill="#8E6A46"/><rect x="117" y="66" width="4.5" height="23" rx="1" fill="#8E6A46"/></g>
<rect x="58" y="57" width="21" height="3.2" rx="1.2" fill="#E6E9EE" stroke="#9AA4B2" stroke-width="0.7"/>
<g class="pz-monitor"><rect x="90" y="48" width="4" height="12" fill="#5B6472"/><rect x="83" y="57.6" width="18" height="2.6" rx="1.2" fill="#5B6472"/><rect x="74" y="22" width="36" height="27" rx="3" fill="#232A36"/>${pantalla(est)}</g>
${objeto(obj)}
<g class="pz-brazo">${brazo(est, color, piel)}</g>
<g class="pz-globo">${globo(est)}</g>
</svg>`;
  // Ids únicos por dibujo (varios puestos en la misma página).
  return svg.replaceAll('CLIP', `${id}c`).replaceAll('BRILLO', `${id}b`);
}

function peloFrente(estilo, c) {
  const casco = `<path d="M23 26 Q22.5 13.5 34 13.5 Q45.5 13.5 45 26 Q42 19.5 34 19.5 Q26 19.5 23 26 Z" fill="${c}"/>`;
  switch (estilo) {
    case 1:
      return `<circle cx="34" cy="12" r="5" fill="${c}"/>${casco}`;
    case 2:
      return `${casco}<path d="M23 25 Q20.5 34 22 42 H26 Q24.5 33 25.5 24 Z M45 25 Q47.5 34 46 42 H42 Q43.5 33 42.5 24 Z" fill="${c}"/>`;
    case 3:
      return `<g fill="${c}"><circle cx="25" cy="20" r="5"/><circle cx="30" cy="15.5" r="5"/><circle cx="38" cy="15.5" r="5"/><circle cx="43" cy="20" r="5"/><circle cx="34" cy="14" r="5"/></g>`;
    case 4:
      return `${casco}<path d="M27 30 Q34 41 41 30 L41 33 Q34 42 27 33 Z" fill="${c}"/>`;
    default:
      return casco;
  }
}

function peloNuca(estilo, c) {
  switch (estilo) {
    case 1:
      return `<circle cx="34" cy="13" r="5.5" fill="${c}"/><circle cx="34" cy="25" r="11" fill="${c}"/>`;
    case 2:
      return `<path d="M22.5 42 Q20 18 34 14 Q48 18 45.5 42 Z" fill="${c}"/>`;
    case 3:
      return `<g fill="${c}"><circle cx="34" cy="24" r="11"/><circle cx="25" cy="21" r="5"/><circle cx="43" cy="21" r="5"/><circle cx="29" cy="15.5" r="5"/><circle cx="39" cy="15.5" r="5"/></g>`;
    default:
      return `<path d="M23 27 Q22.5 14 34 14 Q45.5 14 45 27 Q45 33 40 35 H28 Q23 33 23 27 Z" fill="${c}"/>`;
  }
}

/**
 * La misma personita, de pie, para caminar (ver caminata.js). Trae dos vistas: de lado (mira a la
 * derecha; caminata.js la voltea) y de frente/espalda (`data-vista` en el contenedor decide cuál se
 * ve). Los pies quedan en (34, 88), igual que sentada; `escala` son los px de pantalla por unidad
 * del dibujo del puesto. caminata.js mueve piernas y brazos según la distancia recorrida.
 */
export function caminanteSvg({ semilla = 0, color = '#5A6270', escala = 98 / 130 } = {}) {
  const s = semilla >>> 0;
  const piel = PIELES[s % PIELES.length];
  const peloColor = PELOS[(s >>> 3) % PELOS.length];
  const peinado = (s >>> 6) % 5;
  const lentes = ((s >>> 9) & 3) === 0;
  const pantalon = '#2F3747';
  const sombraBrazo = `color-mix(in srgb, ${color} 80%, #000)`;
  const pierna = (clase, tono) =>
    `<g class="${clase}"><rect x="30.5" y="59" width="7.5" height="28" rx="3.5" fill="${tono}"/><ellipse cx="36.5" cy="87" rx="6" ry="2.8" fill="#1E2430"/></g>`;
  const brazoSuelto = (clase, tono) =>
    `<g class="${clase}"><path d="M34 44 L34 58" fill="none" stroke="${tono}" stroke-width="6.5" stroke-linecap="round"/><circle cx="34" cy="60.5" r="3.4" fill="${piel}"/></g>`;
  const lado = `<g class="pz-vista-lado">
${brazoSuelto('pz-l-bb', sombraBrazo)}
${pierna('pz-l-pb', '#242B38')}
${pierna('pz-l-pa', pantalon)}
<g class="pz-l-tronco"><path d="M26 64 Q24.5 47 29 40 Q34 36 39.5 40 Q43.5 47 42 64 Z" fill="${color}"/><rect x="31" y="34" width="6" height="6" rx="2" fill="${piel}"/><circle cx="34" cy="26" r="11" fill="${piel}"/><circle cx="29.5" cy="27.5" r="2.6" fill="${piel}" stroke="rgba(0,0,0,.08)" stroke-width="0.6"/>${pelo(peinado, peloColor)}${cara('trabajando', lentes)}${brazoSuelto('pz-l-ba', color)}</g>
</g>`;
  const piernaF = (clase, x) =>
    `<g class="${clase}"><rect x="${x}" y="59" width="6" height="28" rx="3" fill="${pantalon}"/><ellipse cx="${x + 3}" cy="87.4" rx="3.9" ry="2.5" fill="#1E2430"/></g>`;
  const brazoF = (clase, x1, x2) =>
    `<g class="${clase}"><path d="M${x1} 44 L${x2} 57.5" fill="none" stroke="${sombraBrazo}" stroke-width="5.8" stroke-linecap="round"/><circle cx="${x2}" cy="60" r="3.2" fill="${piel}"/></g>`;
  const anteojos = lentes
    ? '<g fill="rgba(255,255,255,.25)" stroke="#2A2320" stroke-width="0.9"><rect x="26.8" y="24.4" width="6.6" height="5" rx="1.8"/><rect x="34.6" y="24.4" width="6.6" height="5" rx="1.8"/></g>'
    : '';
  const caraF = `<g class="pz-cara-f"><circle cx="30.3" cy="26.8" r="1.4" fill="#2A2320"/><circle cx="37.7" cy="26.8" r="1.4" fill="#2A2320"/><path d="M31.6 31.4 q2.4 1.9 4.8 0" fill="none" stroke="#7A3B2E" stroke-width="1" stroke-linecap="round"/><circle cx="27.6" cy="30" r="1.8" fill="#E98C7B" opacity=".3"/><circle cx="40.4" cy="30" r="1.8" fill="#E98C7B" opacity=".3"/>${anteojos}${peloFrente(peinado, peloColor)}</g>`;
  const frente = `<g class="pz-vista-frente"><g class="pz-f-cuerpo">
${piernaF('pz-f-pa', 28.4)}
${piernaF('pz-f-pb', 33.6)}
${brazoF('pz-f-ba', 26.5, 25)}
${brazoF('pz-f-bb', 41.5, 43)}
<g class="pz-f-tronco"><path d="M25.5 64 Q24.5 46 28.5 41 Q34 38 39.5 41 Q43.5 46 42.5 64 Z" fill="${color}"/><path class="pz-cara-f" d="M30.5 39.6 l3.5 4.4 l3.5 -4.4" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.2" stroke-linejoin="round"/><rect x="31" y="34" width="6" height="6" rx="2" fill="${piel}"/><circle cx="22.8" cy="27" r="2.3" fill="${piel}"/><circle cx="45.2" cy="27" r="2.3" fill="${piel}"/><circle cx="34" cy="26" r="11" fill="${piel}"/>${caraF}<g class="pz-nuca">${peloNuca(peinado, peloColor)}</g></g>
</g></g>`;
  return `<svg class="pz pz-andando" viewBox="17 8 38 84" width="${38 * escala}" height="${84 * escala}" aria-hidden="true" focusable="false">
<ellipse class="pz-sombra-pies" cx="34" cy="88.5" rx="11" ry="2.6" fill="rgba(31,43,69,.22)"/>
${lado}
${frente}
</svg>`;
}

// Detalle propio de cada sala, de perfil como las personitas. `var(--area)` toma el color del área.
const DETALLES = {
  pizarra:
    '<path d="M8 44 L12.5 8 M26 44 L21.5 8" stroke="#8E6A46" stroke-width="1.7" stroke-linecap="round"/><rect x="3" y="5" width="28" height="21" rx="1.5" fill="#FBFBFC" stroke="#9AA4B2" stroke-width="1.2"/><g style="fill:var(--area)"><rect x="8" y="17" width="4.2" height="6" opacity=".45"/><rect x="14.4" y="13.5" width="4.2" height="9.5" opacity=".7"/><rect x="20.8" y="9.5" width="4.2" height="13.5"/></g><rect x="12" y="26" width="10" height="1.6" rx=".8" fill="#9AA4B2"/>',
  casillero:
    '<rect x="5" y="5" width="24" height="39" rx="1.5" fill="#A7B2BD" stroke="#6E7B89"/><path d="M17 5 V44" stroke="#6E7B89"/><g fill="#7D8A98"><rect x="8" y="9" width="6" height="1.2"/><rect x="8" y="11.5" width="6" height="1.2"/><rect x="8" y="14" width="6" height="1.2"/><rect x="20" y="9" width="6" height="1.2"/><rect x="20" y="11.5" width="6" height="1.2"/><rect x="20" y="14" width="6" height="1.2"/></g><g style="fill:var(--area)"><rect x="14" y="24" width="1.4" height="5" rx=".7"/><rect x="18.6" y="24" width="1.4" height="5" rx=".7"/></g>',
  mapa:
    '<rect x="15.5" y="28" width="3" height="13" fill="#5B6472"/><rect x="9" y="41" width="16" height="3" rx="1.2" fill="#5B6472"/><rect x="2" y="6" width="30" height="23" rx="2" fill="#232A36"/><rect x="4" y="8" width="26" height="19" rx="1" fill="#DDE7EE"/><path d="M4 21 Q11 15 17 19.5 T30 16" fill="none" stroke="#B4CCDB" stroke-width="2.6"/><path d="M9 8 L12.5 27 M23 8 L20 27" stroke="#fff" stroke-width="1"/><path d="M19 11 a3.2 3.2 0 0 1 3.2 3.2 c0 2.2 -3.2 5.6 -3.2 5.6 s-3.2 -3.4 -3.2 -5.6 a3.2 3.2 0 0 1 3.2 -3.2 z" style="fill:var(--area)"/><circle cx="19" cy="14.2" r="1.1" fill="#fff"/>',
  sacos:
    '<path d="M2 44 Q0.5 31 5.5 25 L4.5 21.5 Q10.5 19.5 16 21.5 L15 25 Q20 31 18.5 44 Z" fill="#CDAE84"/><path d="M4.5 21.5 Q10.5 24 16 21.5" stroke="#8E6A46" fill="none"/><path d="M15 44 Q13.5 34 18 29 L17 26 Q23 24.5 28.5 26 L27.5 29 Q32.5 34 31 44 Z" fill="#BC9A70"/><path d="M17 26 Q23 28.5 28.5 26" stroke="#8E6A46" fill="none"/><ellipse cx="9.5" cy="35" rx="2.2" ry="3.4" fill="#7A4E2D" transform="rotate(-18 9.5 35)"/><path d="M9.2 32 Q10.4 35 9.8 38" stroke="#C9A77A" stroke-width=".6" fill="none"/>',
  plantas:
    '<path d="M14 44 l2 -11 h10 l2 11 z" fill="#B9663B"/><path d="M21 33 q-10 -6 -10 -19 q7 5 9 13 q-2 -13 4 -24 q5 13 -1 25 q5 -11 11 -12 q-1 12 -11 17" fill="#4F8A4B"/><path d="M1.5 44 l1.4 -7 h7.2 l1.4 7 z" fill="#C98A5E"/><path d="M6.5 37 q-5 -3 -4.5 -9 q3.5 2.5 4.5 6.5 q0.5 -6 4.5 -8 q0.5 6 -4.5 10.5" fill="#6FA368"/>',
  archivador:
    '<rect x="6" y="6" width="22" height="38" rx="1.5" fill="#BAC1CA"/><g fill="#A5ADB7"><rect x="8" y="8.5" width="18" height="10.5" rx="1"/><rect x="8" y="21" width="18" height="10.5" rx="1"/><rect x="8" y="33.5" width="18" height="9" rx="1"/></g><g style="fill:var(--area)"><rect x="14" y="12" width="6" height="1.6" rx=".8"/><rect x="14" y="24.5" width="6" height="1.6" rx=".8"/><rect x="14" y="36.5" width="6" height="1.6" rx=".8"/></g><rect x="9" y="1.8" width="10" height="5" rx=".6" fill="#F3E6C4" transform="rotate(-6 14 4)"/>',
  estante:
    '<rect x="2" y="3" width="30" height="41" rx="1.5" fill="#A9825A"/><rect x="4" y="5" width="26" height="37" fill="#EDE6DA"/><path d="M4 17.5 H30 M4 30 H30" stroke="#A9825A" stroke-width="2"/><g style="fill:var(--area)"><rect x="5.5" y="7" width="3.4" height="10"/><rect x="9.4" y="7" width="3.4" height="10" opacity=".7"/><rect x="18" y="20" width="3.4" height="9.5"/><rect x="6" y="32" width="3.4" height="9.5" opacity=".7"/></g><g fill="#B8BFC8"><rect x="13.3" y="8" width="3.4" height="9"/><rect x="21.9" y="20.5" width="3.4" height="9"/><rect x="10" y="32.5" width="3.4" height="9"/></g><rect x="20" y="13" width="8" height="4" rx=".6" fill="#D8B48A"/><rect x="5.5" y="25.5" width="9" height="4" rx=".6" fill="#C8CFD8"/>',
  banner:
    '<rect x="8" y="41" width="18" height="3" rx="1.2" fill="#5B6472"/><rect x="9.5" y="3" width="15" height="38" fill="#FBFBFC" stroke="#C8CFD8"/><rect x="9.5" y="3" width="15" height="10" style="fill:var(--area)"/><circle cx="17" cy="22" r="4.2" style="fill:var(--area)" opacity=".4"/><rect x="12" y="30" width="10" height="1.6" rx=".8" fill="#9AA4B2"/><rect x="13.5" y="33.5" width="7" height="1.6" rx=".8" fill="#C8CFD8"/>',
  rack:
    '<rect x="6" y="2" width="22" height="42" rx="1.5" fill="#2C333F"/><g fill="#3D4655"><rect x="8" y="5" width="18" height="6" rx=".8"/><rect x="8" y="12.5" width="18" height="6" rx=".8"/><rect x="8" y="20" width="18" height="6" rx=".8"/><rect x="8" y="27.5" width="18" height="6" rx=".8"/></g><g fill="#56606F"><rect x="10" y="7.4" width="8" height="1.2"/><rect x="10" y="14.9" width="8" height="1.2"/><rect x="10" y="22.4" width="8" height="1.2"/><rect x="10" y="29.9" width="8" height="1.2"/></g><g fill="#7DD3C0"><circle cx="23" cy="8" r="1.1"/><circle class="pz-led" cx="23" cy="15.5" r="1.1"/><circle cx="23" cy="23" r="1.1"/><circle cx="23" cy="30.5" r="1.1" fill="#E2A33B"/></g><rect x="9" y="37" width="16" height="4" rx=".8" fill="#232A36"/>',
  planta:
    '<path d="M10 44 l2 -11 h10 l2 11 z" fill="#B9663B"/><path d="M17 33 q-9 -5 -9 -16 q6 4 8 11 q-2 -11 4 -20 q4 11 -1 21 q4 -9 10 -10 q-1 10 -9 14" fill="#4F8A4B"/>',
};

const JARDINERA =
  '<svg class="pz-jardinera" viewBox="0 0 80 30" width="80" height="30" aria-hidden="true" focusable="false"><rect x="3" y="17" width="74" height="12" rx="3" fill="#B7A48A"/><rect x="3" y="17" width="74" height="3" rx="1.5" fill="#CDBCA3"/><g fill="#5E9558"><circle cx="13" cy="13" r="8"/><circle cx="31" cy="11" r="9.5"/><circle cx="50" cy="13" r="8"/><circle cx="67" cy="12" r="8.5"/></g><g fill="#78AE6E"><circle cx="11" cy="10.5" r="3.6"/><circle cx="29" cy="7.5" r="4.2"/><circle cx="48" cy="10.5" r="3.6"/><circle cx="65" cy="9" r="3.8"/></g></svg>';

/**
 * Lo fijo de una sala según su área: la puerta (por donde entra quien camina, ver caminata.js),
 * un detalle propio y, en la sala en L, la jardinera del patio. Va dentro de `.pz-sala`.
 */
export function decoradoSala(area) {
  const { forma, detalle } = estiloArea(area);
  const dibujo = DETALLES[detalle] || DETALLES.planta;
  return `<span class="pz-puerta" aria-hidden="true"></span><svg class="pz-detalle" viewBox="0 0 34 44" width="30" height="39" aria-hidden="true" focusable="false">${dibujo}</svg>${forma === 'ele' ? JARDINERA : ''}`;
}

/** Planta decorativa de esquina (se conserva por compatibilidad; las salas usan decoradoSala). */
export function plantaSalaSvg() {
  return `<svg class="pz-planta-sala" viewBox="0 0 30 40" width="26" height="35" aria-hidden="true" focusable="false"><path d="M8 40 l2 -12 h10 l2 12 z" fill="#B9663B"/><path d="M15 29 q-9 -5 -9 -16 q6 4 8 11 q-2 -11 4 -20 q4 11 -1 21 q4 -9 10 -10 q-1 10 -9 14" fill="#4F8A4B"/></svg>`;
}
