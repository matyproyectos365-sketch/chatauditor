// Arma planillas .xlsx sintéticas (mismo formato que el formulario de Calidad) para las pruebas.
// Datos inventados: links falsos y DNIs de demo con prefijo 00.
import { strToU8, zipSync } from 'fflate';

export const CALIDAD_HEADER = [
  'Marca temporal', 'Dirección de correo electrónico', 'Operador auditado', 'Fecha de la conversación', 'Hora de la conversación',
  'Link conversación', 'Canal Auditado', 'Motivo de Auditoría', 'Empresa Auditora', 'Auditor', 'Dni cliente',
  'RESOLUCIÓN', 'Observación', '\nREGISTRO EN SISTEMAS', 'Observación', 'GESTIÓN RELACIONADA', 'Observación',
  'SALUDO INICIAL', 'Observación', 'RESUMEN', 'Observación', 'DESPEDIDA', 'Observación', 'SLA', 'Observación',
  'PREDISPOSICIÓN', 'Observación', 'MANEJO DE TRANSACCIÓN', 'Observación', 'MALTRATO AL CLIENTE', 'Observación',
  'CORDIALIDAD', 'Observación', 'ORTOGRAFÍA', 'Observación', 'INCITA A LA BAJA', 'Observación',
  'INFORMACIÓN DE PLAZOS Y FACTURACIÓN', 'Observación', 'GESTIÓN DE RETENCIÓN', 'Observación', 'GESTION DE RESOLUCIÓN', 'Observación',
  'INFORMACIÓN DE PRODUCTO', 'Observación', 'PRECIO DE PRODUCTO', 'Observación', 'WEBCALL', 'Observación', 'CRM', 'Observación',
  'INTRANET', 'Observación', 'WHATSAPP', 'Observación'
];

/** Fila con todos los criterios en Correcto (y Gestión relacionada en N/A), con cambios puntuales. */
export function calidadRow(link: string, overrides: Record<string, string> = {}, extra: { chat?: string } = {}): (string | number | null)[] {
  const row: (string | number | null)[] = [
    46297.6, 'calidad@ejemplo.com', 'Bot - Prueba Operador', 46294, 0.3354, link, 'WhatsApp IN', 'Muestra calidad', 'Agea', 'Calidad Agea', '00123456'
  ];
  for (let i = 11; i < CALIDAD_HEADER.length; i += 2) {
    const h = CALIDAD_HEADER[i];
    const v = overrides[h.trim()] ?? (h === 'GESTIÓN RELACIONADA' ? 'N/A' : 'Correcto');
    row.push(v, overrides[`${h.trim()}:obs`] ?? null);
  }
  if (extra.chat !== undefined) row.push(extra.chat);
  return row;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** .xlsx mínimo válido: textos en sharedStrings (y uno inline), números como números. */
export function buildXlsx(rows: (string | number | null)[][]): Uint8Array {
  const shared: string[] = [];
  const idx = new Map<string, number>();
  const sheetRows = rows
    .map((r, ri) => {
      const cells = r
        .map((v, ci) => {
          if (v === null || v === undefined) return '';
          const ref = `${colName(ci)}${ri + 1}`;
          if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
          if (ci === 2 && ri === 1) return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
          if (!idx.has(v)) {
            idx.set(v, shared.length);
            shared.push(v);
          }
          return `<c r="${ref}" t="s"><v>${idx.get(v)}</v></c>`;
        })
        .join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  const sst = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared
    .map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`)
    .join('')}</sst>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Hoja1" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(rels),
    'xl/sharedStrings.xml': strToU8(sst),
    'xl/worksheets/sheet1.xml': strToU8(sheet)
  });
}
