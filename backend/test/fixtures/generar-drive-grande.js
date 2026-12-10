/**
 * Genera un árbol de Drive SIMULADO grande para probar la lectura del padrón con volumen real (2026-12-10).
 *
 *   node test/fixtures/generar-drive-grande.js <salida.json> [guardias=300] [semilla=7]
 *
 * Estructura: Público / Privado / Sin asignar → entidad («Provincia - Entidad N») → carpeta de cada guardia → 3 o 4
 * subcarpetas (Cédula, Contratos, Certificados, Antecedentes) con 5 a 15 archivos cada una. Casos raros incluidos:
 * nombres con tildes y mayúsculas, cédulas mal escritas, carpetas vacías, carpetas y subcarpetas sin acceso (403), carpetas
 * duplicadas, huérfanas, árboles más profundos que el límite, carpetas con más de 600 archivos y una con más de 1000 en la
 * carpeta principal (varias páginas con `pageToken`).
 * También escribe `<salida>.personas.json` con las personas del padrón de prueba (para insertarlas en una empresa de prueba).
 * No llama a Google: solo escribe archivos.
 */
const fs = require('fs');

const salida = process.argv[2];
const N = Number(process.argv[3] || 300);
let semilla = Number(process.argv[4] || 7);
if (!salida) {
  console.error('Falta el archivo de salida');
  process.exit(1);
}
const azar = () => {
  semilla = (semilla * 1664525 + 1013904223) % 4294967296;
  return semilla / 4294967296;
};
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
const elegir = (l) => l[Math.floor(azar() * l.length)];

const APELLIDOS = ['Ñúñez', 'Álvarez', 'Pérez', 'Gómez', 'Chávez', 'Zúñiga', 'Mendoza', 'Salazar', 'Vera', 'Ramírez', 'Díaz', 'Herrera', 'Torres', 'Andrade', 'Benítez', 'Castro', 'Delgado', 'Espinoza', 'Flores', 'Guzmán', 'Ibarra', 'Jaramillo', 'Larrea', 'Mora', 'Naranjo', 'Ortiz', 'Peñafiel', 'Quishpe', 'Rodríguez', 'Sánchez'];
const NOMBRES = ['José', 'María', 'Luis', 'Ana', 'Carlos', 'Diana', 'Jorge', 'Sandra', 'Roberto', 'Lucía', 'Fernando', 'Patricia', 'Andrés', 'Mónica', 'Iván', 'Karen', 'Raúl', 'Eva', 'Marcos', 'Nelly'];
const PROVINCIAS = ['Pichincha', 'Guayas', 'Azuay', 'Manabí', 'El Oro', 'Loja', 'Tungurahua', 'Imbabura', 'Esmeraldas', 'Los Ríos'];
const SUBCARPETAS = ['Cédula', 'Contratos', 'Certificados', 'Antecedentes'];
const ARCHIVOS = {
  Cédula: ['Cedula frente.pdf', 'Cedula reverso.pdf', 'Cédula escaneada.jpg', 'Papeleta de votación.pdf'],
  Contratos: ['Contrato de trabajo.pdf', 'Adenda.pdf', 'Contrato firmado.pdf', 'Acta de entrega.pdf'],
  Certificados: ['Certificado curso vigilancia.pdf', 'Certificado primeros auxilios.pdf', 'Certificado de estudios.pdf', 'Certificado de trabajo.pdf'],
  Antecedentes: ['Antecedentes penales.pdf', 'Certificado de antecedentes.pdf', 'Récord policial.pdf'],
};

const nodos = [];
let contador = 0;
const id = (p) => `${p}${String(++contador).padStart(7, '0')}`;
const fecha = () => new Date(Date.UTC(2026, entre(0, 11), entre(1, 28), entre(0, 23))).toISOString();
const carpeta = (parentId, name, extra = {}) => {
  const n = { id: id('GFOLD'), name, parentId, carpeta: true, modifiedTime: fecha(), ...extra };
  nodos.push(n);
  return n;
};
const archivo = (parentId, name, mimeType = 'application/pdf') => nodos.push({ id: id('GFILE'), name, parentId, carpeta: false, mimeType, modifiedTime: fecha() });

const raiz = 'GRANDEROOT0001';
const pub = carpeta(raiz, 'Público');
const pri = carpeta(raiz, 'Privado');
const sin = carpeta(raiz, 'Sin asignar');
const entidades = [];
for (let i = 0; i < 40; i++) {
  const padre = i % 3 === 0 ? pri : pub;
  entidades.push(carpeta(padre.id, `${elegir(PROVINCIAS)} - EJEMPLO GRANDE Entidad ${i + 1}`));
}

