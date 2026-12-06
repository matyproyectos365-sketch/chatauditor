// Importación de auditorías de Calidad desde una planilla (Excel .xlsx o .csv).
//
// Formato esperado: el de las respuestas del formulario de Calidad (una fila por
// auditoría). Datos de cabecera (operador, fecha, link de Botmaker, canal, DNI…) y
// para cada uno de los 22 criterios una columna con el resultado y la siguiente con
// la observación. Ver casos.xlsx de ejemplo.
//
// Este módulo solo lee y valida; no guarda nada ni llama a la IA.
import { unzipSync, strFromU8 } from 'fflate';
import { AUDIT_CRITERIA } from '../utils/learningFeedback';

// ---------------------------------------------------------------------------
// Lectura de celdas
// ---------------------------------------------------------------------------
export type Cell = string | number | null;

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');

/** Texto de un nodo <si> o <is>: concatena todos los <t> (incluye texto con formato). */
const richText = (xml: string) =>
  Array.from(xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g))
    .map((m) => decodeXml(m[1]))
    .join('');

const colIndex = (ref: string) => {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export const MAX_SHEET_BYTES = 15 * 1024 * 1024;
export const MAX_ROWS = 5000;

/** Lee la primera hoja de un .xlsx y devuelve las filas como matriz de celdas. */
export function readXlsxRows(data: Uint8Array): Cell[][] {
  if (data.byteLength > MAX_SHEET_BYTES) throw new Error('El archivo supera los 15 MB.');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (f) =>
        f.name === 'xl/workbook.xml' ||
        f.name === 'xl/_rels/workbook.xml.rels' ||
        f.name === 'xl/sharedStrings.xml' ||
        /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name)
    });
  } catch {
    throw new Error('No se pudo abrir el archivo: no parece un Excel (.xlsx) válido.');
  }
  const total = Object.values(files).reduce((a, f) => a + f.byteLength, 0);
  if (total > 120 * 1024 * 1024) throw new Error('El contenido del Excel es demasiado grande.');

  // Primera hoja según workbook.xml (no siempre es sheet1.xml).
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = files['xl/workbook.xml'] ? strFromU8(files['xl/workbook.xml']) : '';
  const rels = files['xl/_rels/workbook.xml.rels'] ? strFromU8(files['xl/_rels/workbook.xml.rels']) : '';
  const firstRid = wb.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  if (firstRid) {
    const target = rels.match(new RegExp(`<Relationship\\b[^>]*Id="${firstRid}"[^>]*Target="([^"]+)"`))?.[1]
      || rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${firstRid}"`))?.[1];
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  }
  const sheetBytes = files[sheetPath] || files['xl/worksheets/sheet1.xml'];
  if (!sheetBytes) throw new Error('El Excel no tiene hojas con datos.');

  const shared = files['xl/sharedStrings.xml']
    ? Array.from(strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)).map((m) => richText(m[1]))
    : [];

  const xml = strFromU8(sheetBytes);
  const rows: Cell[][] = [];
  for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    if (rows.length > MAX_ROWS) throw new Error(`La planilla tiene más de ${MAX_ROWS} filas.`);
    const rowNum = Number(rm[1].match(/\br="(\d+)"/)?.[1]) || rows.length + 1;
    const row: Cell[] = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const inner = cm[2] || '';
      const ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1];
      const idx = ref ? colIndex(ref) : row.length;
      const type = attrs.match(/\bt="([^"]+)"/)?.[1] || 'n';
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value: Cell = null;
      if (type === 's') value = v != null ? shared[Number(v)] ?? null : null;
      else if (type === 'inlineStr') value = richText(inner);
      else if (type === 'str' || type === 'e') value = v != null ? decodeXml(v) : null;
      else if (type === 'b') value = v === '1' ? 'VERDADERO' : 'FALSO';
      else if (v != null && v !== '') value = Number(v);
      row[idx] = value;
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = null;
    rows[rowNum - 1] = row;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}

/** CSV con coma o punto y coma (lo detecta en la primera línea), comillas dobles. */
export function readCsvRows(text: string): Cell[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length > MAX_ROWS + 1) throw new Error(`La planilla tiene más de ${MAX_ROWS} filas.`);
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => (c === '' ? null : c)));
}

