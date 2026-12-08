'use client';

import { Box, Image, Text, UnstyledButton } from '@mantine/core';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { BRAND_CONFIG } from '@/lib/config/brand';
import { type SamuWrappedStats } from '@/lib/wrapped/samu-wrapped.types';
import { playWrappedSfx } from './wrapped-audio';

/**
 * Slide-thema's volgens de Brandguide Salve Mundi:
 * - brand:  donker paars vlak, titels geel, tekst wit paars (titel-/hoofdstukpagina's)
 * - dark:   donker blauw vlak, titels geel, tekst wit paars
 * - light:  wit paars vlak, tekst donker blauw, nadruk donker paars (inhoudspagina's)
 * - yellow: geel vlak, tekst donker blauw (spaarzaam, voor één hoogtepunt)
 */
export type WrappedTheme = 'brand' | 'dark' | 'light' | 'yellow';

export interface WrappedSlide {
    id: string;
    /** Sectienaam in de voettekst, zoals in de brandguide ("1.0 Activiteiten") */
    section: string;
    theme: WrappedTheme;
    content: ReactNode;
    /** Interactieve slide (quiz): niet automatisch doorgaan en tikken op knoppen niet als navigatie zien */
    interactive?: boolean;
}

export const BEELDMERK: Record<WrappedTheme, string> = {
    brand: '/img/wrapped/beeldmerk-geel.png',
    dark: '/img/wrapped/beeldmerk-geel.png',
    light: '/img/wrapped/beeldmerk-paars.png',
    yellow: '/img/wrapped/beeldmerk-paars.png'
};

