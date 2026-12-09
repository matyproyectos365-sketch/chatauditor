import { OPERADORES_AUDITADOS } from '../constants/formOptions.ts';

export type ChatSpeaker = 'Operador' | 'Cliente' | 'Bot' | 'Sistema';

export interface ParsedChatMessage {
  id: string;
  speaker: ChatSpeaker;
  timestamp: string;
  text: string;
}

const SPEAKER_KEYWORDS =
  'Cliente|Usuario|Suscriptor|Operador|Agente|Asesor|Representante|Bot|Asistente(?:\\s+Virtual)?|Sistema';

const SPEAKER_PREFIX_REGEX = new RegExp(
  `^(?:\\*\\*|__)?(${SPEAKER_KEYWORDS})(?:\\*\\*|__)?\\s*:\\s*`,
  'i'
);

const BOT_OPERATOR_PREFIX_REGEX = /^(?:\*\*|__)?(Bot\s*-\s*[^:\n]{2,60})(?:\*\*|__)?\s*:\s*/i;

const INLINE_PIPE_SPLIT_REGEX = new RegExp(
  `\\s*\\|\\s*(?=(?:\\[?\\d{1,2}:\\d{2}(?::\\d{2})?\\]?\\s*)?(?:\\*\\*|__)?(?:${SPEAKER_KEYWORDS}|Bot\\s*-\\s*[^:|\\n]{2,40})(?:\\*\\*|__)?\\s*:)`,
  'gi'
);

const INLINE_TIMESTAMP_SPLIT_REGEX = new RegExp(
  `\\s+(?=\\[\\d{1,2}:\\d{2}(?::\\d{2})?\\]\\s*(?:\\*\\*|__)?(?:${SPEAKER_KEYWORDS}|Bot\\s*-\\s*[^:\\n]{2,40})(?:\\*\\*|__)?\\s*:)`,
  'gi'
);

const STOP_NAME_WORDS = new Set([
  'bot',
  '365',
  'hola',
  'buen',
  'buenos',
  'buenas',
  'dias',
  'tardes',
  'noches',
  'soy',
  'nombre',
  'sistema',
  'operador',
  'cliente',
  'asesor',
  'agente',
  'usuario',
  'clarin',
  'para',
  'como',
  'estas',
  'esta',
  'saludos',
  'atentamente',
  'cordialmente'
]);

const EMAIL_HEADER_LINE_REGEX =
  /^(From|De|To|Para|Cc|CC|Cco|CCO|Bcc|BCC|Subject|Asunto|Date|Fecha|Sent|Enviado(?:\s+el)?|Reply-To|Responder\s+a)\s*:\s*(.*)$/i;

const EMAIL_REPLY_DIVIDER_REGEX =
  /^(?:-{2,}\s*(?:Original Message|Mensaje original|Forwarded message|Mensaje reenviado)\s*-{2,}|On\s+.+\s+wrote\s*:|El\s+.+\s+escribi[oó]\s*:)$/i;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function extractNameTokens(rawName: string): string[] {
  return normalizeText(rawName)
    .replace(/^bot\s*-\s*/i, '')
    .split(/[\s,.-<>@"']+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP_NAME_WORDS.has(w));
}

const OFFICIAL_OPERATOR_INDEX = OPERADORES_AUDITADOS.map((op) => ({
  canonical: op,
  tokens: extractNameTokens(op)
}));

function matchOfficialOperatorByName(candidateName: string): string | undefined {
  const candidateTokens = extractNameTokens(candidateName);
  if (candidateTokens.length === 0) return undefined;

  let bestOp: string | undefined;
  let bestScore = 0;
  let tied = false;

  for (const entry of OFFICIAL_OPERATOR_INDEX) {
    let matches = 0;
    for (const ct of candidateTokens) {
      if (entry.tokens.some((ot) => ot === ct || (ct.length >= 5 && ot.includes(ct)))) {
        matches++;
      }
    }
    if (matches > bestScore) {
      bestScore = matches;
      bestOp = entry.canonical;
      tied = false;
    } else if (matches > 0 && matches === bestScore) {
      tied = true;
    }
  }

  if (bestScore >= 2 && !tied) return bestOp;
  if (bestScore === 1 && !tied && candidateTokens.some((t) => t.length >= 4)) return bestOp;
  return undefined;
}

function decodeQuotedPrintable(input: string): string {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (
      unfolded[i] === '=' &&
      i + 2 < unfolded.length &&
      /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))
    ) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = unfolded.charCodeAt(i);
      if (code < 128) {
        bytes.push(code);
      } else {
        const encoded = new TextEncoder().encode(unfolded[i]);
        encoded.forEach((b) => bytes.push(b));
      }
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
  } catch {
    return unfolded;
  }
}

