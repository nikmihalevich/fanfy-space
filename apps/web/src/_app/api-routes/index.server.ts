import 'server-only';

export { health as healthGET } from './health';
export { authoringBridge } from './authoring.server';
export {
  unavailableApi as GET,
  unavailableApi as HEAD,
  unavailableApi as POST,
  unavailableApi as PUT,
} from './unavailable-api';
