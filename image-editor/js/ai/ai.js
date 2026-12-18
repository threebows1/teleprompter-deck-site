// The AI tools: remove background, upscale, blur faces. Everything runs on
// the device; only the libraries and model files are downloaded.
import { meta } from '../meta.js?v=8c4b328';
import { removeBg } from './remove-bg.js?v=8c4b328';
import { upscale } from './upscale.js?v=8c4b328';
import { blurFace } from './blur-face.js?v=8c4b328';

export const AI = [
  { ...meta('remove-bg'), ...removeBg },
  { ...meta('upscale'), ...upscale },
  { ...meta('blur-face'), ...blurFace },
];
