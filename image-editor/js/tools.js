// Every tool, in the order the grid shows them.
import { BASIC } from './tools/basic.js';
import { CREATE } from './tools/create.js';
import { AI } from './ai/ai.js';
import { META } from './meta.js';

export { CATEGORIES } from './meta.js';

const order = META.map((m) => m.id);
export const TOOLS = [...BASIC, ...CREATE, ...AI].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
