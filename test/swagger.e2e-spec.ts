import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { createE2eApp, E2eContext } from './support/e2e-app';

describe('OpenAPI document of the whole application (e2e)', () => {
  let ctx: E2eContext;

  beforeAll(async () => {
    ctx = await createE2eApp();
  }, 30000);

  afterAll(() => ctx?.close());

  it('includes the new endpoints and has no dangling schema reference', () => {
    const doc = SwaggerModule.createDocument(ctx.app, new DocumentBuilder().build());

    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/villages/{id}/profile',
        '/api/v1/villages/bulk',
        '/api/v1/villages/geojson',
        '/api/v1/notifications',
        '/api/v1/notifications/{id}/read',
      ]),
    );
    const references = [...JSON.stringify(doc).matchAll(/#\/components\/schemas\/(\w+)/g)].map((m) => m[1]);
    expect(references.filter((name) => !doc.components?.schemas?.[name])).toEqual([]);
  });
});
