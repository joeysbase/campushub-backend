import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../../app';
import { getJwtSecret } from '../../config/auth';
import { getAuthUser } from '../../middleware/auth';
import { ReservationModel } from '../../models/Reservation.model';
import { authHeader, createTestResource, reservationRequest } from '../../test/fixtures';
import type { Resource } from '../../types/reservation';
import type { Response } from 'express';

/*
 * Lab 10 security regression tests: authentication, authorization (IDOR / RBAC), input
 * sanitization, and hardening. Each block maps to a finding in docs/security-audit.md.
 */

const api = request(app);
const SECRET = 'test-only-jwt-secret-0123456789abcdef';
const bearer = (token: string): { Authorization: string } => ({ Authorization: `Bearer ${token}` });
const signed = (claims: object, options: jwt.SignOptions = {}, secret = SECRET): string =>
  jwt.sign(claims, secret, {
    algorithm: 'HS256',
    subject: 'user-456',
    issuer: 'campushub',
    audience: 'campushub-api',
    expiresIn: 3600,
    ...options,
  });

let resource: Resource;
let aliceReservationId: string;

beforeEach(async () => {
  resource = await createTestResource();
  const res = await api
    .post('/api/v1/reservations')
    .set(authHeader('alice'))
    .send(reservationRequest(resource.id, { userId: 'alice' }))
    .expect(201);
  aliceReservationId = res.body.id;
});

