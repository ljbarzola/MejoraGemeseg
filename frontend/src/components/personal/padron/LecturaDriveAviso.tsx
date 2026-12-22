import { AlertTriangle } from 'lucide-react';
import type { EstadoLecturaDrive, ResumenLecturaDrive } from '../../../services/padron.service';
import { fechaHoraCorta, ESTILO_ENLACE } from './fechas';
import { progresoLectura } from './useLecturaDrive';

const estiloAviso = { fontSize: '0.78rem', margin: '6px 0 12px', padding: '8px 12px', borderRadius: '8px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' as const };

const ETIQUETA = { padding: '2px 9px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 600 } as const;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que está mal en la última lectura, solo lo que sea mayor que 0 (rojo = lo más urgente de corregir). */
function chipsProblemas(r: ResumenLecturaDrive, conCarpeta: number): { clave: string; texto: string; rojo?: boolean }[] {
  const lista: { clave: string; n: number | undefined; texto: (n: number) => string; rojo?: boolean }[] = [
    { clave: 'entidadDistinta', n: r.entidadDistinta, texto: (n) => plural(n, 'en otra entidad', 'en otra entidad'), rojo: true },
    { clave: 'sinAsignacion', n: r.sinAsignacion, texto: (n) => plural(n, 'sin entidad en el listado', 'sin entidad en el listado') },
    { clave: 'nombreDistinto', n: r.nombreDistinto, texto: (n) => plural(n, 'nombre distinto', 'nombres distintos') },
    { clave: 'cedulaDistinta', n: r.cedulaDistinta, texto: (n) => plural(n, 'cédula distinta', 'cédulas distintas'), rojo: true },
    { clave: 'cedulaMalEscrita', n: r.cedulaMalEscrita, texto: (n) => plural(n, 'cédula mal escrita', 'cédulas mal escritas') },
    { clave: 'vacias', n: r.vacias, texto: (n) => plural(n, 'vacía', 'vacías') },
    // Sin ninguna carpeta leída no puede haber «documentos faltantes»: no se muestra una cifra que contradiga el «0 con carpeta».
    { clave: 'faltanDocumentos', n: conCarpeta > 0 ? Math.min(r.faltanDocumentos ?? 0, conCarpeta) : 0, texto: (n) => plural(n, 'con documentos faltantes', 'con documentos faltantes') },
    { clave: 'sinAcceso', n: r.sinAcceso, texto: (n) => plural(n, 'sin acceso', 'sin acceso'), rojo: true },
    { clave: 'duplicadas', n: r.duplicadas, texto: (n) => plural(n, 'duplicada', 'duplicadas'), rojo: true },
    { clave: 'huerfanas', n: r.huerfanas, texto: (n) => plural(n, 'sin persona', 'sin persona') },
    { clave: 'ambiguas', n: r.ambiguas?.length, texto: (n) => plural(n, 'ambigua', 'ambiguas') },
  ];
  return lista.filter((x) => (x.n ?? 0) > 0).map((x) => ({ clave: x.clave, texto: x.texto(x.n as number), rojo: x.rojo }));
}

/**
 * Línea discreta sobre la tabla con el resultado de la última lectura de Drive («Última lectura: 10/12/2026 4:13 ·
 * 10 de 58 en servicio con carpeta · 48 sin carpeta») y, debajo, lo que está mal (solo lo mayor que 0) o «Todo en orden». Si la última terminó en error, un aviso ámbar con
 * «Reintentar»; si nunca se leyó, invita a sincronizar.
 */
export default function LecturaDriveAviso({
  estado, puedeLeer, leyendo, onVerDetalle, onReintentar, compacto = false,
}: {
  /** Todo en una sola franja baja (la fecha, el enlace y las etiquetas en la misma línea); en el celular las etiquetas se ocultan. */
  compacto?: boolean;
  estado: { actual: EstadoLecturaDrive | null; ultimaLista: EstadoLecturaDrive | null } | null;
  puedeLeer: boolean;
  leyendo: boolean;
  onVerDetalle: () => void;
  onReintentar: () => void;
}) {
  if (!estado) return null;
  const { actual, ultimaLista } = estado;

  if (actual?.estado === 'EN_CURSO') {
    return (
      <div role="status" style={{ ...estiloAviso, background: '#ebf8ff', border: '1px solid #bee3f8', color: '#2b6cb0' }}>
        Leyendo Drive… {progresoLectura(actual)}. Puedes seguir usando la pantalla; se actualiza sola al terminar.
      </div>
    );
  }

  if (actual?.estado === 'ERROR') {
    return (
      <div role="alert" style={{ ...estiloAviso, background: '#fffaf0', border: '1px solid #fbd38d', color: '#975a16' }}>
        <AlertTriangle size={14} aria-hidden />
        <span>La última lectura de Drive no terminó{actual.error ? `: ${actual.error}` : '.'}</span>
        {puedeLeer && (
          <button type="button" className="btn-secondary" onClick={onReintentar} disabled={leyendo} style={{ padding: '2px 10px', fontSize: '0.75rem' }}>Reintentar</button>
        )}
      </div>
    );
  }

  const ultima = actual?.estado === 'LISTA' ? actual : ultimaLista;
  if (!ultima) {
    return (
      <div style={{ ...estiloAviso, background: '#f7fafc', border: '1px solid #e2e8f0', color: '#718096' }}>
        Aún no se ha leído Drive. Pulsa Sincronizar para saber quién tiene carpeta.
      </div>
    );
  }

  const r = ultima.resumen;
  const problemas = r ? chipsProblemas(r, ultima.conCarpeta) : [];
  const conDetalle = r?.todoBien !== undefined;
  const sinLeer = ultima.carpetasConError ?? 0;
  const reintentos = ultima.reintentos ?? 0;
  return (
    <div
      className={compacto ? 'lectura-compacta' : undefined}
      style={{ ...estiloAviso, background: '#f7fafc', border: '1px solid #e2e8f0', color: '#4a5568', ...(compacto ? { margin: '0 0 8px', padding: '6px 12px', gap: '4px 12px' } : { flexDirection: 'column', alignItems: 'stretch', gap: '6px' }) }}
    >
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span>
          Última lectura: {fechaHoraCorta(ultima.terminadaEn ?? ultima.iniciadaEn)} · {ultima.conCarpeta} de {ultima.personasTotal} en servicio con carpeta · {ultima.sinCarpeta} sin carpeta
          {ultima.origen === 'SIMULADO' && <span className="status-badge" style={{ background: '#e9d8fd', color: '#6b46c1', marginLeft: '8px', fontSize: '0.68rem' }}>Lectura simulada de prueba</span>}
        </span>
        <button type="button" onClick={onVerDetalle} style={ESTILO_ENLACE}>Ver detalle</button>
      </div>
      {conDetalle ? (
        <div className="lectura-chips" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          {problemas.length === 0 ? (
            <span style={{ ...ETIQUETA, background: '#c6f6d5', color: '#276749' }}>Todo en orden</span>
          ) : problemas.map((p) => (
            <span key={p.clave} style={{ ...ETIQUETA, ...(p.rojo ? { background: '#fed7d7', color: '#9b2c2c' } : { background: '#feebc8', color: '#975a16' }) }}>{p.texto}</span>
          ))}
        </div>
      ) : (
        <span style={{ color: '#718096' }}>Esta lectura es anterior al nuevo detalle: vuelve a leer Drive para ver qué está bien y qué no.</span>
      )}
      {(sinLeer > 0 || reintentos > 0) && (
        <span style={{ color: '#718096', fontSize: '0.74rem' }}>
          {sinLeer > 0 && <>{sinLeer} {sinLeer === 1 ? 'carpeta no se pudo leer' : 'carpetas no se pudieron leer'}. </>}
          {reintentos > 0 && <>Drive pidió esperar {reintentos} {reintentos === 1 ? 'vez' : 'veces'}; se reintentó solo.</>}
        </span>
      )}
    </div>
  );
}

/** El detalle vive en su propio archivo; se reexporta aquí para no cambiar los imports de la pantalla. */
export { LecturaDriveDetalleModal } from './LecturaDriveDetalleModal';
