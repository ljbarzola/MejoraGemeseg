// Cambio de sala en la «Oficina de agentes»: la personita sale por la puerta, camina por el pasillo y
// entra por la puerta de su sala nueva. Lo comparten la app y el monitor local. Se llama a
// `sincronizar` después de cada pintado; necesita `data-area` en cada `.pz-sala`, `data-agente` en
// cada `.pz-puesto` y, si la sala la tiene, una `.pz-puerta` (ver decoradoSala en puesto.js).
import { caminanteSvg, semillaDe } from './puesto.js';

const PUERTA_X = 45; // centro de la puerta si la sala no dibuja una
const PASILLO = 9; // del borde de la sala al medio del pasillo, si no se sabe

const dentro = (p, s) => p.x >= s.x && p.x <= s.x + s.ancho && p.y >= s.y && p.y <= s.y + s.alto;
const puertaDe = (s) => s.puerta ?? s.x + PUERTA_X;

/**
 * Calle vertical (x) para ir de la fila `y1` a la `y2` sin cruzar ninguna sala: entre columnas, la
 * más cercana al camino. Sin salas conocidas, la que queda a la izquierda del destino.
 */
function calleVertical(x, destinoX, y1, y2, destino, salas, calle) {
  const arriba = Math.min(y1, y2);
  const abajo = Math.max(y1, y2);
  const libre = (cx) =>
    !salas.some((s) => cx > s.x - 1 && cx < s.x + s.ancho + 1 && s.y < abajo && s.y + s.alto > arriba);
  const candidatas = salas.flatMap((s) => [s.x - calle, s.x + s.ancho + calle]).filter(libre);
  if (!candidatas.length) return destino.x - calle;
  return candidatas.reduce((mejor, cx) =>
    Math.abs(x - cx) + Math.abs(cx - destinoX) < Math.abs(x - mejor) + Math.abs(mejor - destinoX) ? cx : mejor,
  );
}

/**
 * Puntos del recorrido desde `desde` hasta `asiento` (en `destino`). `origen` es la sala donde está
 * quien sale, si está dentro de una: sale por su puerta. Sin ella ya va por un pasillo. Opciones:
 * `salas` (para no atravesar ninguna), `pasillo` (medio pasillo entre filas) y `calle` (medio
 * pasillo entre columnas). Cada sala puede traer `puerta`: la x del centro de su puerta.
 */
export function rutaPorPasillo(desde, origen, asiento, destino, { salas = [], pasillo = PASILLO, calle = pasillo } = {}) {
  if (origen && origen.area === destino.area) return [desde, asiento];
  const puerta = puertaDe(destino);
  const abajo = destino.y + destino.alto + pasillo;
  const puntos = [desde];
  let { x, y } = desde;
  if (origen) {
    x = puertaDe(origen);
    const salida = origen.y + origen.alto + pasillo;
    puntos.push({ x, y }, { x, y: salida });
    y = salida;
  } else if (salas.length) {
    // Redirigido a medio camino: si va por una calle vertical, primero sigue por ella hasta una fila.
    const filas = [...new Set(salas.map((s) => s.y + s.alto + pasillo))];
    if (!filas.some((f) => Math.abs(f - y) <= 2)) {
      const fila = filas.reduce((m, f) => (Math.abs(f - y) + Math.abs(f - abajo) < Math.abs(m - y) + Math.abs(m - abajo) ? f : m));
      puntos.push({ x, y: fila });
      y = fila;
    }
  }
  if (Math.abs(y - abajo) > 2) {
    const cx = calleVertical(x, puerta, y, abajo, destino, salas, calle);
    puntos.push({ x: cx, y }, { x: cx, y: abajo });
  }
  puntos.push({ x: puerta, y: abajo }, { x: puerta, y: asiento.y }, asiento);
  return puntos.filter((p, i) => i === 0 || tramo(puntos[i - 1], p) > 0.5 || i === puntos.length - 1);
}

