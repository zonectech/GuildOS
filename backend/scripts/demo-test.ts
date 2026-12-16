/** "npm run demo" (or "npm run demo:test"): the demo data, always in the private local test database (start it first with `npm run dev:test`). Never the database in backend/.env. */
import { applyTestEnv, assertLocalDatabase } from './test-env';

applyTestEnv();
assertLocalDatabase(process.env.MONGODB_URI as string);
void import('./demo-data');
