import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { type Committee } from '@salvemundi/validations/schema/committees.zod';
import { getCommittees } from '@/server/queries/commissies/public-committees.queries';

const PUBLIC_COMMITTEES_CACHE_TAG = 'public-committees';
const PUBLIC_COMMITTEES_REVALIDATE_SECONDS = 300;

function slugifyCommitteeName(name: string): string {
    return name
        .replace(/\s*(\|\||[-–—])?\s*SALVE MUNDI\s*$/gi, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^\w-]+/g, '')
        .replace(/--+/g, '-');
}

export const getCachedPublicCommittees = unstable_cache(
    async (): Promise<Committee[]> => getCommittees(),
    ['public:committees'],
    {
        revalidate: PUBLIC_COMMITTEES_REVALIDATE_SECONDS,
        tags: [PUBLIC_COMMITTEES_CACHE_TAG],
    }
);

export async function getCachedPublicCommitteeBySlug(slug: string): Promise<Committee | null> {
    const committees = await getCachedPublicCommittees();
    return committees.find((committee) => (
        slugifyCommitteeName(committee.name) === slug || committee.commissie_token === slug
    )) ?? null;
}

export function revalidatePublicCommitteesCache(): void {
    revalidateTag(PUBLIC_COMMITTEES_CACHE_TAG, 'max');
    revalidatePath('/commissies');
    revalidatePath('/commissies/bestuur');
}