describe('F1 authentication: protected routes need a valid token', () => {
  const protectedRoutes = (): [string, () => request.Test][] => [
    [
      'POST /reservations',
      () => api.post('/api/v1/reservations').send(reservationRequest(resource.id)),
    ],
    ['GET /reservations/user/:userId', () => api.get('/api/v1/reservations/user/alice')],
    [
      'PATCH /reservations/:id/cancel',
      () => api.patch(`/api/v1/reservations/${aliceReservationId}/cancel`),
    ],
    [
      'PATCH /reservations/:id/confirm',
      () => api.patch(`/api/v1/reservations/${aliceReservationId}/confirm`),
    ],
  ];

  it.each([0, 1, 2, 3])('returns 401 AUTH_REQUIRED without a token (route %i)', async (i) => {
    const [, send] = protectedRoutes()[i]!;
    const res = await send();

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_REQUIRED');
    expect(res.headers['www-authenticate']).toBe('Bearer');
  });

  it.each([
    ['a Basic header', 'Basic dXNlcjpwYXNz'],
    ['"Bearer" with no token', 'Bearer'],
    ['a token that is not a JWT', 'Bearer not-a-jwt'],
    ['a lowercase scheme and extra parts', 'bearer a.b.c d'],
  ])('returns 401 for %s', async (_label, header) => {
    const res = await api.get('/api/v1/reservations/user/alice').set('Authorization', header);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_REQUIRED');
  });

  it.each<[string, () => string]>([
    ['signed with the wrong secret', () => signed({ role: 'student' }, {}, 'x'.repeat(40))],
    ['expired', () => signed({ role: 'student' }, { expiresIn: -10 })],
    ['for another issuer', () => signed({ role: 'student' }, { issuer: 'evil' })],
    ['for another audience', () => signed({ role: 'student' }, { audience: 'other-api' })],
    ['with an unknown role', () => signed({ role: 'admin' })],
    ['without a role', () => signed({})],
    ['HS512 instead of HS256', () => signed({ role: 'student' }, { algorithm: 'HS512' })],
    [
      'alg "none" (unsigned)',
      () => {
        const encode = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64url');
        const now = Math.floor(Date.now() / 1000);
        return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: 'alice', role: 'staff', iss: 'campushub', aud: 'campushub-api', exp: now + 600 })}.`;
      },
    ],
    [
      'with a tampered payload (role changed to staff)',
      () => {
        const [header, , signature] = signed({ role: 'student' }).split('.');
        const payload = Buffer.from(
          JSON.stringify({
            sub: 'user-456',
            role: 'staff',
            iss: 'campushub',
            aud: 'campushub-api',
          }),
        ).toString('base64url');
        return `${header}.${payload}.${signature}`;
      },
    ],
  ])('returns 401 INVALID_TOKEN for a token %s', async (_label, makeToken) => {
    const res = await api.get('/api/v1/reservations/user/user-456').set(bearer(makeToken()));

    expect(res.status).toBe(401);
    expect(['INVALID_TOKEN', 'AUTH_REQUIRED']).toContain(res.body.code);
  });

  it('keeps browsing resources and the health check public', async () => {
    await api.get('/api/v1/resources').expect(200);
    await api.get('/api/v1/health').expect(200);
  });
});

describe('F1 authorization: students act only on their own reservations (IDOR)', () => {
  it('forbids creating a reservation for another user (403) and stores nothing', async () => {
    const res = await api
      .post('/api/v1/reservations')
      .set(authHeader('mallory'))
      .send(
        reservationRequest(resource.id, {
          userId: 'alice',
          startTime: '2026-12-01T12:00:00Z',
          endTime: '2026-12-01T13:00:00Z',
        }),
      );

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      code: 'FORBIDDEN',
      message: 'You can only create reservations for yourself.',
    });
    expect(await ReservationModel.countDocuments({ userId: 'alice' })).toBe(1);
  });

  it("forbids listing another user's reservations (403)", async () => {
    const res = await api.get('/api/v1/reservations/user/alice').set(authHeader('mallory'));

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it("forbids cancelling another user's reservation (403) and leaves it PENDING", async () => {
    const res = await api
      .patch(`/api/v1/reservations/${aliceReservationId}/cancel`)
      .set(authHeader('mallory'));

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('You can only change your own reservations.');
    expect((await ReservationModel.findById(aliceReservationId).exec())?.status).toBe('PENDING');
  });

  it('lets the owner list and cancel their own reservation', async () => {
    await api.get('/api/v1/reservations/user/alice').set(authHeader('alice')).expect(200);
    const res = await api
      .patch(`/api/v1/reservations/${aliceReservationId}/cancel`)
      .set(authHeader('alice'))
      .expect(200);

    expect(res.body.status).toBe('CANCELLED');
  });

  it('lets staff list, book for, and cancel on behalf of any user', async () => {
    const staff = authHeader('staff-1', 'staff');
    await api.get('/api/v1/reservations/user/alice').set(staff).expect(200);
    await api
      .post('/api/v1/reservations')
      .set(staff)
      .send(
        reservationRequest(resource.id, {
          userId: 'bob',
          startTime: '2026-12-01T12:00:00Z',
          endTime: '2026-12-01T13:00:00Z',
        }),
      )
      .expect(201);
    await api.patch(`/api/v1/reservations/${aliceReservationId}/cancel`).set(staff).expect(200);
  });

  it('returns 404 (not 403) for a reservation that does not exist', async () => {
    const res = await api
      .patch('/api/v1/reservations/000000000000000000000999/cancel')
      .set(authHeader('mallory'));

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('RESERVATION_NOT_FOUND');
  });

  it('validates the id before looking up the owner (400)', async () => {
    await api.patch('/api/v1/reservations/not-an-id/cancel').set(authHeader()).expect(400);
  });
});

describe('F1 RBAC: only staff can confirm', () => {
  it('forbids a student from confirming, even their own reservation', async () => {
    const res = await api
      .patch(`/api/v1/reservations/${aliceReservationId}/confirm`)
      .set(authHeader('alice'));

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Only staff users can do this.');
  });

  it('lets staff confirm', async () => {
    const res = await api
      .patch(`/api/v1/reservations/${aliceReservationId}/confirm`)
      .set(authHeader('staff-1', 'staff'))
      .expect(200);

    expect(res.body.status).toBe('CONFIRMED');
  });
});

describe('POST /api/v1/auth/dev-token', () => {
  afterEach(() => {
    process.env.AUTH_DEV_LOGIN = 'true';
  });

  it('issues a student token that the API accepts', async () => {
    const res = await api.post('/api/v1/auth/dev-token').send({ userId: 'alice' }).expect(201);

    expect(res.body).toMatchObject({
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: { userId: 'alice', role: 'student' },
    });
    await api.get('/api/v1/reservations/user/alice').set(bearer(res.body.token)).expect(200);
  });

  it('issues a staff token when asked', async () => {
    const res = await api
      .post('/api/v1/auth/dev-token')
      .send({ userId: 's', role: 'staff' })
      .expect(201);

    expect(res.body.user.role).toBe('staff');
  });

  it.each([
    [{}, 'userId is required'],
    [{ userId: 'a', role: 'admin' }, 'role must be one of: student, staff.'],
    [{ userId: 'a', extra: 1 }, 'Unknown field(s): extra.'],
    [{ userId: 'a'.repeat(65) }, 'userId must be at most 64 characters.'],
    [[], 'Request body must be a JSON object.'],
  ])('rejects %j with 400', async (body, message) => {
    const res = await api.post('/api/v1/auth/dev-token').send(body);

    expect(res.status).toBe(400);
    expect(res.body.message).toContain(message);
  });

  it('does not exist unless AUTH_DEV_LOGIN=true', async () => {
    process.env.AUTH_DEV_LOGIN = 'false';

    const res = await api.post('/api/v1/auth/dev-token').send({ userId: 'alice' });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ROUTE_NOT_FOUND');
  });
});

describe('F5 input sanitization (NoSQL operator and prototype-pollution keys)', () => {
  const post = (body: unknown) =>
    api
      .post('/api/v1/reservations')
      .set(authHeader())
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(body));

  it.each<[string, unknown, string]>([
    [
      'an operator as a field value',
      { ...reservationRequest('x'), userId: { $ne: null } },
      '"$ne"',
    ],
    ['a top-level $where', { $where: 'sleep(1000)' }, '"$where"'],
    ['a dotted key', { 'resource.id': 'x' }, '"resource.id"'],
    ['"constructor"', { constructor: { prototype: { admin: true } } }, '"constructor"'],
    ['an operator inside an array', { list: [{ ok: 1 }, { $gt: '' }] }, '"$gt"'],
  ])('rejects a body with %s (400) before validation runs', async (_label, body, key) => {
    const res = await post(body);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe(`Request body contains a forbidden key: ${key}.`);
  });

  it('rejects absurdly deep nesting (400)', async () => {
    let body: unknown = 'x';
    for (let i = 0; i < 20; i++) body = { a: body };

    const res = await post(body);

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('nested too deeply');
  });

  it.each(['type%5B%24ne%5D=ROOM', '%24where=1', 'type.x=1', 'isAvailable%5D=true'])(
    'rejects the query string "%s" (400)',
    async (query) => {
      const res = await api.get(`/api/v1/resources?${query}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/^Query parameter ".*" is not allowed\.$/);
    },
  );

  it('lets ordinary requests through unchanged', async () => {
    await api.get('/api/v1/resources?type=ROOM&isAvailable=true').expect(200);
    await post(
      reservationRequest(resource.id, {
        startTime: '2026-12-02T10:00:00Z',
        endTime: '2026-12-02T11:00:00Z',
      }),
    ).expect(201);
  });
});