const dateFmt = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long' });
const euroFmt = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export function formatWrappedDate(date: string): string {
    const parsed = new Date(`${date.slice(0, 10)}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return date;
    return dateFmt.format(parsed);
}

export const WRAPPED_DISCLAIMERS = {
    pubCrawl: 'Alleen kroegentochten via deze website zijn bekend.',
    trip: 'Alleen reizen via deze website zijn bekend.',
    olderThanLogging: 'Ouder dan onze database — jij liep hier al rond voordat we het digitaal bijhielden. De exacte tel zijn we kwijt, maar respect.'
} as const;

export function getMembershipKicker(olderThanLogging: boolean): string {
    return olderThanLogging ? 'Al minstens' : 'Je bent al';
}

export function getTopPercentSubtitle(topPercent: number, year: number): string {
    if (topPercent <= 10) {
        return 'Absoluut in de top! Gemeten over activiteiten, kroegentochten, reizen, intro, borrelbar, stickers, webshop en commissies.';
    }
    if (topPercent <= 25) {
        return 'Eén van de actiefste leden dit jaar! Gemeten over al je stats binnen alle actieve leden.';
    }
    if (topPercent <= 50) {
        return 'Stevig boven het gemiddelde! Gemeten over al je stats binnen alle actieve leden.';
    }
    return `Fijn dat je erbij was dit jaar! Gemeten over al je stats binnen alle actieve leden van ${year}.`;
}

export function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Telt op naar `value`. `delayMs` wacht tot het cijfer in beeld is (na de veeg en de reveal). */
export function CountUp({ value, duration = 1200, delayMs = 420 }: { value: number; duration?: number; delayMs?: number }) {
    const [display, setDisplay] = useState(() => (prefersReducedMotion() ? value : 0));

    useEffect(() => {
        if (prefersReducedMotion() || value === 0) {
            setDisplay(value);
            return;
        }
        let frame = 0;
        const start = performance.now() + delayMs;
        const tick = (now: number) => {
            const t = Math.max(0, Math.min(1, (now - start) / duration));
            const eased = 1 - Math.pow(1 - t, 3);
            setDisplay(Math.round(value * eased));
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [value, duration, delayMs]);

    return <>{display.toLocaleString('nl-NL')}</>;
}

/** Vertraging t.o.v. het binnenkomen van de slide (--w-offset: na de openingsanimatie of de veeg). */
function delay(ms: number): CSSProperties {
    return { animationDelay: `calc(var(--w-offset, 0ms) + ${ms}ms)` };
}

const rise = { 'wrapped-rise': true };
/** Tekst schuift omhoog vanachter een onzichtbare rand (masker), zoals een titelkaart. */
const reveal = { 'wrapped-reveal': true };
/** Lijstregels schuiven een voor een binnen. */
const item = { 'wrapped-item': true };
const STAGGER_MS = 80;

/** Kleine kop boven een slide, ExtraBold Italic in hoofdletters (toc-entry). */
function Kicker({ children, at = 0 }: { children: ReactNode; at?: number }) {
    return <Text inherit mod={{ 'wrapped-kicker': true }} style={delay(at)}>{children}</Text>;
}

/** Groot cijfer, Poppins Black (chapter-number). Met `fitText` schaalt hij mee zodat lange bedragen/getallen nooit buiten beeld lopen. */
function Huge({ children, at = 100, fitText }: { children: ReactNode; at?: number; fitText?: string }) {
    const style: CSSProperties = {
        ...delay(at),
        ...(fitText ? oneLineFit(fitText, 6.5, 3) : {}),
    };
    return <Text inherit mod={{ 'wrapped-huge': true, ...reveal }} style={style}>{children}</Text>;
}

/** Kop in Poppins Black, hoofdletters (chapter-title). */
function Title({ children, at = 150 }: { children: ReactNode; at?: number }) {
    return <Box component="h2" mod={{ 'wrapped-title': true, ...reveal }} style={delay(at)}>{children}</Box>;
}

/** Lopende tekst in Poppins Light (body). */
function Body({ children, at = 300 }: { children: ReactNode; at?: number }) {
    return <Text inherit mod={{ 'wrapped-body': true, ...rise }} style={delay(at)}>{children}</Text>;
}

/** Nadruk binnen lopende tekst (body-strong in de accentkleur). */
function Strong({ children }: { children: ReactNode }) {
    return <Text span inherit mod={{ 'wrapped-strong': true }}>{children}</Text>;
}

/** Definitielijst zoals de kernwaarden-pagina: label in Black Italic, waarde rechts. */
function DefList({ items, at = 400 }: { items: { label: string; value: ReactNode }[]; at?: number }) {
    return (
        <Box mod={{ 'wrapped-deflist': true }} style={delay(at)}>
            {items.map((row, i) => (
                <Box key={row.label} mod={{ 'wrapped-defrow': true, ...item }} style={delay(at + 120 + i * STAGGER_MS)}>
                    <Text span inherit mod={{ 'wrapped-deflabel': true }}>{row.label}</Text>
                    <Text span inherit mod={{ 'wrapped-defvalue': true }}>{row.value}</Text>
                </Box>
            ))}
        </Box>
    );
}

/** Lijst van namen onder elkaar (label-stijl). */
function NameList({ names, at = 400 }: { names: string[]; at?: number }) {
    return (
        <Box mod={{ 'wrapped-namelist': true }}>
            {names.map((n, i) => (
                <Text span inherit key={`${n}-${i}`} mod={{ 'wrapped-deflabel': true, ...item }} style={delay(at + i * STAGGER_MS)}>{n}</Text>
            ))}
        </Box>
    );
}

function Spacer() {
    return <Box mod={{ 'wrapped-spacer': true }} />;
}

/** Namen nooit midden in een woord afbreken; alleen tussen woorden. */
function Name({ children }: { children: ReactNode }) {
    return <Text span inherit mod={{ 'wrapped-name': true }}>{children}</Text>;
}

/** Zet "commissie" op een eigen regel, zodat lange namen (bijv. "Activiteitencommissie") passen. */
function CommitteeName({ name }: { name: string }) {
    const match = /^(.+?)[\s-]?(commissie)$/i.exec(name.trim());
    if (!match) return <>{name}</>;
    return (
        <>
            <Text span inherit mod={{ 'wrapped-line': true }}>{match[1]}</Text>
            <Text span inherit mod={{ 'wrapped-line': true }}>{match[2].toLowerCase()}</Text>
        </>
    );
}

const BADGES_PER_SLIDE = 3;

function plural(n: number, one: string, many: string): string {
    return n === 1 ? one : many;
}

/** Bouwt de lijst met slides op basis van de stats. Slides zonder data worden overgeslagen. */
export function buildWrappedSlides(s: SamuWrappedStats): WrappedSlide[] {
    const slides: WrappedSlide[] = [];
    const a = s.activities;

    slides.push({
        id: 'intro',
        section: 'Samu Wrapped',
        theme: 'brand',
        content: (
            <>
                <Box mod={{ 'wrapped-cover-logo': true, ...rise }} style={delay(0)}>
                    <Image src={BRAND_CONFIG.logoDarkMode} alt="Salve Mundi" fit="contain" h="100%" w="auto" />
                </Box>
                <Box component="h1" mod={{ 'wrapped-cover-title': true }}>
                    <Text span inherit mod={{ 'wrapped-line': true, ...reveal }} style={delay(120)}>Samu</Text>
                    <Text span inherit mod={{ 'wrapped-line': true, ...reveal }} style={delay(220)}>Wrapped</Text>
                </Box>
                <Text inherit mod={{ 'wrapped-subtitle': true, ...reveal }} style={delay(340)}>{s.year}</Text>
                <Body at={450}>
                    Hoi <Name>{s.firstName}</Name>. Dit was jouw jaar bij Salve Mundi, in cijfers.
                </Body>
                <Text inherit mod={{ 'wrapped-hint': true, ...rise }} style={delay(800)}>
                    Tik om verder te gaan
                </Text>
            </>
        )
    });

    if (a.total > 0) {
        const onlyPhotographer = a.photographerCount > 0 && a.photographerCount === a.total;
        const partlyPhotographer = a.photographerCount > 0 && a.photographerCount < a.total;
        slides.push({
            id: 'activities',
            section: 'Activiteiten',
            theme: 'dark',
            content: (
                <>
                    <Kicker>
                        {onlyPhotographer
                            ? 'Dit jaar fotografeerde je bij'
                            : partlyPhotographer
                                ? 'Dit jaar was je actief bij'
                                : 'Dit jaar meldde je je aan voor'}
                    </Kicker>
                    <Huge><CountUp value={a.total} /></Huge>
                    <Title at={400}>{plural(a.total, 'activiteit', 'activiteiten')}</Title>
                    {partlyPhotographer && (
                        <Body at={550}>
                            Waarvan <Strong>{a.photographerCount}</Strong> als fotograaf.
                        </Body>
                    )}
                    {a.checkedIn > 0 && (
                        <Body at={650}>Bij <Strong>{a.checkedIn}</Strong> daarvan ben je ook echt ingecheckt.</Body>
                    )}
                    {a.fastestSignup && a.fastestSignup.seconds <= 86_400 && (
                        <Body at={800}>
                            Je snelste aanmelding: <Strong>{a.fastestSignup.name}</Strong>, al {formatDuration(a.fastestSignup.seconds)} na publicatie.
                        </Body>
                    )}
                </>
            )
        });
    } else {
        slides.push({
            id: 'activities-none',
            section: 'Activiteiten',
            theme: 'dark',
            content: (
                <>
                    <Kicker>Activiteiten</Kicker>
                    <Title>Nog geen activiteit dit jaar</Title>
                    <Body>Volgend jaar staat er weer genoeg op de agenda. We zien je graag een keer.</Body>
                </>
            )
        });
    }

    if (a.longestSignupRun.count > 2) {
        const run = a.longestSignupRun;
        const shown = run.events.slice(0, 6);
        slides.push({
            id: 'signup-run',
            section: 'Op rij',
            theme: 'yellow',
            content: (
                <>
                    <Kicker>Je meldde je aan voor</Kicker>
                    <Huge><CountUp value={run.count} /></Huge>
                    <Title at={400}>activiteiten op rij</Title>
                    <NameList names={shown} at={600} />
                    {run.events.length > shown.length && (
                        <Body at={700}>…en nog <Strong>{run.events.length - shown.length}</Strong> meer.</Body>
                    )}
                </>
            )
        });
    }

    if (a.total >= 2 && a.busiestMonth && a.favoriteWeekday) {
        slides.push({
            id: 'rhythm',
            section: 'Ritme',
            theme: 'brand',
            content: (
                <>
                    <Kicker>Drukste maand</Kicker>
                    <Title at={100}>{a.busiestMonth.name}</Title>
                    <Body at={250}>
                        <Strong>{a.busiestMonth.count}</Strong> {plural(a.busiestMonth.count, 'activiteit', 'activiteiten')} in {a.busiestMonth.name}.
                    </Body>
                    <Spacer />
                    <Kicker at={500}>Favoriete dag</Kicker>
                    <Title at={600}>{a.favoriteWeekday.name}</Title>
                    {a.favoriteWeekday.count > 1 && (
                        <Body at={750}>
                            Op {a.favoriteWeekday.name} meldde je je aan voor <Strong>{a.favoriteWeekday.count}</Strong> activiteiten.
                        </Body>
                    )}
                </>
            )
        });
    }

    if (a.dates.length >= 2) {
        slides.push({
            id: 'heatmap',
            section: 'Jouw jaar',
            theme: 'dark',
            content: (
                <>
                    <Kicker>Jouw {s.year} in één oogopslag</Kicker>
                    <YearHeatmap year={s.year} dates={a.dates} />
                    <Body at={500}>
                        Op <Strong>{a.dates.length}</Strong> verschillende dagen stond er een activiteit op jouw agenda.
                    </Body>
                </>
            )
        });
    }

    if (a.topCommittee) {
        slides.push({
            id: 'top-committee',
            section: 'Favoriete commissie',
            theme: 'light',
            content: (
                <>
                    <Kicker>Je favoriete commissie</Kicker>
                    <Title at={100}><CommitteeName name={a.topCommittee.name} /></Title>
                    <Body at={300}>
                        Je meldde je aan voor <Strong>{a.topCommittee.count}</Strong> {plural(a.topCommittee.count, 'activiteit', 'activiteiten')} van deze commissie.
                    </Body>
                </>
            )
        });
    }

    if (s.topPercent !== null) {
        slides.push({
            id: 'top-percent',
            section: 'Ranking',
            theme: 'yellow',
            content: (
                <>
                    <Kicker>Je hoort bij de</Kicker>
                    <Huge fitText={`top ${s.topPercent}%`}><Text span inherit mod={{ 'wrapped-huge-prefix': true }}>top</Text><CountUp value={s.topPercent} />%</Huge>
                    <Title at={400}>actiefste leden van {s.year}</Title>
                    <Body at={600}>{getTopPercentSubtitle(s.topPercent, s.year)}</Body>
                </>
            )
        });
    }

    if (s.pubCrawls.total > 0) {
        slides.push({
            id: 'pub-crawls',
            section: 'Kroegentocht',
            theme: 'dark',
            content: (
                <>
                    <Kicker>Aangemeld voor</Kicker>
                    <Huge><CountUp value={s.pubCrawls.total} /></Huge>
                    <Title at={400}>{plural(s.pubCrawls.total, 'kroegentocht', 'kroegentochten')}</Title>
                    {s.pubCrawls.tickets > 0 && (
                        <Body at={600}>
                            Met in totaal <Strong>{s.pubCrawls.tickets}</Strong> {plural(s.pubCrawls.tickets, 'ticket', 'tickets')}. Gezellig.
                        </Body>
                    )}
                    <Text inherit mod={{ 'wrapped-note': true, ...rise }} style={delay(800)}>
                        {WRAPPED_DISCLAIMERS.pubCrawl}
                    </Text>
                </>
            )
        });
    }

    if (s.intro.participated) {
        slides.push({
            id: 'intro',
            section: 'Intro',
            theme: 'brand',
            content: (
                <>
                    <Kicker>Intro {s.year}</Kicker>
                    <Title at={100}>{s.intro.isLeader ? 'Intro-ouder' : 'Bij de Intro'}</Title>
                    <Body at={350}>
                        {s.intro.isLeader
                            ? s.intro.groupName
                                ? <>Jij begeleidde groepje <Strong>{s.intro.groupName}</Strong> door de Intro. Zonder jou geen onvergetelijke start!</>
                                : 'Jij wees de nieuwe generatie de weg tijdens de Intro. Bedankt voor je inzet!'
                            : 'Je trapte het jaar af tijdens de Intro van Salve Mundi.'}
                    </Body>
                </>
            )
        });
    }

    if (s.borrelbar.claimed) {
        slides.push({
            id: 'borrelbar',
            section: 'Borrelbar',
            theme: 'dark',
            content: (
                <>
                    <Kicker>Borrelbar</Kicker>
                    <Title at={100}>Borrelpas geclaimd</Title>
                    <Body at={350}>Jij wist jouw Borrelbar-pas in {s.year} te bemachtigen. Proost!</Body>
                </>
            )
        });
    }

    if (s.stickers.total > 0) {
        const items: { label: string; value: ReactNode }[] = [];
        if (s.stickers.cities > 0) items.push({ label: plural(s.stickers.cities, 'Stad', 'Steden'), value: s.stickers.cities });
        if (s.stickers.countries > 1) items.push({ label: 'Landen', value: s.stickers.countries });
        if (s.stickers.allTime > s.stickers.total) items.push({ label: 'Totaal ooit', value: s.stickers.allTime });
        slides.push({
            id: 'stickers',
            section: 'Stickers',
            theme: 'brand',
            content: (
                <>
                    <Kicker>Je plakte</Kicker>
                    <Huge><CountUp value={s.stickers.total} /></Huge>
                    <Title at={400}>{plural(s.stickers.total, 'sticker', 'stickers')}</Title>
                    {items.length > 0 && <DefList items={items} at={550} />}
                    {s.stickers.farthest && s.stickers.farthest.distanceKm >= 25 && (
                        <Body at={700}>
                            Je verste sticker hangt in <Strong>{s.stickers.farthest.place}</Strong>, {s.stickers.farthest.distanceKm.toLocaleString('nl-NL')} km van Fontys.
                        </Body>
                    )}
                </>
            )
        });
    }

    if (s.trips.length > 0) {
        slides.push({
            id: 'trips',
            section: 'Reizen',
            theme: 'light',
            content: (
                <>
                    <Kicker>Op reis</Kicker>
                    <Title at={100}>{s.trips.length === 1 ? s.trips[0] : `${s.trips.length} reizen`}</Title>
                    {s.trips.length > 1 && <NameList names={s.trips} at={300} />}
                    <Body at={500}>Wat op reis gebeurt, blijft op reis. Behalve deze stat.</Body>
                    <Text inherit mod={{ 'wrapped-note': true, ...rise }} style={delay(700)}>
                        {WRAPPED_DISCLAIMERS.trip}
                    </Text>
                </>
            )
        });
    }

    if (s.committees.names.length > 0) {
        const n = s.committees.names.length;
        const shownCommittees = s.committees.names.slice(0, 8);
        slides.push({
            id: 'committees',
            section: 'Commissies',
            theme: 'dark',
            content: (
                <>
                    <Kicker>Actief in</Kicker>
                    <Title at={100}>{n} {plural(n, 'commissie', 'commissies')}</Title>
                    <NameList names={shownCommittees} at={300} />
                    {n > shownCommittees.length && (
                        <Body at={450}>…en nog <Strong>{n - shownCommittees.length}</Strong> meer.</Body>
                    )}
                    <Body at={550}>
                        {s.committees.leaderOf > 0
                            ? <>Bij <Strong>{s.committees.leaderOf === 1 ? 'één' : s.committees.leaderOf}</Strong> daarvan ben je leider.</>
                            : 'Dankjewel voor je inzet.'}
                    </Body>
                </>
            )
        });
    }

    if (s.merch.items > 0) {
        slides.push({
            id: 'merch',
            section: 'Merch',
            theme: 'light',
            content: (
                <>
                    <Kicker>Merch</Kicker>
                    <Huge><CountUp value={s.merch.items} /></Huge>
                    <Title at={400}>{plural(s.merch.items, 'item', 'items')} besteld</Title>
                    <Body at={600}>Je draagt de vereniging letterlijk uit.</Body>
                </>
            )
        });
    }

    if (s.membership.daysMember && s.membership.daysMember > 0 && s.membership.memberSince) {
        const years = Math.floor(s.membership.daysMember / 365);
        const isExactYear = s.membership.daysMember % 365 === 0;
        const isLegacy = s.membership.olderThanLogging;
        slides.push({
            id: 'membership',
            section: 'Lidmaatschap',
            theme: 'brand',
            content: (
                <>
                    <Kicker>{getMembershipKicker(isLegacy)}</Kicker>
                    <Huge fitText={s.membership.daysMember.toLocaleString('nl-NL')}><CountUp value={s.membership.daysMember} duration={1600} /></Huge>
                    <Title at={400}>{plural(s.membership.daysMember, 'dag', 'dagen')} lid</Title>
                    {isLegacy ? (
                        <>
                            <Body at={600}>
                                {years >= 1
                                    ? <>Al minstens <Strong>{years} jaar</Strong> bij Salve Mundi.</>
                                    : 'Al langer bij Salve Mundi dan onze administratie.'}
                            </Body>
                            <Text inherit mod={{ 'wrapped-note': true, ...rise }} style={delay(800)}>
                                {WRAPPED_DISCLAIMERS.olderThanLogging}
                            </Text>
                        </>
                    ) : (
                        <>
                            <Body at={600}>
                                {s.membership.hadBreak ? 'Voor het eerst lid' : 'Lid sinds'} {formatWrappedDate(s.membership.memberSince)} {s.membership.memberSince.slice(0, 4)}
                                {years >= 1 ? <>, in totaal {isExactYear ? '' : 'ruim '}<Strong>{years} jaar</Strong>.</> : '. Welkom bij de vereniging.'}
                            </Body>
                            {s.membership.hadBreak && (
                                <Text inherit mod={{ 'wrapped-note': true, ...rise }} style={delay(800)}>
                                    Periodes waarin je geen lid was, tellen niet mee.
                                </Text>
                            )}
                        </>
                    )}
                </>
            )
        });
    }

    if (s.totalSpent >= 5) {
        const formattedSpent = euroFmt.format(s.totalSpent);
        slides.push({
            id: 'spent',
            section: 'Uitgaven',
            theme: 'dark',
            content: (
                <>
                    <Kicker>Uitgegeven bij Salve Mundi</Kicker>
                    <Huge fitText={formattedSpent}>{formattedSpent}</Huge>
                    <Body at={400}>Aan tickets, reizen en merch.</Body>
                    <Text inherit mod={{ 'wrapped-note': true, ...rise }} style={delay(600)}>
                        Alleen jij ziet dit. Het staat niet op je deelkaart.
                    </Text>
                </>
            )
        });
    }

    if (s.samu.events > 0) {
        const share = a.total > 0 ? Math.min(100, Math.round((a.total / s.samu.events) * 100)) : 0;
        const items = [
            { label: 'Activiteiten', value: s.samu.events.toLocaleString('nl-NL') },
            { label: 'Aanmeldingen', value: s.samu.signups.toLocaleString('nl-NL') },
            { label: 'Deelnemers', value: s.samu.participants.toLocaleString('nl-NL') },
            { label: 'Stickers', value: s.samu.stickers.toLocaleString('nl-NL') },
            { label: 'Kroegentocht-tickets', value: s.samu.pubCrawlTickets.toLocaleString('nl-NL') },
            { label: 'Borrelbar-passen', value: s.samu.borrelbarClaims.toLocaleString('nl-NL') },
            { label: 'Intro-deelnemers', value: s.samu.introParticipants.toLocaleString('nl-NL') },
            { label: 'Reizen', value: s.samu.trips.toLocaleString('nl-NL') }
        ].filter((i) => i.value !== '0');
        slides.push({
            id: 'samu-total',
            section: 'Samu in totaal',
            theme: 'light',
            content: (
                <>
                    <Kicker>Samen met iedereen</Kicker>
                    <Title at={100}>Samu in {s.year}</Title>
                    <DefList items={items} at={300} />
                    {share > 0 && (
                        <Body at={600}>Jij meldde je aan voor <Strong>{share}%</Strong> van alle activiteiten.</Body>
                    )}
                </>
            )
        });
    }

    slides.push({
        id: 'badge-featured',
        section: s.badges.isFallback ? 'Samu-type' : 'Badge',
        theme: 'brand',
        content: (
            <>
                <Text inherit mod={{ 'wrapped-badge-hero': true }} style={delay(0)} aria-hidden>{s.badges.featured.emoji}</Text>
                <Kicker at={200}>
                    {s.badges.isFallback ? `Jouw Samu-type van ${s.year}` : `Jouw meest unieke badge van ${s.year}`}
                </Kicker>
                <Title at={350}>{s.badges.featured.title}</Title>
                <Body at={550}>{s.badges.featured.description}</Body>
            </>
        )
    });

    // Overige badges in porties van 3, zodat ze ook op een kleine telefoon onder de balk passen
    const others = s.badges.others;
    const pages = Math.ceil(others.length / BADGES_PER_SLIDE);
    for (let page = 0; page < pages; page++) {
        const chunk = others.slice(page * BADGES_PER_SLIDE, (page + 1) * BADGES_PER_SLIDE);
        slides.push({
            id: `badges-other-${page}`,
            section: 'Badges',
            theme: 'light',
            content: (
                <>
                    <Kicker>{page === 0 ? 'Daarnaast verdiende je' : 'En ook nog'}</Kicker>
                    {page === 0 && (
                        <Title at={100}>
                            {others.length} {plural(others.length, 'andere badge', 'andere badges')}
                        </Title>
                    )}
                    <Box mod={{ 'wrapped-badgelist': true }}>
                        {chunk.map((b, i) => (
                            <Box key={b.id} mod={{ 'wrapped-badgerow': true, ...item }} style={delay(300 + i * 140)}>
                                <Text span inherit mod={{ 'wrapped-badge-emoji': true }} style={delay(420 + i * 140)} aria-hidden>{b.emoji}</Text>
                                <Text span inherit mod={{ 'wrapped-badge-text': true }}>
                                    <Text span inherit mod={{ 'wrapped-deflabel': true }}>{b.title}</Text>
                                    <Text span inherit mod={{ 'wrapped-badge-desc': true }}>{b.description}</Text>
                                </Text>
                            </Box>
                        ))}
                    </Box>
                    {pages > 1 && (
                        <Text inherit mod={{ 'wrapped-note': true, ...rise }} style={delay(500)}>{page + 1} / {pages}</Text>
                    )}
                </>
            )
        });
    }

    insertQuiz(slides, s);
    return slides;
}

export function formatDuration(seconds: number): string {
    if (seconds < 60) {
        const clamped = Math.max(1, Math.round(seconds));
        return `${clamped} ${plural(clamped, 'seconde', 'seconden')}`;
    }
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} ${plural(minutes, 'minuut', 'minuten')}`;
    const hours = Math.round(minutes / 60);
    return `${hours} uur`;
}

const MONTH_LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

/** Kalender met per maand een rij en per dag een vakje; dagen met een activiteit lichten op. */
function YearHeatmap({ year, dates }: { year: number; dates: string[] }) {
    const active = new Set(dates);
    return (
        <Box mod={{ 'wrapped-heat': true }} role="img" aria-label={`Kalender van ${year} met ${dates.length} dagen met een activiteit`}>
            {MONTH_LETTERS.map((letter, m) => {
                const daysInMonth = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
                return (
                    <Box key={m} mod={{ 'wrapped-heat-row': true, ...item }} style={{ ...delay(150 + m * 45), '--m': m } as CSSProperties}>
                        <Text span inherit mod={{ 'wrapped-heat-label': true }}>{letter}</Text>
                        {Array.from({ length: 31 }, (_, d) => {
                            const key = `${year}-${String(m + 1).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`;
                            const state = d >= daysInMonth ? 'none' : active.has(key) ? 'on' : 'off';
                            return (
                                <Text
                                    span
                                    inherit
                                    key={d}
                                    mod={{ 'wrapped-heat-cell': state }}
                                    style={state === 'on' ? delay(450 + m * 45 + d * 8) : undefined}
                                />
                            );
                        })}
                    </Box>
                );
            })}
        </Box>
    );
}

interface QuizSpec {
    before: string;
    question: string;
    answer: number;
    unit: string;
}

/** Minimale waarde voor een quizvraag: bij 0 of 1 is raden niet leuk. */
const MIN_QUIZ_VALUE = 3;

/** Kiest één leuke stat voor de quiz en zet die vlak vóór de slide die het antwoord laat zien. */
function insertQuiz(slides: WrappedSlide[], s: SamuWrappedStats) {
    const candidates: QuizSpec[] = [
        { before: 'stickers', question: `Hoeveel stickers plakte je in ${s.year}?`, answer: s.stickers.total, unit: 'stickers' },
        { before: 'activities', question: `Voor hoeveel activiteiten meldde je je aan in ${s.year}?`, answer: s.activities.total, unit: 'activiteiten' },
        { before: 'pub-crawls', question: 'Hoeveel kroegentocht-tickets kocht je?', answer: s.pubCrawls.tickets, unit: 'tickets' }
    ];
    const pick = candidates.find((c) => c.answer >= MIN_QUIZ_VALUE && slides.some((sl) => sl.id === c.before));
    if (!pick) return;
    const index = slides.findIndex((sl) => sl.id === pick.before);
    slides.splice(index, 0, {
        id: 'quiz',
        section: 'Quiz',
        theme: 'yellow',
        interactive: true,
        content: <QuizSlide spec={pick} />
    });
}

/**
 * Twee foute opties naast het goede antwoord. De positie van het goede antwoord (laagste, middelste
 * of hoogste) hangt af van het antwoord zelf, zodat "kies de middelste" niet altijd werkt.
 */
export function quizOptions(answer: number): number[] {
    const lower = [...new Set([Math.round(answer * 0.7), Math.round(answer * 0.45)])].filter((n) => n > 0 && n < answer);
    const higher = [...new Set([Math.round(answer * 1.4), Math.round(answer * 1.9)])].filter((n) => n > answer);
    const position = answer % 3; // 0 = laagste, 1 = midden, 2 = hoogste
    let wrong: number[];
    if (position === 0 || lower.length === 0) wrong = higher.slice(0, 2);
    else if (position === 2 && lower.length >= 2) wrong = lower.slice(0, 2);
    else wrong = [lower[0], higher[0]];
    return [answer, ...wrong].sort((x, y) => x - y);
}

function QuizSlide({ spec }: { spec: QuizSpec }) {
    const [chosen, setChosen] = useState<number | null>(null);
    const options = quizOptions(spec.answer);
    const answered = chosen !== null;

    return (
        <>
            <Kicker>Quizvraag</Kicker>
            <Title at={100}>{spec.question}</Title>
            <Box mod={{ 'wrapped-quiz': true }}>
                {options.map((n, i) => (
                    <UnstyledButton
                        key={n}
                        mod={{
                            'wrapped-quiz-option': answered ? (n === spec.answer ? 'correct' : n === chosen ? 'wrong' : 'idle') : true,
                            ...item
                        }}
                        style={delay(300 + i * 100)}
                        disabled={answered}
                        onClick={() => {
                            setChosen(n);
                            playWrappedSfx(n === spec.answer ? 'correct' : 'wrong');
                        }}
                    >
                        {n.toLocaleString('nl-NL')} {spec.unit}
                    </UnstyledButton>
                ))}
            </Box>
            {answered && (
                <>
                    <Body at={0}>
                        {chosen === spec.answer
                            ? 'Goed! Jij kent jezelf.'
                            : <>Bijna! Het waren er <Strong>{spec.answer.toLocaleString('nl-NL')}</Strong>.</>}
                    </Body>
                    <Text inherit mod={{ 'wrapped-hint': true, ...rise }} style={delay(200)}>Tik om verder te gaan</Text>
                </>
            )}
        </>
    );
}

/**
 * Houdt tekst op één regel en verkleint de letter als hij niet past.
 * Gebruikt container-query-eenheden (cqi) t.o.v. de breedte van de kaart.
 */
function oneLineFit(text: string, maxRem: number, horizontalPaddingRem = 0): CSSProperties {
    // ~0.72em per teken voor Poppins Black (cijfers/valuta zijn breder dan gemiddeld)
    const ems = Math.max(1, text.length * 0.72);
    const available = horizontalPaddingRem > 0 ? `(100cqi - ${horizontalPaddingRem}rem)` : '100cqi';
    return { fontSize: `min(${maxRem}rem, calc(${available} / ${ems.toFixed(2)}))`, whiteSpace: 'nowrap' };
}

interface ShareRow {
    label: string;
    value: ReactNode;
    /** Tekstwaarde: label boven de waarde, waarde op één regel over de volle breedte */
    text?: string;
}

/**
 * De kaart die als afbeelding gedeeld kan worden, opgemaakt als een pagina uit de brandguide
 * (beeldmerk + SALVE MUNDI, donker paars vlak, geel kop). Bevat bewust geen financiële gegevens.
 */
export function WrappedShareCard({ stats: s }: { stats: SamuWrappedStats }) {
    const rows: ShareRow[] = [
        { label: 'Activiteiten', value: s.activities.total }
    ];
    if (s.topPercent !== null) rows.push({ label: 'Ranking', value: `top ${s.topPercent}%` });
    if (s.activities.topCommittee) {
        const name = s.activities.topCommittee.name;
        rows.push({ label: 'Favoriete commissie', value: name, text: name });
    }
    if (s.membership.daysMember !== null && s.membership.daysMember > 0) {
        rows.push({ label: 'Dagen lid', value: s.membership.daysMember.toLocaleString('nl-NL') });
    }
    const committeeCount = s.committees.names.length;
    if (committeeCount > 0) rows.push({ label: 'Commissies', value: committeeCount });
    if (s.stickers.total > 0) rows.push({ label: 'Stickers', value: s.stickers.total });
    if (s.intro.participated) rows.push({ label: 'Intro', value: s.intro.isLeader ? 'Intro-ouder' : 'Meegedaan' });
    if (s.borrelbar.claimed) rows.push({ label: 'Borrelbar', value: 'Pas geclaimd' });
    if (s.merch.items > 0) rows.push({ label: 'Webshop-items', value: s.merch.items });

    return (
        <Box mod={{ 'wrapped-card': true }}>
            <Box mod={{ 'wrapped-card-head': true }}>
                <Box mod={{ 'wrapped-card-mark': true }}>
                    <Image src={BEELDMERK.brand} alt="" fit="contain" h="100%" w="auto" />
                </Box>
                <Text span inherit mod={{ 'wrapped-card-brand': true }}>Salve Mundi</Text>
            </Box>
            <Text inherit mod={{ 'wrapped-card-title': true }}>Wrapped {s.year}</Text>
            <Text inherit mod={{ 'wrapped-card-name': true }} style={oneLineFit(s.firstName, 1.5)}>
                <Name>{s.firstName}</Name>
            </Text>
            <Text inherit mod={{ 'wrapped-card-persona': true }}>{s.badges.featured.emoji} {s.badges.featured.title}</Text>
            <Box mod={{ 'wrapped-rows': true }}>
                {rows.slice(0, 6).map((r) => (
                    <Box key={r.label} mod={{ 'wrapped-row': r.text ? 'stacked' : true }}>
                        <Text span inherit mod={{ 'wrapped-row-label': true }}>{r.label}</Text>
                        <Text
                            span
                            inherit
                            mod={{ 'wrapped-row-value': true }}
                            style={r.text ? oneLineFit(r.text, 1.25) : undefined}
                        >
                            {r.value}
                        </Text>
                    </Box>
                ))}
            </Box>
            <Box mod={{ 'wrapped-card-foot': true }}>
                <Text span inherit>salvemundi.nl</Text>
                <Text span inherit>Spreid je vleugels</Text>
            </Box>
        </Box>
    );
}