const tramo = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export const largo = (puntos) => puntos.reduce((t, p, i) => (i ? t + tramo(puntos[i - 1], p) : 0), 0);

/** Redondea las esquinas del recorrido (curvas cortas en vez de giros en seco). */
export function suavizar(puntos, radio = 10) {
  if (puntos.length < 3) return puntos.slice();
  const out = [puntos[0]];
  for (let i = 1; i < puntos.length - 1; i++) {
    const a = puntos[i - 1];
    const b = puntos[i];
    const c = puntos[i + 1];
    const d1 = tramo(a, b);
    const d2 = tramo(b, c);
    const r = Math.min(radio, d1 / 2, d2 / 2);
    const u1 = { x: (b.x - a.x) / d1, y: (b.y - a.y) / d1 };
    const u2 = { x: (c.x - b.x) / d2, y: (c.y - b.y) / d2 };
    if (r < 1 || Math.abs(u1.x * u2.y - u1.y * u2.x) < 0.05) {
      out.push(b);
      continue;
    }
    const p0 = { x: b.x - u1.x * r, y: b.y - u1.y * r };
    const p2 = { x: b.x + u2.x * r, y: b.y + u2.y * r };
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const m = 1 - t;
      out.push({ x: m * m * p0.x + 2 * m * t * b.x + t * t * p2.x, y: m * m * p0.y + 2 * m * t * b.y + t * t * p2.y });
    }
  }
  out.push(puntos[puntos.length - 1]);
  return out;
}

/** Punto a la fracción `f` (0 a 1) del recorrido, y hacia qué lado mira ahí. */
export function puntoEn(puntos, f) {
  let falta = largo(puntos) * Math.min(1, Math.max(0, f));
  for (let i = 1; i < puntos.length; i++) {
    const a = puntos[i - 1];
    const b = puntos[i];
    const d = tramo(a, b);
    if (falta <= d && d > 0) {
      const k = falta / d;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, lado: Math.sign(b.x - a.x) };
    }
    falta -= d;
  }
  return { ...puntos[puntos.length - 1], lado: 0 };
}

/**
 * Arranque y frenado suaves: fracción del recorrido hecha a la fracción `t` del tiempo (velocidad
 * en trapecio: acelera en el primer `r` del tiempo y frena en el último). `ritmo` es la velocidad
 * relativa (0 parado, 1 a paso normal) para el largo de los pasos.
 */
export function avance(t, r = 0.16) {
  const v = 1 / (1 - r);
  if (t <= 0) return { hecho: 0, ritmo: 0 };
  if (t >= 1) return { hecho: 1, ritmo: 0 };
  if (t < r) return { hecho: (v * t * t) / (2 * r), ritmo: t / r };
  if (t > 1 - r) return { hecho: 1 - (v * (1 - t) ** 2) / (2 * r), ritmo: (1 - t) / r };
  return { hecho: v * (t - r / 2), ritmo: 1 };
}

/** Recorrido con largos acumulados, para ubicar por distancia sin recalcular cada cuadro. */
function preparar(puntos) {
  const acum = [0];
  for (let i = 1; i < puntos.length; i++) acum.push(acum[i - 1] + tramo(puntos[i - 1], puntos[i]));
  return { puntos, acum, total: acum[acum.length - 1] };
}

function enDistancia({ puntos, acum, total }, s) {
  const d = Math.min(total, Math.max(0, s));
  let i = 1;
  while (i < puntos.length - 1 && acum[i] < d) i++;
  const a = puntos[i - 1];
  const b = puntos[i] || a;
  const largoTramo = acum[i] - acum[i - 1] || 1;
  const k = (d - acum[i - 1]) / largoTramo;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, dx: b.x - a.x, dy: b.y - a.y };
}

