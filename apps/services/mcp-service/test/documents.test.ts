import { describe, expect, it, vi } from 'bun:test';
import type { UserContext } from '../src/auth/jwt.js';
import { FILE_FIELDS_EXPAND, resolveGraphUrl, SourceUnavailableError, type GraphReader } from '../src/graph/client.js';
import { combineFileSources, createGraphFileSources, FolderNotFoundError, type FileMeta, type FileSource, type FileSourceFactory } from '../src/graph/files.js';
import { documentParts, documentScore } from '../src/tools/index.js';
import { callTool, makeApp, page, rpc, sourceOf } from './helpers.js';

const SITE = 'contoso.sharepoint.com,aaa,bbb';
const FETCHED = new Date('2026-11-01T12:00:00Z');
const user: UserContext = { key: 'a', token: 'user-token-a', scopes: ['bijbel.read'] };

const meta = (over: Partial<FileMeta> & Pick<FileMeta, 'id' | 'naam'>): FileMeta => ({
    pad: over.naam, type: over.naam.split('.').pop()!, grootte: 100, gewijzigd: '2026-10-01T00:00:00Z',
    url: `https://contoso.sharepoint.com/sites/bijbel/Documenten/${over.naam}`, leesbaar: true, beschrijving: null, trefwoorden: null, map: 'Statuten en reglementen', ...over,
});

/** In-memory documentbron; telt welke bestanden op inhoud zijn gelezen. */
function memoryDocs(entries: { file: FileMeta; tekst: string }[]) {
    const read = vi.fn((id: string) => {
        const e = entries.find((x) => x.file.id === id);
        return Promise.resolve(e ? { file: e.file, tekst: e.tekst, fetchedAt: FETCHED, stale: false } : null);
    });
    const src: FileSource = {
        list: () => Promise.resolve({ files: entries.map((e) => e.file), truncated: false, fetchedAt: FETCHED, stale: false }),
        read,
        bytes: (id) => Promise.resolve(entries.some((e) => e.file.id === id) ? { file: entries.find((e) => e.file.id === id)!.file, data: Buffer.from('x'), fetchedAt: FETCHED, stale: false } : null),
    };
    return { src, read };
}

const STATUTEN = {
    file: meta({ id: 'S1', naam: 'Statuten 2024.pdf', beschrijving: 'Statuten van Salve Mundi: lidmaatschap, bestuur, ALV en stemrecht.', trefwoorden: 'statuten, ALV, stemrecht' }),
    tekst: '[Pagina 1]\nArtikel 1 Naam\nDe vereniging heet Salve Mundi.\n\n[Pagina 2]\nArtikel 9 Stemrecht\nIeder lid heeft één stem in de algemene ledenvergadering.',
};
const HUISREGELS = {
    file: meta({ id: 'H1', naam: 'Huisregels.docx', beschrijving: 'Huisregels voor activiteiten en de verenigingsruimte.' }),
    tekst: 'Roken is niet toegestaan. Ieder lid ruimt zijn eigen rommel op.',
};
const REGLEMENT = {
    file: meta({ id: 'R1', naam: 'Huishoudelijk reglement.docx', beschrijving: 'Contributie en declaraties.' }),
    tekst: 'De contributie wordt jaarlijks door de ALV vastgesteld.',
};

type Hit = { bron_type: string; bestand_id?: string; pagina_id?: string; type: string; inhoud: string; sectie: { nummer: number; titel: string | null } | null };

describe('Graph-query voor beschrijvingskolommen', () => {
    it('staat alleen de exacte expand van Beschrijving en Trefwoorden toe', () => {
        expect(() => resolveGraphUrl(`/sites/${SITE}/drive/items/01A/children?$select=id,name&$top=200&${FILE_FIELDS_EXPAND}`)).not.toThrow();
        for (const bad of [
            `/sites/${SITE}/drive/items/01A/children?$expand=listItem($expand=fields)`,
            `/sites/${SITE}/drive/items/01A/children?$expand=permissions($select=id)`,
            `/sites/${SITE}/drive/items/01A/children?${FILE_FIELDS_EXPAND.replace('Trefwoorden', 'Trefwoorden,Title')}`,
            `/sites/${SITE}/drive/items/01A/children?${FILE_FIELDS_EXPAND})`,
        ]) expect(() => resolveGraphUrl(bad), bad).toThrow();
    });
});