function decodeRfc2047Header(value: string): string {
  return value.replace(
    /=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi,
    (_full, _charset, encoding, payload) => {
      try {
        if (String(encoding).toUpperCase() === 'B') {
          const bin = atob(payload.replace(/\s+/g, ''));
          const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
          return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        }
        return decodeQuotedPrintable(payload.replace(/_/g, ' '));
      } catch {
        return payload;
      }
    }
  );
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(?:p|div|li|tr|h[1-6]|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code) || 32))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeBodyWithTransferEncoding(body: string, encoding: string): string {
  const enc = encoding.toLowerCase().trim();
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }
  if (enc === 'base64') {
    try {
      const clean = body.replace(/\s+/g, '');
      const bin = atob(clean);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      return body;
    }
  }
  return body;
}

function extractMimeTextParts(
  headersRaw: string,
  bodyRaw: string
): { plainParts: string[]; htmlParts: string[] } {
  const contentTypeMatch = headersRaw.match(/Content-Type:\s*([^\r\n;]+(?:;[^\r\n]*)?)/i);
  const contentType = contentTypeMatch?.[1] || 'text/plain';
  const boundaryMatch = headersRaw.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
  const encodingMatch = headersRaw.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i);
  const encoding = encodingMatch?.[1] || '';

  if (boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const escaped = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const chunks = bodyRaw.split(new RegExp(`--${escaped}(?:--)?\\r?\\n?`));
    const plainParts: string[] = [];
    const htmlParts: string[] = [];

    for (const chunk of chunks) {
      const trimmed = chunk.trim();
      if (!trimmed || trimmed === '--') continue;
      const splitIdx = trimmed.search(/\r?\n\r?\n/);
      if (splitIdx === -1) continue;
      const partHeaders = trimmed.slice(0, splitIdx).replace(/\r?\n[ \t]+/g, ' ');
      const partBody = trimmed.slice(splitIdx).replace(/^\r?\n\r?\n/, '');
      const nested = extractMimeTextParts(partHeaders, partBody);
      plainParts.push(...nested.plainParts);
      htmlParts.push(...nested.htmlParts);
    }
    return { plainParts, htmlParts };
  }

  const lowerType = contentType.toLowerCase();
  if (lowerType.startsWith('text/plain')) {
    return {
      plainParts: [decodeBodyWithTransferEncoding(bodyRaw, encoding).trim()],
      htmlParts: []
    };
  }
  if (lowerType.startsWith('text/html')) {
    const decoded = decodeBodyWithTransferEncoding(bodyRaw, encoding);
    return { plainParts: [], htmlParts: [htmlToPlainText(decoded)] };
  }
  return { plainParts: [], htmlParts: [] };
}

export function isRawEmlContent(rawText: string): boolean {
  if (!rawText) return false;
  return (
    /(?:^|\n)MIME-Version:\s*/i.test(rawText) ||
    /(?:^|\n)Content-Type:\s*(?:multipart\/|text\/html|text\/plain)/i.test(rawText) ||
    /(?:^|\n)Content-Transfer-Encoding:\s*(?:quoted-printable|base64)/i.test(rawText)
  );
}

/**
 * Extracts clean readable email headers & body text from a raw .eml MIME payload.
 */
