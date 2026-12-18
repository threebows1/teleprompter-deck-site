// What each tool is called and how it is described: on the tool grid, on the
// tool's page, and in the page's title and description for search engines
// (tool/pages.cjs reads this file too, so keep it plain data).

export const CATEGORIES = [['optimize', 'Optimize'], ['edit', 'Edit'], ['convert', 'Convert'], ['ai', 'AI']];

export const META = [
  {
    id: 'compress', cat: 'optimize', icon: 'compress', color: '#0d9488', title: 'Compress image',
    keywords: 'reduce shrink smaller file size kb optimize jpg png webp',
    desc: 'Make JPG, PNG and WebP files smaller and keep them looking good.',
    long: 'Make photos and graphics smaller so they upload, send and load faster. Pick how small, see the new size, and save them all at once.',
    seo: 'Compress JPG, PNG and WebP images online, free',
  },
  {
    id: 'resize', cat: 'optimize', icon: 'resize', color: '#2f80ed', title: 'Resize image',
    keywords: 'scale dimensions pixels width height smaller bigger percent',
    desc: 'Change the width and height in pixels or by percent.',
    long: 'Set an exact width and height, or scale by percent. Keep the shape or stretch it, for one picture or many.',
    seo: 'Resize images online: set pixels or percent, free',
  },
  {
    id: 'crop', cat: 'edit', icon: 'crop', color: '#d9480f', title: 'Crop image',
    keywords: 'cut trim square aspect ratio frame',
    desc: 'Cut away the edges, freely or to a set shape like square or 16:9.',
    long: 'Drag the frame to keep just the part you want. Lock it to square, 4:3, 16:9 or type the exact size.',
    seo: 'Crop images online, free: square, 16:9 or any size',
  },
  {
    id: 'rotate', cat: 'edit', icon: 'rotate', color: '#7048e8', title: 'Rotate image',
    keywords: 'turn flip mirror sideways straighten upside down',
    desc: 'Turn pictures a quarter turn, flip them or mirror them.',
    long: 'Turn one picture or a whole batch left or right, upside down, or flip it like a mirror.',
    seo: 'Rotate or flip images online, free, in batches',
  },
  {
    id: 'to-jpg', cat: 'convert', icon: 'toJpg', color: '#e8590c', title: 'Convert to JPG',
    keywords: 'png webp heic heif gif bmp svg avif iphone photo convert jpeg',
    desc: 'Turn PNG, WebP, HEIC (iPhone), GIF, SVG and more into JPG.',
    long: 'Turn PNG, WebP, iPhone HEIC, GIF, BMP, SVG and AVIF pictures into JPG files that open everywhere.',
    seo: 'Convert PNG, WebP, HEIC and GIF to JPG online, free',
  },
  {
    id: 'from-jpg', cat: 'convert', icon: 'fromJpg', color: '#1c7ed6', title: 'Convert from JPG',
    keywords: 'jpg jpeg to png webp gif animated convert',
    desc: 'Turn JPG pictures into PNG, WebP or a GIF.',
    long: 'Turn JPG pictures into PNG or WebP files, or put several of them together into one animated GIF.',
    seo: 'Convert JPG to PNG, WebP or animated GIF online, free',
  },
  {
    id: 'photo-editor', cat: 'edit', icon: 'photoEditor', color: '#c2255c', title: 'Photo editor',
    keywords: 'brightness contrast saturation filter adjust text draw frame vignette edit',
    desc: 'Adjust light and colour, add filters, text and drawings.',
    long: 'Brighten, add contrast and colour, try a filter, then add text or draw on your photo.',
    seo: 'Free online photo editor: filters, light, colour and text',
  },
  {
    id: 'watermark', cat: 'edit', icon: 'watermark', color: '#0b7285', title: 'Watermark image',
    keywords: 'stamp logo text copyright brand protect',
    desc: 'Stamp text or your logo on many pictures at once.',
    long: 'Put your name, a copyright line or your logo on your pictures. Choose where it goes, its size and how see-through it is.',
    seo: 'Add a text or logo watermark to images online, free',
  },
  {
    id: 'meme', cat: 'edit', icon: 'meme', color: '#f08c00', title: 'Meme maker',
    keywords: 'meme caption funny top bottom text generator',
    desc: 'Put bold top and bottom captions on your own picture.',
    long: 'Pick your own picture and add the classic bold white captions at the top and bottom, or anywhere you drag them.',
    seo: 'Meme maker: add top and bottom text to your picture, free',
  },
  {
    id: 'html-to-image', cat: 'convert', icon: 'htmlToImage', color: '#5f3dc4', title: 'HTML to image',
    keywords: 'web page website screenshot html code capture png jpg',
    desc: 'Turn HTML code or a saved web page into a PNG or JPG.',
    long: 'Paste HTML, or choose a saved .html page, and save it as a picture. Scripts on the page don’t run.',
    seo: 'Convert HTML to PNG or JPG image online, free',
  },
  {
    id: 'remove-bg', cat: 'ai', icon: 'removeBg', color: '#2b8a3e', title: 'Remove background',
    keywords: 'background remover transparent cut out subject png ai erase',
    desc: 'Lift the person or object off the background, leaving it see-through.',
    long: 'AI finds the person or object and removes everything behind it. Fix any spot with the Erase and Restore brushes, then keep it see-through or put a plain colour behind it.',
    seo: 'Remove image background online, free and private',
  },
  {
    id: 'upscale', cat: 'ai', icon: 'upscale', color: '#1971c2', title: 'Upscale image',
    keywords: 'enlarge enhance super resolution bigger sharper ai 2x 4x',
    desc: 'Make small pictures 2× or 4× bigger, sharper than plain stretching.',
    long: 'AI makes a small picture 2× or 4× bigger and fills in detail, so it stays sharp instead of blurry.',
    seo: 'Upscale images 2× or 4× with AI, free and private',
  },
  {
    id: 'blur-face', cat: 'ai', icon: 'blurFace', color: '#495057', title: 'Blur faces',
    keywords: 'blur face pixelate hide anonymize privacy censor people',
    desc: 'Find the faces in a photo and blur or pixelate them.',
    long: 'Faces are found for you; blur or pixelate them, and add or remove areas by hand before saving.',
    seo: 'Blur or pixelate faces in photos online, free',
  },
];

export const meta = (id) => META.find((m) => m.id === id);
