// ============================================================================
// Enmascarado de datos personales (PII) antes de mandar texto a la IA.
//
// Reemplaza DNI, CUIT/CUIL, teléfonos, mails, tarjetas, CBU y domicilios por
// marcadores estables ([DNI_1], [TEL_1], ...). El mismo valor recibe siempre el
// mismo marcador dentro de una auditoría, así la IA puede seguir razonando
// ("el operador pidió el DNI y el cliente lo dio") sin ver el dato real.
// Los valores reales quedan solo en memoria del servidor (PiiMasker.values).
// ============================================================================

export type PiiKind = 'DNI' | 'CUIT' | 'TEL' | 'EMAIL' | 'TARJETA' | 'CBU' | 'DOMICILIO';

interface PiiRule {
  kind: PiiKind;
  regex: RegExp;
  accept?: (match: string, fullText: string, index: number) => boolean;
}

const digitsOnly = (s: string) => s.replace(/\D/g, '');

const passesLuhn = (num: string): boolean => {
  let sum = 0;
  let dbl = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = Number(num[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
};

// Números de gestión que NO son datos personales y la auditoría necesita ver.
const NON_PII_CONTEXT =
  /(ctr|ticket|reclamo|gesti[oó]n|pedido|orden|caso|factura|comprobante|operaci[oó]n|n[°º]|nro\.?|n[uú]mero de (?:caso|reclamo|gesti[oó]n|ticket))(?:\s+(?:es|era|de|del|n[°º]|nro\.?|n[uú]mero))*\s*[:#]?\s*$/i;

const precededByNonPiiLabel = (text: string, index: number) =>
  NON_PII_CONTEXT.test(text.slice(Math.max(0, index - 30), index));

// El orden importa: primero lo más específico.
const RULES: PiiRule[] = [
  {
    kind: 'EMAIL',
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
  },
  {
    // CBU / CVU: 22 dígitos
    kind: 'CBU',
    regex: /(?<!\d)\d{22}(?!\d)/g
  },
  {
    // Tarjetas: 13 a 19 dígitos (con espacios o guiones) que pasan Luhn
    kind: 'TARJETA',
    regex: /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g,
    accept: (m) => {
      const d = digitsOnly(m);
      return d.length >= 13 && d.length <= 19 && passesLuhn(d);
    }
  },
  {
    // CUIT / CUIL: 20-12345678-9
    kind: 'CUIT',
    regex: /(?<!\d)(?:20|23|24|27|30|33|34)[-. ]?\d{8}[-. ]?\d(?!\d)/g
  },
  {
    // Teléfonos con separadores o prefijo internacional: +54 9 11 1234-5678,
    // 11 4567-8901, 15-4567-8901, (011) 4567 8901, 0221 456-7890
    kind: 'TEL',
    regex:
      /(?<![\w$])(?:\+?54[\s-]?9?[\s-]?)?(?:\(?0?\d{2,4}\)?[\s-]?)?(?:15[\s-]?)?\d{3,4}[\s-]\d{4}(?![\d])/g,
    accept: (m) => digitsOnly(m).length >= 8
  },
  {
    // Teléfonos pegados: 10 a 13 dígitos seguidos (1145678901, 5491145678901)
    kind: 'TEL',
    regex: /(?<![\d$.,])\+?\d{10,13}(?![\d.,]?\d)/g,
    accept: (m, text, idx) => !precededByNonPiiLabel(text, idx)
  },
  {
    // DNI: 7 u 8 dígitos, con o sin puntos (12.345.678 / 12345678)
    kind: 'DNI',
    regex: /(?<![\d$.,/:-])\d{1,2}\.?\d{3}\.?\d{3}(?![\d]|[.,/-]\d)/g,
    accept: (m, text, idx) => {
      const d = digitsOnly(m);
      if (d.length < 7 || d.length > 8) return false;
      return !precededByNonPiiLabel(text, idx);
    }
  },
  {
    // Domicilios con palabra clave: "calle Mitre 1234", "Av. Rivadavia 5500 3°B"
    kind: 'DOMICILIO',
    regex:
      /\b(?:calle|av\.?|avda\.?|avenida|pasaje|pje\.?|domicilio(?:\s+(?:en|es))?|direcci[oó]n(?:\s+(?:en|es))?|vivo en)\s*:?\s+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9.' ]{2,40}?\s\d{1,5}(?:\s*(?:piso\s*\d+|\d{1,2}\s*°?\s*[A-Za-z]?|dto\.?\s*\w+))?/gi
  }
];

export class PiiMasker {
  /** marcador -> valor real (queda solo en el servidor) */
  readonly values = new Map<string, string>();
  private readonly byValue = new Map<string, string>();
  private readonly counters: Partial<Record<PiiKind, number>> = {};

  private placeholderFor(kind: PiiKind, raw: string): string {
    const key = `${kind}:${kind === 'EMAIL' ? raw.toLowerCase() : digitsOnly(raw) || raw.toLowerCase()}`;
    const existing = this.byValue.get(key);
    if (existing) return existing;
    const n = (this.counters[kind] || 0) + 1;
    this.counters[kind] = n;
    const placeholder = `[${kind}_${n}]`;
    this.byValue.set(key, placeholder);
    this.values.set(placeholder, raw);
    return placeholder;
  }

  /** Registra un valor conocido (ej. el DNI del formulario) para que se enmascare igual. */
  register(kind: PiiKind, raw: string | undefined | null): string | null {
    const value = String(raw || '').trim();
    if (!value) return null;
    return this.placeholderFor(kind, value);
  }

  mask(text: string | undefined | null): string {
    let out = String(text ?? '');
    if (!out) return out;

    // 1) Valores ya conocidos (ej. DNI del formulario) en cualquier formato
    for (const [placeholder, raw] of this.values) {
      const d = digitsOnly(raw);
      if (d.length >= 7) {
        const flexible = new RegExp(`(?<!\\d)${d.split('').join('[ .-]?')}(?!\\d)`, 'g');
        out = out.replace(flexible, placeholder);
      }
    }

    // 2) Patrones genéricos
    for (const rule of RULES) {
      out = out.replace(rule.regex, (match: string, ...rest: any[]) => {
        const offset = rest[rest.length - 2] as number;
        const whole = rest[rest.length - 1] as string;
        if (rule.accept && !rule.accept(match, whole, offset)) return match;
        return this.placeholderFor(rule.kind, match);
      });
    }
    return out;
  }

  /** Enmascara recursivamente los strings de un objeto (para contexto de CRM/Botmaker). */
  maskDeep<T>(value: T): T {
    if (value == null) return value;
    if (typeof value === 'string') return this.mask(value) as unknown as T;
    if (Array.isArray(value)) return value.map((v) => this.maskDeep(v)) as unknown as T;
    if (typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (/^(dni|dniCliente|documento|cuit|cuil|email|mail|telefono|tel|phone|celular|domicilio|direccion|address|nombreCliente|customerName|clientName|firstName|lastName)$/i.test(k)) {
          out[k] = v == null || v === '' ? v : '[DATO_PERSONAL]';
        } else if (/(number|nro|numero|id|code|codigo|ctr|ticket|claim|reclamo)$/i.test(k) && typeof v === 'string') {
          // Identificadores de gestión: la auditoría los necesita para el cruce.
          out[k] = v;
        } else {
          out[k] = this.maskDeep(v);
        }
      }
      return out as T;
    }
    return value;
  }

  /** Primer valor real de un tipo (ej. el primer DNI que apareció en el chat). */
  firstValue(kind: PiiKind): string | null {
    const raw = this.values.get(`[${kind}_1]`);
    return raw ? raw : null;
  }
}

/** Enmascara un texto suelto con un enmascarador descartable. */
export const maskPII = (text: string | undefined | null): string => new PiiMasker().mask(text);

/** DNI para mostrar en pantalla o PDF: 34567890 -> 34.***.890 */
export const maskDniForDisplay = (dni: string | undefined | null): string => {
  const d = digitsOnly(String(dni || ''));
  if (d.length < 6) return d ? '***' : '';
  return `${d.slice(0, d.length - 6)}.***.${d.slice(-3)}`;
};
