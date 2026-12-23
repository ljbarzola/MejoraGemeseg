import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './styles/vistas.css';
import './styles/agentes.css';
import './styles/general-ux.css';
import './styles/movil-ux.css';
import { installOverlayClickGuard } from './utils/overlayClickGuard';
import { installTablasVivas } from './utils/tablasVivas';
import { installCierreDeModales } from './utils/cierreDeModales';
import DescartarCambiosGlobal from './components/common/DescartarCambiosGlobal';

// Un modal no se cierra si el mouse se soltó en el fondo tras arrastrar desde dentro.
installOverlayClickGuard();

// Esc cierra las ventanas y, con datos escritos, un clic afuera pregunta «¿Descartar?» (ver DescartarCambiosGlobal).
installCierreDeModales();

// Toda tabla de listado se desplaza por dentro, con encabezado y primera columna fijos.
installTablasVivas();

// Si la pestana quedo abierta durante un despliegue, los chunks con hash del
// build anterior ya no existen en Hosting y las rutas lazy fallan en blanco.
// Recargar una sola vez toma el index.html nuevo; el flag evita bucles.
window.addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('chunkReloaded')) return;
  sessionStorage.setItem('chunkReloaded', '1');
  window.location.reload();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <DescartarCambiosGlobal />
  </React.StrictMode>,
);