describe('bestandsbron met beschrijvingen', () => {
    const child = (id: string, name: string, fields?: Record<string, unknown>) => ({
        id, name, size: 10, lastModifiedDateTime: '2026-10-01T00:00:00Z', webUrl: `https://contoso.sharepoint.com/sites/bijbel/Documenten/${name}`, file: {},
        ...(fields ? { listItem: { fields } } : {}),
    });

    function graph(rejectExpand: boolean) {
        const calls: string[] = [];
        const g: GraphReader = {
            get(u) {
                calls.push(u);
                if (u.includes('/lists?')) return Promise.resolve({ value: [] });
                if (u.includes('/drive/root:/')) return Promise.resolve({ id: 'ROOT', name: 'Statuten', folder: {} });
                if (u.includes('/items/ROOT/children')) {
                    const expand = u.includes('$expand');
                    if (rejectExpand && expand) return Promise.reject(new SourceUnavailableError('Graph status 400'));
                    return Promise.resolve({ value: [
                        child('S1', 'Statuten.pdf', expand ? { Beschrijving: '  Statuten   van Salve Mundi ', Trefwoorden: [{ Label: 'ALV' }, 'stemrecht', 3] } : undefined),
                        child('L1', 'Leeg.pdf', expand ? { Beschrijving: '' } : undefined),
                    ] });
                }
                return Promise.reject(new Error('onverwacht pad ' + u));
            },
        };
        return { g, calls };
    }
    const sources = (g: GraphReader) => createGraphFileSources(g, { siteId: SITE, rootPath: '/Statuten', ttlMs: 60_000, maxFileBytes: 1000, maxDownloadBytes: 1000, exchange: (t) => Promise.resolve(`g-${t}`), download: { download: () => Promise.resolve(Buffer.alloc(0)) } });

    it('leest Beschrijving en Trefwoorden als korte platte tekst', async () => {
        const { g, calls } = graph(false);
        const files = (await sources(g)(user).list()).files;
        expect(files.find((f) => f.id === 'S1')).toMatchObject({ beschrijving: 'Statuten van Salve Mundi', trefwoorden: 'ALV, stemrecht' });
        expect(files.find((f) => f.id === 'L1')).toMatchObject({ beschrijving: null, trefwoorden: null });
        expect(files.every((f) => f.map === 'Statuten' && !f.pad.includes('/'))).toBe(true); // pad relatief, map apart
        expect(calls.find((c) => c.includes('/children'))).toContain(FILE_FIELDS_EXPAND);
    });

    it('valt terug op een lijst zonder kolommen als Graph de expand weigert', async () => {
        const { g, calls } = graph(true);
        const files = (await sources(g)(user).list()).files;
        expect(files.map((f) => [f.id, f.beschrijving])).toEqual([['L1', null], ['S1', null]]);
        expect(calls.filter((c) => c.includes('/children'))).toHaveLength(2);
    });

    it('combineert mappen tot één bron zonder dubbele bestanden', async () => {
        const a = memoryDocs([STATUTEN, HUISREGELS]).src;
        const b = memoryDocs([HUISREGELS, REGLEMENT]).src;
        const both = combineFileSources([a, b]);
        expect((await both.list()).files.map((f) => f.id)).toEqual(['S1', 'H1', 'R1']);
        expect((await both.read('R1'))?.file.naam).toBe('Huishoudelijk reglement.docx');
        expect(await both.read('BUITEN')).toBeNull();
    });

    it('laat een ontbrekende map de andere mappen niet blokkeren', async () => {
        const missing: FileSource = { list: () => Promise.reject(new FolderNotFoundError('weg')), read: () => Promise.reject(new FolderNotFoundError('weg')), bytes: () => Promise.reject(new FolderNotFoundError('weg')) };
        const both = combineFileSources([missing, memoryDocs([REGLEMENT]).src]);
        const snap = await both.list();
        expect(snap.files.map((f) => f.id)).toEqual(['R1']);
        expect(snap.truncated).toBe(true);
        expect((await both.read('R1'))?.file.id).toBe('R1');
        await expect(both.read('BUITEN')).rejects.toBeInstanceOf(FolderNotFoundError); // niets gevonden + fout: fout doorgeven
        await expect(combineFileSources([missing, missing]).list()).rejects.toBeInstanceOf(FolderNotFoundError);
    });
});

