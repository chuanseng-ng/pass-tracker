import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngDimensions(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE), `${path} must be a PNG`).toBe(true);
  expect(bytes.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

describe('PWA icon assets and metadata', () => {
  it('provides a valid 180x180 apple-touch-icon.png', () => {
    expect(pngDimensions('public/apple-touch-icon.png')).toEqual({ width: 180, height: 180 });
  });

  it('provides a valid 512x512 icon-maskable-512.png', () => {
    expect(pngDimensions('public/icon-maskable-512.png')).toEqual({ width: 512, height: 512 });
  });

  it('references the dedicated maskable icon and standard icons in manifest.webmanifest', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as {
      icons: { src: string; sizes: string; type: string; purpose?: string }[];
    };
    expect(manifest.icons).toContainEqual({
      src: '/icon-maskable-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    });
    expect(manifest.icons.map((i) => i.src)).toEqual(
      expect.arrayContaining(['/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/icon.svg']),
    );
  });

  it('links apple-touch-icon.png at 180x180 in index.html', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('href="/apple-touch-icon.png"');
    expect(html).toContain('sizes="180x180"');
  });
});
