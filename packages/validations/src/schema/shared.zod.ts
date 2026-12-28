import { z } from 'zod';

function getAmsterdamIsoDate(date: Date = new Date()): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Amsterdam',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

export function isValidCalendarIsoDate(value: string): boolean {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;

    const utcDate = new Date(Date.UTC(year, month - 1, day));
    return (
        utcDate.getUTCFullYear() === year &&
        utcDate.getUTCMonth() === month - 1 &&
        utcDate.getUTCDate() === day
    );
}

export const dateOfBirthSchema = z.string()
    .trim()
    .min(1, 'Geboortedatum is verplicht')
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum')
    .refine(isValidCalendarIsoDate, 'Ongeldige datum')
    .refine((val) => val <= getAmsterdamIsoDate(), 'Geboortedatum kan niet in de toekomst liggen.')
    .refine((val) => {
        const [todayYearStr, todayMonthStr, todayDayStr] = getAmsterdamIsoDate().split('-');
        const minYear = Number(todayYearStr) - 100;
        const minDate = `${String(minYear).padStart(4, '0')}-${todayMonthStr}-${todayDayStr}`;
        return val >= minDate;
    }, 'Geboortedatum kan niet meer dan 100 jaar geleden zijn.');

export const phoneNumberSchema = z.string()
    .trim()
    .min(8, 'Telefoonnummer is te kort (bijv. +31 612345678)')
    .max(20, 'Telefoonnummer is te lang')
    .regex(/^\+/, 'Telefoonnummer moet beginnen met + en de landcode (bijv. +31 612345678)')
    .regex(/^\+[1-9][0-9\s\-()]+$/, 'Telefoonnummer mag alleen cijfers bevatten (bijv. +31 612345678)');

const MAX_UPLOAD_SIZE = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export const imageUploadSchema = z
    .custom<File | Blob>((val) => val instanceof File || val instanceof Blob, 'Geen geldig bestand geüpload')
    .refine((file) => file.size <= MAX_UPLOAD_SIZE, 'Bestand is te groot. Maximaal 5MB toegestaan.')
    .refine(
        (file) => ACCEPTED_IMAGE_TYPES.includes(file.type),
        'Alleen .jpg, .jpeg, .png en .webp bestanden worden geaccepteerd.'
    );

export const MAX_DOCUMENT_UPLOAD_SIZE = 10 * 1024 * 1024;
export const ACCEPTED_DOCUMENT_TYPES = [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
];

export const documentUploadSchema = z
    .custom<File | Blob>((val) => val instanceof File || val instanceof Blob, 'Geen geldig bestand geüpload')
    .refine((file) => file.size <= MAX_DOCUMENT_UPLOAD_SIZE, 'Bestand is te groot. Maximaal 10MB toegestaan.')
    .refine(
        (file) => ACCEPTED_DOCUMENT_TYPES.includes(file.type),
        'Alleen .pdf, .doc en .docx bestanden worden geaccepteerd.'
    );