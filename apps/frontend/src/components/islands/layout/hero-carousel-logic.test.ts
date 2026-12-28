import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildCarouselTrack,
    getInitialTrackIndex,
    isTrackOnClone,
    normalizeCloneTrackIndex,
    resolveHeroSlideUrls,
    stepTrackIndex,
} from './hero-carousel-logic';

const FALLBACK_URL = '/img/Logo.png';
const resolveMockUrl = (id: string): string => `/api/assets/${id}`;

void describe('hero-carousel-logic', () => {
    void describe('resolveHeroSlideUrls', () => {
        void it('valt terug op één fallback-logo bij 0 banners', () => {
            assert.deepEqual(
                resolveHeroSlideUrls([], FALLBACK_URL, resolveMockUrl),
                [FALLBACK_URL]
            );
        });

        void it('filtert banners met null, undefined of lege afbeelding_id weg vóór sortering', () => {
            const urls = resolveHeroSlideUrls(
                [
                    { display_order: 2, afbeelding_id: 'img-b' },
                    { display_order: 0, afbeelding_id: null },
                    { display_order: 3, afbeelding_id: '   ' },
                    { display_order: 1, afbeelding_id: { id: 'img-a' } },
                    { display_order: 4, afbeelding_id: { id: '' } },
                    { display_order: 5, afbeelding_id: undefined },
                ],
                FALLBACK_URL,
                resolveMockUrl
            );

            assert.deepEqual(urls, ['/api/assets/img-a', '/api/assets/img-b']);
        });

        void it('valt terug op één fallback-logo wanneer alle banners een ongeldige afbeelding hebben', () => {
            const urls = resolveHeroSlideUrls(
                [
                    { display_order: 0, afbeelding_id: null },
                    { display_order: 1, afbeelding_id: '' },
                    { display_order: 2, afbeelding_id: { id: '  ' } },
                ],
                FALLBACK_URL,
                resolveMockUrl
            );

            assert.deepEqual(urls, [FALLBACK_URL]);
        });
    });

    void describe('buildCarouselTrack & getInitialTrackIndex', () => {
        void it('bouwt lege track bij 0 slides', () => {
            assert.deepEqual(buildCarouselTrack([]), []);
            assert.equal(getInitialTrackIndex(0), 0);
        });

        void it('bouwt track zonder clones bij 1 slide', () => {
            const track = buildCarouselTrack(['/a.webp']);
            assert.equal(track.length, 1);
            assert.deepEqual(track.at(0), {
                key: 'slide-0',
                src: '/a.webp',
                slideIndex: 0,
                isClone: false,
            });
            assert.equal(getInitialTrackIndex(1), 0);
        });

        void it('bouwt [last, ...slides, first] met startindex 1 bij 2 slides', () => {
            const track = buildCarouselTrack(['/a.webp', '/b.webp']);
            assert.equal(track.length, 4);
            assert.equal(getInitialTrackIndex(2), 1);
            assert.deepEqual(
                track.map((item) => ({ src: item.src, slideIndex: item.slideIndex, isClone: item.isClone })),
                [
                    { src: '/b.webp', slideIndex: 1, isClone: true },
                    { src: '/a.webp', slideIndex: 0, isClone: false },
                    { src: '/b.webp', slideIndex: 1, isClone: false },
                    { src: '/a.webp', slideIndex: 0, isClone: true },
                ]
            );
        });

        void it('bouwt [last, ...slides, first] met startindex 1 bij N slides', () => {
            const slides = ['/1.webp', '/2.webp', '/3.webp', '/4.webp', '/5.webp'];
            const track = buildCarouselTrack(slides);
            assert.equal(track.length, 7);
            assert.equal(getInitialTrackIndex(5), 1);
            assert.equal(track.at(0)?.src, '/5.webp');
            assert.equal(track.at(0)?.isClone, true);
            assert.equal(track.at(1)?.src, '/1.webp');
            assert.equal(track.at(1)?.isClone, false);
            assert.equal(track.at(6)?.src, '/1.webp');
            assert.equal(track.at(6)?.isClone, true);
        });
    });

    void describe('stepTrackIndex & normalizeCloneTrackIndex', () => {
        void it('blijft op 0 bij 0 of 1 slide', () => {
            assert.equal(stepTrackIndex(0, 0, 1, false), 0);
            assert.equal(stepTrackIndex(0, 1, 1, false), 0);
            assert.equal(stepTrackIndex(0, 1, -1, false), 0);
            assert.equal(normalizeCloneTrackIndex(0, 1), null);
        });

        void it('loopt naadloos vooruit en achteruit rond bij exact 2 slides', () => {
            // Vooruit: 1 -> 2 -> 3 (tail clone) -> normalize 1
            assert.equal(stepTrackIndex(1, 2, 1, false), 2);
            assert.equal(stepTrackIndex(2, 2, 1, false), 3);
            assert.equal(isTrackOnClone(3, 2), true);
            assert.equal(normalizeCloneTrackIndex(3, 2), 1);

            // Achteruit vanaf eerste slide: 1 -> 0 (head clone) -> normalize 2
            assert.equal(stepTrackIndex(1, 2, -1, false), 0);
            assert.equal(isTrackOnClone(0, 2), true);
            assert.equal(normalizeCloneTrackIndex(0, 2), 2);

            // Clamping bij snel herhaald swipen op clone-grens
            assert.equal(stepTrackIndex(3, 2, 1, false), 3);
            assert.equal(stepTrackIndex(0, 2, -1, false), 0);
        });

        void it('loopt naadloos vooruit en achteruit rond bij N slides (N = 4)', () => {
            assert.equal(stepTrackIndex(4, 4, 1, false), 5);
            assert.equal(normalizeCloneTrackIndex(5, 4), 1);

            assert.equal(stepTrackIndex(1, 4, -1, false), 0);
            assert.equal(normalizeCloneTrackIndex(0, 4), 4);

            assert.equal(normalizeCloneTrackIndex(2, 4), null);
            assert.equal(isTrackOnClone(2, 4), false);
        });

        void it('wrapt bij reducedMotion direct binnen echte slide-indices zonder clones', () => {
            // 2 slides
            assert.equal(stepTrackIndex(1, 2, 1, true), 2);
            assert.equal(stepTrackIndex(2, 2, 1, true), 1);
            assert.equal(stepTrackIndex(1, 2, -1, true), 2);

            // 4 slides vanaf clone-positie herstelt ook veilig
            assert.equal(stepTrackIndex(5, 4, 1, true), 2);
            assert.equal(stepTrackIndex(0, 4, -1, true), 3);
        });
    });
});
