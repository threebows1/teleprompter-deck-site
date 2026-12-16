// Every tool, in the order the grid shows them.
import { BASIC } from './tools/basic.js?v=8506fe8';
import { CREATE } from './tools/create.js?v=8506fe8';
import { AI } from './ai/ai.js?v=8506fe8';
import { META } from './meta.js?v=8506fe8';

export { CATEGORIES } from './meta.js?v=8506fe8';

const order = META.map((m) => m.id);
export const TOOLS = [...BASIC, ...CREATE, ...AI].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
