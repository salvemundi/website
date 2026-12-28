import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { optimizeUploadBuffer } from './media';

void describe('optimizeUploadBuffer', () => {
    void it('resizes oversized raster images to max 2048px WebP and strips EXIF metadata', async () => {
        const inputWithExif = await sharp({
            create: {
                width: 2600,
                height: 1300,
                channels: 3,
                background: { r: 90, g: 55, b: 97 },
            },
        })
            .withExif({
                IFD0: {
                    Make: 'TestCamera',
                    Model: 'PrivateModel',
                },
            })
            .jpeg({ quality: 95 })
            .toBuffer();

        const inputMeta = await sharp(inputWithExif).metadata();
        assert.ok(inputMeta.exif);

        const result = await optimizeUploadBuffer(inputWithExif, 'vakantie-foto.JPG', 'image/jpeg');

        assert.equal(result.filename, 'vakantie-foto.webp');
        assert.equal(result.mimeType, 'image/webp');

        const outputMeta = await sharp(result.buffer).metadata();
        assert.equal(outputMeta.format, 'webp');
        assert.equal(outputMeta.width, 2048);
        assert.equal(outputMeta.height, 1024);
        assert.equal(outputMeta.exif, undefined);
    });

    void it('converts smaller PNG images with alpha to WebP without enlarging', async () => {
        const smallPng = await sharp({
            create: {
                width: 320,
                height: 200,
                channels: 4,
                background: { r: 90, g: 55, b: 97, alpha: 0.5 },
            },
        })
            .png()
            .toBuffer();

        const result = await optimizeUploadBuffer(smallPng, 'banner.png', 'image/png');

        assert.equal(result.filename, 'banner.webp');
        assert.equal(result.mimeType, 'image/webp');

        const outputMeta = await sharp(result.buffer).metadata();
        assert.equal(outputMeta.format, 'webp');
        assert.equal(outputMeta.width, 320);
        assert.equal(outputMeta.height, 200);
        assert.equal(outputMeta.hasAlpha, true);
    });

    void it('optimizes static AVIF uploads into bounded EXIF-free WebP', async () => {
        const avifInput = await sharp({
            create: {
                width: 2400,
                height: 1200,
                channels: 3,
                background: { r: 90, g: 55, b: 97 },
            },
        })
            .avif({ quality: 70 })
            .toBuffer();

        const result = await optimizeUploadBuffer(avifInput, 'iphone-photo.avif', 'image/avif');
        assert.equal(result.filename, 'iphone-photo.webp');
        assert.equal(result.mimeType, 'image/webp');

        const outputMeta = await sharp(result.buffer).metadata();
        assert.equal(outputMeta.format, 'webp');
        assert.equal(outputMeta.width, 2048);
        assert.equal(outputMeta.height, 1024);
        assert.equal(outputMeta.exif, undefined);
    });

    void it('preserves animated WebP uploads without flattening frames', async () => {
        const frame1 = await sharp({
            create: { width: 16, height: 16, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
        }).png().toBuffer();
        const frame2 = await sharp({
            create: { width: 16, height: 16, channels: 4, background: { r: 90, g: 55, b: 97, alpha: 1 } },
        }).png().toBuffer();

        const animatedWebp = await sharp([frame1, frame2], { join: { animated: true } })
            .webp({ delay: [100, 100], loop: 0 })
            .toBuffer();

        const meta = await sharp(animatedWebp, { animated: true }).metadata();
        assert.equal(meta.pages, 2);

        const result = await optimizeUploadBuffer(animatedWebp, 'dance.webp', 'image/webp');
        assert.equal(result.buffer.equals(animatedWebp), true);
        assert.equal(result.filename, 'dance.webp');
        assert.equal(result.mimeType, 'image/webp');
    });

    void it(
        'rejects images exceeding the 50 MP decompression-bomb pixel limit',
        { timeout: 15_000 },
        async () => {
            const hugePng = await sharp({
                create: {
                    width: 8000,
                    height: 7000,
                    channels: 3,
                    background: { r: 0, g: 0, b: 0 },
                },
                limitInputPixels: false,
            })
                .png({ compressionLevel: 9 })
                .toBuffer();

            await assert.rejects(
                () => optimizeUploadBuffer(hugePng, 'bomb.png', 'image/png'),
                /pixel limit/i
            );
        }
    );

    void it('leaves GIF and PDF buffers completely untouched', async () => {
        const gifBuffer = Buffer.from('GIF89a-dummy-animation');
        const gifResult = await optimizeUploadBuffer(gifBuffer, 'party.gif', 'image/gif');
        assert.equal(gifResult.buffer.equals(gifBuffer), true);
        assert.equal(gifResult.filename, 'party.gif');
        assert.equal(gifResult.mimeType, 'image/gif');

        const pdfBuffer = Buffer.from('%PDF-1.7-dummy');
        const pdfResult = await optimizeUploadBuffer(pdfBuffer, 'statuten.pdf', 'application/pdf');
        assert.equal(pdfResult.buffer.equals(pdfBuffer), true);
        assert.equal(pdfResult.filename, 'statuten.pdf');
        assert.equal(pdfResult.mimeType, 'application/pdf');
    });
});
