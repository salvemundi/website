export interface NominatimAddress {
    city?: string;
    town?: string;
    village?: string;
    suburb?: string;
    municipality?: string;
    county?: string;
    country?: string;
}

export interface NominatimResponse {
    address?: NominatimAddress;
}

export interface LocationSearchResult {
    lat: number;
    lng: number;
    displayName: string;
    city: string;
    country: string;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const toRad = (deg: number): number => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function searchLocations(query: string): Promise<LocationSearchResult[]> {
    if (!query.trim()) return [];

    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&accept-language=nl&q=${encodeURIComponent(query)}`,
            { signal: AbortSignal.timeout(5000) }
        );

        if (!response.ok) return [];

        const items = (await response.json()) as Array<{ lat: string; lon: string; display_name?: string; address?: NominatimAddress }>;

        return items
            .map((item) => {
                const addr = item.address || {};
                return {
                    lat: parseFloat(item.lat),
                    lng: parseFloat(item.lon),
                    displayName: item.display_name || '',
                    city: addr.city || addr.town || addr.village || addr.suburb || addr.municipality || addr.county || '',
                    country: addr.country || ''
                };
            })
            .filter((item) => !Number.isNaN(item.lat) && !Number.isNaN(item.lng));
    } catch {
        return [];
    }
}

export async function reverseGeocode(latitude: number, longitude: number): Promise<{ city: string; country: string }> {
    let city = '';
    let country = '';

    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&accept-language=nl`,
            { signal: AbortSignal.timeout(5000) }
        );

        if (response.ok) {
            const geoData = (await response.json()) as NominatimResponse;
            const addr = geoData.address || {};
            city = addr.city || addr.town || addr.village || addr.suburb || addr.municipality || addr.county || '';
            country = addr.country || '';
        }
    } catch {
        
    }

    return { city, country };
}
