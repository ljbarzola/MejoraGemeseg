import { useCallback, useEffect, useRef, useState } from 'react';
import { getEstadoLecturaDrive, iniciarLecturaDrive, type EstadoLecturaDrive } from '../../../services/padron.service';
import { mensajeDeError } from '../../custodias/ClienteSelect';

/**
 * Estado de la lectura de solo lectura de Drive. Al abrir la pantalla consulta cuál fue la última; si hay una en
 * curso la sigue cada ~2 s (sin bloquear nada) y, cuando termina, avisa con `alTerminar` para recargar el padrón.
 */
export function useLecturaDrive(habilitado: boolean, alTerminar: () => void) {
  const [estado, setEstado] = useState<{ actual: EstadoLecturaDrive | null; ultimaLista: EstadoLecturaDrive | null } | null>(null);
  const [cargado, setCargado] = useState(false);
  const [iniciando, setIniciando] = useState(false);
  const [errorInicio, setErrorInicio] = useState('');
  const enCursoAntes = useRef(false);
  const alTerminarRef = useRef(alTerminar);
  alTerminarRef.current = alTerminar;

  const refrescar = useCallback(async () => {
    try {
      setEstado(await getEstadoLecturaDrive());
    } catch {
      /* Sin acceso o sin red: el aviso simplemente no se muestra. */
    } finally {
      setCargado(true);
    }
  }, []);

  useEffect(() => { if (habilitado) refrescar(); }, [habilitado, refrescar]);

  const enCurso = estado?.actual?.estado === 'EN_CURSO';
  useEffect(() => {
    if (enCursoAntes.current && !enCurso) alTerminarRef.current();
    enCursoAntes.current = enCurso;
  }, [enCurso]);

  useEffect(() => {
    if (!habilitado || !enCurso) return;
    const t = window.setInterval(refrescar, 2000);
    return () => window.clearInterval(t);
  }, [habilitado, enCurso, refrescar]);

  const iniciar = useCallback(async (completa = false) => {
    setIniciando(true);
    setErrorInicio('');
    try {
      const actual = await iniciarLecturaDrive(completa);
      setEstado((prev) => ({ actual, ultimaLista: prev?.ultimaLista ?? null }));
    } catch (err) {
      setErrorInicio(mensajeDeError(err, 'No se pudo iniciar la lectura de Drive. Inténtalo de nuevo.'));
    } finally {
      setIniciando(false);
    }
  }, []);

  return { estado, cargado, enCurso, iniciando, errorInicio, iniciar, refrescar };
}

const FASES: Record<string, string> = { ENUMERANDO: 'buscando carpetas', LEYENDO: 'leyendo carpetas', EMPAREJANDO: 'emparejando con el personal', TERMINADA: 'terminando' };

/** «12 de 40 carpetas · leyendo carpetas» */
export function progresoLectura(e: EstadoLecturaDrive): string {
  const fase = e.fase ? FASES[e.fase] : '';
  const carpetas = e.carpetasTotal > 0 ? `${e.carpetasLeidas + e.carpetasSinCambios} de ${e.carpetasTotal} carpetas` : '';
  return [carpetas, fase].filter(Boolean).join(' · ') || 'iniciando';
}
