import { useSearchParams } from 'react-router-dom';
import { KeyRound, MapPin, ScrollText, Smartphone, Timer } from 'lucide-react';
import PageTabs from '../../../../components/common/PageTabs';
import CelularesGuardia from './CelularesGuardia';
import PinesGuardia from './PinesGuardia';
import PuestosAppGuardia from './PuestosAppGuardia';
import ConsignasGuardia from './ConsignasGuardia';
import LlegadaGuardia from './LlegadaGuardia';
import { enlaceGuardia } from './comun';

type Sub = 'celulares' | 'pin' | 'puestos' | 'consignas' | 'llegada';
const SUBS: Sub[] = ['celulares', 'pin', 'puestos', 'consignas', 'llegada'];

/**
 * Configuración › «App del guardia» (`?pestana=guardia&sub=…`, 2026-12-07): los celulares vinculados, el PIN de cada
 * guardia, qué ofrece la app en cada puesto (visitas, vehículos, rondas con sus QR), las consignas y la llegada
 * (tolerancia y control de llegada por puesto, que antes estaban en Resumen › Puntualidad › Ajustes).
 */
export default function AppGuardiaConfig({ puedeEscribir }: { puedeEscribir: boolean }) {
  const [params, setParams] = useSearchParams();
  const pedida = params.get('sub') as Sub | null;
  const sub: Sub = pedida && SUBS.includes(pedida) ? pedida : 'celulares';
  const puestoParam = Number(params.get('puestoId'));
  const puestoConsignas = Number.isInteger(puestoParam) && puestoParam > 0 ? puestoParam : null;

  const ir = (s: Sub, extra?: Record<string, string>) => setParams({ pestana: 'guardia', sub: s, ...extra }, { replace: true });

  return (
    <div data-testid="cfg-guardia">
      <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#718096' }}>
        Los guardias usan la app en <a href={enlaceGuardia()} target="_blank" rel="noreferrer">{enlaceGuardia()}</a>: marcan llegada y salida, leen consignas, registran novedades y piden ayuda con el botón de pánico.
      </p>
      <PageTabs<Sub>
        label="App del guardia"
        value={sub}
        onChange={(k) => ir(k)}
        tabs={[
          { key: 'celulares', label: 'Celulares', icon: Smartphone },
          { key: 'pin', label: 'PIN', icon: KeyRound },
          { key: 'puestos', label: 'Puestos', icon: MapPin },
          { key: 'consignas', label: 'Consignas', icon: ScrollText },
          { key: 'llegada', label: 'Llegada', icon: Timer },
        ]}
      />
      {sub === 'celulares' && <CelularesGuardia puedeEscribir={puedeEscribir} />}
      {sub === 'pin' && <PinesGuardia puedeEscribir={puedeEscribir} />}
      {sub === 'puestos' && <PuestosAppGuardia puedeEscribir={puedeEscribir} onVerConsignas={(id) => ir('consignas', { puestoId: String(id) })} />}
      {sub === 'llegada' && <LlegadaGuardia puedeEscribir={puedeEscribir} />}
      {sub === 'consignas' && <ConsignasGuardia key={puestoConsignas ?? 'todas'} puedeEscribir={puedeEscribir} puestoInicial={puestoConsignas} />}
    </div>
  );
}
