/* Synthetic sample dataset for PhotoGenix Phase A prototype.
 * Zero real client photos; all images are synthetic editorial samples in ./assets/.
 */

window.PG_DATA = {
  project: {
    name: 'Kew Gardens Wedding',
    totalPhotos: 8,
    creditsRemaining: 420,
    galleryUrl: 'gallery.photogenix.app/kemi-dev'
  },

  collections: [
    { id: 'all', label: 'All photos', count: 8 },
    { id: 'picks', label: 'Best picks', count: 4 },
    { id: 'ceremony', label: 'Ceremony', count: 3 },
    { id: 'portraits', label: 'Portraits', count: 3 },
    { id: 'reception', label: 'Reception', count: 2 }
  ],

  smartAlbums: [
    { id: 'five-star', label: '5-star selects', count: 3 },
    { id: 'ai-edited', label: 'With AI layers', count: 2 },
    { id: 'flagged', label: 'Needs review', count: 2 }
  ],

  photos: [
    {
      id: 'pg-01',
      filename: 'KG_0412.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/portrait-bride.jpg',
      collection: 'portraits',
      rating: 5,
      tag: 'green',
      camera: 'Sony A7R V · 85mm f/1.4',
      exif: '1/640 · f/1.8 · ISO 100',
      dims: '9504 × 6336',
      variant: 'V2',
      groupId: 'grp-1',
      pick: true,
      flags: [],
      likeness: { status: 'ok', score: 99, label: 'Verified 99%' },
      hasAiLayer: true,
      people: ['Bride'],
      favourite: true,
      price: '£12'
    },
    {
      id: 'pg-02',
      filename: 'KG_0413.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/couple-ceremony.jpg',
      collection: 'ceremony',
      rating: 5,
      tag: 'green',
      camera: 'Sony A7R V · 50mm f/1.2',
      exif: '1/500 · f/2.0 · ISO 200',
      dims: '9504 × 6336',
      variant: 'V1',
      groupId: 'grp-2',
      pick: true,
      flags: [],
      likeness: { status: 'ok', score: 98, label: 'Verified 98%' },
      hasAiLayer: true,
      people: ['Bride', 'Groom'],
      favourite: true,
      price: '£12'
    },
    {
      id: 'pg-03',
      filename: 'KG_0414.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/couple-ceremony.jpg',
      collection: 'ceremony',
      rating: 2,
      tag: 'red',
      camera: 'Sony A7R V · 50mm f/1.2',
      exif: '1/125 s · f/2.0 · ISO 200',
      dims: '9504 × 6336',
      variant: 'V1',
      groupId: 'grp-2',
      pick: false,
      flags: ['Closed eyes', 'Soft focus'],
      likeness: { status: 'none', score: null, label: 'Original' },
      hasAiLayer: false,
      people: ['Bride', 'Groom'],
      favourite: false,
      price: '£12'
    },
    {
      id: 'pg-04',
      filename: 'KG_0415.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/portrait-glasses.jpg',
      collection: 'portraits',
      rating: 4,
      tag: 'blue',
      camera: 'Sony A7R V · 85mm f/1.4',
      exif: '1/320 s · f/2.2 · ISO 160',
      dims: '9504 × 6336',
      variant: 'V1',
      groupId: 'grp-3',
      pick: true,
      flags: [],
      likeness: { status: 'ok', score: 99, label: 'Verified 99%' },
      hasAiLayer: false,
      people: ['Best man'],
      favourite: false,
      price: '£12'
    },
    {
      id: 'pg-05',
      filename: 'KG_0416.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/portrait-bride.jpg',
      collection: 'reception',
      rating: 5,
      tag: 'yellow',
      camera: 'Sony A7R V · 35mm f/1.4',
      exif: '1/250 s · f/1.8 · ISO 1600',
      dims: '9504 × 6336',
      variant: 'V1',
      groupId: 'grp-4',
      pick: true,
      flags: [],
      likeness: { status: 'none', score: null, label: 'Original' },
      hasAiLayer: false,
      people: ['Guests'],
      favourite: true,
      price: '£12'
    },
    {
      id: 'pg-06',
      filename: 'KG_0417.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/portrait-bride.jpg',
      collection: 'reception',
      rating: 2,
      tag: 'orange',
      camera: 'Sony A7R V · 35mm f/1.4',
      exif: '1/60 s · f/1.8 · ISO 3200',
      dims: '9504 × 6336',
      variant: 'V1',
      groupId: 'grp-4',
      pick: false,
      flags: ['Exposure -1.4', 'Motion blur'],
      likeness: { status: 'none', score: null, label: 'Original' },
      hasAiLayer: false,
      people: ['Guests'],
      favourite: false,
      price: '£12'
    },
    {
      id: 'pg-07',
      filename: 'KG_0418.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/portrait-bride.jpg',
      collection: 'ceremony',
      rating: 4,
      tag: 'green',
      camera: 'Sony A7R V · 85mm f/1.4',
      exif: '1/800 s · f/1.8 · ISO 100',
      dims: '9504 × 6336',
      variant: 'V1',
      groupId: 'grp-1',
      pick: false,
      flags: ['Highlights +0.8'],
      likeness: { status: 'none', score: null, label: 'Original' },
      hasAiLayer: false,
      people: ['Bride'],
      favourite: false,
      price: '£12'
    },
    {
      id: 'pg-08',
      filename: 'KG_0419.ARW',
      format: 'RAW',
      bitDepth: '16-bit',
      src: './assets/portrait-glasses.jpg',
      collection: 'portraits',
      rating: 3,
      tag: 'purple',
      camera: 'Sony A7R V · 85mm f/1.4',
      exif: '1/200 s · f/2.2 · ISO 160',
      dims: '9504 × 6336',
      variant: 'V1',
      groupId: 'grp-3',
      pick: false,
      flags: ['Closed eyes'],
      likeness: { status: 'none', score: null, label: 'Original' },
      hasAiLayer: false,
      people: ['Best man'],
      favourite: false,
      price: '£12'
    }
  ],

  cullGroups: [
    { id: 'grp-2', label: 'Archway laughter', count: 2, pickId: 'pg-02', memberIds: ['pg-02', 'pg-03'] },
    { id: 'grp-4', label: 'Reception toast', count: 2, pickId: 'pg-05', memberIds: ['pg-05', 'pg-06'] },
    { id: 'grp-1', label: 'Courtyard bridal', count: 2, pickId: 'pg-01', memberIds: ['pg-01', 'pg-07'] },
    { id: 'grp-3', label: 'Studio portrait', count: 2, pickId: 'pg-04', memberIds: ['pg-04', 'pg-08'] }
  ],

  developDefaults: {
    temp: 5650,
    tint: 4,
    exposure: 0.35,
    contrast: 12,
    highlights: -28,
    shadows: 24,
    whites: 6,
    blacks: -8,
    saturation: 8,
    vibrance: 10,
    clarity: 8,
    dehaze: 4,
    vignette: -14
  },

  retouchFaces: [
    {
      id: 'face-1',
      name: 'Person 1 (Bride)',
      photoId: 'pg-02',
      box: { left: 41, top: 38, width: 14, height: 23 },
      sliders: {
        blemishes: 65,
        evenSkin: 28,
        darkCircles: 35,
        eyeBrighten: 22,
        teethWhiten: 18,
        glassesGlare: 0
      }
    },
    {
      id: 'face-2',
      name: 'Person 2 (Groom)',
      photoId: 'pg-02',
      box: { left: 55, top: 31, width: 14, height: 24 },
      sliders: {
        blemishes: 40,
        evenSkin: 16,
        darkCircles: 25,
        eyeBrighten: 14,
        teethWhiten: 12,
        glassesGlare: 0
      }
    },
    {
      id: 'face-3',
      name: 'Person 3 (Glasses)',
      photoId: 'pg-04',
      box: { left: 37, top: 14, width: 26, height: 42 },
      sliders: {
        blemishes: 30,
        evenSkin: 14,
        darkCircles: 20,
        eyeBrighten: 18,
        teethWhiten: 10,
        glassesGlare: 78
      }
    }
  ],

  compositeLayers: [
    {
      id: 'lyr-ai-1',
      name: 'Remove exit sign',
      type: 'AI Generative',
      visible: true,
      opacity: 92,
      blend: 'Normal',
      mask: 'Object mask',
      prompt: 'Remove green exit sign and wall conduit above archway; match sandstone texture.',
      model: 'Gemini 2.5 Flash Image',
      credits: 1,
      likeness: { status: 'ok', score: 98.4, label: 'Verified 98.4%' }
    },
    {
      id: 'lyr-ai-2',
      name: 'Warm key relight',
      type: 'AI Relight',
      visible: true,
      opacity: 48,
      blend: 'Soft Light',
      mask: 'Subject mask',
      prompt: 'Soft golden-hour rim light from camera left.',
      model: 'Local Relight ONNX',
      credits: 0,
      likeness: { status: 'ok', score: 99.1, label: 'Verified 99.1%' }
    },
    {
      id: 'lyr-adj-1',
      name: 'Skin tone balance',
      type: 'Adjustment',
      visible: true,
      opacity: 100,
      blend: 'Normal',
      mask: 'Skin range',
      prompt: null,
      model: 'Rust Engine (Local)',
      credits: 0,
      likeness: null
    },
    {
      id: 'lyr-base',
      name: 'Base RAW (KG_0413.ARW)',
      type: 'Original',
      visible: true,
      opacity: 100,
      blend: 'Normal',
      mask: null,
      prompt: null,
      model: 'LibRaw 16-bit',
      credits: 0,
      likeness: null
    }
  ],

  nlDefaultPrompt: 'Warmer by 350K, lift shadows, soften her skin slightly, remove the exit sign',

  nlDefaultPlan: [
    { id: 'nl-1', target: 'Develop', control: 'White balance', delta: '+350 K', kind: 'Local slider', checked: true, apply: { temp: 6000 } },
    { id: 'nl-2', target: 'Develop', control: 'Shadows', delta: '+18', kind: 'Local slider', checked: true, apply: { shadows: 42 } },
    { id: 'nl-3', target: 'Retouch · Person 1', control: 'Even skin', delta: '+22', kind: 'Face mask', checked: true, apply: null },
    { id: 'nl-4', target: 'Composite', control: 'Remove exit sign', delta: '1 credit', kind: 'AI layer', checked: true, apply: null }
  ],

  exportRecipes: [
    {
      id: 'rec-web',
      name: 'Client gallery JPEG',
      enabled: true,
      format: 'JPEG',
      bitDepth: '8-bit',
      quality: 90,
      icc: 'sRGB IEC61966-2.1',
      scale: 'Long edge 2560 px',
      sharpen: 'Screen · Standard',
      watermark: 'None',
      c2pa: true,
      folder: '/Exports/Kew_Gardens/Web',
      naming: '{Job}_{Seq4}_{Variant}'
    },
    {
      id: 'rec-print',
      name: 'Archival print TIFF',
      enabled: true,
      format: 'TIFF',
      bitDepth: '16-bit',
      quality: 100,
      icc: 'Adobe RGB (1998)',
      scale: 'Full resolution (100%)',
      sharpen: 'Matte print · 300 ppi',
      watermark: 'None',
      c2pa: true,
      folder: '/Exports/Kew_Gardens/Print',
      naming: '{Job}_{Filename}_16bit'
    },
    {
      id: 'rec-proof',
      name: 'Watermarked proof',
      enabled: false,
      format: 'JPEG',
      bitDepth: '8-bit',
      quality: 78,
      icc: 'sRGB IEC61966-2.1',
      scale: 'Long edge 1200 px',
      sharpen: 'Screen · Low',
      watermark: 'Studio mark · Bottom right',
      c2pa: false,
      folder: '/Exports/Kew_Gardens/Proofs',
      naming: '{Filename}_PROOF'
    }
  ]
};
