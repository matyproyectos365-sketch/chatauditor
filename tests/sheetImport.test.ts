// Lectura y validación de la planilla de Calidad (sin base ni IA).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { excelDateToIso, excelTimeToHHMM, normalizeSheetStatus, parseCalidadSheet, readCsvRows, readSheet } from '../src/learning/sheetImport.ts';
import { CALIDAD_HEADER, buildXlsx, calidadRow } from './sheetFixture.ts';

test('lee un .xlsx con el formato del formulario de Calidad y mapea los 22 criterios', () => {
  const xlsx = buildXlsx([
    CALIDAD_HEADER,
    calidadRow('https://go.botmaker.com/#/chats/AAA111', {
      RESOLUCIÓN: 'Incorrecto', 'RESOLUCIÓN:obs': 'No gestionó la baja <solicitada> & cerró',
      SLA: 'Tiempo primer respuesta (incorrecta)', 'SLA:obs': '9 minutos'
    }),
    calidadRow('https://go.botmaker.com/#/chats/BBB222', { ORTOGRAFÍA: 'incorrecto', WHATSAPP: 'N/A' })
  ]);
  const p = parseCalidadSheet(readSheet('casos.xlsx', xlsx));
  assert.equal(p.totalDataRows, 2);
  assert.equal(p.rows.length, 2);
  assert.deepEqual(p.missingCriteria, []);
  assert.deepEqual(p.unmappedColumns, []);
  const [a, b] = p.rows;
  assert.equal(Object.keys(a.criteria).length, 22);
  assert.equal(a.criteria['errorCritico.resolucion'], 'Incorrecto');
  assert.equal(a.observaciones['errorCritico.resolucion'], 'No gestionó la baja <solicitada> & cerró');
  assert.equal(a.criteria['errorNoCritico.sla'], 'Tiempo primer respuesta (incorrecta)');
  assert.equal(a.criteria['errorCritico.registroEnSistemas'], 'Correcto'); // encabezado con salto de línea
  assert.equal(a.criteria['errorCritico.gestionRelacionada'], 'N/A');
  assert.equal(a.referencePec, true);
  assert.equal(b.referencePec, false);
  assert.equal(b.criteria['profesionalismo.ortografia'], 'Incorrecto'); // minúsculas
  assert.equal(b.criteria['conocimientoSistemas.whatsapp'], 'N/A');
  assert.equal(a.meta.link, 'https://go.botmaker.com/#/chats/AAA111');
  assert.equal(a.meta.fecha, '2026-09-29');
  assert.equal(a.meta.marcaTemporal, '2026-10-02 14:24');
  assert.equal(a.meta.hora, '08:03');
  assert.equal(a.meta.dni, '00123456');
  assert.equal(a.meta.operador, 'Bot - Prueba Operador'); // celda inline (fila 2)
  assert.equal(a.rowNumber, 2);
});

test('valida y explica cada fila que no se puede usar', () => {
  const xlsx = buildXlsx([
    ['Planilla exportada el 01/11'], // fila de título antes del encabezado
    CALIDAD_HEADER,
    calidadRow('https://go.botmaker.com/#/chats/OK1', { DESPEDIDA: 'Regular', SLA: 'Incorrecto' }),
    calidadRow('https://go.botmaker.com/#/chats/OK1'),
    calidadRow('no-es-un-link'),
    calidadRow(''),
    [null, null, null],
    calidadRow('https://go.botmaker.com/#/chats/OK2', { 'INFORMACIÓN DE PRODUCTO': 'N/A' })
  ]);
  const p = parseCalidadSheet(readSheet('casos.xlsx', xlsx));
  assert.equal(p.totalDataRows, 5); // la fila vacía no cuenta
  assert.deepEqual(
    p.rejected.map((r) => [r.rowNumber, r.error.split(' ')[0]]),
    [[4, 'Link'], [5, 'El'], [6, 'Sin']]
  );
  assert.match(p.rejected[0].error, /fila 3/);
  const first = p.rows.find((r) => r.rowNumber === 3)!;
  assert.equal(first.criteria['errorNoCritico.despedida'], undefined);
  assert.equal(first.criteria['errorNoCritico.sla'], undefined); // "Incorrecto" en SLA no dice cuál tiempo
  assert.equal(first.warnings.length, 2);
  assert.match(first.warnings.join(' '), /Despedida: valor no reconocido "Regular"/);
  // N/A en un criterio que no lo admite se toma como Correcto (no hubo error que marcar).
  assert.equal(p.rows.find((r) => r.rowNumber === 8)!.criteria['conocimientoProducto.informacionDeProducto'], 'Correcto');
});

test('informa columnas sobrantes, criterios faltantes y acepta una columna "Chat" con el texto', () => {
  const header = [...CALIDAD_HEADER.slice(0, 13), 'Sucursal', 'Chat'];
  const row = [...calidadRow('https://x.test/1').slice(0, 13), 'Centro', 'Cliente: hola\nOperador: buen día'];
  const p = parseCalidadSheet(readSheet('a.xlsx', buildXlsx([header, row])));
  assert.deepEqual(p.unmappedColumns, ['Sucursal']);
  assert.equal(p.missingCriteria.length, 21);
  assert.equal(p.rows[0].transcript, 'Cliente: hola\nOperador: buen día');
});

test('CSV con punto y coma, comillas y saltos de línea dentro de una celda', () => {
  const csv = '﻿Link conversación;RESOLUCIÓN;Observación;SALUDO INICIAL\r\nhttps://x.test/9;Incorrecto;"No dio la baja; dijo ""mañana""\nsegunda línea";Correcto\r\n';
  const rows = readCsvRows(csv);
  assert.deepEqual(rows[1], ['https://x.test/9', 'Incorrecto', 'No dio la baja; dijo "mañana"\nsegunda línea', 'Correcto']);
  const p = parseCalidadSheet(readSheet('a.csv', strToU8(csv)));
  assert.equal(p.rows[0].criteria['errorCritico.resolucion'], 'Incorrecto');
  assert.equal(p.rows[0].criteria['errorNoCritico.saludoInicial'], 'Correcto');
});

test('rechaza archivos que no son planillas de Calidad', () => {
  assert.throws(() => readSheet('a.xls', strToU8('ÐÏ binario viejo')), /\.xls .*no está soportado/);
  assert.throws(() => parseCalidadSheet(readCsvRows('a,b\n1,2')), /No se encontró la fila de encabezados/);
  assert.throws(() => parseCalidadSheet(readCsvRows('RESOLUCIÓN,SLA\nCorrecto,Correcto')), /Link conversación/);
  const notExcel = zipSync({ 'hola.txt': strToU8('x') });
  assert.throws(() => readSheet('a.xlsx', notExcel), /no tiene hojas/);
});

test('conversión de fechas, horas y resultados', () => {
  assert.equal(excelDateToIso(46294), '2026-09-29');
  assert.equal(excelDateToIso('29/9/2026'), '2026-09-29');
  assert.equal(excelTimeToHHMM(0.3354), '08:03');
  assert.equal(excelTimeToHHMM('8:20:00'), '08:20');
  assert.equal(normalizeSheetStatus('errorNoCritico.sla', 'tiempo promedio de respuesta (incorrecta)'), 'Tiempo promedio de respuesta (incorrecta)');
  assert.equal(normalizeSheetStatus('errorCritico.gestionRelacionada', 'No aplica'), 'N/A');
  assert.equal(normalizeSheetStatus('errorCritico.resolucion', 'quizás'), null);
});
