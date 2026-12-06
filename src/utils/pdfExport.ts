import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ChatAudit } from '../types';
import { parseChatTranscript, detectOperatorFromTranscript } from './chatParser';
import { downloadBlob } from './fileDownload';
import { maskDniForDisplay } from './piiMask';

export interface PdfSectionScores {
  crit: number;
  noCrit: number;
  prof: number;
  proc: number;
  prod: number;
  sist: number;
  hasCriticalError: boolean;
}

export interface PdfCriterionRow {
  name: string;
  section: string;
  item: {
    status: string;
    observacion: string;
  };
}

export interface GeneratedPdfResult {
  filename: string;
  blobUrl: string;
  blob: Blob;
}

function safeText(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  const str = String(val)
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2192/g, '->')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/[\uD800-\uDFFF]/g, '');
  return str.trim() ? str : fallback;
}

function safeRate(val: unknown): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return Math.max(0, Math.min(1, n));
}

function runAutoTable(pdfDoc: jsPDF, opts: any) {
  if (typeof autoTable === 'function') {
    autoTable(pdfDoc, opts);
  } else if (autoTable && typeof (autoTable as any).default === 'function') {
    (autoTable as any).default(pdfDoc, opts);
  } else if (typeof (pdfDoc as any).autoTable === 'function') {
    (pdfDoc as any).autoTable(opts);
  }
}

function getLastTableY(pdfDoc: jsPDF, fallback: number): number {
  const last = (pdfDoc as any).lastAutoTable;
  return last && typeof last.finalY === 'number' ? last.finalY : fallback;
}

