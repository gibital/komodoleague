const catalog = [
  {
    id: 1,
    name: 'Pumice',
    sources: [
      '../public/art/A034-pumice.webp',
      '../review/stages/pumice-hatchling.webp',
      '../review/stages/pumice-juvenile.webp',
      '../review/stages/pumice-adult-v2.webp',
    ],
  },
  {
    id: 2,
    name: 'Fresco',
    sources: [
      '../public/art/A064-fresco.webp',
      '../review/stages/fresco-hatchling.webp',
      '../review/stages/fresco-juvenile.webp',
      '../review/stages/fresco-adult.webp',
    ],
  },
  {
    id: 3,
    name: 'Mosaic',
    previousHatchling: '../review/stages/mosaic-hatchling-v2.webp',
    sources: [
      '../public/art/A084-mosaic.webp',
      '../review/stages/mosaic-hatchling.webp',
      '../review/stages/mosaic-juvenile.webp',
      '../review/stages/mosaic-adult-v2.webp',
    ],
  },
  {
    id: 4,
    name: 'Pebble',
    sources: [
      '../public/art/A001-pebble.webp',
      '../review/stages/pebble-hatchling-v2.webp',
      '../review/stages/pebble-juvenile.webp',
      '../review/stages/pebble-adult.webp',
    ],
  },
  {
    id: 5,
    name: 'Dewdrop',
    previousHatchling: '../review/stages/dewdrop-hatchling-v2.webp',
    sources: [
      '../public/art/A003-dewdrop.webp',
      '../review/stages/dewdrop-hatchling.webp',
      '../review/stages/dewdrop-juvenile.webp',
      '../review/stages/dewdrop-adult.webp',
    ],
  },
  {
    id: 6,
    name: 'Skitter',
    previousHatchling: '../review/stages/skitter-hatchling-v2.webp',
    sources: [
      '../public/art/A005-skitter.webp',
      '../review/stages/skitter-hatchling-v3.webp',
      '../review/stages/skitter-juvenile.webp',
      '../review/stages/skitter-adult.webp',
    ],
  },
  {
    id: 7,
    name: 'Minnow',
    sources: [
      '../public/art/A007-minnow.webp',
      '../review/stages/minnow-hatchling-v2.webp',
      '../review/stages/minnow-juvenile.webp',
      '../review/stages/minnow-adult.webp',
    ],
  },
  {
    id: 8,
    name: 'Clove',
    sources: [
      '../public/art/A008-clove.webp',
      '../review/stages/clove-hatchling.webp',
      '../review/stages/clove-juvenile.webp',
      '../review/stages/clove-adult.webp',
    ],
  },
  {
    id: 9,
    name: 'Mica',
    sources: [
      '../public/art/A010-mica.webp',
      '../review/stages/mica-hatchling.webp',
      '../review/stages/mica-juvenile.webp',
      '../review/stages/mica-adult.webp',
    ],
  },
  {
    id: 10,
    name: 'Sprig',
    sources: [
      '../public/art/A012-sprig.webp',
      '../review/stages/sprig-hatchling-v2.webp',
      '../review/stages/sprig-juvenile.webp',
      '../review/stages/sprig-adult.webp',
    ],
  },
  {
    id: 11,
    name: 'Pocket',
    previousHatchling: '../review/stages/pocket-hatchling-v3.webp',
    sources: [
      '../public/art/A014-pocket.webp',
      '../review/stages/pocket-hatchling-v4.webp',
      '../review/stages/pocket-juvenile.webp',
      '../review/stages/pocket-adult.webp',
    ],
  },
  {
    id: 12,
    name: 'Flint',
    sources: [
      '../public/art/A016-flint.webp',
      '../review/stages/flint-hatchling.webp',
      '../review/stages/flint-juvenile.webp',
      '../review/stages/flint-adult.webp',
    ],
  },
  {
    id: 13,
    name: 'Wisp',
    sources: [
      '../public/art/A020-wisp.webp',
      '../review/stages/wisp-hatchling.webp',
      '../review/stages/wisp-juvenile.webp',
      '../review/stages/wisp-adult.webp',
    ],
  },
  {
    id: 14,
    name: 'Vellum',
    sources: [
      '../public/art/A023-vellum.webp',
      '../review/stages/vellum-hatchling-v2.webp',
      '../review/stages/vellum-juvenile.webp',
      '../review/stages/vellum-adult.webp',
    ],
  },
  {
    id: 15,
    name: 'Dapple',
    sources: [
      '../public/art/A024-dapple.webp',
      '../review/stages/dapple-hatchling-v2.webp',
      '../review/stages/dapple-juvenile.webp',
      '../review/stages/dapple-adult.webp',
    ],
  },
  {
    id: 16,
    name: 'Tamarind',
    previousHatchling: '../review/stages/tamarind-hatchling-v2.webp',
    sources: [
      '../public/art/A028-tamarind.webp',
      '../review/stages/tamarind-hatchling.webp',
      '../review/stages/tamarind-juvenile.webp',
      '../review/stages/tamarind-adult.webp',
    ],
  },
  {
    id: 17,
    name: 'Comet',
    sources: [
      '../public/art/A032-comet.webp',
      '../review/stages/comet-hatchling.webp',
      '../review/stages/comet-juvenile.webp',
      '../review/stages/comet-adult.webp',
    ],
  },
  {
    id: 18,
    name: 'Saffron',
    sources: [
      '../public/art/A036-saffron.webp',
      '../review/stages/saffron-hatchling-v2.webp',
      '../review/stages/saffron-juvenile.webp',
      '../review/stages/saffron-adult.webp',
    ],
  },
  {
    id: 19,
    name: 'Ochre',
    sources: [
      '../public/art/A041-ochre.webp',
      '../review/stages/ochre-hatchling-v2.webp',
      '../review/stages/ochre-juvenile-v2.webp',
      '../review/stages/ochre-adult.webp',
    ],
  },
  {
    id: 20,
    name: 'Amber',
    sources: [
      '../public/art/A048-amber.webp',
      '../review/stages/amber-hatchling.webp',
      '../review/stages/amber-juvenile.webp',
      '../review/stages/amber-adult.webp',
    ],
  },
  {
    id: 21,
    name: 'Sedge',
    sources: [
      '../public/art/A053-sedge.webp',
      '../review/stages/sedge-hatchling.webp',
      '../review/stages/sedge-juvenile.webp',
      '../review/stages/sedge-adult.webp',
    ],
  },
  {
    id: 22,
    name: 'Slate',
    sources: [
      '../public/art/A056-slate.webp',
      '../review/stages/slate-hatchling.webp',
      '../review/stages/slate-juvenile.webp',
      '../review/stages/slate-adult.webp',
    ],
  },
  {
    id: 23,
    name: 'Harbor',
    sources: [
      '../public/art/A061-harbor.webp',
      '../review/stages/harbor-hatchling-v2.webp',
      '../review/stages/harbor-juvenile.webp',
      '../review/stages/harbor-adult.webp',
    ],
  },
  {
    id: 24,
    name: 'Meridian',
    previousHatchling: '../review/stages/meridian-hatchling-v3.webp',
    sources: [
      '../public/art/A063-meridian.webp',
      '../review/stages/meridian-hatchling-v4.webp',
      '../review/stages/meridian-juvenile.webp',
      '../review/stages/meridian-adult.webp',
    ],
  },
  {
    id: 25,
    name: 'Gnomon',
    previousHatchling: '../review/stages/gnomon-hatchling-v3.webp',
    sources: [
      '../public/art/A068-gnomon.webp',
      '../review/stages/gnomon-hatchling-v4.webp',
      '../review/stages/gnomon-juvenile.webp',
      '../review/stages/gnomon-adult.webp',
    ],
  },
  {
    id: 26,
    name: 'Cairn',
    sources: [
      '../public/art/A071-cairn.webp',
      '../review/stages/cairn-hatchling.webp',
      '../review/stages/cairn-juvenile.webp',
      '../review/stages/cairn-adult.webp',
    ],
  },
  {
    id: 27,
    name: 'Granite',
    sources: [
      '../public/art/A076-granite.webp',
      '../review/stages/granite-hatchling-v2.webp',
      '../review/stages/granite-juvenile.webp',
      '../review/stages/granite-adult.webp',
    ],
  },
  {
    id: 28,
    name: 'Basalt',
    sources: [
      '../public/art/A081-basalt.webp',
      '../review/stages/basalt-hatchling.webp',
      '../review/stages/basalt-juvenile.webp',
      '../review/stages/basalt-adult-v2.webp',
    ],
  },
  {
    id: 29,
    name: 'Vesper',
    sources: [
      '../public/art/A098-vesper.webp',
      '../review/stages/vesper-hatchling-v2.webp',
      '../review/stages/vesper-juvenile.webp',
      '../review/stages/vesper-adult.webp',
    ],
  },
  {
    id: 30,
    name: 'Onyx',
    sources: [
      '../public/art/A099-onyx.webp',
      '../review/stages/onyx-hatchling-v2.webp',
      '../review/stages/onyx-juvenile.webp',
      '../review/stages/onyx-adult.webp',
    ],
  },
];

// The review page also loads this as a classic script when opened from disk.
if (typeof module !== 'undefined') module.exports = catalog;
