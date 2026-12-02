// OG-image route voor de activiteit detailpagina (Refactored)
import { ImageResponse } from 'next/og';
import { BRAND_COLORS } from '@/lib/config/theme';
import { getActivityBySlug } from '@/server/actions/events/activiteiten/activiteiten-public.actions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

async function fetchDirectusOgImage(imageId: string): Promise<string | null> {
    const directusUrl = process.env.INTERNAL_DIRECTUS_URL;
    const token = process.env.DIRECTUS_STATIC_TOKEN;
    if (!directusUrl || !token) return null;

    const url = `${directusUrl.replace(/\/$/, '')}/assets/${encodeURIComponent(imageId)}?width=600&height=630&fit=cover&format=png`;

    try {
        const res = await fetch(url, {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(4000),
            cache: 'no-store',
        });

        if (!res.ok) return null;

        const contentType = res.headers.get('content-type') || '';
        if (!contentType.startsWith('image/png') && !contentType.startsWith('image/jpeg')) {
            return null;
        }

        const arrayBuffer = await res.arrayBuffer();
        if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > 2 * 1024 * 1024) {
            return null;
        }

        const mimeType = contentType.split(';')[0].trim();
        return `data:${mimeType};base64,${Buffer.from(arrayBuffer).toString('base64')}`;
    } catch {
        return null;
    }
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const activity = await getActivityBySlug(id);

    const title = activity?.name || 'Activiteit';
    
    // We only display the short_description (TL;DR) on the OG image preview, avoiding the long announcement text
    const description = activity?.short_description || '';

    // Format the price nicely
    const priceVal = activity?.price_non_members;
    const priceMem = activity?.price_members;
    let price = 'Gratis';
    if (priceVal !== undefined && Number(priceVal) > 0) {
        if (priceMem !== undefined && Number(priceMem) > 0 && priceMem !== priceVal) {
            price = `v.a. €${priceMem}`;
        } else {
            price = `€${priceVal}`;
        }
    } else if (priceMem !== undefined && Number(priceMem) > 0) {
        price = `v.a. €${priceMem}`;
    }

    const dateStr = activity?.event_date ? new Date(activity.event_date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }) : 'Binnenkort';
    const timeStr = activity?.event_date ? new Date(activity.event_date).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : '';

    const rawImage = activity?.image;
    const imageId = typeof rawImage === 'string'
        ? rawImage
        : (rawImage && typeof rawImage === 'object' ? rawImage.id : null);

    const imageSrc = imageId ? await fetchDirectusOgImage(imageId) : null;
    const showRightColumn = !!imageSrc;

    return new ImageResponse(
        (
            <div
                style={{
                    height: '100%',
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'row',
                    backgroundColor: 'white',
                    fontFamily: 'sans-serif',
                }}
            >
                {/* Left Column (60% or 100%) */}
                <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    padding: '60px 80px',
                    width: showRightColumn ? '60%' : '100%',
                    position: 'relative',
                }}>
                    <p style={{ fontSize: 22, fontWeight: 700, color: BRAND_COLORS.purple, textTransform: 'uppercase', letterSpacing: 4, marginBottom: 16 }}>
                        Activiteit
                    </p>
                    <h1 style={{ fontSize: 84, fontWeight: 900, color: BRAND_COLORS.darkBase, marginBottom: 32, lineHeight: 1.1, letterSpacing: -2 }}>
                        {title}
                    </h1>

                    {/* Metadata Row */}
                    <div style={{ display: 'flex', gap: 16, marginBottom: 32 }}>
                        <div style={{ display: 'flex', alignItems: 'center', backgroundColor: BRAND_COLORS.lightBase, padding: '12px 24px', borderRadius: 100, border: `1px solid ${BRAND_COLORS.lightBase}` }}>
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={BRAND_COLORS.purple} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 12 }}><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                            <span style={{ fontSize: 22, fontWeight: 700, color: BRAND_COLORS.purple }}>{dateStr} {timeStr}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', backgroundColor: BRAND_COLORS.lightBase, padding: '12px 24px', borderRadius: 100, border: `1px solid ${BRAND_COLORS.lightBase}` }}>
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={BRAND_COLORS.purple} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 12 }}><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" /><line x1="7" y1="7" x2="7.01" y2="7" /></svg>
                            <span style={{ fontSize: 22, fontWeight: 700, color: BRAND_COLORS.purple }}>{price}</span>
                        </div>
                    </div>

                    {description ? (
                        <p style={{ fontSize: 28, color: BRAND_COLORS.darkSurface, lineHeight: 1.5, maxWidth: 600, whiteSpace: 'pre-wrap', marginBottom: 32 }}>
                            {description.length > 180 ? description.substring(0, 180) + '...' : description}
                        </p>
                    ) : null}

                    {/* Logo bottom-left */}
                    <div style={{ position: 'absolute', bottom: 40, left: 80, display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{ width: 32, height: 32, backgroundColor: BRAND_COLORS.purple, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <span style={{ color: 'white', fontSize: 18, fontWeight: 'bold' }}>S</span>
                        </div>
                        <span style={{ fontSize: 20, fontWeight: 700, color: BRAND_COLORS.purple, letterSpacing: -1 }}>SALVE MUNDI</span>
                    </div>
                </div>

                {/* Right Column (40%) */}
                {imageSrc && (
                    <div style={{
                        width: '40%',
                        height: '100%',
                        display: 'flex',
                        padding: '40px 40px 40px 0',
                    }}>
                        <div style={{
                            width: '100%',
                            height: '100%',
                            backgroundColor: BRAND_COLORS.lightBase,
                            borderRadius: 40,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            border: `1px solid ${BRAND_COLORS.lightBase}`,
                            position: 'relative',
                            overflow: 'hidden',
                        }}>

                            <img
                                src={imageSrc}
                                alt={title}
                                style={{
                                    width: '100%',
                                    height: '100%',
                                    objectFit: 'cover',
                                }}
                            />
                        </div>
                    </div>
                )}
            </div>
        ),
        {
            ...size,
            headers: {
                'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
            },
        }
    );
}
