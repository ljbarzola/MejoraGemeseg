import { useState } from 'react';
import { avisoCorreo } from '../../utils/validacionDatos';
import './padron/ficha-persona.css';

interface Valores {
  apellidos: string;
  nombres: string;
  cedula: string;
  correo: string;
}

interface Props extends Valores {
  correoRequerido?: boolean;
  onChange: (patch: Partial<Valores>) => void;
}

// Identidad de la persona. No depende de los campos configurables: cédula,
// apellidos, nombres y correo de contacto tienen que verse siempre.
export default function CamposIdentidad({
  apellidos,
  nombres,
  cedula,
  correo,
  correoRequerido,
  onChange,
}: Props) {
  // El mensaje sale al salir del campo y queda marcado en el propio campo; escribir de nuevo lo oculta hasta la próxima salida.
  const [correoRevisado, setCorreoRevisado] = useState(false);
  return (
    <>
      <div className="form-group">
        <label>Apellidos</label>
        <input
          value={apellidos}
          onChange={(e) => onChange({ apellidos: e.target.value })}
        />
      </div>
      <div className="form-group">
        <label>Nombres</label>
        <input
          value={nombres}
          onChange={(e) => onChange({ nombres: e.target.value })}
        />
      </div>
      <div className="form-group">
        <label>Cédula o documento</label>
        <input
          placeholder="Cédula, pasaporte u otro documento"
          value={cedula}
          onChange={(e) => onChange({ cedula: e.target.value })}
        />
      </div>
      <div className="form-group">
        <label>
          Correo de contacto
          {correoRequerido && <span style={{ color: '#c53030', marginLeft: '4px' }}>*</span>}
        </label>
        <input
          id="identidad-correo"
          type="email"
          inputMode="email"
          value={correo}
          onChange={(e) => { setCorreoRevisado(false); onChange({ correo: e.target.value }); }}
          onBlur={() => setCorreoRevisado(true)}
          aria-invalid={correoRevisado && !!avisoCorreo(correo)}
          aria-describedby={correoRevisado && avisoCorreo(correo) ? 'identidad-correo-error' : undefined}
        />
        {correoRevisado && avisoCorreo(correo) && <span id="identidad-correo-error" role="alert" className="ficha-error-campo">{avisoCorreo(correo)}</span>}
      </div>
    </>
  );
}
