// Dibujo compartido de la «Oficina de agentes»: el puesto de trabajo (personita + escritorio)
// y el estilo de cada sala. Lo usan la app (OficinaAgentes.tsx) y el monitor local de desarrollo
// (monitor-agentes, que sirve este mismo archivo). Un solo dibujo para las dos oficinas.
//
// Solo recibe números y estados conocidos (nunca texto del usuario), así que el SVG es seguro
// de insertar como HTML. Las animaciones viven en oficina-dibujo.css.

/** Color de uniforme y tipo de piso de cada área. */
export const ESTILO_AREA = {
  Ventas: { color: '#3B6FB6', piso: 'madera' },
  Operaciones: { color: '#3E7C74', piso: 'baldosa' },
  Custodias: { color: '#5E4FA2', piso: 'baldosa' },
  Cacao: { color: '#7A4E2D', piso: 'madera' },
  RRHH: { color: '#C0607A', piso: 'alfombra' },
  Contabilidad: { color: '#5B7A3A', piso: 'alfombra' },
  'Contratación pública': { color: '#2F5D7C', piso: 'baldosa' },
  Marketing: { color: '#B5568F', piso: 'alfombra' },
  Sistemas: { color: '#1E3A5F', piso: 'alfombra' },
  Coordinación: { color: '#5A6270', piso: 'madera' },
};

export function estiloArea(area) {
  return ESTILO_AREA[area] || { color: '#5A6270', piso: 'baldosa' };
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
${brazo(est, color, piel)}
${globo(est)}
</svg>`;
  // Ids únicos por dibujo (varios puestos en la misma página).
  return svg.replaceAll('CLIP', `${id}c`).replaceAll('BRILLO', `${id}b`);
}

/** Planta decorativa de esquina de sala. */
export function plantaSalaSvg() {
  return `<svg class="pz-planta-sala" viewBox="0 0 30 40" width="26" height="35" aria-hidden="true" focusable="false"><path d="M8 40 l2 -12 h10 l2 12 z" fill="#B9663B"/><path d="M15 29 q-9 -5 -9 -16 q6 4 8 11 q-2 -11 4 -20 q4 11 -1 21 q4 -9 10 -10 q-1 10 -9 14" fill="#4F8A4B"/></svg>`;
}
