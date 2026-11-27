// Electron's npm package lazily downloads its official runtime distribution
// when first imported. Trigger it before electron-builder reads electronDist.
import electronPath from 'electron';
import { existsSync } from 'node:fs';
if (!existsSync(electronPath)) throw new Error(`Electron runtime not found: ${electronPath}`);
console.log(`Preparing MSI with ${electronPath}`);