// ---------------------------------------------------------------------------
// Mapeo de columnas
// ---------------------------------------------------------------------------
export const normHeader = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/** Encabezado de la planilla de Calidad → criterio de AuditIA. */
export const CRITERION_HEADERS: Record<string, string> = {
  RESOLUCION: 'errorCritico.resolucion',
  'REGISTRO EN SISTEMAS': 'errorCritico.registroEnSistemas',
  'GESTION RELACIONADA': 'errorCritico.gestionRelacionada',
  'SALUDO INICIAL': 'errorNoCritico.saludoInicial',
  RESUMEN: 'errorNoCritico.resumen',
  DESPEDIDA: 'errorNoCritico.despedida',
  SLA: 'errorNoCritico.sla',
  PREDISPOSICION: 'profesionalismo.predisposicion',
  'MANEJO DE TRANSACCION': 'profesionalismo.manejoDeTransaccion',
  'MALTRATO AL CLIENTE': 'profesionalismo.maltratoAlCliente',
  CORDIALIDAD: 'profesionalismo.cordialidad',
  ORTOGRAFIA: 'profesionalismo.ortografia',
  'INCITA A LA BAJA': 'profesionalismo.incitaALaBaja',
  'INFORMACION DE PLAZOS Y FACTURACION': 'conocimientoProcesos.informacionPlazosFacturacion',
  'GESTION DE RETENCION': 'conocimientoProcesos.gestionDeRetencion',
  'GESTION DE RESOLUCION': 'conocimientoProcesos.gestionDeResolucion',
  'INFORMACION DE PRODUCTO': 'conocimientoProducto.informacionDeProducto',
  'PRECIO DE PRODUCTO': 'conocimientoProducto.precioDeProducto',
  WEBCALL: 'conocimientoSistemas.webcall',
  CRM: 'conocimientoSistemas.crm',
  INTRANET: 'conocimientoSistemas.intranet',
  WHATSAPP: 'conocimientoSistemas.whatsapp'
};

const META_HEADERS: Record<string, keyof ImportMeta> = {
  'MARCA TEMPORAL': 'marcaTemporal',
  'DIRECCION DE CORREO ELECTRONICO': 'cargadoPor',
  'OPERADOR AUDITADO': 'operador',
  'FECHA DE LA CONVERSACION': 'fecha',
  'HORA DE LA CONVERSACION': 'hora',
  'LINK CONVERSACION': 'link',
  'LINK DE LA CONVERSACION': 'link',
  'CANAL AUDITADO': 'canal',
  'MOTIVO DE AUDITORIA': 'motivo',
  'EMPRESA AUDITORA': 'empresa',
  AUDITOR: 'auditor',
  'DNI CLIENTE': 'dni',
  DNI: 'dni'
};
// Columna opcional con el texto del chat (si viene, no hace falta Botmaker).
const TRANSCRIPT_HEADERS = new Set(['CHAT', 'TRANSCRIPCION', 'TEXTO DEL CHAT', 'CONVERSACION', 'TRANSCRIPCION DEL CHAT']);

export interface ImportMeta {
  marcaTemporal: string;
  cargadoPor: string;
  operador: string;
  fecha: string;
  hora: string;
  link: string;
  canal: string;
  motivo: string;
  empresa: string;
  auditor: string;
  dni: string;
}

export interface ImportRow {
  /** Número de fila en la planilla (1 = encabezado). */
  rowNumber: number;
  meta: ImportMeta;
  transcript: string | null;
  criteria: Record<string, string>;
  observaciones: Record<string, string>;
  referencePec: boolean;
  warnings: string[];
}

export interface ImportProblem {
  rowNumber: number;
  error: string;
}

export interface ParsedImport {
  rows: ImportRow[];
  rejected: ImportProblem[];
  /** Columnas de la planilla que no se usaron. */
  unmappedColumns: string[];
  /** Criterios de AuditIA que no aparecen en la planilla. */
  missingCriteria: string[];
  totalDataRows: number;
}

// ---------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const pad = (n: number) => String(n).padStart(2, '0');

