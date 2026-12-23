import type { ComponentType, CSSProperties, ReactNode } from 'react';
import TabsDeslizables from './TabsDeslizables';

export interface PageTab<T extends string = string> {
  key: T;
  label: ReactNode;
  /** Icono opcional de lucide-react. */
  icon?: ComponentType<{ size?: number }>;
  /** Texto de ayuda al pasar el mouse. */
  title?: string;
}

/**
 * Pestañas ESTÁNDAR de una pantalla (2026-10-20): el mismo `admin-tabs` de Oportunidades, Visitas y
 * Dashboard, siempre justo debajo del <PageHeader>, compactas (no estiradas al ancho) y con el mismo
 * margen. Úsalo en vez de repetir el bloque `admin-tabs` a mano. En el celular van en una sola línea que se desplaza
 * de lado (ver TabsDeslizables).
 */
export default function PageTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  estilo = 'pastilla',
  style,
  compacto = false,
}: {
  tabs: PageTab<T>[];
  value: T;
  onChange: (key: T) => void;
  /** Nombre accesible del grupo de pestañas. */
  label: string;
  /** Estilo en prueba: `pastilla` (el de siempre) o `ventana`. */
  estilo?: 'pastilla' | 'ventana';
  /** Ajuste de la barra en pantalla ancha (margen, ancho). En el celular manda la franja deslizable. */
  style?: CSSProperties;
  /** Pestañas más juntas (sin partir el texto): las de Configuración de Custodias y de Contabilidad. */
  compacto?: boolean;
}) {
  return (
    <TabsDeslizables>
    <div className={`admin-tabs page-tabs page-tabs--${estilo}${compacto ? ' page-tabs--compacta' : ''}`} role="tablist" aria-label={label} style={style}>
      {tabs.map((t) => {
        const Icono = t.icon;
        return (
          <button
            key={t.key} type="button" role="tab" aria-selected={value === t.key} title={t.title}
            className={`admin-tab ${value === t.key ? 'active' : ''}`}
            onClick={() => onChange(t.key)}
          >
            {Icono && <Icono size={17} />}
            {t.label}
          </button>
        );
      })}
    </div>
    </TabsDeslizables>
  );
}
