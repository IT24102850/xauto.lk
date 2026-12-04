# xauto.lk showroom

The showroom is built with Astro and TypeScript. Astro pre-renders the page as
static HTML; the inventory filters and vehicle inquiry dialog use a small
browser-side script. The separate `/showroom/` journey loads Three.js and GSAP on demand for the
scroll-driven 3D showroom. It includes optimized local GLB models for the
Range Rover Sport, Porsche Taycan Turbo S, and BMW M5. The Porsche 911 bay
currently uses a clearly labeled procedural placeholder because its supplied
Blender file contains no vehicle geometry.

## Development

```sh
npm install
npm run dev
```

## Production checks

```sh
npm run check
npm run build
npm test
npm run preview
```

The production build is written to `dist/` and can be deployed to any static
host. The canonical domain, robots policy, and sitemap currently use
`https://xauto.lk`.

The vehicle names, specifications, inventory, and asking prices on these demo
pages are illustrative. Replace them with verified dealership data before
publishing, and update the sitemap when more indexable routes are added.
Original model archives are preserved locally under `.local-assets/` and are
excluded from the static site build.

The supplied brand artwork is preserved at `src/assets/brand-original.png`;
the header lockup and favicon are optimized derivatives in `public/`.