/** Salas y puestos tal como están pintados, en px desde la esquina interior de la planta. */
function leer(planta) {
  const base = planta.getBoundingClientRect();
  const x0 = base.left + planta.clientLeft;
  const y0 = base.top + planta.clientTop;
  const salas = [];
  const puestos = new Map();
  for (const el of planta.querySelectorAll('.pz-sala')) {
    const r = el.getBoundingClientRect();
    const sala = { area: el.dataset.area, x: r.left - x0, y: r.top - y0, ancho: r.width, alto: r.height };
    const puerta = el.querySelector('.pz-puerta');
    if (puerta) {
      const p = puerta.getBoundingClientRect();
      sala.puerta = p.left - x0 + p.width / 2;
    }
    salas.push(sala);
    const color = el.style.getPropertyValue('--area');
    for (const boton of el.querySelectorAll('.pz-puesto[data-agente]')) {
      const svg = boton.querySelector('svg.pz');
      if (!svg) continue;
      const s = svg.getBoundingClientRect();
      const escala = s.width / 130;
      const asiento = { x: s.left - x0 + 34 * escala, y: s.top - y0 + 88 * escala };
      puestos.set(boton.dataset.agente, { boton, sala, color, escala, asiento });
    }
  }
  const estilo = getComputedStyle(planta);
  const medio = (v) => (Number.parseFloat(v) || 2 * PASILLO) / 2;
  return { salas, puestos, pasillo: medio(estilo.rowGap), calle: medio(estilo.columnGap) };
}

const VELOCIDAD = 0.22; // px por ms (sin contar arranque y frenado): un trayecto típico entre salas dura 4 a 6 s
const DURACION_MIN = 2500; // ms: hasta un trayecto corto se ve caminar
const DURACION_MAX = 7000; // ms: un cruce de toda la planta no se hace eterno
const PASOS_POR_SEGUNDO = 3.4; // ritmo de una persona tranquila
const SENTARSE = 300; // ms del paso de «de pie» a «sentado»
const PUERTA_ANTES = 400; // ms: la puerta empieza a abrirse este tiempo antes de que llegue
const PUERTA_ABIERTA = 22; // px: a esta distancia (o menos) la puerta está abierta del todo

const puertaDeSala = (planta, area) =>
  [...planta.querySelectorAll('.pz-sala')].find((el) => el.dataset.area === area)?.querySelector('.pz-puerta') || null;

/** Abre la puerta según lo cerca que pasa quien camina (la misma regla al salir y al entrar). */
function moverPuertas(v) {
  for (const pu of v.puertas) {
    if (!pu.el?.isConnected) pu.el = puertaDeSala(v.planta, pu.area);
    if (!pu.el) continue;
    const d = Math.hypot(v.actual.x - pu.x, v.actual.y - pu.y);
    let a = Math.min(1, Math.max(0, (pu.lejos - d) / (pu.lejos - PUERTA_ABIERTA)));
    a = a * a * (3 - 2 * a);
    if (Math.abs(a - pu.abre) > 0.004) {
      pu.abre = a;
      pu.el.style.setProperty('--abre', a.toFixed(3));
    }
  }
}

/** Cierra suave las puertas que quedaron abiertas (al sentarse o si se corta la caminata). */
function cerrarPuertas(v) {
  for (const pu of v.puertas || []) {
    if (!pu.el?.isConnected || pu.abre <= 0) continue;
    const el = pu.el;
    el.classList.add('pz-puerta--cerrando');
    el.style.setProperty('--abre', '0');
    setTimeout(() => el.classList.remove('pz-puerta--cerrando'), 450);
    pu.abre = 0;
  }
}