export function extractEmailTextFromEml(rawEml: string): string {
  if (!rawEml || !rawEml.trim()) return rawEml;

  const normalized = rawEml.replace(/\r\n/g, '\n');
  const headerSplit = normalized.search(/\n\n/);
  const rawHeaders =
    headerSplit !== -1 ? normalized.slice(0, headerSplit).replace(/\n[ \t]+/g, ' ') : normalized;
  const rawBody = headerSplit !== -1 ? normalized.slice(headerSplit + 2) : '';

  const getHeader = (name: string): string => {
    const rx = new RegExp(`(?:^|\\n)${name}:\\s*(.+)`, 'i');
    const m = rawHeaders.match(rx);
    return m?.[1] ? decodeRfc2047Header(m[1].trim()) : '';
  };

  const from = getHeader('From');
  const to = getHeader('To');
  const subject = getHeader('Subject');
  const date = getHeader('Date');

  const { plainParts, htmlParts } = extractMimeTextParts(rawHeaders, rawBody);
  const bodyText =
    plainParts.filter(Boolean).join('\n\n') ||
    htmlParts.filter(Boolean).join('\n\n') ||
    rawBody.trim();

  const headerLines = [
    from ? `De: ${from}` : '',
    to ? `Para: ${to}` : '',
    date ? `Fecha: ${date}` : '',
    subject ? `Asunto: ${subject}` : ''
  ].filter(Boolean);

  return [...headerLines, '', bodyText].join('\n').trim();
}

export function isEmailTranscript(rawText: string): boolean {
  if (!rawText || !rawText.trim()) return false;
  if (isRawEmlContent(rawText)) return true;

  const sample = rawText.slice(0, 4000);
  const hasFrom = /(?:^|\n)\s*(?:De|From)\s*:\s*\S+/im.test(sample);
  const hasSubject = /(?:^|\n)\s*(?:Asunto|Subject)\s*:\s*\S+/im.test(sample);
  const hasTo = /(?:^|\n)\s*(?:Para|To)\s*:\s*\S+/im.test(sample);
  const hasCanalMail =
    /(?:^|\n)\s*(?:Cabecera\s+PDF|Canal)\s*:.*\b(?:mail|e-?mail|correo)\b/im.test(sample);
  const hasReplyDivider =
    /(?:^|\n)\s*(?:On\s+.+\s+wrote:|El\s+.+\s+escribi[oó]:|-{2,}\s*(?:Original Message|Mensaje original)\s*-{2,})/im.test(
      sample
    );

  return Boolean(
    hasCanalMail || (hasFrom && (hasSubject || hasTo)) || (hasSubject && (hasTo || hasReplyDivider))
  );
}

