import { ESTADOS, dibujarOficina, dibujarFicha } from './oficina.js';

let agentes = [];
let seleccionado = null;
const $ = (id) => document.getElementById(id);

$('leyenda').innerHTML = Object.values(ESTADOS)
  .map((e) => `<span><i style="background:${e.color}"></i>${e.texto}</span>`)
  .join('');

const ocultar = $('ocultarLibres');
ocultar.checked = localStorage.getItem('ocultarLibres') === '1';
ocultar.onchange = () => {
  localStorage.setItem('ocultarLibres', ocultar.checked ? '1' : '0');
  pintar();
};
$('limpiar').onclick = () => fetch('/api/limpiar', { method: 'POST' });

function pintar() {
  const visibles = ocultar.checked ? agentes.filter((a) => a.estado !== 'libre') : agentes;
  dibujarOficina($('oficina'), visibles, {
    seleccionado,
    alElegir: (id) => {
      seleccionado = id;
      pintar();
    },
  });
  dibujarFicha($('ficha'), agentes.find((a) => a.id === seleccionado));
}

function conectar() {
  const es = new EventSource('/api/eventos');
  es.onopen = () => {
    $('conexion').textContent = 'En vivo';
    $('conexion').className = 'conexion conexion--ok';
  };
  es.onmessage = (ev) => {
    agentes = JSON.parse(ev.data).agentes;
    pintar();
  };
  es.onerror = () => {
    $('conexion').textContent = 'Sin conexión con el monitor';
    $('conexion').className = 'conexion conexion--mal';
  };
}

pintar();
conectar();
// Refresca los «hace N min» aunque no lleguen eventos.
setInterval(pintar, 15000);