describe('F3/F4 hardening', () => {
  it('does not send X-Powered-By', async () => {
    const res = await api.get('/api/v1/health');

    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('answers an oversized body with 413, not 500', async () => {
    const res = await api
      .post('/api/v1/reservations')
      .set(authHeader())
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ notes: 'a'.repeat(20_000) }));

    expect(res.status).toBe(413);
    expect(res.body).toEqual({ code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' });
  });

  it.each([
    [
      'an unsupported charset',
      { 'Content-Type': 'application/json; charset=latin1' },
      'Unsupported charset.',
    ],
    [
      'an unsupported content encoding',
      { 'Content-Type': 'application/json', 'Content-Encoding': 'x-custom' },
      'Unsupported content encoding.',
    ],
  ])('answers %s with 415', async (_label, headers, message) => {
    const res = await api.post('/api/v1/reservations').set(authHeader()).set(headers).send('{}');

    expect(res.status).toBe(415);
    expect(res.body).toEqual({ code: 'UNSUPPORTED_MEDIA_TYPE', message });
  });
});

describe('configuration safety', () => {
  const original = process.env.JWT_SECRET;
  afterEach(() => {
    process.env.JWT_SECRET = original;
  });

  it('refuses a missing or short JWT secret', () => {
    process.env.JWT_SECRET = 'too-short';
    expect(() => getJwtSecret()).toThrow('JWT_SECRET must be set to at least 32 characters');
    delete process.env.JWT_SECRET;
    expect(() => getJwtSecret()).toThrow('JWT_SECRET');
  });

  it('getAuthUser fails loudly if a route forgot requireAuth', () => {
    expect(() => getAuthUser({ locals: {} } as unknown as Response)).toThrow('without requireAuth');
  });
});
