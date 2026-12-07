import { INestApplication, Type } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

import { createPermissionTestApp } from '../../common/testing/permission-test-app';
import { HistoryController } from '../history/history.controller';
import { HistoryService } from '../history/history.service';
import { SourcesController } from '../sources/sources.controller';
import { SourcesService } from '../sources/sources.service';
import { PopulationController } from './population.controller';
import { PopulationService } from './population.service';

/**
 * Builds the real OpenAPI document for Sources, Population and History and checks that
 * every endpoint is documented: tag, summary, auth, success schema and error responses.
 */
async function buildDocument(controller: Type<unknown>, service: Type<unknown>): Promise<{
  app: INestApplication;
  doc: OpenAPIObject;
}> {
  const { app } = await createPermissionTestApp(controller, service, {});
  const config = new DocumentBuilder().addBearerAuth({ type: 'http', scheme: 'bearer' }, 'JWT').build();
  return { app, doc: SwaggerModule.createDocument(app, config) };
}

type Operation = {
  tags?: string[];
  summary?: string;
  security?: unknown[];
  parameters?: Array<{ name: string; in: string }>;
  requestBody?: unknown;
  responses: Record<string, { content?: unknown }>;
};

function operations(doc: OpenAPIObject) {
  return Object.entries(doc.paths).flatMap(([path, item]) =>
    Object.entries(item as Record<string, Operation>).map(([method, op]) => ({ path, method, op })),
  );
}

const EXPECTED: Array<[Type<unknown>, Type<unknown>, string, string[]]> = [
  [
    SourcesController,
    SourcesService,
    'Sources',
    [
      'post /api/v1/sources',
      'get /api/v1/sources',
      'get /api/v1/sources/{id}',
      'patch /api/v1/sources/{id}',
      'patch /api/v1/sources/{id}/verify',
      'patch /api/v1/sources/{id}/reject',
      'delete /api/v1/sources/{id}',
    ],
  ],
  [
    PopulationController,
    PopulationService,
    'Population',
    [
      'post /api/v1/villages/{villageId}/population',
      'get /api/v1/villages/{villageId}/population',
      'get /api/v1/population/stats/by-governorate',
      'get /api/v1/population/{id}',
      'patch /api/v1/population/{id}',
      'patch /api/v1/population/{id}/verify',
      'patch /api/v1/population/{id}/reject',
    ],
  ],
  [
    HistoryController,
    HistoryService,
    'Historical events',
    [
      'post /api/v1/villages/{villageId}/events',
      'get /api/v1/villages/{villageId}/events',
      'get /api/v1/events/{id}',
      'patch /api/v1/events/{id}',
      'patch /api/v1/events/{id}/verify',
      'patch /api/v1/events/{id}/reject',
    ],
  ],
];

describe.each(EXPECTED)('Swagger docs: %p', (controller, service, tag, expectedRoutes) => {
  let app: INestApplication;
  let doc: OpenAPIObject;

  beforeAll(async () => {
    ({ app, doc } = await buildDocument(controller, service));
  });

  afterAll(() => app.close());

  it('documents every route under /api/v1 with the module tag and a summary', () => {
    const ops = operations(doc);
    expect(ops.map(({ method, path }) => `${method} ${path}`).sort()).toEqual([...expectedRoutes].sort());
    for (const { op } of ops) {
      expect(op.tags).toEqual([tag]);
      expect(op.summary).toBeTruthy();
      expect(op.security).toEqual([{ JWT: [] }]);
    }
  });

  it('documents a success schema and the shared error body', () => {
    for (const { method, path, op } of operations(doc)) {
      const success = Object.keys(op.responses).filter((code) => code.startsWith('2'));
      expect({ route: `${method} ${path}`, success: success.length }).toEqual({
        route: `${method} ${path}`,
        success: 1,
      });
      expect(op.responses['401']).toBeDefined();
      expect(JSON.stringify(op.responses['401'].content)).toContain('ApiErrorResponse');
    }
  });

  it('documents 403 and 409 on every review endpoint', () => {
    for (const { path, op } of operations(doc).filter(({ path }) => /\/(verify|reject)$/.test(path))) {
      expect({ path, has403: !!op.responses['403'], has409: !!op.responses['409'] }).toEqual({
        path,
        has403: true,
        has409: true,
      });
    }
  });
});

describe('Swagger schemas', () => {
  let app: INestApplication;
  let schemas: Record<string, { properties?: Record<string, unknown>; required?: string[] }>;

  beforeAll(async () => {
    const built = await buildDocument(PopulationController, PopulationService);
    app = built.app;
    schemas = built.doc.components!.schemas as typeof schemas;
  });

  afterAll(() => app.close());

  it('documents required request fields', () => {
    expect(schemas.CreatePopulationRecordDto.required).toEqual(
      expect.arrayContaining(['sourceId', 'population', 'year']),
    );
    expect(schemas.RejectPopulationRecordDto.required).toContain('note');
    expect(Object.keys(schemas.VerifyPopulationRecordDto.properties!)).toEqual(
      expect.arrayContaining(['note', 'expectedUpdatedAt']),
    );
  });

  it('keeps field docs on update DTOs (PartialType from @nestjs/swagger) and makes them optional', () => {
    expect(Object.keys(schemas.UpdatePopulationRecordDto.properties!)).toEqual(
      expect.arrayContaining(['sourceId', 'population', 'year']),
    );
    expect(schemas.UpdatePopulationRecordDto.required ?? []).toEqual([]);
  });

  it('documents the conflict-aware report and the public record shape', () => {
    expect(Object.keys(schemas.GovernoratePopulationDto.properties!)).toEqual(
      expect.arrayContaining(['villagesWithConflict', 'totalPopulationMin', 'totalPopulationMax']),
    );
    expect(Object.keys(schemas.PopulationRecordPublicDto.properties!)).not.toContain('submittedById');
    expect(Object.keys(schemas.PopulationRecordDto.properties!)).toContain('submittedById');
  });
});
