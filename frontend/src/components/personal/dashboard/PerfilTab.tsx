import { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import type { EstadoPerfil, PerfilPersona, PerfilRrhh } from '../../../services/padron.service';
import { Contador, KpiFila, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { BarraApilada, Dona } from '../../ventas/dashboard/DashboardGraficos';
import CompararEntidades from './CompararEntidades';
import CruceDatos from './CruceDatos';
import {
  Alternar, HistogramaAntiguedad, PiramideEdad, ProporcionSexo, Ranking, RepartoDos, SeccionRd, SemaforoEntrenamiento, TextoVariacion, textoBonito, variacionRotacion,
} from './GraficosRrhh';
import { AMBAR, AZUL, ETIQUETA_ESTADO, MORADO, ROJO, SIN_DATO, VERDE, estadoCoincide, pctDe, personasDe, type ListaAbierta } from './perfil';
import { botonPeq, mesActual, mesCorto, mesLegible, num1 } from './util';
import './rrhh-dashboard.css';

// Colores del estado civil: categorías sin orden, cada una con su tono (gris = sin dato).
const COLORES_CIVIL = ['#2b6cb0', '#6b46c1', '#2c7a7b', '#b7791f', '#b83280', '#4a5568'];
const COLORES_NIVEL: Record<string, string> = { 'Nivel I y II': '#2f855a', 'Solo Nivel II': '#2b6cb0', 'Solo Nivel I': '#2c7a7b', 'Sin nivel': AMBAR };

/**
 * Pestaña «Perfil del personal» (Fase 2, 2026-12-15; rediseño visual el mismo día a pedido de Leidy: cada dato con el gráfico
 * que le corresponde, no barras iguales para todo). Mismos datos de GET personal/padron/dashboard/perfil: sexo, edad,
 * antigüedad, estado civil, provincia, residencia, cargo, área, público o privado, entidad, puesto, entrenamiento y niveles.
 * Cada cifra, barra o segmento abre la lista de esas personas.
 */
export default function PerfilTab({ perfil, estado, onAbrir }: { perfil: PerfilRrhh; estado: EstadoPerfil; onAbrir: (l: ListaAbierta) => void }) {
  const [ayuda, setAyuda] = useState(false);
  const [lugar, setLugar] = useState<'provincia' | 'residencia'>('provincia');
  const [cliente, setCliente] = useState<'entidad' | 'puesto'>('entidad');
  const r = perfil.resumen;
  const descripcion = `${ETIQUETA_ESTADO[estado]}${perfil.filtros.entidad ? ` · ${perfil.filtros.entidad}` : ''}${perfil.filtros.provincia ? ` · ${perfil.filtros.provincia}` : ''}.`;

  const abrirFiltradas = (titulo: string, filas: PerfilPersona[]) => onAbrir({ titulo, descripcion, filas, modo: 'perfil' });
  const tarjeta = (clave: string) => perfil.tarjetas.find((x) => x.clave === clave);
  const filasDe = (clave: string) => tarjeta(clave)?.filas ?? [];
  const cantidad = (clave: string, etiqueta: string) => filasDe(clave).find((f) => f.etiqueta === etiqueta)?.cantidad ?? 0;
  const abrirTarjeta = (clave: string, etiqueta: string) =>
    abrirFiltradas(`${tarjeta(clave)?.titulo ?? clave}: ${textoBonito(etiqueta)}`, personasDe(perfil.personas, clave, etiqueta, estado));
  const base = perfil.personas.filter((p) => estadoCoincide(p, estado));

  const conSexo = r.mujeres + r.hombres;
  const sinSexo = r.personas - conSexo;
  const sinEdad = r.personas - r.conEdad;
  const sinAntig = r.personas - r.conAntiguedad;
  // Una cifra calculada con el dato de menos del 80 % de las personas sale en gris (no es una cifra firme); el detalle dice cuántas tienen dato.
  const GRIS = '#718096';
  const pocoDato = (conDato: number) => r.personas > 0 && conDato < r.personas * 0.8;
  const { mes: mesRot, previo, delta } = variacionRotacion(perfil.movimientos.meses);

  const tituloPersonas = estado === 'inactivos' ? 'Personas que salieron' : estado === 'todos' ? 'Personas' : 'Personal activo';

  return (
    <div className="dash-pila rd">
      <KpiFila className="rd-kpis">
        <Contador titulo={tituloPersonas} valor={r.personas} color={AZUL}
          detalle={estado === 'activos' ? `${r.inactivos} ya salieron` : `${r.activos} activos · ${r.inactivos} inactivos`} onClick={() => abrirFiltradas('Todas las personas', base)} />
        <Contador titulo="Mujeres" valor={conSexo > 0 ? pctDe(r.mujeres, conSexo) : '—'} color={pocoDato(conSexo) ? GRIS : MORADO}
          detalle={`${r.mujeres} de ${conSexo} con dato${sinSexo > 0 ? ` · ${sinSexo} sin dato` : ''}`} onClick={() => abrirTarjeta('sexo', 'Femenino')} />
        <Contador titulo="Edad promedio" valor={r.edadPromedio === null ? '—' : `${num1(r.edadPromedio)} años`} color={pocoDato(r.conEdad) ? GRIS : AZUL}
          detalle={sinEdad > 0 ? `${r.conEdad} con dato · ${sinEdad} sin dato` : 'Todas con dato'} onClick={sinEdad > 0 ? () => abrirTarjeta('edad', SIN_DATO) : undefined} />
        <Contador titulo="Antigüedad promedio" valor={r.antiguedadPromedioMeses === null ? '—' : `${num1(r.antiguedadPromedioMeses / 12)} años`} color={pocoDato(r.conAntiguedad) ? GRIS : AZUL}
          detalle={sinAntig > 0 ? `${sinAntig} sin fecha de ingreso` : 'Desde el ingreso vigente'} onClick={sinAntig > 0 ? () => abrirTarjeta('antiguedad', SIN_DATO) : undefined} />
        <Contador titulo={mesRot ? `Rotación de ${mesLegible(mesRot.mes).split(' de ')[0]}${mesRot.mes === mesActual() ? ' (en curso)' : ''}` : 'Rotación del mes'}
          valor={<span className="rd-kpi-rot">{mesRot?.rotacionNeta === null || !mesRot ? '—' : `${num1(mesRot.rotacionNeta)}%`}{mesRot?.mes === mesActual() && previo && previo.rotacionNeta !== null
            ? <span className="rd-var rd-var--igual">{mesCorto(previo.mes)}. cerró en {num1(previo.rotacionNeta)}%</span>
            : <TextoVariacion delta={delta} previo={previo} corto />}</span>}
          color={delta !== null && delta > 0 ? ROJO : VERDE} detalle={mesRot ? `${mesRot.salidasQueCuentan} salidas que cuentan · neta` : undefined} />
      </KpiFila>

      <div className="rd-linea-ayuda">
        <button type="button" className="btn-secondary" style={{ ...botonPeq, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} title="Cómo se calcula cada dato">
          <HelpCircle size={14} /> {ayuda ? 'Ocultar' : 'Cómo se calcula'}
        </button>
        <span>Pulsa cualquier cifra, barra o figura para ver las personas.</span>
      </div>
      {ayuda && (
        <div className="rd-ayuda">
          <p><strong>Cifras en gris</strong>: Mujeres, Edad promedio y Antigüedad promedio salen en gris cuando se tiene el dato de menos del 80 % de las personas; el detalle de la tarjeta dice cuántas tienen dato.</p>
          <p><strong>Edad</strong> = años cumplidos hoy, desde la fecha de nacimiento de la ficha. Quien no la tiene sale en «Sin dato».</p>
          <p><strong>Antigüedad</strong> = tiempo desde la fecha de ingreso del <strong>periodo vigente</strong>. Si la persona salió y volvió, la antigüedad empieza en su reingreso (los periodos anteriores se ven en su ficha). Quien ya salió cuenta hasta su fecha de salida.</p>
          <p><strong>Provincia de trabajo, entidad y puesto</strong> = los de su puesto en un contrato activo de Operaciones (o, sin puesto, su asignación de RRHH). Quien trabaja en varios puestos cuenta en cada uno, así que entidad y puesto pueden sumar más que las personas.</p>
          <p><strong>Entrenamiento</strong> = vigente, por vencer (faltan 60 días o menos) o vencido, solo para quien está en servicio. Entrenamiento y niveles cuentan únicamente los cargos marcados «Cuenta para entrenamiento» en Configuración de RRHH → Cargos.</p>
          <p><strong>Rotación del mes</strong> = salidas que cuentan ÷ promedio de activos del mes × 100 (la misma de «Altas y salidas»).</p>
        </div>
      )}

      <SeccionRd titulo="Quiénes son" texto="Sexo, edad y estado civil del personal.">
        <div className="dash-grid dash-grid--3">
          <Tarjeta titulo="Mujeres y hombres" hint="Proporción entre quienes tienen el sexo en su ficha.">
            <ProporcionSexo mujeres={r.mujeres} hombres={r.hombres} sinDato={sinSexo} onAbrir={(e) => abrirTarjeta('sexo', e)} />
          </Tarjeta>
          <Tarjeta titulo="Pirámide de edad" hint="Personas por rango de edad, mujeres a la izquierda y hombres a la derecha.">
            <PiramideEdad personas={base} onAbrir={abrirFiltradas} />
          </Tarjeta>
          <Tarjeta titulo="Estado civil" hint="Según la ficha de cada persona.">
            <Dona aria="Personas por estado civil" centroTitulo="personas" vacio="Sin personas con este filtro."
              segmentos={filasDe('estadoCivil').map((f, i) => ({
                key: f.etiqueta, etiqueta: f.etiqueta, valor: f.cantidad,
                color: f.etiqueta === SIN_DATO ? '#cbd5e0' : COLORES_CIVIL[i % COLORES_CIVIL.length],
                onClick: f.cantidad > 0 ? () => abrirTarjeta('estadoCivil', f.etiqueta) : undefined,
              }))} />
          </Tarjeta>
        </div>
      </SeccionRd>

      <SeccionRd titulo="Antigüedad y preparación" texto="Cuánto tiempo llevan en la empresa y si su entrenamiento está al día.">
        <div className="dash-grid dash-grid--3">
          <Tarjeta titulo="Antigüedad" hint="Personas por años en la empresa.">
            <HistogramaAntiguedad personas={base} conteoRangos={filasDe('antiguedad')} onAbrir={abrirFiltradas} />
          </Tarjeta>
          <Tarjeta titulo="Entrenamiento" hint="Personal en servicio cuyo cargo cuenta para entrenamiento.">
            <SemaforoEntrenamiento filas={filasDe('entrenamiento')} onAbrir={(e) => abrirTarjeta('entrenamiento', e)} />
          </Tarjeta>
          <Tarjeta titulo="Niveles de capacitación" hint={`Registrados en la ficha. Porcentajes sobre las ${tarjeta('niveles')?.total ?? 0} personas del filtro cuyo cargo cuenta para entrenamiento, con y sin dato.`}>
            <BarraApilada vacio="Sin personas con este filtro."
              partes={filasDe('niveles').map((f) => ({
                key: f.etiqueta, etiqueta: f.etiqueta, valor: f.cantidad, color: f.etiqueta === SIN_DATO ? '#a0aec0' : COLORES_NIVEL[f.etiqueta] ?? AZUL,
                detalle: pctDe(f.cantidad, tarjeta('niveles')?.total ?? 0), onClick: () => abrirTarjeta('niveles', f.etiqueta),
              }))} />
          </Tarjeta>
        </div>
      </SeccionRd>

      <SeccionRd titulo="Dónde y en qué trabajan" texto="Provincia, cliente y cargo, de más a menos.">
        <div className="dash-grid dash-grid--3">
          <Tarjeta titulo={lugar === 'provincia' ? 'Provincia de trabajo' : 'Lugar de residencia'}
            hint={lugar === 'provincia' ? 'La de la entidad donde trabaja.' : 'Como está escrito en la ficha.'}
            accion={<Alternar aria="Ver por" valor={lugar} onChange={setLugar} opciones={[{ value: 'provincia', label: 'Trabajo' }, { value: 'residencia', label: 'Residencia' }]} />}>
            <Ranking key={lugar} filas={filasDe(lugar)} total={tarjeta(lugar)?.total ?? 0} limite={8} onAbrir={(e) => abrirTarjeta(lugar, e)} />
          </Tarjeta>
          <Tarjeta titulo={cliente === 'entidad' ? 'Entidades' : 'Puestos de servicio'}
            hint={cliente === 'entidad' ? 'Quien trabaja en varias cuenta en cada una.' : 'Puesto y, entre paréntesis, su entidad.'}
            accion={<Alternar aria="Ver por" valor={cliente} onChange={setCliente} opciones={[{ value: 'entidad', label: 'Entidad' }, { value: 'puesto', label: 'Puesto' }]} />}>
            <RepartoDos titulo="Público o privado" total={tarjeta('tipo')?.total ?? 0} onAbrir={(e) => abrirTarjeta('tipo', e)}
              partes={[{ etiqueta: 'Público', cantidad: cantidad('tipo', 'Público'), color: AZUL }, { etiqueta: 'Privado', cantidad: cantidad('tipo', 'Privado'), color: AMBAR }, { etiqueta: SIN_DATO, cantidad: cantidad('tipo', SIN_DATO), color: '#e2e8f0' }]} />
            <Ranking key={cliente} filas={filasDe(cliente)} total={tarjeta(cliente)?.total ?? 0} limite={6} multiple color="#2c5282" onAbrir={(e) => abrirTarjeta(cliente, e)} />
          </Tarjeta>
          <Tarjeta titulo="Cargos" hint="El cargo del listado y su área.">
            <RepartoDos titulo="Área" total={tarjeta('area')?.total ?? 0} onAbrir={(e) => abrirTarjeta('area', e)}
              partes={filasDe('area').map((f, i) => ({ etiqueta: f.etiqueta, cantidad: f.cantidad, color: f.etiqueta === SIN_DATO ? '#e2e8f0' : ['#100F31', '#2c7a7b', '#b7791f'][i % 3] }))} />
            <Ranking filas={filasDe('cargo')} total={tarjeta('cargo')?.total ?? 0} limite={6} color="#100F31" onAbrir={(e) => abrirTarjeta('cargo', e)} />
          </Tarjeta>
        </div>
      </SeccionRd>

      <CompararEntidades personas={base} onAbrir={abrirFiltradas} />

      <div className="rd-sec">
        <CruceDatos personas={perfil.personas} estado={estado} onAbrir={onAbrir} />
      </div>
      {r.personas === 0 && <p className="rd-vacio-txt">No hay personas con estos filtros. Cambia el estado, la entidad o la provincia arriba.</p>}
    </div>
  );
}
