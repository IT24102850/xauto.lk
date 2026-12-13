/**
 * Listing photos at the size they're actually displayed.
 *
 * Catalogue listings link Wikimedia Commons thumbnails, which carry their width in the URL.
 * A 320 px card has no business downloading the 1280 px file (~350 KB), so the width is
 * rewritten to suit — a 125-card grid drops from roughly 43 MB to 5 MB.
 *
 * Commons will not render arbitrary widths: anything outside its published set comes back
 * 400 ("Use thumbnail sizes listed on https://w.wiki/GHai"), so requests snap up to the next
 * size it actually serves. Asking for more than the stored file is also a 400, so that is
 * capped too.
 *
 * Anything else — an upload, our own artwork, a dealer's pasted link — is returned untouched,
 * because there's no way to know how to resize it.
 */

/** Commons thumbnails look like …/thumb/a/ab/Name.jpg/1280px-Name.jpg */
const COMMONS_THUMB = /^(https?:\/\/upload\.wikimedia\.org\/.+\/thumb\/.+\/)(\d+)px-(.+)$/;
/**
 * Wikimedia's $wgThumbnailSteps. A hotlink to any other width is rejected outright:
 * "400 Use thumbnail sizes listed on https://w.wiki/GHai".
 */
const SIZES = [20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840];

export function photoAt(url: string | undefined, width: number): string {
  if (!url) return "";
  const m = COMMONS_THUMB.exec(url);
  if (!m) return url;
  const have = Number(m[2]);
  const want = SIZES.find((s) => s >= width && s <= have);
  return want && want !== have ? `${m[1]}${want}px-${m[3]}` : url;
}

/** A 1x/2x pair, so retina screens get a sharp photo and nobody else pays for one. */
export function photoSrcset(url: string | undefined, width: number): string {
  const one = photoAt(url, width);
  const two = photoAt(url, width * 2);
  return one && two !== one ? `${one} 1x, ${two} 2x` : "";
}
