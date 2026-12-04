# xauto.lk showroom

The showroom is built with Astro and TypeScript. Astro pre-renders the page as
static HTML; the vehicle filters, detail dialog, and mobile menu use a small
browser-side script rather than hydrating a full UI framework.

## Development

```sh
npm install
npm run dev
```

## Production checks

```sh
npm run check
npm run build
npm run preview
```

The production build is written to `dist/` and can be deployed to any static
host. The canonical domain, robots policy, and sitemap currently use
`https://xauto.lk`.

The vehicle names, specifications, inventory, and asking prices on this demo
page are illustrative. Replace them with verified dealership data before
publishing, and update the sitemap if more indexable routes are added.

The supplied brand artwork is preserved at `src/assets/brand-original.png`;
the header lockup and favicon are optimized derivatives in `public/`.