export function detectChannelFromTranscript(rawText: string, fileName?: string): string | undefined {
  if (fileName && /\.eml$/i.test(fileName)) return 'Mail';
  if (!rawText || !rawText.trim()) return undefined;
  if (isEmailTranscript(rawText)) return 'Mail';

  const headerMatch = rawText.match(/(?:cabecera\s+pdf|canal)\s*:\s*([^\n]+)/i);
  const checkStr = headerMatch ? headerMatch[1].toLowerCase() : rawText.slice(0, 600).toLowerCase();
  if (/\b(?:mail|e-?mail|correo(?:\s+electr[oó]nico)?)\b/.test(checkStr)) return 'Mail';
  if (/\bwame\b|\bwa\.me\b|\bwa[\s_-]+me\b|\bwhatsapp\s*me\b/.test(checkStr)) return 'WhatsApp WAme';
  if (/\bwhatsapp\s*out\b|\bwa\s*out\b|\bcall\s*out\b|\breten(?:ci[oó]n)?\s*out\b|\bout\s*\(?\s*bot[oó]n/.test(checkStr)) return 'WhatsApp OUT';
  if (/\bwhatsapp\s*in\b|\bwa\s*in\b/.test(checkStr)) return 'WhatsApp IN';
  if (/\bwebchat\b/.test(checkStr)) return 'Webchat';
  return undefined;
}

function classifyEmailSender(
  senderLine: string,
  operatorTokens: string[]
): ChatSpeaker {
  const norm = normalizeText(senderLine);
  if (!norm) return 'Cliente';

  const isCorporateDomain =
    /@(?:agea|clarin|365|clientes\.clarin|soporte\.clarin)/i.test(senderLine) ||
    /\b(?:atencion|atenci[oó]n|soporte|retencion|retenci[oó]n|bajas|clarin\s*365|club\s*365)\b/i.test(
      norm
    );
  const matchesOp =
    Boolean(matchOfficialOperatorByName(senderLine)) ||
    (operatorTokens.length > 0 &&
      operatorTokens.some((t) => t.length >= 4 && norm.includes(t)));

  if (isCorporateDomain || matchesOp) return 'Operador';
  return 'Cliente';
}

function extractTimeFromDateLine(value: string): string {
  const m = value.match(/\b(\d{1,2}:\d{2})(?::\d{2})?\b/);
  return m?.[1] || '';
}

function parseEmailThread(rawText: string, operatorName?: string): ParsedChatMessage[] {
  const normalizedInput = isRawEmlContent(rawText) ? extractEmailTextFromEml(rawText) : rawText;
  const lines = normalizedInput.replace(/\r\n/g, '\n').split('\n');
  const detectedOp = detectOperatorFromTranscript(normalizedInput);
  const operatorTokens = Array.from(
    new Set([...buildOperatorTokens(operatorName), ...buildOperatorTokens(detectedOp)])
  );

  const messages: ParsedChatMessage[] = [];
  let currentSpeaker: ChatSpeaker = 'Cliente';
  let currentTimestamp = '';
  let currentHeaderLines: string[] = [];
  let currentBodyLines: string[] = [];
  let collectingHeaders = true;

  const flushTurn = () => {
    const headerBlock = currentHeaderLines.join('\n').trim();
    const bodyBlock = currentBodyLines.join('\n').trim();
    const combined = [headerBlock, bodyBlock].filter(Boolean).join('\n');
    if (combined) {
      messages.push({
        id: `msg-${messages.length}`,
        speaker: currentSpeaker,
        timestamp: currentTimestamp,
        text: combined
      });
    }
    currentHeaderLines = [];
    currentBodyLines = [];
  };

  for (const rawLine of lines) {
    const unquoted = rawLine.replace(/^>+\s?/, '');
    const trimmed = unquoted.trim();

    // Explicit chat-style prefix inside extracted email PDF (e.g. "[10:15] Operador: ...")
    const explicitTsMatch = trimmed.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+)$/);
    if (explicitTsMatch) {
      const inner = explicitTsMatch[2];
      const spk = inner.match(SPEAKER_PREFIX_REGEX);
      const customOp = matchesCustomOperatorPrefix(inner, operatorTokens);
      if (spk || customOp.matched) {
        flushTurn();
        collectingHeaders = false;
        currentTimestamp = explicitTsMatch[1];
        currentSpeaker = customOp.matched ? 'Operador' : classifySpeaker(spk![1]);
        const text = customOp.matched
          ? customOp.text
          : inner.slice(spk![0].length).trim();
        if (text) currentBodyLines.push(text);
        continue;
      }
    }

    if (EMAIL_REPLY_DIVIDER_REGEX.test(trimmed)) {
      flushTurn();
      collectingHeaders = true;
      currentTimestamp = extractTimeFromDateLine(trimmed);
      // Guess speaker from divider if corporate/operator mentions appear, otherwise toggle from previous
      if (/\b(?:365|clarin|agea|retencion|soporte)\b/i.test(normalizeText(trimmed)) ||
          Boolean(matchOfficialOperatorByName(trimmed))) {
        currentSpeaker = 'Operador';
      } else {
        currentSpeaker = currentSpeaker === 'Operador' ? 'Cliente' : 'Operador';
      }
      currentHeaderLines.push(trimmed);
      continue;
    }

    const headerMatch = trimmed.match(EMAIL_HEADER_LINE_REGEX);
    if (headerMatch && (collectingHeaders || /^(from|de)$/i.test(headerMatch[1]))) {
      const field = headerMatch[1].toLowerCase();
      const value = headerMatch[2].trim();

      if ((field === 'from' || field === 'de') && !collectingHeaders) {
        flushTurn();
        collectingHeaders = true;
        currentTimestamp = '';
      }

      if (field === 'from' || field === 'de') {
        currentSpeaker = classifyEmailSender(value, operatorTokens);
      } else if (field === 'date' || field === 'fecha' || field === 'sent' || field === 'enviado' || field === 'enviado el') {
        const ts = extractTimeFromDateLine(value);
        if (ts) currentTimestamp = ts;
      }
      currentHeaderLines.push(trimmed);
      continue;
    }

    if (trimmed === '') {
      if (collectingHeaders && currentHeaderLines.length > 0) {
        collectingHeaders = false;
      } else if (currentBodyLines.length > 0) {
        currentBodyLines.push('');
      }
      continue;
    }

    collectingHeaders = false;
    currentBodyLines.push(trimmed);
  }

  flushTurn();

  // If still a single message and closing signature matches an operator, refine speaker if body wasn't already tagged
  if (messages.length === 1 && detectedOp && messages[0].speaker === 'Cliente') {
    const fromHeader = messages[0].text.match(/^(?:De|From)\s*:\s*(.+)$/im)?.[1];
    if (!fromHeader || classifyEmailSender(fromHeader, operatorTokens) === 'Operador') {
      messages[0].speaker = 'Operador';
    }
  }

  return messages;
}

