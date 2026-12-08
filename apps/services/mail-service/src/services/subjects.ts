export const SUBJECT_MAP = new Map<string, string>([
    ['payment_confirmed', 'Betaling Bevestigd'],
    ['event-ticket', 'Je Ticket is Klaar!'],
    ['membership_renewal', 'Lidmaatschap Verlengd'],
    ['pub_crawl_ticket', 'Je Tickets voor de Kroegentocht'],
    ['welcome_payment', 'Welkom bij Salve Mundi'],
    ['event_signup', 'Inschrijving Bevestigd'],
    ['event_reminder', 'Herinnering: Je ticket staat klaar!'],
    ['vacancy_verification', 'Bevestig je vacature'],
    ['vacancy_approved', 'Vacature Goedgekeurd'],
    ['vacancy_rejected', 'Vacature Beoordeeld'],
    ['vacancy_beheer_notification', 'Nieuwe Vacature ter Beoordeling'],
    ['nda-invite', 'NDA Ondertekenen'],
    ['nda-signed-confirmation', 'NDA Ondertekend'],
    ['nda-renewal-reminder', 'NDA Verloopt Binnenkort'],
    ['nda-secretary-batch-sent', 'NDA\'s Verstuurd'],
    ['nda-secretary-missing-template', 'NDA Upload Vereist'],
    ['camera-request-received', 'Camera-aanvraag ontvangen'],
    ['camera-request-decision', 'Camera-aanvraag beoordeeld'],
    ['camera-photographer-new-request', 'Nieuwe camera-aanvraag'],
    ['camera-photographer-assigned', 'Je bent ingepland als fotograaf'],
    ['trip_grouping', 'Jouw kamer- en busindeling'],
]);

export function resolveEmailSubject(templateId: string, customSubject?: string): string {
    const userFriendlySubject = customSubject || SUBJECT_MAP.get(templateId) || templateId.replace(/[-_]/g, ' ');
    return `Salve Mundi - ${userFriendlySubject}`;
}