describe('kandidaten en delen', () => {
    it('scoort op naam, trefwoorden, beschrijving en map; anders geen kandidaat', () => {
        expect(documentScore(STATUTEN.file, ['stemrecht'])).toBeGreaterThan(documentScore(REGLEMENT.file, ['alv']));
        expect(documentScore(HUISREGELS.file, ['stemrecht'])).toBe(0);
        expect(documentScore(HUISREGELS.file, ['reglementen'])).toBeGreaterThan(0); // via de ingestelde map, ook bij een bestand direct in die map
        expect(documentScore({ ...HUISREGELS.file, map: 'Sjablonen' }, ['reglementen'])).toBe(0);
        expect(documentScore(STATUTEN.file, ['pdf'])).toBe(0); // extensie telt niet
    });
    it('splitst op [Pagina n] en [Dia n]; Word/tekst blijft één deel', () => {
        expect(documentParts(STATUTEN.tekst).map((p) => [p.nummer, p.titel])).toEqual([[1, 'Pagina 1'], [2, 'Pagina 2']]);
        expect(documentParts('[Dia 3]\nWelkom')[0]).toMatchObject({ nummer: 3, titel: 'Dia 3', tekst: 'Welkom' });
        expect(documentParts(HUISREGELS.tekst)).toEqual([{ nummer: 1, titel: null, tekst: HUISREGELS.tekst }]);
        expect(documentParts('  ')).toEqual([]);
    });
});

