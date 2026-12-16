import { afterEach, describe, expect, it, vi } from 'vitest';
import net from 'node:net';
import { applyTestEnv, assertLocalDatabase, TEST_API_PORT, TEST_DB_URI, TEST_WEB_PORT, TEST_DATA_DIR } from '../../scripts/test-env';
import { assertPortAvailable } from '../../scripts/test-port';

afterEach(()=>vi.unstubAllEnvs());
describe('isolated development environment',()=>{
 it('uses separate API and website ports and removes live service credentials',()=>{
  for(const key of ['SMTP_HOST','PAYSTACK_SECRET_KEY','OPENAI_API_KEY','PORT','FRONTEND_URL','MONGODB_URI','PUBLIC_API_URL','BRAND_NAME','BRAND_COLOR','EMAIL_FROM','NODE_ENV','JWT_SECRET','CORS_ORIGIN','LEGACY_FRONTEND_URL','COOKIE_SAMESITE','OPPORTUNITY_SYNC_ENABLED','EVENT_FINALIZE_GRACE_MS'])vi.stubEnv(key,process.env[key] ?? '');
  vi.stubEnv('TEST_SMTP_HOST','');vi.stubEnv('SMTP_HOST','live.invalid');vi.stubEnv('PAYSTACK_SECRET_KEY','live-secret');
  applyTestEnv();expect(TEST_API_PORT).toBe(3004);expect(TEST_WEB_PORT).toBe(3005);expect(process.env.MONGODB_URI).toBe(TEST_DB_URI);expect(process.env.FRONTEND_URL).toBe('http://localhost:3005');expect(process.env.PUBLIC_API_URL).toBe('http://localhost:3004');expect(process.env.SMTP_HOST).toBe('');expect(process.env.PAYSTACK_SECRET_KEY).toBe('');expect(TEST_DATA_DIR).toMatch(/backend[\\/]\.testdb$/);
 });
 it('rejects remote databases',()=>{expect(()=>assertLocalDatabase('mongodb+srv://example.org/live')).toThrow();expect(()=>assertLocalDatabase(TEST_DB_URI)).not.toThrow();});
 it('explains occupied ports without stopping the existing service',async()=>{
  const server=net.createServer();await new Promise<void>(resolve=>server.listen(0,resolve));const port=(server.address() as net.AddressInfo).port;
  try{await expect(assertPortAvailable(port,'Test API')).rejects.toThrow('already in use');expect(server.listening).toBe(true);}finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
 });
 it('rejects invalid port numbers',async()=>{await expect(assertPortAvailable(0,'Test API')).rejects.toThrow('between 1 and 65535');});
});
