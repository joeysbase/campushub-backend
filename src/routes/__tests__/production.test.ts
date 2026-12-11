import { afterAll, afterEach, beforeAll, describe, expect, it } from '@jest/globals';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../app';
import { ResourceModel } from '../../models/Resource.model';
import { SEED_RESOURCES, seedIfEmpty } from '../../scripts/seedData';
import { createTestResource } from '../../test/fixtures';

/*
 * Production mode: one service serves the built React client and the API (Lab 12). A stand-in
 * client build in a temp directory replaces client/dist.
 */

let clientDir: string;

beforeAll(() => {
  clientDir = mkdtempSync(path.join(tmpdir(), 'campushub-client-'));
  mkdirSync(path.join(clientDir, 'assets'));
  writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(path.join(clientDir, 'assets', 'index-abc123.js'), 'console.log(1);');
});

afterAll(() => {
  rmSync(clientDir, { recursive: true, force: true });
});

describe('serving the built client', () => {
  const api = () => request(createApp({ clientDir }));

  it('serves the app shell at / without caching it', async () => {
    const res = await api().get('/').expect(200);

    expect(res.text).toContain('<div id="root">');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('serves the app shell for client-side routes', async () => {
    const res = await api().get('/my/bookings').expect(200);

    expect(res.headers['content-type']).toMatch(/text\/html/);
  });

  it('caches hashed assets for a year', async () => {
    const res = await api().get('/assets/index-abc123.js').expect(200);

    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('keeps /api routes as JSON: the shell never hides an API 404', async () => {
    await api().get('/api/v1/health').expect(200).expect('Content-Type', /json/);
    const res = await api().get('/api/v1/nope').expect(404);

    expect(res.body.code).toBe('ROUTE_NOT_FOUND');
  });

  it('does not serve the shell for non-GET requests', async () => {
    const res = await api().post('/my/bookings').send({}).expect(404);

    expect(res.body.code).toBe('ROUTE_NOT_FOUND');
  });

  it('serves no client when clientDir is not set (development and tests)', async () => {
    await request(createApp()).get('/').expect(404);
  });
});

describe('security headers', () => {
  const original = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = original;
  });

  it('sets a same-origin CSP and the other browser protections on every response', async () => {
    const res = await request(createApp({ clientDir })).get('/');

    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });

  it('adds HSTS only in production', async () => {
    process.env.NODE_ENV = 'production';

    const res = await request(createApp()).get('/api/v1/health');

    expect(res.headers['strict-transport-security']).toBe('max-age=15552000; includeSubDomains');
  });
});

describe('seedIfEmpty', () => {
  it('seeds an empty database', async () => {
    await expect(seedIfEmpty()).resolves.toBe(SEED_RESOURCES.length);
    expect(await ResourceModel.countDocuments()).toBe(SEED_RESOURCES.length);
  });

  it('leaves a database that already has resources untouched', async () => {
    await createTestResource({ name: 'Existing Room' });

    await expect(seedIfEmpty()).resolves.toBe(0);
    expect((await ResourceModel.find().exec()).map((r) => r.name)).toEqual(['Existing Room']);
  });
});