describe('zoeken in documenten via MCP', () => {
    const app = (docs: FileSource, over: NodeJS.ProcessEnv = {}) => makeApp(sourceOf([page()]), over, undefined, undefined, () => docs);

    it('vindt een letterlijk fragment op de juiste pdf-pagina en leest alleen kandidaten', async () => {
        const { src, read } = memoryDocs([STATUTEN, HUISREGELS, REGLEMENT]);
        const { data } = await callTool(await app(src), 'zoek_in_bijbel', { query: 'stemrecht' });
        const r = (data!.resultaten as Hit[])[0]!;
        expect(r).toMatchObject({ bron_type: 'document', bestand_id: 'S1', type: 'letterlijk_fragment', sectie: { nummer: 2, titel: 'Pagina 2' } });
        // Fragment loopt vanaf de treffer (de kop) door, zodat de tekst eronder meekomt.
        expect(r.inhoud).toBe('Artikel 9 Stemrecht\nIeder lid heeft één stem in de algemene ledenvergadering.');
        expect(read.mock.calls.map((c) => c[0])).toEqual(['S1']);
        expect(data).toMatchObject({ documenten_totaal: 3, documenten_kandidaten: 1, documenten_op_inhoud_doorzocht: 1, documenten_beperkt: true });
    });

    it('zet pagina- en documenttreffers in één lijst met bron_type', async () => {
        const { src } = memoryDocs([STATUTEN]);
        const withPage = makeApp(sourceOf([page({ secties: [{ nummer: 1, titel: 'ALV', tekst: 'De ALV is twee keer per jaar.' }] })]), {}, undefined, undefined, () => src);
        const hits = (await callTool(await withPage, 'zoek_in_bijbel', { query: 'ALV' })).data!.resultaten as Hit[];
        expect(new Set(hits.map((h) => h.bron_type))).toEqual(new Set(['pagina', 'document']));
    });

    it('maakt van een treffer op alleen de bestandsnaam geen inhoudstreffer per pagina', async () => {
        const { src, read } = memoryDocs([{ ...STATUTEN, file: { ...STATUTEN.file, beschrijving: 'Oprichtingsakte.', trefwoorden: null } }]);
        const hits = (await callTool(await app(src), 'zoek_in_bijbel', { query: 'statuten' })).data!.resultaten as Hit[];
        expect(read).toHaveBeenCalledTimes(1); // wel kandidaat (op naam) en gelezen
        expect(hits).toHaveLength(1);
        expect(hits[0]).toMatchObject({ bron_type: 'document', type: 'document_beschrijving', sectie: null });
    });

    it('leest documenten ook als de sjablonenmap ontbreekt', async () => {
        const { src } = memoryDocs([STATUTEN]);
        const missing: FileSourceFactory = () => ({ list: () => Promise.reject(new FolderNotFoundError('weg')), read: () => Promise.reject(new FolderNotFoundError('weg')), bytes: () => Promise.reject(new FolderNotFoundError('weg')) });
        const a = await makeApp(sourceOf([page()]), {}, undefined, missing, () => src);
        expect((await callTool(a, 'lees_sjabloon', { bestand_id: 'S1' })).data).toMatchObject({ status: 'gevonden', naam: 'Statuten 2024.pdf' });
        expect((await callTool(a, 'download_sjabloon', { bestand_id: 'S1' })).data).toMatchObject({ status: 'gevonden' });
        expect((await callTool(a, 'lees_sjabloon', { bestand_id: 'BUITEN' })).isError).toBe(true); // nergens gevonden + map weg: nette fout
    });

    it('geeft de beschrijving als type document_beschrijving als alleen die overeenkomt', async () => {
        const { src } = memoryDocs([REGLEMENT]);
        const hits = (await callTool(await app(src), 'zoek_in_bijbel', { query: 'declaraties' })).data!.resultaten as Hit[];
        expect(hits[0]).toMatchObject({ bron_type: 'document', type: 'document_beschrijving', inhoud: 'Contributie en declaraties.', sectie: null });
    });

    it('respecteert MCP_MAX_SEARCH_FILES en zet het uit met 0', async () => {
        const many = memoryDocs([STATUTEN, REGLEMENT]);
        await callTool(await app(many.src, { MCP_MAX_SEARCH_FILES: '1' }), 'zoek_in_bijbel', { query: 'alv' });
        expect(many.read).toHaveBeenCalledTimes(1);

        const off = memoryDocs([STATUTEN]);
        const { data } = await callTool(await app(off.src, { MCP_MAX_SEARCH_FILES: '0' }), 'zoek_in_bijbel', { query: 'stemrecht' });
        expect(off.read).not.toHaveBeenCalled();
        expect(data).toMatchObject({ status: 'niet_gevonden' });
        expect(data).not.toHaveProperty('documenten_totaal');
    });

    it('meldt bij niets gevonden hoeveel documenten op inhoud zijn doorzocht', async () => {
        const { src } = memoryDocs([STATUTEN, HUISREGELS]);
        const { data } = await callTool(await app(src), 'zoek_in_bijbel', { query: 'kerstdiner' });
        expect(data).toMatchObject({ status: 'niet_gevonden', documenten_op_inhoud_doorzocht: 0, documenten_beperkt: true });
        expect(String(data!.melding)).toMatch(/0 op inhoud doorzocht/);
    });

    it('blijft pagina\'s doorzoeken als de documentbron faalt, en slaat een onleesbaar document over', async () => {
        const broken: FileSource = { list: () => Promise.reject(new SourceUnavailableError('weg')), read: () => Promise.resolve(null), bytes: () => Promise.resolve(null) };
        const { data } = await callTool(await app(broken), 'zoek_in_bijbel', { query: 'alcohol' });
        expect(data).toMatchObject({ status: 'gevonden', documenten_niet_beschikbaar: true });

        const { src, read } = memoryDocs([STATUTEN]);
        read.mockRejectedValueOnce(new Error('kapot'));
        const r = await callTool(await app(src), 'zoek_in_bijbel', { query: 'stemrecht' });
        expect(r.data).toMatchObject({ documenten_op_inhoud_doorzocht: 0 });
        expect((r.data!.resultaten as Hit[])[0]).toMatchObject({ type: 'document_beschrijving' });
    });

    it('lijst_documenten toont beschrijvingen en lees_sjabloon leest documenten; zonder documentbron niet', async () => {
        const { src } = memoryDocs([STATUTEN, HUISREGELS]);
        const a = await app(src);
        const list = await callTool(a, 'lijst_documenten', {});
        expect((list.data!.bestanden as { bestand_id: string; beschrijving: string | null }[])[0]).toMatchObject({ bestand_id: 'S1', beschrijving: STATUTEN.file.beschrijving });
        expect((await callTool(a, 'lees_sjabloon', { bestand_id: 'S1' })).data).toMatchObject({ status: 'gevonden', naam: 'Statuten 2024.pdf' });
        const tools = (await rpc(a, 'tools/list', {})).json<{ result: { tools: { name: string }[] } }>().result.tools.map((t) => t.name);
        expect(tools).toContain('lijst_documenten');
        expect(tools).not.toContain('lijst_sjablonen');

        const plain = await makeApp(sourceOf([page()]));
        expect((await callTool(plain, 'lijst_documenten', {})).isError).toBe(true);
        const hit = (await callTool(plain, 'zoek_in_bijbel', { query: 'alcohol' })).data!.resultaten as Hit[];
        expect(hit[0]).not.toHaveProperty('bron_type');
    });
});
