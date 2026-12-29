// Planta de la oficina: salas por área y un puesto por agente.
// El dibujo (personitas, salas, animaciones) es el MISMO de la app: el servidor sirve
// frontend/src/components/sistemas/oficina/dibujo/ en /dibujo/. No duplicarlo aquí.
import { puestoSvg, semillaDe, estiloArea, decoradoSala } from '/dibujo/puesto.js';
import { crearCaminatas } from '/dibujo/caminata.js';

export const AREAS = [
  'Ventas',
  'Operaciones',
  'Custodias',
  'Cacao',
  'RRHH',
  'Contabilidad',
  'Contratación pública',
  'Marketing',
  'Sistemas',
  'Coordinación',
];

export const ESTADOS = {
  trabajando: { color: '#1D9E75', texto: 'Trabajando' },
  espera: { color: '#BA7517', texto: 'Te espera' },
  fallo: { color: '#E24B4A', texto: 'Falló' },
  libre: { color: '#888780', texto: 'Libre' },
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Fuera del redibujado: recuerda dónde estaba cada quien para que camine al cambiar de sala.
const caminatas = crearCaminatas();

// Una base del equipo fijo sin trabajo está «dormida», no «libre».
const estadoDe = (ag) => (ag.fijo && ag.estado === 'libre' ? { ...ESTADOS.libre, texto: 'Dormido' } : ESTADOS[ag.estado] || ESTADOS.libre);

function hace(fecha) {
  if (!fecha) return '—';
  const s = Math.max(0, Math.round((Date.now() - new Date(fecha).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

export function dibujarOficina(contenedor, agentes, { seleccionado, alElegir }) {
  const porArea = new Map(AREAS.map((a) => [a, []]));
  for (const ag of agentes) {
    const area = porArea.has(ag.area) ? ag.area : 'Coordinación';
    porArea.get(area).push(ag);
  }
  contenedor.innerHTML = '';
  for (const [area, lista] of porArea) {
    if (area === 'Coordinación' && lista.length === 0) continue;
    const estilo = estiloArea(area);
    const sala = document.createElement('section');
    sala.className = 'pz-sala' + (lista.length ? '' : ' pz-sala--vacia');
    sala.dataset.piso = estilo.piso;
    sala.dataset.forma = estilo.forma;
    sala.dataset.area = area;
    sala.style.setProperty('--area', estilo.color);
    const activos = lista.filter((a) => a.estado === 'trabajando').length;
    sala.innerHTML = `<h2 class="pz-placa"><span>${esc(area)}</span></h2><span class="pz-ocupacion">${lista.length ? `${activos} de ${lista.length} trabajando` : 'Sin agentes'}</span>${decoradoSala(area)}${lista.length ? '<div class="pz-puestos"></div>' : '<p class="pz-vacia-texto">Nadie trabaja en esta área</p>'}`;
    const puestos = sala.querySelector('.pz-puestos');
    for (const ag of lista) {
      const est = estadoDe(ag);
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.agente = ag.id;
      b.className = 'pz-puesto' + (ag.id === seleccionado ? ' pz-puesto--sel' : '');
      b.title = `${ag.nombre}: ${est.texto}`;
      b.setAttribute('aria-label', `${ag.nombre}: ${est.texto}`);
      b.innerHTML = `${puestoSvg({ estado: ag.estado, semilla: semillaDe(ag.id), color: estilo.color })}<span class="pz-gafete"><i style="background:${est.color}"></i><span>${esc(ag.nombre)}</span></span><span class="pz-haciendo">${esc(ag.tareaCorta || '')}</span>`;
      b.onclick = () => alElegir(ag.id);
      puestos.appendChild(b);
    }
    contenedor.appendChild(sala);
  }
  caminatas.sincronizar(contenedor);
}

export function dibujarFicha(contenedor, ag) {
  if (!ag) {
    contenedor.innerHTML = '<p class="ficha-vacia">Haz clic en una persona para ver su ficha.</p>';
    return;
  }
  const est = estadoDe(ag);
  const filas = [
    ['Área', ag.area],
    ['Desde', ag.desde ? `${new Date(ag.desde).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })} (hace ${hace(ag.desde)})` : '—'],
    ['Última actividad', ag.ultimaActividad ? `hace ${hace(ag.ultimaActividad)}` : '—'],
    ['Tipo', ag.tipo || '—'],
    ['Rama o carpeta', ag.rama || ag.carpeta || '—'],
    ['Sesión', ag.sesionCorta || '—'],
    [ag.padreNombre?.startsWith('Base ') || ag.padreNombre === 'Verificador' ? 'Ayudante de' : 'Lanzado por', ag.padreNombre || '—'],
    ['Herramienta', ag.herramienta || '—'],
  ];
  contenedor.innerHTML = `
  <div class="ficha-cab">
    <strong>${esc(ag.nombre)}</strong>
    <span class="estado" style="color:${est.color};border-color:${est.color}">${est.texto}</span>
  </div>
  <p class="ficha-tarea">${esc(ag.tarea || 'Sin tarea registrada')}</p>
  <dl class="ficha-datos">${filas.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  ${ag.archivos?.length ? `<p class="ficha-sub">Archivos tocados</p><ul class="ficha-archivos">${ag.archivos.slice(-8).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
  ${ag.ultimoMensaje ? `<p class="ficha-sub">Último mensaje</p><p class="ficha-msg">${esc(ag.ultimoMensaje)}</p>` : ''}`;
}
