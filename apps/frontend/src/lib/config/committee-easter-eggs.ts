/**
 * Easter egg: clicking (left or right) a committee's picture on its public page swaps it
 * for the image below. Keyed by `committees.commissie_token`.
 *
 * Value: a Directus file ID (upload the image under Files in Directus and copy
 * its ID) or a path under /public. Committees not listed here keep the normal
 * right-click behaviour.
 */
export const COMMITTEE_EASTER_EGG_IMAGES: Readonly<Record<string, string>> = {
    // ict: '<directus-file-id>',
};
