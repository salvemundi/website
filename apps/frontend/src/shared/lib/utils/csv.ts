const FORMULA_TRIGGER_CHARS = new Set(['=', '+', '-', '@', '\t', '\r']);

export interface CsvSerializeOptions {
    delimiter?: ',' | ';';
    lineEnding?: '\n' | '\r\n';
}

export interface CsvObjectSerializeOptions extends CsvSerializeOptions {
    headers?: readonly string[];
}

export interface CsvExportResult {
    success: true;
    csv: string;
    filename: string;
    rowCount: number;
}

function isSafeNegativeNumber(value: string): boolean {
    if (!value.startsWith('-') || value.length < 2) return false;
    let seenSeparator = false;
    let digitsAfterSeparator = 0;
    let digitsBeforeSeparator = 0;

    for (const ch of value.slice(1)) {
        if (ch >= '0' && ch <= '9') {
            if (seenSeparator) {
                digitsAfterSeparator += 1;
            } else {
                digitsBeforeSeparator += 1;
            }
            continue;
        }
        if ((ch === '.' || ch === ',') && !seenSeparator && digitsBeforeSeparator > 0) {
            seenSeparator = true;
            continue;
        }
        return false;
    }

    return digitsBeforeSeparator > 0 && (!seenSeparator || digitsAfterSeparator > 0);
}

function startsWithFormulaTrigger(value: string): boolean {
    for (const ch of value) {
        if (ch === '\t' || ch === '\r') return true;
        if (ch === ' ' || ch === '\n' || ch === '\u00A0') continue;
        return FORMULA_TRIGGER_CHARS.has(ch);
    }
    return false;
}

export function sanitizeCsvCell(value: unknown): string {
    if (value === null || value === undefined) return '';
    const raw = String(value);
    if (raw === '') return '';

    if (startsWithFormulaTrigger(raw) && !isSafeNegativeNumber(raw)) {
        return `'${raw}`;
    }

    return raw;
}

export function escapeCsvField(value: unknown, delimiter: ',' | ';' = ','): string {
    const safe = sanitizeCsvCell(value);
    if (
        safe.includes('"') ||
        safe.includes(delimiter) ||
        safe.includes('\n') ||
        safe.includes('\r')
    ) {
        return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
}

export function serializeCsvRows(
    rows: readonly (readonly unknown[])[],
    options?: CsvSerializeOptions
): string {
    const delimiter = options?.delimiter ?? ',';
    const lineEnding = options?.lineEnding ?? '\r\n';
    return rows
        .map((row) => row.map((cell) => escapeCsvField(cell, delimiter)).join(delimiter))
        .join(lineEnding);
}

export function serializeCsvObjects<T extends object>(
    rows: readonly T[],
    options?: CsvObjectSerializeOptions
): string {
    const headers = options?.headers
        ? [...options.headers]
        : rows.length > 0
          ? Object.keys(rows[0])
          : [];

    if (headers.length === 0) return '';

    const matrix: unknown[][] = [
        headers,
        ...rows.map((row) => {
            const rowMap = new Map<string, unknown>(Object.entries(row));
            return headers.map((header) => rowMap.get(header) ?? '');
        }),
    ];

    return serializeCsvRows(matrix, options);
}