export function crearCaminatas() {
  const vistos = new Map(); // agente → dónde estaba en el último pintado
  const viajes = new Map(); // agente → caminata en curso (una sola: cambiar otra vez la redirige)
  let cuadro = 0;

  const ubicar = (v, ahora) => {
    const { hecho, ritmo } = avance((ahora - v.inicio) / v.duracion);
    const s = hecho * v.ruta.total;
    const p = enDistancia(v.ruta, s);
    // Mira hacia donde va: de lado, de espaldas (sube) o de frente (baja).
    let vista = v.vista;
    if (Math.abs(p.dx) > 0.01 || Math.abs(p.dy) > 0.01) {
      if (Math.abs(p.dx) >= Math.abs(p.dy) * 0.8) {
        vista = 'lado';
        v.lado = p.dx < 0 ? -1 : 1;
      } else vista = p.dy < 0 ? 'espalda' : 'frente';
    }
    if (vista !== v.vista) {
      v.vista = vista;
      v.el.dataset.vista = vista;
    }
    v.actual = { x: p.x, y: p.y };
    const e = v.escala;
    v.el.style.transform = `translate3d(${(p.x - 17 * e).toFixed(1)}px, ${(p.y - 80 * e).toFixed(1)}px, 0)`;
    v.svg.style.transform = v.lado < 0 ? 'scaleX(-1)' : '';

    // Pasos ligados a la distancia: medio ciclo por paso; el paso se acorta al arrancar y al frenar.
    const fase = (s / v.paso) * Math.PI;
    const seno = Math.sin(fase);
    const k = 0.35 + 0.65 * ritmo;
    const bote = -1.5 * (1 - Math.abs(seno)) * k; // arriba cuando las piernas se cruzan
    const l = v.partes;
    if (vista === 'lado') {
      const pierna = 24 * seno * k;
      l.lpa.style.transform = `rotate(${pierna.toFixed(1)}deg)`;
      l.lpb.style.transform = `rotate(${(-pierna).toFixed(1)}deg)`;
      l.lba.style.transform = `rotate(${(-0.8 * pierna).toFixed(1)}deg)`;
      l.lbb.style.transform = `rotate(${(0.8 * pierna).toFixed(1)}deg)`;
      l.ltr.style.transform = `translateY(${bote.toFixed(2)}px) rotate(${(3 * ritmo).toFixed(1)}deg)`;
    } else {
      const alza = (x) => `translateY(${(-2.4 * Math.max(0, x) * k).toFixed(2)}px)`;
      l.fpa.style.transform = alza(seno);
      l.fpb.style.transform = alza(-seno);
      l.fba.style.transform = `translateY(${(1.6 * seno * k).toFixed(2)}px)`;
      l.fbb.style.transform = `translateY(${(-1.6 * seno * k).toFixed(2)}px)`;
      l.ftr.style.transform = `translateY(${bote.toFixed(2)}px)`;
      l.fcu.style.transform = `rotate(${(2.2 * seno * k).toFixed(2)}deg)`;
    }
    l.sombra.style.transform = `scale(${(1 + bote * 0.04).toFixed(3)})`;
    moverPuertas(v);
  };

  // Al llegar se sienta: la de pie se desvanece mientras aparece la sentada.
  const terminar = (id, suave) => {
    const v = viajes.get(id);
    viajes.delete(id);
    const boton = vistos.get(id)?.boton;
    boton?.removeAttribute('data-llegando');
    if (!v) return;
    cerrarPuertas(v);
    if (!suave) {
      v.el.remove();
      return;
    }
    v.el.classList.add('pz-caminante--sentandose');
    boton?.setAttribute('data-sentandose', '');
    setTimeout(() => {
      v.el.remove();
      boton?.removeAttribute('data-sentandose');
    }, SENTARSE);
  };

  const animar = () => {
    cuadro = 0;
    const ahora = performance.now();
    for (const [id, v] of viajes) {
      if (ahora - v.inicio >= v.duracion) terminar(id, true);
      else ubicar(v, ahora);
    }
    if (viajes.size) cuadro = requestAnimationFrame(animar);
  };

  function sincronizar(planta) {
    const { salas, puestos, pasillo, calle } = leer(planta);
    const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden;

    for (const id of [...viajes.keys()]) if (quieto || !puestos.has(id)) terminar(id, false);

    const ahora = performance.now();
    for (const [id, p] of puestos) {
      const antes = vistos.get(id);
      let v = viajes.get(id);
      // La primera vez que aparece no camina: solo cuando cambia de sala.
      const cambioSala = antes && antes.sala.area !== p.sala.area;
      // En pleno viaje, si la planta se reacomodó, se corrige el rumbo sin alargar la caminata.
      const seMovio = v && tramo(v.destino, p.asiento) > 2;
      if (!quieto && (cambioSala || seMovio)) {
        const desde = v ? v.actual : antes.asiento;
        const origen = v ? salas.find((s) => dentro(desde, s)) : salas.find((s) => s.area === antes.sala.area) || antes.sala;
        const radio = 12 * p.escala;
        const ruta = preparar(suavizar(rutaPorPasillo(desde, origen, p.asiento, p.sala, { salas, pasillo, calle }), radio));
        const duracion = cambioSala
          ? Math.min(DURACION_MAX, Math.max(DURACION_MIN, ruta.total / VELOCIDAD))
          : Math.max(300, v.inicio + v.duracion - ahora);
        if (!v) {
          const el = document.createElement('div');
          el.className = 'pz-caminante';
          el.setAttribute('aria-hidden', 'true');
          v = { el, lado: 1, vista: '' };
          viajes.set(id, v);
        }
        // Largo del paso: proporcional al cuerpo, y más largo si el viaje es largo y va más rápido.
        const rapidez = ruta.total / duracion / (1 - 0.16 / 2);
        const paso = Math.max(22 * p.escala, (rapidez * 1000) / PASOS_POR_SEGUNDO);
        if (v.color !== p.color || v.escala !== p.escala) {
          v.el.innerHTML = caminanteSvg({ semilla: semillaDe(id), color: p.color, escala: p.escala });
          v.svg = v.el.querySelector('svg');
          const q = (c) => v.el.querySelector(c);
          v.partes = {
            lpa: q('.pz-l-pa'), lpb: q('.pz-l-pb'), lba: q('.pz-l-ba'), lbb: q('.pz-l-bb'), ltr: q('.pz-l-tronco'),
            fpa: q('.pz-f-pa'), fpb: q('.pz-f-pb'), fba: q('.pz-f-ba'), fbb: q('.pz-f-bb'), ftr: q('.pz-f-tronco'),
            fcu: q('.pz-f-cuerpo'), sombra: q('.pz-sombra-pies'),
          };
          v.color = p.color;
        }
        // Puertas que cruza: la de la sala de donde sale y la de la sala adonde va (las de antes siguen
        // en la lista para cerrarse solas si se redirige).
        const lejos = PUERTA_ABIERTA + rapidez * PUERTA_ANTES;
        const puertas = v.puertas || [];
        for (const s of [origen, p.sala]) {
          if (!s || s.puerta === undefined || puertas.some((pu) => pu.area === s.area)) continue;
          puertas.push({ area: s.area, x: s.puerta, y: s.y + s.alto - 2.5, lejos, abre: 0, el: null });
        }
        Object.assign(v, { ruta, duracion, paso, puertas, planta, inicio: ahora, destino: p.asiento, escala: p.escala });
        ubicar(v, ahora);
      }
      if (v) {
        p.boton.setAttribute('data-llegando', '');
        // El monitor redibuja la planta entera: se vuelve a poner al que va en camino.
        if (v.el.parentNode !== planta) planta.appendChild(v.el);
      }
    }

    vistos.clear();
    for (const [id, p] of puestos) vistos.set(id, p);
    if (viajes.size && !cuadro) cuadro = requestAnimationFrame(animar);
  }

  function detener() {
    cancelAnimationFrame(cuadro);
    cuadro = 0;
    for (const id of [...viajes.keys()]) terminar(id, false);
  }

  return { sincronizar, detener };
}
