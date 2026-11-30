// The AI tools: remove background, upscale, blur faces. Everything runs on
// the device; only the libraries and model files are downloaded.
import { meta } from '../meta.js';
import { removeBg } from './remove-bg.js';
import { upscale } from './upscale.js';
import { blurFace } from './blur-face.js';

export const AI = [
  { ...meta('remove-bg'), ...removeBg },
  { ...meta('upscale'), ...upscale },
  { ...meta('blur-face'), ...blurFace },
];