export function excelDateToIso(v: Cell): string {
  if (typeof v === 'number' && Number.isFinite(v) && v > 1) {
    const d = new Date(EXCEL_EPOCH + Math.round(v * 86400) * 1000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v ?? '').trim();
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmy) return `${dmy[3]}-${pad(Number(dmy[2]))}-${pad(Number(dmy[1]))}`;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : s;
}

export function excelTimeToHHMM(v: Cell): string {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const mins = Math.round((v % 1) * 24 * 60);
    return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
  }
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/);
  return m ? `${pad(Number(m[1]))}:${m[2]}` : String(v ?? '').trim();
}

const SLA_VALUES = [
  'Correcto',
  'Tiempo primer respuesta (incorrecta)',
  'Tiempo promedio de respuesta (incorrecta)',
  'Tiempo de cierre por inactividad la sesión (incorrecta)'
];
const NA_ALLOWED = new Set(['errorCritico.gestionRelacionada', 'conocimientoSistemas.whatsapp']);

/** Normaliza el resultado escrito en la planilla. Devuelve null si no se reconoce. */
export function normalizeSheetStatus(criterio: string, raw: Cell): string | null {
  const s = normHeader(raw);
  if (!s) return null;
  if (criterio === 'errorNoCritico.sla') {
    const hit = SLA_VALUES.find((v) => normHeader(v) === s);
    if (hit) return hit;
    if (s.startsWith('TIEMPO PRIMER')) return SLA_VALUES[1];
    if (s.startsWith('TIEMPO PROMEDIO')) return SLA_VALUES[2];
    if (s.includes('INACTIVIDAD')) return SLA_VALUES[3];
    if (s === 'INCORRECTO') return null; // en SLA hay que decir cuál tiempo falló
  }
  if (s === 'CORRECTO' || s === 'OK' || s === 'SI CUMPLE' || s === 'CUMPLE') return 'Correcto';
  if (s === 'INCORRECTO' || s === 'NO CUMPLE') return 'Incorrecto';
  if (s === 'N/A' || s === 'NA' || s === 'NO APLICA' || s === 'N / A') {
    // Si el criterio no admite N/A, se toma como Correcto (no hubo error que marcar).
    return NA_ALLOWED.has(criterio) ? 'N/A' : 'Correcto';
  }
  return null;
}

const LINK_RE = /^https?:\/\/[^\s]+$/i;

/**
 * Convierte las filas de la planilla en auditorías de referencia de Calidad.
 * Nunca descarta en silencio: todo lo que no se puede usar queda en `rejected`,
 * `warnings`, `unmappedColumns` o `missingCriteria`.
 */