const personas = [];
const digitoVerificador = (c9) => {
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(c9[i]) * (i % 2 === 0 ? 2 : 1);
    if (d > 9) d -= 9;
    suma += d;
  }
  return (10 - (suma % 10)) % 10;
};
const cedula = (i) => {
  const base = `17${String(10000 + i * 7).padStart(7, '0')}`.slice(0, 9);
  return base + digitoVerificador(base);
};

function llenar(padreId, profundidad, maxProf) {
  for (const s of SUBCARPETAS.slice(0, entre(3, 4))) {
    const sub = carpeta(padreId, s);
    const n = entre(5, 15);
    for (let k = 0; k < n; k++) archivo(sub.id, `${elegir(ARCHIVOS[s]).replace('.pdf', '')} ${k + 1}.pdf`);
  }
}

for (let i = 0; i < N; i++) {
  const ap = `${elegir(APELLIDOS)} ${elegir(APELLIDOS)}`;
  const nom = `${elegir(NOMBRES)} ${elegir(NOMBRES)}`;
  const ced = cedula(i);
  const nombre = `EJEMPLO GRANDE ${ap} ${nom} Lote${i}`;
  personas.push({ nombre, cedula: ced });
  const e = elegir(entidades);
  const r = azar();
  let nombreCarpeta = nombre;
  if (r < 0.2) nombreCarpeta = `${nombre} - ${ced}`;
  else if (r < 0.23) nombreCarpeta = `${nombre} - ${ced.slice(0, 9)}`; // cédula mal escrita (9 dígitos)
  else if (r < 0.25) nombreCarpeta = `${nombre} - ${ced}9`; // 11 dígitos
  else if (r < 0.3) nombreCarpeta = nombre.toUpperCase().replace('  ', ' '); // mayúsculas
  else if (r < 0.33) nombreCarpeta = `EJEMPLO GRANDE ${nom} ${ap} Lote${i}`; // orden distinto
  const f = carpeta(e.id, nombreCarpeta);
  // Algunos archivos sueltos en la carpeta principal.
  for (let k = 0; k < entre(0, 3); k++) archivo(f.id, `Hoja de vida ${k + 1}.pdf`);
  if (i % 31 === 7) continue; // carpeta vacía
  if (i % 53 === 11) {
    f.denegado = true; // sin acceso
    continue;
  }
  llenar(f.id, 1, 3);
  if (i % 47 === 5) {
    // Subcarpeta sin acceso.
    const malo = carpeta(f.id, 'Reservado');
    malo.denegado = true;
  }
  if (i % 40 === 3) {
    // Árbol más profundo que el límite (5 niveles).
    let p = f.id;
    for (let d = 1; d <= 5; d++) {
      p = carpeta(p, `Nivel ${d}`).id;
      archivo(p, `Archivo nivel ${d}.pdf`);
    }
  }
  if (i === 20) {
    // Más de 600 archivos en una subcarpeta (se corta).
    const grande = carpeta(f.id, 'Historial');
    for (let k = 0; k < 700; k++) archivo(grande.id, `Registro ${k}.pdf`);
  }
  if (i === 21) {
    // Más de 1000 archivos en la carpeta principal (varias páginas).
    for (let k = 0; k < 2300; k++) archivo(f.id, `Suelto ${k}.pdf`);
  }
}
// Duplicadas (misma persona, otra entidad) y huérfanas.
for (let i = 0; i < 5; i++) {
  const p = personas[i * 13 + 1];
  const d = carpeta(elegir(entidades).id, p.nombre);
  archivo(d.id, 'Cedula duplicada.pdf');
}
for (let i = 0; i < 8; i++) carpeta(sin.id, `Persona Inexistente ${i} ÁÉÍ`);
carpeta(sin.id, 'ÑÚÑEZ  ÁLVAREZ   josé');

fs.writeFileSync(salida, JSON.stringify({ rootId: raiz, nodos }));
fs.writeFileSync(`${salida}.personas.json`, JSON.stringify(personas));
const carpetas = nodos.filter((x) => x.carpeta).length;
console.log(`guardias=${N} entidades=${entidades.length} carpetas=${carpetas} archivos=${nodos.length - carpetas} nodos=${nodos.length}`);
