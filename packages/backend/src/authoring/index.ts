export { AuthoringModule } from './authoring.module.js';
export { AuthoringService, grantChapters } from './authoring-service.js';
export type { FirstChapterGenerator } from './authoring-service.js';
export { generationQueue } from './generation-queue.js';
export { AuthoringError } from './authoring-error.js';
export { FirstChapterProcessor } from './first-chapter-processor.js';
export { aiKeyState, aiStartup, workerProof } from '../ai/vault.js';