export function parseCalidadSheet(rows: Cell[][]): ParsedImport {
  const headerIdx = rows.findIndex((r) => r.some((c) => CRITERION_HEADERS[normHeader(c)]));
  if (headerIdx < 0) {
    throw new Error(
      'No se encontró la fila de encabezados: la planilla tiene que tener columnas como RESOLUCIÓN, SALUDO INICIAL, SLA, etc.'
    );
  }
  const header = rows[headerIdx];
  const critCol: Record<string, number> = {};
  const obsCol: Record<string, number> = {};
  const metaCol: Partial<Record<keyof ImportMeta, number>> = {};
  let transcriptCol = -1;
  const used = new Set<number>();
  header.forEach((h, i) => {
    const n = normHeader(h);
    if (!n) return;
    const crit = CRITERION_HEADERS[n];
    if (crit && critCol[crit] === undefined) {
      critCol[crit] = i;
      used.add(i);
      if (normHeader(header[i + 1]).startsWith('OBSERVACION')) {
        obsCol[crit] = i + 1;
        used.add(i + 1);
      }
      return;
    }
    const meta = META_HEADERS[n];
    if (meta && metaCol[meta] === undefined) {
      metaCol[meta] = i;
      used.add(i);
      return;
    }
    if (TRANSCRIPT_HEADERS.has(n) && transcriptCol < 0) {
      transcriptCol = i;
      used.add(i);
    }
  });
  const unmappedColumns = header
    .map((h, i) => ({ h: String(h ?? '').replace(/\s+/g, ' ').trim(), i }))
    .filter((x) => x.h && !used.has(x.i))
    .map((x) => x.h);
  const missingCriteria = AUDIT_CRITERIA.filter((c) => critCol[c.key] === undefined).map((c) => c.label);
  if (metaCol.link === undefined && transcriptCol < 0) {
    throw new Error('La planilla no tiene la columna "Link conversación" (ni una columna con el texto del chat).');
  }

  const result: ImportRow[] = [];
  const rejected: ImportProblem[] = [];
  const seenLinks = new Map<string, number>();
  let totalDataRows = 0;
  const str = (v: Cell) => (v == null ? '' : String(v)).trim();

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (!row.some((c) => str(c))) continue; // fila vacía
    totalDataRows++;
    const rowNumber = r + 1;
    const get = (k: keyof ImportMeta) => (metaCol[k] !== undefined ? row[metaCol[k]!] : null);
    const meta: ImportMeta = {
      marcaTemporal: (() => {
        const v = get('marcaTemporal');
        if (typeof v === 'number') return `${excelDateToIso(v)} ${excelTimeToHHMM(v)}`;
        return str(v);
      })(),
      cargadoPor: str(get('cargadoPor')).slice(0, 120),
      operador: str(get('operador')).slice(0, 120),
      fecha: excelDateToIso(get('fecha')),
      hora: excelTimeToHHMM(get('hora')),
      link: str(get('link')),
      canal: str(get('canal')).slice(0, 60),
      motivo: str(get('motivo')).slice(0, 120),
      empresa: str(get('empresa')).slice(0, 60),
      auditor: str(get('auditor')).slice(0, 120),
      dni: str(get('dni')).replace(/\D/g, '').slice(0, 11)
    };
    const transcript = transcriptCol >= 0 ? str(row[transcriptCol]).slice(0, 60000) || null : null;
    if (!meta.link && !transcript) {
      rejected.push({ rowNumber, error: 'Sin link de la conversación ni texto del chat.' });
      continue;
    }
    if (meta.link && !LINK_RE.test(meta.link)) {
      rejected.push({ rowNumber, error: `El link no es una URL válida: "${meta.link.slice(0, 80)}".` });
      continue;
    }
    if (meta.link) {
      const prev = seenLinks.get(meta.link);
      if (prev) {
        rejected.push({ rowNumber, error: `Link repetido (ya está en la fila ${prev}).` });
        continue;
      }
      seenLinks.set(meta.link, rowNumber);
    }
    const criteria: Record<string, string> = {};
    const observaciones: Record<string, string> = {};
    const warnings: string[] = [];
    for (const c of AUDIT_CRITERIA) {
      const col = critCol[c.key];
      if (col === undefined) continue;
      const raw = row[col];
      const status = normalizeSheetStatus(c.key, raw);
      if (!str(raw)) {
        warnings.push(`${c.label}: vacío (no se compara).`);
        continue;
      }
      if (!status) {
        warnings.push(`${c.label}: valor no reconocido "${str(raw).slice(0, 60)}" (no se compara).`);
        continue;
      }
      criteria[c.key] = status;
      const obs = obsCol[c.key] !== undefined ? str(row[obsCol[c.key]]) : '';
      if (obs) observaciones[c.key] = obs.slice(0, 1500);
    }
    if (Object.keys(criteria).length === 0) {
      rejected.push({ rowNumber, error: 'Ningún criterio con un resultado válido.' });
      continue;
    }
    const referencePec = AUDIT_CRITERIA.some((c) => c.critical && criteria[c.key] === 'Incorrecto');
    result.push({ rowNumber, meta, transcript, criteria, observaciones, referencePec, warnings });
  }
  return { rows: result, rejected, unmappedColumns, missingCriteria, totalDataRows };
}

/** Detecta el formato por el contenido y lee las filas. */
export function readSheet(fileName: string, data: Uint8Array): Cell[][] {
  const isZip = data[0] === 0x50 && data[1] === 0x4b;
  if (isZip) return readXlsxRows(data);
  if (/\.xls$/i.test(fileName)) {
    throw new Error('El formato .xls (Excel 97-2003) no está soportado: guardá la planilla como .xlsx o .csv.');
  }
  return readCsvRows(new TextDecoder('utf-8').decode(data));
}