/**
 * Detects the real managing operator from self-introductions ("Mi nombre es Sabina Muñoz de 365"),
 * email signatures ("Saludos,\nSabina Muñoz"), From headers, or speaker prefixes inside the transcript.
 */
export function detectOperatorFromTranscript(rawText: string): string | undefined {
  if (!rawText || !rawText.trim()) return undefined;

  const workingText = isRawEmlContent(rawText) ? extractEmailTextFromEml(rawText) : rawText;
  const lines = normalizeChatLines(workingText);

  // 1. Highest priority: explicit operator self-introduction in the chat/mail ("Mi nombre es ... de 365" / "Soy ...")
  const introPatterns = [
    /(?:mi nombre es|me llamo|te atiende|te saluda|hablas con|le habla)\s+([A-ZÁÉÍÓÚÑa-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]+){0,3})(?=\s+(?:de\s+365|de\s+clarin|de\s+clarín|del\s+area|del\s+área|en\s+que|en\s+qué|para|y\s+voy)|[,.\n!?¿¡]|$)/gi,
    /(?:buen(?:os|as)\s+(?:d[ií]as|tardes|noches)[,!.\s👋]*\s*soy)\s+([A-ZÁÉÍÓÚÑa-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]+){1,3})(?=\s+(?:de\s+365|de\s+clarin|de\s+clarín)|[,.\n!?¿¡]|$)/gi
  ];

  for (const line of lines) {
    if (/^(?:\[\d{1,2}:\d{2}(?::\d{2})?\]\s*)?(?:cliente|usuario|suscriptor)\s*:/i.test(line)) {
      continue;
    }
    for (const rx of introPatterns) {
      rx.lastIndex = 0;
      const m = rx.exec(line);
      if (m?.[1]) {
        const matched = matchOfficialOperatorByName(m[1]);
        if (matched) return matched;
      }
    }
  }

  // 2. Email closing signature ("Saludos, / Atte. / Cordialmente," followed by operator name) & "De:/From:" header
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fromMatch = line.match(/^(?:From|De)\s*:\s*(.+)$/i);
    if (fromMatch?.[1]) {
      const matched = matchOfficialOperatorByName(fromMatch[1]);
      if (matched) return matched;
    }
    if (/^(?:saludos(?:\s+cordiales)?|atentamente|atte\.?|cordialmente|muchas\s+gracias)[,.!\s]*$/i.test(line)) {
      const nextLine = lines[i + 1];
      if (nextLine) {
        const matched = matchOfficialOperatorByName(nextLine);
        if (matched) return matched;
      }
    }
  }

  // 3. Explicit speaker prefix ("Sabina Muñoz:") matching OPERADORES_AUDITADOS (skipping email headers)
  for (const line of lines) {
    let cleaned = line
      .replace(/^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*[-–—]?\s*/, '')
      .replace(BOT_OPERATOR_PREFIX_REGEX, '')
      .trim();

    if (EMAIL_HEADER_LINE_REGEX.test(cleaned)) continue;

    const colonMatch = cleaned.match(/^(?:\*\*|__)?([^:\n]{3,60})(?:\*\*|__)?\s*:\s*/);
    if (colonMatch?.[1] && !cleaned.slice(colonMatch[0].length).startsWith('//')) {
      const prefixLabel = colonMatch[1].trim();
      if (!/^(cliente|usuario|suscriptor|sistema|cabecera\s+pdf|bot|dni|motivo|promocion|promoción|importe)$/i.test(prefixLabel)) {
        const matched = matchOfficialOperatorByName(prefixLabel);
        if (matched) return matched;
      }
    }
  }

  // 4. Fallback: explicit "Bot - Name:" prefix matching OPERADORES_AUDITADOS
  for (const line of lines) {
    const cleaned = line.replace(/^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*[-–—]?\s*/, '');
    const botMatch = cleaned.match(BOT_OPERATOR_PREFIX_REGEX);
    if (botMatch?.[1]) {
      const matched = matchOfficialOperatorByName(botMatch[1]);
      if (matched) return matched;
    }
  }

  return undefined;
}