export function buildAuditPDF(
  audit: ChatAudit,
  sectionScores: PdfSectionScores,
  allCriteria: PdfCriterionRow[]
): { doc: jsPDF; filename: string } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const safeCriteria = (allCriteria || []).map((c) => ({
    name: safeText(c?.name, 'Criterio'),
    section: safeText(c?.section, 'General'),
    item: {
      status: safeText(c?.item?.status, 'Correcto'),
      observacion: safeText(c?.item?.observacion, '')
    }
  }));

  const activeCriteria = safeCriteria.filter((c) => c.item.status !== 'N/A');
  const correctCount = activeCriteria.filter((c) => c.item.status === 'Correcto').length;
  const normalizedScore = safeRate(audit?.overallScore);
  const scorePct = (normalizedScore * 100).toFixed(1);
  const hasCriticalError = Boolean(sectionScores?.hasCriticalError);
  const isApproved = !hasCriticalError && normalizedScore >= 0.85;

  // =========================================================================
  // 1. HEADER BANNER
  // =========================================================================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setFillColor(30, 64, 175);
  doc.rect(0, 34, pageWidth, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('AUDITORIA OPERADOR EN BOT (SOLICITUD DE BAJA)', margin, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text('Reporte Oficial de Calidad - Gestiones BO de Chat', margin, 21);

  const generatedAt = new Date().toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  doc.setFontSize(8);
  doc.text(`Emitido: ${generatedAt}`, pageWidth - margin, 14, { align: 'right' });
  doc.text(
    `Canal: ${safeText(audit?.canalAuditado, 'N/A')}`,
    pageWidth - margin,
    21,
    { align: 'right' }
  );

  // =========================================================================
  // 2. METADATA CARD (LEFT) + FINAL SCORE KPI CARD (RIGHT)
  // =========================================================================
  const topY = 42;
  const cardHeight = 52;
  const scoreCardWidth = 54;
  const metaCardWidth = contentWidth - scoreCardWidth - 5;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.4);
  doc.roundedRect(margin, topY, metaCardWidth, cardHeight, 2.5, 2.5, 'FD');

  doc.setTextColor(30, 64, 175);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('DATOS DEL OPERADOR Y CONVERSACION', margin + 4, topY + 6.5);

  doc.setDrawColor(226, 232, 240);
  doc.line(margin + 4, topY + 8.5, margin + metaCardWidth - 4, topY + 8.5);

  const drawMetaField = (label: string, val: unknown, x: number, y: number, maxW: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label, x, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const lines = doc.splitTextToSize(safeText(val, 'N/A'), maxW);
    const clipped = Array.isArray(lines) && lines[0] ? String(lines[0]) : 'N/A';
    doc.text(clipped, x, y + 4);
  };

  const col1X = margin + 4;
  const col2X = margin + metaCardWidth / 2 + 2;
  const colMaxW = metaCardWidth / 2 - 7;

  drawMetaField('Operador auditado', audit?.operadorAuditado, col1X, topY + 14, colMaxW);
  drawMetaField('DNI Cliente', maskDniForDisplay(audit?.dniCliente) || 'No especificado', col2X, topY + 14, colMaxW);

  drawMetaField(
    'Fecha y hora del chat',
    `${safeText(audit?.fechaConversacion, 'N/A')} ${safeText(audit?.horaConversacion, '')}`.trim(),
    col1X,
    topY + 24.5,
    colMaxW
  );
  drawMetaField('Canal auditado', audit?.canalAuditado, col2X, topY + 24.5, colMaxW);

  drawMetaField('Motivo de auditoria', audit?.motivoAuditoria, col1X, topY + 35, colMaxW);
  drawMetaField(
    'Empresa / Auditor',
    `${safeText(audit?.empresaAuditora, 'N/A')} - ${safeText(audit?.auditor, 'N/A')}`,
    col2X,
    topY + 35,
    colMaxW
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('Link conversacion:', col1X, topY + 46);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 64, 175);
  const linkLines = doc.splitTextToSize(
    safeText(audit?.linkConversacion, 'Sin enlace registrado'),
    metaCardWidth - 32
  );
  doc.text(
    Array.isArray(linkLines) && linkLines[0] ? String(linkLines[0]) : 'Sin enlace registrado',
    col1X + 25,
    topY + 46
  );

  // KPI Score Card (Right)
  const scoreX = margin + metaCardWidth + 5;
  if (isApproved) {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(16, 185, 129);
  } else {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(239, 68, 68);
  }
  doc.setLineWidth(0.6);
  doc.roundedRect(scoreX, topY, scoreCardWidth, cardHeight, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('PUNTAJE FINAL', scoreX + scoreCardWidth / 2, topY + 7, { align: 'center' });

  doc.setFontSize(22);
  if (isApproved) {
    doc.setTextColor(21, 128, 61);
  } else {
    doc.setTextColor(185, 28, 28);
  }
  doc.text(`${scorePct}%`, scoreX + scoreCardWidth / 2, topY + 21, { align: 'center' });

  const statusText = hasCriticalError
    ? 'REPROBADO (PEC)'
    : normalizedScore >= 0.85
      ? 'APROBADO (>=85%)'
      : 'BAJO OBJETIVO (<85%)';
  doc.setFontSize(7.5);
  doc.text(statusText, scoreX + scoreCardWidth / 2, topY + 28, { align: 'center' });

  // Mini progress bar inside KPI card
  const barX = scoreX + 6;
  const barY = topY + 33;
  const barW = scoreCardWidth - 12;
  doc.setFillColor(226, 232, 240);
  doc.roundedRect(barX, barY, barW, 3, 1.5, 1.5, 'F');
  const fillW = Math.max(2, Math.min(barW, barW * normalizedScore));
  if (isApproved) {
    doc.setFillColor(22, 163, 74);
  } else {
    doc.setFillColor(220, 38, 38);
  }
  doc.roundedRect(barX, barY, fillW, 3, 1.5, 1.5, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${correctCount} / ${activeCriteria.length} criterios OK`,
    scoreX + scoreCardWidth / 2,
    topY + 43,
    { align: 'center' }
  );
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('Meta Calidad: 85.0%', scoreX + scoreCardWidth / 2, topY + 48, { align: 'center' });

  // =========================================================================
  // 3. BLOCK SUMMARY STRIP
  // =========================================================================
  const stripY = topY + cardHeight + 5;
  const blocks = [
    { label: 'Error Critico', val: safeRate(sectionScores?.crit) },
    { label: 'No Critico / SLA', val: safeRate(sectionScores?.noCrit) },
    { label: 'Profesionalismo', val: safeRate(sectionScores?.prof) },
    { label: 'Procesos', val: safeRate(sectionScores?.proc) },
    { label: 'Producto', val: safeRate(sectionScores?.prod) },
    { label: 'Sistemas', val: safeRate(sectionScores?.sist) }
  ];
  const blockW = (contentWidth - 5 * 2.5) / 6;

  blocks.forEach((b, idx) => {
    const bx = margin + idx * (blockW + 2.5);
    const pct = Math.round(b.val * 100);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, stripY, blockW, 13, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(b.label, bx + blockW / 2, stripY + 4.5, { align: 'center' });

    doc.setFontSize(9.5);
    if (pct >= 85) {
      doc.setTextColor(21, 128, 61);
    } else if (pct >= 70) {
      doc.setTextColor(180, 83, 9);
    } else {
      doc.setTextColor(185, 28, 28);
    }
    doc.text(`${pct}%`, bx + blockW / 2, stripY + 10.5, { align: 'center' });
  });

  // =========================================================================
  // 3B. CRITICAL IN SYSTEMS & MONTHLY CHURN STRIP
  // =========================================================================
  const churnY = stripY + 16;
  const tuvoCriticoLabel = audit?.tuvoCritico || (hasCriticalError ? 'Si' : 'No');
  const figuraSistLabel = audit?.figuraEnSistemas || 'Si';
  const riesgoLabel = audit?.riesgoChurn || 'Bajo';
  const totalMes = typeof audit?.clientesEnElMes === 'number' ? audit.clientesEnElMes : 1;
  const perdidosMes =
    typeof audit?.clientesPerdidosMes === 'number'
      ? audit.clientesPerdidosMes
      : audit?.clientePerdido || riesgoLabel === 'Baja Confirmada'
        ? 1
        : 0;
  const churnPct =
    typeof audit?.churnRatePct === 'number'
      ? audit.churnRatePct
      : totalMes > 0
        ? Math.round((perdidosMes / totalMes) * 1000) / 10
        : 0;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, churnY, contentWidth, 12, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  const churnCols = [
    `Critico: ${safeText(tuvoCriticoLabel)} (Sistemas: ${safeText(figuraSistLabel)})`,
    `Riesgo Churn: ${safeText(riesgoLabel)}`,
    `Clientes Mes: ${totalMes}`,
    `Perdidos Mes: ${perdidosMes}`,
    `% Churn Auditoria: ${churnPct.toFixed(1)}%`
  ];
  const colStep = contentWidth / churnCols.length;
  churnCols.forEach((txt, idx) => {
    doc.text(txt, margin + idx * colStep + colStep / 2, churnY + 7.5, { align: 'center' });
  });

  // =========================================================================
  // 4. 22 FORM CRITERIA & AI OBSERVATIONS TABLE
  // =========================================================================
  let currentY = churnY + 17;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('EVALUACION DETALLADA DEL FORMULARIO Y OBSERVACIONES', margin, currentY);

  runAutoTable(doc, {
    startY: currentY + 3,
    margin: { left: margin, right: margin },
    head: [['Bloque', 'Criterio Evaluado', 'Estado', 'Observacion (IA / Auditor)']],
    body: safeCriteria.map((c) => [
      c.section,
      c.name,
      c.item.status,
      c.item.observacion || 'Sin observaciones registradas.'
    ]),
    headStyles: {
      fillColor: [30, 64, 175],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    styles: {
      fontSize: 7.5,
      cellPadding: 2.3,
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      textColor: [30, 41, 59],
      valign: 'middle'
    },
    columnStyles: {
      0: { cellWidth: 34, fontStyle: 'bold', textColor: [71, 85, 105] },
      1: { cellWidth: 40, fontStyle: 'bold' },
      2: { cellWidth: 30, fontStyle: 'bold', halign: 'center' },
      3: { cellWidth: 'auto' }
    },
    didParseCell: (data: any) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = String(data.cell.raw || '');
        if (val === 'Correcto') {
          data.cell.styles.fillColor = [236, 253, 245];
          data.cell.styles.textColor = [21, 128, 61];
        } else if (val === 'N/A') {
          data.cell.styles.fillColor = [241, 245, 249];
          data.cell.styles.textColor = [100, 116, 139];
        } else {
          data.cell.styles.fillColor = [254, 242, 242];
          data.cell.styles.textColor = [185, 28, 28];
        }
      }
    }
  });

  // =========================================================================
  // 5. QA RETENTION REPORT, COACHING, SYSTEMS, GLOSSARY & SENTIMENT
  // =========================================================================
  const coachingStrengths = Array.isArray(audit?.coaching?.strengths) ? audit.coaching!.strengths : [];
  const coachingWeaknesses = Array.isArray(audit?.coaching?.weaknesses) ? audit.coaching!.weaknesses : [];
  const coachingActions = Array.isArray(audit?.coaching?.actionItems) ? audit.coaching!.actionItems : [];
  const hasCoaching = Boolean(
    audit?.coaching &&
      (audit.coaching.summary ||
        coachingStrengths.length > 0 ||
        coachingWeaknesses.length > 0 ||
        coachingActions.length > 0)
  );

  const glossaryInconsistencies = Array.isArray(audit?.glossaryAnalysis?.inconsistencies)
    ? audit.glossaryAnalysis!.inconsistencies
    : [];
  const hasGlossary = Boolean(
    audit?.glossaryAnalysis &&
      (audit.glossaryAnalysis.summary || glossaryInconsistencies.length > 0)
  );

  const sentimentTimeline = Array.isArray(audit?.sentimentTimeline) ? audit.sentimentTimeline! : [];
  const hasTimeline = sentimentTimeline.length > 0;

  const crossDiscrepancies = Array.isArray(audit?.systemCrossCheck?.discrepancies)
    ? audit.systemCrossCheck!.discrepancies
    : [];
  const crossSources = Array.isArray(audit?.systemCrossCheck?.sourcesAnalyzed)
    ? audit.systemCrossCheck!.sourcesAnalyzed
    : [];
  const hasSystemCrossCheck = Boolean(
    audit?.systemCrossCheck && (crossDiscrepancies.length > 0 || crossSources.length > 1)
  );

  const hasQaReport = Boolean(audit?.qaReport);

  if (hasQaReport || hasCoaching || hasGlossary || hasTimeline || hasSystemCrossCheck) {
    doc.addPage();
    currentY = 18;

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 14, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('DICTAMEN QA DE RETENCION, PROMOCIONES Y ANALISIS IA', margin, 9.5);

    if (hasQaReport && audit.qaReport) {
      const qa = audit.qaReport;
      const qaErrors = Array.isArray(qa.evaluacionGlosario?.erroresDetectados)
        ? qa.evaluacionGlosario.erroresDetectados
        : [];

      doc.setTextColor(30, 64, 175);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text('Dictamen Senior QA - Base de Promociones 01.10.2026 y Glosario BOT', margin, currentY + 3);

      const qaRows: string[][] = [
        ['1. Resumen de la Gestion', safeText(qa.resumenGestion, 'N/A')],
        [
          '2. Auditoria de Promociones',
          safeText(
            `Canal/Base: ${qa.auditoriaPromociones?.canalBaseAplicada || 'N/A'} | Perfil: ${qa.auditoriaPromociones?.perfilClienteDetectado || 'N/A'}\nPromocion ofrecida: ${qa.auditoriaPromociones?.promocionOfrecida || 'N/A'}\nEstado segun base: ${qa.auditoriaPromociones?.estadoSegunBase || 'No aplica'}\nJustificacion: ${qa.auditoriaPromociones?.justificacion || ''}`
          )
        ],
        [
          '3. Evaluacion Glosario BOT',
          safeText(
            `Impacto general: ${qa.evaluacionGlosario?.tipoImpactoGeneral || 'Cumple'}\n${
              qaErrors.length > 0
                ? qaErrors
                    .map(
                      (e, idx) =>
                        `${idx + 1}. ${e?.nombreExactoError || 'Error'} [${e?.tipoImpacto || ''}${e?.puntajeDescontado ? ` - ${e.puntajeDescontado}` : ''}]: "${e?.fragmentoEvidencia || ''}" - ${e?.justificacionGlosario || ''}`
                    )
                    .join('\n')
                : 'Sin errores detectados segun el Glosario de Calidad BOT.'
            }`
          )
        ],
        [
          '4. Dictamen Final',
          safeText(`${qa.dictamenFinal || ''}\n${qa.justificacionDictamen || ''}`)
        ]
      ];

      runAutoTable(doc, {
        startY: currentY + 6,
        margin: { left: margin, right: margin },
        head: [['Seccion Obligatoria QA', 'Detalle y Evidencia Documental']],
        body: qaRows,
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 8.5 },
        styles: { fontSize: 7.8, cellPadding: 2.8, lineColor: [226, 232, 240], lineWidth: 0.2 },
        columnStyles: {
          0: { cellWidth: 44, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [15, 23, 42] },
          1: { cellWidth: 'auto', textColor: [30, 41, 59] }
        }
      });

      currentY = getLastTableY(doc, currentY + 55) + 10;
    }

    if (hasCoaching && audit.coaching) {
      if (currentY > pageHeight - 60) {
        doc.addPage();
        currentY = 20;
      }

      doc.setTextColor(30, 64, 175);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text('Observaciones Generales y Coaching de la IA', margin, currentY + 3);

      const coachingRows: string[][] = [];
      if (audit.coaching.summary) {
        coachingRows.push(['Resumen Ejecutivo IA', safeText(audit.coaching.summary)]);
      }
      if (coachingStrengths.length > 0) {
        coachingRows.push([
          'Fortalezas Detectadas',
          coachingStrengths.map((s) => `- ${safeText(s)}`).join('\n')
        ]);
      }
      if (coachingWeaknesses.length > 0) {
        coachingRows.push([
          'Oportunidades de Mejora',
          coachingWeaknesses.map((w) => `- ${safeText(w)}`).join('\n')
        ]);
      }
      if (coachingActions.length > 0) {
        coachingRows.push([
          'Plan de Accion Recomendado',
          coachingActions.map((a) => `- ${safeText(a)}`).join('\n')
        ]);
      }

      runAutoTable(doc, {
        startY: currentY + 6,
        margin: { left: margin, right: margin },
        head: [['Dimension de Coaching', 'Detalle y Recomendaciones de la IA']],
        body: coachingRows,
        headStyles: { fillColor: [30, 64, 175], textColor: [255, 255, 255], fontSize: 8.5 },
        styles: { fontSize: 8, cellPadding: 3, lineColor: [226, 232, 240], lineWidth: 0.2 },
        columnStyles: {
          0: { cellWidth: 46, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [15, 23, 42] },
          1: { cellWidth: 'auto', textColor: [30, 41, 59] }
        }
      });

      currentY = getLastTableY(doc, currentY + 40) + 10;
    }

    if (hasSystemCrossCheck && audit.systemCrossCheck) {
      if (currentY > pageHeight - 60) {
        doc.addPage();
        currentY = 20;
      }

      doc.setTextColor(30, 64, 175);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text('Cruce Multi-Sistema (Botmaker + CRMs)', margin, currentY);
      currentY += 5;

      if (audit.systemCrossCheck.summary) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        const crossLines = doc.splitTextToSize(safeText(audit.systemCrossCheck.summary), contentWidth);
        doc.text(crossLines, margin, currentY);
        currentY += crossLines.length * 4.2 + 3;
      }

      if (crossDiscrepancies.length > 0) {
        runAutoTable(doc, {
          startY: currentY,
          margin: { left: margin, right: margin },
          head: [['Sistema', 'Criterio', 'Severidad', 'Hallazgo', 'Sistema vs Chat']],
          body: crossDiscrepancies.map((d) => [
            safeText(d?.system),
            safeText(d?.criterionRelated),
            safeText(d?.severity),
            safeText(d?.finding),
            safeText(`Sistema: ${d?.expectedFromSystem || '-'} / Chat: ${d?.reportedInChat || '-'}`)
          ]),
          headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 8 },
          styles: { fontSize: 7.5, cellPadding: 2.5, lineColor: [226, 232, 240], lineWidth: 0.2 },
          columnStyles: {
            0: { cellWidth: 24, fontStyle: 'bold' },
            1: { cellWidth: 28 },
            2: { cellWidth: 20, fontStyle: 'bold', halign: 'center' },
            3: { cellWidth: 46 },
            4: { cellWidth: 'auto' }
          }
        });
        currentY = getLastTableY(doc, currentY + 30) + 10;
      }
    }

    if (hasGlossary && audit.glossaryAnalysis) {
      if (currentY > pageHeight - 60) {
        doc.addPage();
        currentY = 20;
      }

      doc.setTextColor(30, 64, 175);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text('Cumplimiento de Glosario y Politicas BO', margin, currentY);
      currentY += 5;

      if (audit.glossaryAnalysis.summary) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        const summaryLines = doc.splitTextToSize(safeText(audit.glossaryAnalysis.summary), contentWidth);
        doc.text(summaryLines, margin, currentY);
        currentY += summaryLines.length * 4.2 + 3;
      }

      if (glossaryInconsistencies.length > 0) {
        runAutoTable(doc, {
          startY: currentY,
          margin: { left: margin, right: margin },
          head: [['Termino / Politica', 'Severidad', 'Detectado en el Chat', 'Explicacion IA']],
          body: glossaryInconsistencies.map((inc) => [
            safeText(inc?.term),
            safeText(inc?.severity),
            safeText(inc?.detectedUsage),
            safeText(inc?.explanation)
          ]),
          headStyles: { fillColor: [185, 28, 28], textColor: [255, 255, 255], fontSize: 8 },
          styles: { fontSize: 7.5, cellPadding: 2.5, lineColor: [226, 232, 240], lineWidth: 0.2 },
          columnStyles: {
            0: { cellWidth: 35, fontStyle: 'bold' },
            1: { cellWidth: 22, fontStyle: 'bold', halign: 'center' },
            2: { cellWidth: 48 },
            3: { cellWidth: 'auto' }
          }
        });
        currentY = getLastTableY(doc, currentY + 30) + 10;
      }
    }

    if (hasTimeline) {
      if (currentY > pageHeight - 55) {
        doc.addPage();
        currentY = 20;
      }

      doc.setTextColor(30, 64, 175);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text('Evolucion de Sentimiento en el Chat', margin, currentY);

      runAutoTable(doc, {
        startY: currentY + 3,
        margin: { left: margin, right: margin },
        head: [['Hora', 'Animo Cliente', 'Trato Operador', 'Resumen del Momento']],
        body: sentimentTimeline.map((seg) => [
          safeText(seg?.timestamp, '-'),
          `${seg?.customerMood ?? '-'} / 5`,
          `${seg?.operatorSentiment ?? '-'} / 5`,
          safeText(seg?.shortSummary)
        ]),
        headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontSize: 8 },
        styles: { fontSize: 7.5, cellPadding: 2.5, lineColor: [226, 232, 240], lineWidth: 0.2 },
        columnStyles: {
          0: { cellWidth: 20, fontStyle: 'bold', halign: 'center' },
          1: { cellWidth: 26, halign: 'center' },
          2: { cellWidth: 28, halign: 'center' },
          3: { cellWidth: 'auto' }
        }
      });
    }
  }

  // =========================================================================
  // 6. FULL CHAT TRANSCRIPT
  // =========================================================================
  if (audit?.transcribedText && String(audit.transcribedText).trim()) {
    doc.addPage();
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 14, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('HISTORIAL DE CONVERSACION AUDITADA', margin, 9.5);

    const detectedOp = detectOperatorFromTranscript(String(audit.transcribedText));
    const managingOperator = safeText(detectedOp || audit?.operadorAuditado, 'Operador');
    const parsedLines = parseChatTranscript(String(audit.transcribedText), managingOperator).map((m) => [
      safeText(m.timestamp, '-'),
      m.speaker === 'Operador' || m.speaker === 'Sistema' ? managingOperator : safeText(m.speaker, 'Chat'),
      safeText(m.text)
    ]);

    runAutoTable(doc, {
      startY: 20,
      margin: { left: margin, right: margin },
      head: [['Hora', 'Interlocutor', 'Mensaje']],
      body: parsedLines.length > 0 ? parsedLines : [['-', managingOperator, safeText(audit.transcribedText)]],
      headStyles: { fillColor: [30, 64, 175], textColor: [255, 255, 255], fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.5, lineColor: [226, 232, 240], lineWidth: 0.2 },
      columnStyles: {
        0: { cellWidth: 18, halign: 'center', font: 'courier' },
        1: { cellWidth: 34, fontStyle: 'bold' },
        2: { cellWidth: 'auto' }
      },
      didParseCell: (data: any) => {
        if (data.section === 'body' && data.column.index === 1) {
          const spk = String(data.cell.raw || '');
          if (spk === managingOperator || spk === 'Operador') {
            data.cell.styles.textColor = [30, 64, 175];
          } else if (spk === 'Cliente') {
            data.cell.styles.textColor = [21, 128, 61];
          } else if (spk === 'Bot') {
            data.cell.styles.textColor = [71, 85, 105];
          }
        }
      }
    });
  }

  // =========================================================================
  // 7. FOOTER ON ALL PAGES
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      safeText(`AuditIA BO - ${audit?.operadorAuditado || 'Operador'} - DNI ${maskDniForDisplay(audit?.dniCliente) || 'N/A'}`),
      margin,
      pageHeight - 7
    );
    doc.text(`Pagina ${i} de ${totalPages}`, pageWidth - margin, pageHeight - 7, { align: 'right' });
  }

  const safeOp = safeText(audit?.operadorAuditado, 'operador')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase();
  // El DNI no va en el nombre del archivo (dato personal); se usa la hora.
  const safeTime = safeText(audit?.horaConversacion, '').replace(/[^0-9]+/g, '');
  const safeDate = safeText(audit?.fechaConversacion, 'hoy').replace(/[^0-9-]+/g, '');
  const filename = `auditoria_${safeOp || 'operador'}_${safeDate || 'hoy'}${safeTime ? `_${safeTime}` : ''}.pdf`;

  return { doc, filename };
}

export function generateAuditPDF(
  audit: ChatAudit,
  sectionScores: PdfSectionScores,
  allCriteria: PdfCriterionRow[],
  options?: { keepUrlAlive?: boolean }
): GeneratedPdfResult {
  const { doc, filename } = buildAuditPDF(audit, sectionScores, allCriteria);
  const pdfArrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([pdfArrayBuffer], { type: 'application/pdf' });
  const blobUrl = downloadBlob(blob, filename, { keepUrlAlive: options?.keepUrlAlive });
  return { filename, blobUrl, blob };
}

const safeCriterion = (c: any): { status: string; observacion: string } => ({
  status: c?.status || 'Correcto',
  observacion: c?.observacion || ''
});

export function exportChatAuditPDF(
  audit: ChatAudit,
  options?: { keepUrlAlive?: boolean }
): GeneratedPdfResult {
  const rate = (items: Array<{ status: string }>) => {
    const active = items.filter((i) => i && i.status !== 'N/A');
    if (active.length === 0) return 1;
    return active.filter((i) => i.status === 'Correcto').length / active.length;
  };

  const ec = audit?.errorCritico || ({} as any);
  const enc = audit?.errorNoCritico || ({} as any);
  const prof = audit?.profesionalismo || ({} as any);
  const proc = audit?.conocimientoProcesos || ({} as any);
  const prod = audit?.conocimientoProducto || ({} as any);
  const sist = audit?.conocimientoSistemas || ({} as any);

  const critItems = [
    safeCriterion(ec.resolucion),
    safeCriterion(ec.registroEnSistemas),
    safeCriterion(ec.gestionRelacionada),
    safeCriterion(prof.maltratoAlCliente)
  ];
  const noCritItems = [
    safeCriterion(enc.saludoInicial),
    safeCriterion(enc.resumen),
    safeCriterion(enc.despedida),
    safeCriterion(enc.sla)
  ];
  const profItems = [
    safeCriterion(prof.predisposicion),
    safeCriterion(prof.manejoDeTransaccion),
    safeCriterion(prof.cordialidad),
    safeCriterion(prof.ortografia),
    safeCriterion(prof.incitaALaBaja)
  ];
  const procItems = [
    safeCriterion(proc.informacionPlazosFacturacion),
    safeCriterion(proc.gestionDeRetencion),
    safeCriterion(proc.gestionDeResolucion)
  ];
  const prodItems = [
    safeCriterion(prod.informacionDeProducto),
    safeCriterion(prod.precioDeProducto)
  ];
  const sistItems = [
    safeCriterion(sist.webcall),
    safeCriterion(sist.crm),
    safeCriterion(sist.whatsapp),
    safeCriterion(sist.intranet)
  ];

  const scores: PdfSectionScores = {
    crit: rate(critItems),
    noCrit: rate(noCritItems),
    prof: rate(profItems),
    proc: rate(procItems),
    prod: rate(prodItems),
    sist: rate(sistItems),
    hasCriticalError: critItems.some((i) => i.status === 'Incorrecto')
  };

  const criteria: PdfCriterionRow[] = [
    { name: 'RESOLUCION', section: 'PRECISION ERROR CRITICO', item: safeCriterion(ec.resolucion) },
    { name: 'REGISTRO EN SISTEMAS', section: 'PRECISION ERROR CRITICO', item: safeCriterion(ec.registroEnSistemas) },
    { name: 'GESTION RELACIONADA', section: 'PRECISION ERROR CRITICO', item: safeCriterion(ec.gestionRelacionada) },
    { name: 'SALUDO INICIAL', section: 'PRECISION ERROR NO CRITICO', item: safeCriterion(enc.saludoInicial) },
    { name: 'RESUMEN', section: 'PRECISION ERROR NO CRITICO', item: safeCriterion(enc.resumen) },
    { name: 'DESPEDIDA', section: 'PRECISION ERROR NO CRITICO', item: safeCriterion(enc.despedida) },
    { name: 'SLA', section: 'PRECISION ERROR NO CRITICO', item: safeCriterion(enc.sla) },
    { name: 'PREDISPOSICION', section: 'PROFESIONALISMO', item: safeCriterion(prof.predisposicion) },
    { name: 'MANEJO DE TRANSACCION', section: 'PROFESIONALISMO', item: safeCriterion(prof.manejoDeTransaccion) },
    { name: 'MALTRATO AL CLIENTE', section: 'PROFESIONALISMO', item: safeCriterion(prof.maltratoAlCliente) },
    { name: 'CORDIALIDAD', section: 'PROFESIONALISMO', item: safeCriterion(prof.cordialidad) },
    { name: 'ORTOGRAFIA', section: 'PROFESIONALISMO', item: safeCriterion(prof.ortografia) },
    { name: 'INCITA A LA BAJA', section: 'PROFESIONALISMO', item: safeCriterion(prof.incitaALaBaja) },
    { name: 'INFORMACION DE PLAZOS Y FACTURACION', section: 'CONOCIMIENTO DE PROCESOS', item: safeCriterion(proc.informacionPlazosFacturacion) },
    { name: 'GESTION DE RETENCION', section: 'CONOCIMIENTO DE PROCESOS', item: safeCriterion(proc.gestionDeRetencion) },
    { name: 'GESTION DE RESOLUCION', section: 'CONOCIMIENTO DE PROCESOS', item: safeCriterion(proc.gestionDeResolucion) },
    { name: 'INFORMACION DE PRODUCTO', section: 'CONOCIMIENTO DE PRODUCTO', item: safeCriterion(prod.informacionDeProducto) },
    { name: 'PRECIO DE PRODUCTO', section: 'CONOCIMIENTO DE PRODUCTO', item: safeCriterion(prod.precioDeProducto) },
    { name: 'WEBCALL', section: 'CONOCIMIENTO DE SISTEMAS', item: safeCriterion(sist.webcall) },
    { name: 'CRM', section: 'CONOCIMIENTO DE SISTEMAS', item: safeCriterion(sist.crm) },
    { name: 'WHATSAPP', section: 'CONOCIMIENTO DE SISTEMAS', item: safeCriterion(sist.whatsapp) },
    { name: 'INTRANET', section: 'CONOCIMIENTO DE SISTEMAS', item: safeCriterion(sist.intranet) }
  ];

  return generateAuditPDF(audit, scores, criteria, options);
}
