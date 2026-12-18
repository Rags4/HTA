import datasetImages from "@/data/dataset-images.json";

const localWidths = new Map(Object.values(datasetImages.images).map(({ src, width }) => [src, width]));

export function responsiveImage(src: string, priority = false) {
  const width = localWidths.get(src);
  if (width && width > 500) {
    const card = src.replace("/unesco/", "/unesco/cards/");
    return { src: card, srcSet: `${card} 500w, ${src} ${width}w` };
  }

  // Request Wikimedia's cached derivatives directly. Preserve encoded filenames.
  const match = src.match(/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?(\w\/\w\w\/)([^/?#]+\.jpe?g)(?:\/[^?#]*)?(?:[?#].*)?$/i);
  if (!match) return { src };
  const [, path, name] = match;
  const thumb = (size: number) =>
    `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}${name}/${size}px-${name}`;
  const sizes = priority ? [500, 960, 1280] : [250, 500, 960];
  return { src: thumb(500), srcSet: sizes.map((size) => `${thumb(size)} ${size}w`).join(", ") };
}
