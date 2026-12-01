// Every tool, in the order the grid shows them.
import { BASIC } from './tools/basic.js?v=e066994';
import { CREATE } from './tools/create.js?v=e066994';
import { AI } from './ai/ai.js?v=e066994';
import { META } from './meta.js?v=e066994';

export { CATEGORIES } from './meta.js?v=e066994';

const order = META.map((m) => m.id);
export const TOOLS = [...BASIC, ...CREATE, ...AI].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
