import assert from 'node:assert/strict';
import test from 'node:test';
import { hostedProduct, localProduct } from '../lib/product.ts';

const hosted = { VERCEL_ENV: 'production', DAIDAI_APP_ENABLED: '1', DAIDAI_HOSTED_PRODUCT: '1',
  DAIDAI_API_BASE_URL: 'https://daidai-api.example.workers.dev', DAIDAI_FINANCIAL_DISPATCH: 'disabled' };

test('hosted product opens only with the gate, the hosted flag, an https Worker and disabled dispatch', () => {
  assert.equal(hostedProduct(hosted), true);
  assert.equal(localProduct(hosted), true);
  const closed = [
    { DAIDAI_PUBLIC_RELEASE: '1' }, { DAIDAI_APP_ENABLED: '0' }, { DAIDAI_APP_ENABLED: undefined }, { DAIDAI_HOSTED_PRODUCT: undefined },
    { DAIDAI_HOSTED_PRODUCT: 'true' }, { VERCEL_ENV: undefined }, { DAIDAI_API_BASE_URL: 'http://worker.example.com' },
    { DAIDAI_API_BASE_URL: 'https://user:pw@worker.example.com' }, { DAIDAI_API_BASE_URL: 'https://worker.example.com/?a=1' },
    { DAIDAI_API_BASE_URL: 'not a url' }, { DAIDAI_API_BASE_URL: undefined }, { DAIDAI_FINANCIAL_DISPATCH: 'enabled' },
  ];
  for (const over of closed) assert.equal(hostedProduct({ ...hosted, ...over }), false, JSON.stringify(over));
});

test('preview deployments stay closed unless preview access is explicitly granted', () => {
  assert.equal(hostedProduct({ ...hosted, VERCEL_ENV: 'preview' }), false);
  assert.equal(hostedProduct({ ...hosted, VERCEL_ENV: 'preview', DAIDAI_PREVIEW_ACCESS: '1' }), true);
});

test('the local product mode is unchanged and never opens on Vercel', () => {
  const local = { DAIDAI_APP_ENABLED: '1', DAIDAI_LOCAL_PRODUCT: '1', DAIDAI_API_BASE_URL: 'http://127.0.0.1:8787' };
  assert.equal(localProduct(local), true);
  assert.equal(localProduct({ ...local, VERCEL_ENV: 'production' }), false);
  assert.equal(hostedProduct(local), false);
});