function buildOperatorTokens(operatorName?: string): string[] {
  if (!operatorName) return [];
  const cleaned = normalizeText(operatorName).replace(/^bot\s*-\s*/i, '').trim();
  const fullNormalized = normalizeText(operatorName);
  const words = extractNameTokens(operatorName);
  return Array.from(new Set([fullNormalized, cleaned, ...words].filter(Boolean)));
}

function matchesCustomOperatorPrefix(
  rest: string,
  operatorTokens: string[]
): { matched: boolean; text: string } {
  const botOpMatch = rest.match(BOT_OPERATOR_PREFIX_REGEX);
  if (botOpMatch && !rest.slice(botOpMatch[0].length).startsWith('//')) {
    return {
      matched: true,
      text: rest.slice(botOpMatch[0].length).trim()
    };
  }

  const genericColonMatch = rest.match(/^(?:\*\*|__)?([^:\n]{2,60})(?:\*\*|__)?\s*:\s*/);
  if (!genericColonMatch || rest.slice(genericColonMatch[0].length).startsWith('//')) {
    return { matched: false, text: rest };
  }

  const rawLabel = genericColonMatch[1].trim();
  if (/^(cliente|usuario|suscriptor|bot|asistente|cabecera\s+pdf)$/i.test(rawLabel)) {
    return { matched: false, text: rest };
  }

  const candidateNormalized = normalizeText(rawLabel);

  const matchesProvided =
    operatorTokens.length > 0 &&
    operatorTokens.some(
      (token) =>
        candidateNormalized === token ||
        (token.length >= 4 && candidateNormalized.includes(token))
    );

  if (matchesProvided || Boolean(matchOfficialOperatorByName(rawLabel))) {
    return {
      matched: true,
      text: rest.slice(genericColonMatch[0].length).trim()
    };
  }

  return { matched: false, text: rest };
}

function classifySpeaker(rawLabel: string): ChatSpeaker {
  const lower = rawLabel.toLowerCase().trim();
  if (/^(operador|agente|asesor|representante|sistema)/.test(lower)) return 'Operador';
  if (/^(cliente|usuario|suscriptor)/.test(lower)) return 'Cliente';
  if (/^(bot|asistente)/.test(lower)) return 'Bot';
  return 'Operador';
}

