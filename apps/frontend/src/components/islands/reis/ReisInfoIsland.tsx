import {
    Bus,
    Calendar,
    Compass,
    CreditCard,
    Info,
    Mail,
    Plane,
    ShieldCheck,
    Users,
    Wallet,
} from 'lucide-react';
import { Anchor, Card, Divider, NumberFormatter, Paper, Stack, Text, Title } from '@mantine/core';
import type { Trip } from '@salvemundi/validations/schema/beheer-trip.zod';
import Link from '@/components/ui/Link';
import { ROUTES } from '@/lib/config/routes';
import type { CrewDiscountDisplayMode } from '@/lib/reis';
import { SafeMarkdown } from '@/components/ui/security/SafeMarkdown';
import { ObfuscatedEmail } from '@/components/ui/security/ObfuscatedEmail';
import { MetadataList, type MetadataListItem } from '@/shared/ui/MetadataList';

interface ReisInfoIslandProps {
    trip: Trip | null;
    participantsCount?: number;
    isPast?: boolean;
    crewDiscountDisplay?: CrewDiscountDisplayMode;
}

function formatTripDate(dateStr: string | null | undefined): string | null {
    if (!dateStr) return null;
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat('nl-NL', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    }).format(date);
}

export function ReisInfoIsland({
    trip,
    participantsCount = 0,
    isPast = false,
    crewDiscountDisplay = 'hidden',
}: ReisInfoIslandProps) {
    const formattedFromDate = formatTripDate(trip?.start_date);
    const formattedUntilDate = formatTripDate(trip?.end_date);

    const dateLabel =
        formattedFromDate && formattedUntilDate
            ? formattedFromDate === formattedUntilDate
                ? formattedFromDate
                : `${formattedFromDate} t/m ${formattedUntilDate}`
            : formattedFromDate || 'Wordt aangekondigd';

    const basePrice = Number(trip?.base_price ?? 0);
    const depositAmount = Number(trip?.deposit_amount ?? 0);
    const crewDiscount = Number(trip?.crew_discount ?? 0);
    const maxParticipants =
        trip && typeof trip.max_participants === 'number' && trip.max_participants > 0
            ? trip.max_participants
            : null;
    const spotsLeft =
        maxParticipants !== null ? Math.max(0, maxParticipants - Math.max(0, participantsCount)) : null;

    const availabilityLabel =
        maxParticipants === null
            ? 'Geen limiet ingesteld'
            : spotsLeft === 0
                ? 'Vol (wachtlijst open)'
                : `${spotsLeft} van ${maxParticipants} plekken vrij`;

    const factItems: MetadataListItem[] = trip
        ? [
              {
                  label: 'Datum',
                  value: dateLabel,
                  icon: <Calendar size={16} />,
              },
              {
                  label: 'Vervoer',
                  value: trip.is_bus_trip ? 'Busreis' : 'Vlieg- of treinreis',
                  icon: trip.is_bus_trip ? <Bus size={16} /> : <Plane size={16} />,
              },
              {
                  label: 'Totaalprijs',
                  value: (
                      <Stack gap={2}>
                          <NumberFormatter
                              value={basePrice}
                              prefix="€ "
                              allowNegative={false}
                              decimalScale={2}
                              fixedDecimalScale
                              decimalSeparator=","
                              thousandSeparator="."
                          />
                          {crewDiscountDisplay === 'eligible' && crewDiscount > 0 && (
                              <Text size="xs" fw={600} c="success">
                                  Reiscommissie-korting: -{' '}
                                  <NumberFormatter
                                      value={crewDiscount}
                                      prefix="€ "
                                      allowNegative={false}
                                      decimalScale={2}
                                      fixedDecimalScale
                                      decimalSeparator=","
                                      thousandSeparator="."
                                  />
                              </Text>
                          )}
                          {crewDiscountDisplay === 'teaser' && crewDiscount > 0 && (
                              <Text size="xs" c="dimmed">
                                  Reiscommissie-korting: -{' '}
                                  <NumberFormatter
                                      value={crewDiscount}
                                      prefix="€ "
                                      allowNegative={false}
                                      decimalScale={2}
                                      fixedDecimalScale
                                      decimalSeparator=","
                                      thousandSeparator="."
                                  />
                                  . Zin om zelf een reis te organiseren en deze bonus mee te pakken?{' '}
                                  <Anchor component={Link} href={ROUTES.COMMITTEES} size="xs" fw={600} c="brand">
                                      Join de Reiscommissie
                                  </Anchor>
                                  .
                              </Text>
                          )}
                      </Stack>
                  ),
                  icon: <Wallet size={16} />,
              },
              {
                  label: 'Aanbetaling',
                  value:
                      depositAmount > 0 ? (
                          <NumberFormatter
                              value={depositAmount}
                              prefix="€ "
                              decimalScale={2}
                              fixedDecimalScale
                              decimalSeparator=","
                              thousandSeparator="."
                          />
                      ) : (
                          'Geen aanbetaling'
                      ),
                  icon: <CreditCard size={16} />,
              },
              ...(!isPast
                  ? [
                        {
                            label: 'Beschikbaarheid',
                            value: (
                                <Text span fw={600} c={spotsLeft === 0 ? 'accent' : undefined}>
                                    {availabilityLabel}
                                </Text>
                            ),
                            icon: <Users size={16} />,
                        },
                    ]
                  : []),
          ]
        : [];

    const practicalItems: MetadataListItem[] = [
        {
            label: 'Lidmaatschap',
            value: (
                <>
                    Je hoeft <Text span fw={700}>geen lid</Text> te zijn om mee te gaan.
                </>
            ),
            icon: <ShieldCheck size={16} />,
        },
        {
            label: 'Bevestiging',
            value: 'Na je aanmelding ontvang je direct een e-mail met de vervolgstappen.',
            icon: <Mail size={16} />,
        },
        {
            label: 'Leeftijd',
            value: 'De minimumleeftijd voor deelname is 18 jaar.',
            icon: <Info size={16} />,
        },
        {
            label: 'Vragen?',
            value: (
                <Text span fw={600} c="brand">
                    <ObfuscatedEmail email="reis@salvemundi.nl" showIcon={false} />
                </Text>
            ),
            icon: <Compass size={16} />,
        },
    ];

    return (
        <Stack gap="lg">
            {trip && factItems.length > 0 && (
                <Card padding="xl" withBorder>
                    <Stack gap="md">
                        <Title order={2} size="h3" c="brand">
                            {isPast ? 'Terugblik op de vorige reis' : 'Belangrijkste gegevens'}
                        </Title>
                        <MetadataList items={factItems} cols={{ base: 1, sm: 2 }} />
                    </Stack>
                </Card>
            )}

            {trip && (
                <Card padding="xl" withBorder>
                    <Stack gap="md">
                        <Title order={2} size="h3" c="brand">
                            {isPast
                                ? `Hoe was onze vorige reis${trip.name ? `: ${trip.name}` : ''}?`
                                : 'Over de reis'}
                        </Title>
                        {trip.description ? (
                            <SafeMarkdown content={trip.description} />
                        ) : (
                            <Text c="dimmed">
                                Elk jaar organiseert de Reiscommissie van SV Salve Mundi een of meer reizen naar een leuke bestemming.
                                We bezoeken cultuurrijke plekken, lokale brouwerijen en organiseren gezellige groepsactiviteiten.
                            </Text>
                        )}
                    </Stack>
                </Card>
            )}

            <Paper
                p="xl"
                withBorder
                style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--surface-subtle-border)',
                }}
            >
                <Stack gap="md">
                    <Title order={2} size="h4" c="brand">
                        Goed om te weten
                    </Title>
                    <Divider />
                    <MetadataList items={practicalItems} cols={{ base: 1, sm: 2 }} />
                </Stack>
            </Paper>
        </Stack>
    );
}
