import { useEffect, useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import EventoModal from '../../components/central/EventoModal';
import { getSenales } from '../../services/central.service';
import { ETIQUETA_ESTADO } from '../../utils/central';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { SenalCentral } from '../../types/central';

const ORIGEN: Record<string, string> = { EJEMPLO: 'Botón de ejemplo', EJEMPLO_DATOS: 'Datos de ejemplo' };
const resultado = (s: SenalCentral) => (s.eventoId ? 'En la bandeja' : s.cuentaDeBaja ? 'Cuenta de baja' : 'Informativa');

export default function SenalesPage() {
  const [filas, setFilas] = useState<SenalCentral[] | null>(null);
  const [error, setError] = useState(false);
  const [abierto, setAbierto] = useState<number | null>(null);

  useEffect(() => {
    // Una respuesta lenta, más vieja que la que ya se ve, se descarta.
    let vigente = true;
    let pedido = 0;
    let aplicado = 0;
    const leer = () => {
      const n = ++pedido;
      const llegaTarde = () => !vigente || n < aplicado;
      getSenales()
        .then((d) => { if (llegaTarde()) return; aplicado = n; setFilas(d); setError(false); })
        .catch((e) => { console.error(e); if (llegaTarde()) return; aplicado = n; setError(true); });
    };
    leer();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') leer(); }, 10_000);
    return () => { vigente = false; window.clearInterval(t); };
  }, []);

  const columnas: ColumnaCentral<SenalCentral>[] = [
    { key: 'hora', label: 'Hora', ancho: 160, filtro: { tipo: 'fecha', getValue: (s) => s.ocurridaEn }, render: (s) => fechaHoraEC(s.ocurridaEn) },
    { key: 'origen', label: 'Origen', ancho: 160, filtro: { tipo: 'valores', getValues: (s) => ORIGEN[s.origen] ?? s.origen }, render: (s) => ORIGEN[s.origen] ?? s.origen },
    {
      key: 'cuenta', label: 'Cuenta', ancho: 220,
      filtro: { tipo: 'texto', getValue: (s) => `${s.cuentaNumero} ${s.cuentaNombre ?? ''}` },
      render: (s) => <div className="central-doble"><strong>{s.cuentaNumero}</strong><span>{s.cuentaNombre ?? 'Sin registrar'}</span></div>,
    },
    {
      key: 'codigo', label: 'Código', ancho: 220,
      filtro: { tipo: 'valores', getValues: (s) => `${s.codigo} · ${s.codigoNombre ?? 'desconocido'}` },
      render: (s) => <div className="central-doble"><strong>{s.codigo}</strong><span>{s.codigoNombre ?? 'Código desconocido'}</span></div>,
    },
    { key: 'zona', label: 'Zona', ancho: 100, filtro: { tipo: 'valores', vacio: 'Sin zona', getValues: (s) => s.zona }, render: (s) => s.zona ?? '—' },
    {
      key: 'resultado', label: 'A qué dio lugar', ancho: 260,
      filtro: { tipo: 'valores', getValues: resultado },
      render: (s) => (s.eventoId
        ? <button type="button" className="btn-secondary central-btn-fila" onClick={() => setAbierto(s.eventoId)}>Evento {s.eventoId} · {s.eventoEstado ? ETIQUETA_ESTADO[s.eventoEstado] : ''}</button>
        : <span className="central-vacio">{s.cuentaDeBaja ? 'Cuenta de baja: solo se registra' : 'Informativa: no entra a la bandeja'}</span>),
    },
  ];

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Señales" description="Las últimas 500 señales tal como llegaron, con su origen y el evento al que dieron lugar." />
      <ErrorBanner mensaje={error && !filas ? 'No se pudieron cargar las señales. Se reintenta solo.' : ''} />
      {error && filas && <p className="central-solo-lectura" role="status">No se pudo actualizar. Se muestra lo último que llegó.</p>}
      {!filas ? !error && <div className="loading-state">Cargando...</div> : (
        <TablaCentral clave="central-senales" filas={filas} columnas={columnas} idFila={(s) => s.id}
          buscar={(s) => `${s.cuentaNumero} ${s.cuentaNombre ?? ''} ${s.codigo} ${s.codigoNombre ?? ''}`}
          ejemploBusqueda="Ej: 9001 o Apertura" vacio="Todavía no ha llegado ninguna señal." />
      )}
      {abierto !== null && <EventoModal eventoId={abierto} soloVer onClose={() => setAbierto(null)} />}
    </div>
  );
}