export function normalizeChatLines(rawText: string): string[] {
  if (!rawText) return [];

  const preSplit = rawText
    .replace(/\r\n/g, '\n')
    .replace(INLINE_PIPE_SPLIT_REGEX, '\n')
    .replace(INLINE_TIMESTAMP_SPLIT_REGEX, '\n');

  return preSplit
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function parseChatTranscript(rawText: string, operatorName?: string): ParsedChatMessage[] {
  if (!rawText || !rawText.trim()) return [];

  const workingRaw = isRawEmlContent(rawText) ? extractEmailTextFromEml(rawText) : rawText;

  if (isEmailTranscript(workingRaw)) {
    const emailMessages = parseEmailThread(workingRaw, operatorName);
    if (emailMessages.length > 0) return emailMessages;
  }

  const lines = normalizeChatLines(workingRaw);
  if (lines.length === 0) return [];

  const detectedOperator = detectOperatorFromTranscript(workingRaw);
  const operatorTokens = Array.from(
    new Set([
      ...buildOperatorTokens(operatorName),
      ...buildOperatorTokens(detectedOperator)
    ])
  );
  const messages: ParsedChatMessage[] = [];

  lines.forEach((trimmed, index) => {
    const bracketTs = trimmed.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*/);
    const plainTs = !bracketTs
      ? trimmed.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—]?\s*/)
      : null;

    const timestamp = bracketTs?.[1] || plainTs?.[1] || '';
    let rest = trimmed;
    if (bracketTs) {
      rest = trimmed.slice(bracketTs[0].length).trim();
    } else if (plainTs) {
      rest = trimmed.slice(plainTs[0].length).trim();
    }

    const midTs = !timestamp ? rest.match(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]/) : null;
    const finalTimestamp = timestamp || midTs?.[1] || '';
    if (midTs) {
      rest = rest.replace(/\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/g, '').trim();
    }

    let speaker: ChatSpeaker | undefined;
    let messageText = rest;

    // Strip up to 2 nested operator prefixes (e.g. "Bot - Galvan ...: Sabina Muñoz: Hola...")
    for (let pass = 0; pass < 2; pass++) {
      const customOpMatch = matchesCustomOperatorPrefix(messageText, operatorTokens);
      if (customOpMatch.matched) {
        speaker = 'Operador';
        messageText = customOpMatch.text;
        continue;
      }

      const speakerMatch = messageText.match(SPEAKER_PREFIX_REGEX);
      if (speakerMatch) {
        const classified = classifySpeaker(speakerMatch[1]);
        if (!speaker) speaker = classified;
        messageText = messageText.slice(speakerMatch[0].length).trim();
        if (classified === 'Operador') {
          continue;
        }
      }
      break;
    }

    if (!speaker) {
      if (/^cabecera\s+pdf:/i.test(messageText)) {
        speaker = 'Sistema';
      } else if (messages.length > 0 && !timestamp) {
        // Multi-line continuation of the active speaker's message (even if it contains colons like "DNI: ...", "Importe: ...", or URLs)
        const prev = messages[messages.length - 1];
        prev.text = `${prev.text}\n${messageText}`;
        return;
      } else if (index === 0 && lines.length > 1) {
        speaker = 'Cliente';
      } else {
        speaker = 'Operador';
      }
    }

    if (messageText) {
      messages.push({
        id: `msg-${index}`,
        speaker,
        timestamp: finalTimestamp,
        text: messageText
      });
    }
  });

  return messages;
}

export function formatNormalizedTranscript(rawText: string, operatorName?: string): string {
  const parsed = parseChatTranscript(rawText, operatorName);
  if (parsed.length === 0) return rawText;

  const detectedOperator = detectOperatorFromTranscript(rawText);
  const resolvedOpLabel = detectedOperator || operatorName?.trim() || 'Operador';

  return parsed
    .map((m) => {
      const displaySpeaker =
        m.speaker === 'Operador' || m.speaker === 'Sistema' ? resolvedOpLabel : m.speaker;
      return m.timestamp
        ? `[${m.timestamp}] ${displaySpeaker}: ${m.text}`
        : `${displaySpeaker}: ${m.text}`;
    })
    .join('\n');
}
