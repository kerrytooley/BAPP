import type { Page } from 'playwright';

/**
 * The share of a PNG's pixel columns that contain each colour. A drawn flight
 * path crosses most of the sample figure, while legend swatches and system icons
 * are only a few columns wide. Pins are a different enough red not to match.
 */
export async function colourCoverage(page: Page, png: Buffer, colours: string[]): Promise<number[]> {
  return page.evaluate(async ({ src, colours }) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    return colours.map((colour) => {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
      const columns = new Set<number>();
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - r) > 24 || Math.abs(data[i + 1] - g) > 24 || Math.abs(data[i + 2] - b) > 24) continue;
        columns.add((i / 4) % image.width);
      }
      return columns.size / image.width;
    });
  }, { src: `data:image/png;base64,${png.toString('base64')}`, colours });
}
