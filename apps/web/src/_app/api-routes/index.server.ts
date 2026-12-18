import 'server-only';

export { health as healthGET } from './health';
export { authoringBridge } from './authoring.server';
export { googleBridge } from './google.server';
export {
  publicReading as GET,
  publicReading as HEAD,
} from './public-reading.server';
export {
  unavailableApi as POST,
  unavailableApi as PUT,
} from './unavailable-api';
