import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

import { setupApp } from '../../config/setup-app';
import { NearbyPlacesController } from '../geography/nearby-places.controller';
import { NearbyPlacesService } from '../geography/nearby-places.service';
import { LandmarksController } from '../landmarks/landmarks.controller';
import { LandmarksService } from '../landmarks/landmarks.service';
import { NotificationsController } from '../notifications/notifications.controller';
import { NotificationsService } from '../notifications/notifications.service';
import { VillageProfileController } from '../village-profile/village-profile.controller';
import { VillageProfileService } from '../village-profile/village-profile.service';
import { VillageBulkController } from './village-bulk.controller';
import { VillageBulkService } from './village-bulk.service';
import { VillageMapController } from './village-map.controller';
import { VillageMapService } from './village-map.service';
import { VillagesController } from './villages.controller';
import { VillagesService } from './villages.service';

/**
 * Builds the real OpenAPI document for Villages and Geography (nearby places) and checks
 * that every endpoint is documented: tag, summary, auth, path params, success schema and
 * error responses, plus the request and response schemas.
 */
async function buildDocument(
  controllers: Type<unknown>[],
  services: Type<unknown>[],
): Promise<{ app: INestApplication; doc: OpenAPIObject }> {
  const moduleRef = await Test.createTestingModule({
    controllers,
    providers: services.map((service) => ({ provide: service, useValue: {} })),
  }).compile();
  const app = moduleRef.createNestApplication();
  setupApp(app); // same /api/v1 prefix as the real app
  await app.init();
  const config = new DocumentBuilder()
    .addBearerAuth({ type: 'http', scheme: 'bearer' }, 'JWT')
    .build();
  return { app, doc: SwaggerModule.createDocument(app, config) };
}

type Parameter = { name: string; in: string; schema?: { format?: string } };
type Operation = {
  tags?: string[];
  summary?: string;
  security?: unknown[];
  parameters?: Parameter[];
  requestBody?: { content: Record<string, { schema: { $ref?: string } }> };
  responses: Record<string, { content?: Record<string, { schema: unknown }> }>;
};
type Schema = { properties?: Record<string, unknown>; required?: string[] };

function operations(doc: OpenAPIObject) {
  return Object.entries(doc.paths).flatMap(([path, item]) =>
    Object.entries(item as Record<string, Operation>).map(([method, op]) => ({
      path,
      method,
      op,
    })),
  );
}

function operation(doc: OpenAPIObject, method: string, path: string): Operation {
  const op = (doc.paths[path] as Record<string, Operation> | undefined)?.[method];
  if (!op) {
    throw new Error(`${method} ${path} is not documented`);
  }
  return op;
}

function bodySchemaName(op: Operation) {
  return op.requestBody?.content['application/json'].schema.$ref?.split('/').pop();
}

const EXPECTED: Array<[Type<unknown>, Type<unknown>, string, string[]]> = [
  [
    VillagesController,
    VillagesService,
    'Villages',
    [
      'get /api/v1/villages',
      'post /api/v1/villages',
      'get /api/v1/villages/{id}',
      'patch /api/v1/villages/{id}',
      'delete /api/v1/villages/{id}',
      'patch /api/v1/villages/{id}/verify',
      'patch /api/v1/villages/{id}/reject',
      'post /api/v1/villages/{id}/geocode',
      'get /api/v1/villages/{id}/names',
      'post /api/v1/villages/{id}/names',
      'patch /api/v1/villages/{id}/names/{nameId}/verify',
      'patch /api/v1/villages/{id}/names/{nameId}/reject',
      'delete /api/v1/villages/{id}/names/{nameId}',
    ],
  ],
  [
    NearbyPlacesController,
    NearbyPlacesService,
    'Geography',
    [
      'get /api/v1/villages/{villageId}/nearby',
      'post /api/v1/villages/{villageId}/nearby',
      'patch /api/v1/villages/{villageId}/nearby/{nearbyId}/verify',
      'patch /api/v1/villages/{villageId}/nearby/{nearbyId}/reject',
      'delete /api/v1/villages/{villageId}/nearby/{nearbyId}',
    ],
  ],
  [VillageProfileController, VillageProfileService, 'Villages', ['get /api/v1/villages/{id}/profile']],
  [VillageBulkController, VillageBulkService, 'Villages', ['post /api/v1/villages/bulk']],
  [VillageMapController, VillageMapService, 'Villages', ['get /api/v1/villages/geojson']],
  [
    NotificationsController,
    NotificationsService,
    'Notifications',
    [
      'get /api/v1/notifications',
      'get /api/v1/notifications/unread-count',
      'patch /api/v1/notifications/read-all',
      'patch /api/v1/notifications/{id}/read',
      'delete /api/v1/notifications/{id}',
    ],
  ],
];

describe.each(EXPECTED)('Swagger docs: %p', (controller, service, tag, expectedRoutes) => {
  let app: INestApplication;
  let doc: OpenAPIObject;

  beforeAll(async () => {
    ({ app, doc } = await buildDocument([controller], [service]));
  });

  afterAll(() => app.close());

  it('documents every route under /api/v1 with the module tag, a summary and JWT auth', () => {
    const ops = operations(doc);
    expect(ops.map(({ method, path }) => `${method} ${path}`).sort()).toEqual(
      [...expectedRoutes].sort(),
    );
    for (const { op } of ops) {
      expect(op.tags).toEqual([tag]);
      expect(op.summary).toBeTruthy();
      expect(op.security).toEqual([{ JWT: [] }]);
    }
  });

  it('documents every path parameter as a uuid', () => {
    for (const { path, op } of operations(doc)) {
      const names = [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      for (const name of names) {
        const param = op.parameters?.find((p) => p.in === 'path' && p.name === name);
        expect({ path, name, format: param?.schema?.format }).toEqual({
          path,
          name,
          format: 'uuid',
        });
      }
    }
  });

  it('documents one success response and the shared error body', () => {
    for (const { method, path, op } of operations(doc)) {
      const success = Object.keys(op.responses).filter((code) => code.startsWith('2'));
      expect({ route: `${method} ${path}`, success: success.length }).toEqual({
        route: `${method} ${path}`,
        success: 1,
      });
      for (const code of ['401', '429']) {
        expect(JSON.stringify(op.responses[code]?.content)).toContain('ApiErrorResponse');
      }
    }
  });

  it('documents 403 on every write and 403 + 409 on every review endpoint', () => {
    for (const { method, path, op } of operations(doc).filter(({ method }) => method !== 'get')) {
      expect({ method, path, has403: !!op.responses['403'] }).toEqual({ method, path, has403: true });
    }
    for (const { path, op } of operations(doc).filter(({ path }) => /\/(verify|reject)$/.test(path))) {
      expect({ path, has409: !!op.responses['409'] }).toEqual({ path, has409: true });
    }
  });
});

describe('Swagger: villages and geography schemas', () => {
  let app: INestApplication;
  let doc: OpenAPIObject;
  let schemas: Record<string, Schema>;

  beforeAll(async () => {
    ({ app, doc } = await buildDocument(
      [VillagesController, NearbyPlacesController],
      [VillagesService, NearbyPlacesService],
    ));
    schemas = doc.components!.schemas as Record<string, Schema>;
  });

  afterAll(() => app.close());

  const props = (name: string) => Object.keys(schemas[name].properties ?? {});

  it('documents the required fields of every request body', () => {
    expect(schemas.CreateVillageDto.required).toEqual(
      expect.arrayContaining(['nameAr', 'governorateId']),
    );
    expect(schemas.CreateVillageDto.required).not.toContain('latitude');
    expect(schemas.CreateVillageNameDto.required).toEqual(expect.arrayContaining(['name', 'type']));
    expect(schemas.CreateNearbyPlaceDto.required ?? []).toEqual([]);
    expect(props('CreateNearbyPlaceDto')).toEqual(
      expect.arrayContaining(['relatedVillageId', 'nameAr', 'type', 'distanceKm']),
    );
    expect(schemas.RejectVillageRecordDto.required).toEqual(['note']);
    expect(props('VerifyVillageRecordDto')).toEqual(
      expect.arrayContaining(['note', 'expectedUpdatedAt']),
    );
  });

  it('keeps field docs on UpdateVillageDto, makes them optional and does not offer status', () => {
    expect(props('UpdateVillageDto')).toEqual(
      expect.arrayContaining(['nameAr', 'governorateId', 'latitude', 'longitude']),
    );
    expect(schemas.UpdateVillageDto.required ?? []).toEqual([]);
    expect(props('UpdateVillageDto')).not.toContain('status');
  });

  it('documents the list filters and the geocode overwrite flag', () => {
    const listParams = operation(doc, 'get', '/api/v1/villages').parameters!.map((p) => p.name);
    expect(listParams).toEqual(
      expect.arrayContaining(['page', 'limit', 'search', 'governorateId', 'status', 'sortBy', 'order']),
    );

    const geocode = operation(doc, 'post', '/api/v1/villages/{id}/geocode');
    expect(geocode.parameters!.map((p) => `${p.in}:${p.name}`)).toContain('query:overwrite');
    expect(geocode.responses['503']).toBeDefined();
    expect(JSON.stringify(geocode.responses['201'].content)).toContain('GeocodedVillageDto');
  });

  it('documents the response shapes', () => {
    expect(props('VillagesPageDto')).toEqual(['data', 'meta']);
    expect(props('VillageDto')).toEqual(
      expect.arrayContaining(['id', 'nameAr', 'latitude', 'status', 'updatedAt', 'governorate']),
    );
    expect(props('VillageDetailDto')).toEqual(
      expect.arrayContaining(['names', 'nearbyPlaces', '_count', 'historySource', 'governorate']),
    );
    expect(props('NearbyPlaceDto')).toEqual(
      expect.arrayContaining(['distanceKm', 'relatedVillage', 'status', 'updatedAt']),
    );
    expect(props('GeocodedVillageDto')).toEqual(['village', 'geocoding']);
    expect(JSON.stringify(operation(doc, 'get', '/api/v1/villages/{id}').responses['200'])).toContain(
      'VillageDetailDto',
    );
  });
});

describe('Swagger: review bodies next to the shared content DTOs', () => {
  let app: INestApplication;
  let doc: OpenAPIObject;

  beforeAll(async () => {
    // Landmarks uses the shared VerifyContentDto (src/common/dto). Swagger names schemas by
    // class name, so a village DTO with the same name would replace it (or the reverse).
    ({ app, doc } = await buildDocument(
      [VillagesController, NearbyPlacesController, LandmarksController],
      [VillagesService, NearbyPlacesService, LandmarksService],
    ));
  });

  afterAll(() => app.close());

  it('keeps expectedUpdatedAt on village reviews without changing the landmark review body', () => {
    const villageVerify = bodySchemaName(operation(doc, 'patch', '/api/v1/villages/{id}/verify'));
    const nearbyVerify = bodySchemaName(
      operation(doc, 'patch', '/api/v1/villages/{villageId}/nearby/{nearbyId}/verify'),
    );
    const landmarkVerify = bodySchemaName(operation(doc, 'patch', '/api/v1/landmarks/{id}/verify'));

    expect(villageVerify).toBe('VerifyVillageRecordDto');
    expect(nearbyVerify).toBe('VerifyVillageRecordDto');
    expect(landmarkVerify).toBe('VerifyContentDto');

    const schemas = doc.components!.schemas as Record<string, Schema>;
    expect(Object.keys(schemas.VerifyVillageRecordDto.properties!)).toContain('expectedUpdatedAt');
    expect(Object.keys(schemas.VerifyContentDto.properties ?? {})).not.toContain('expectedUpdatedAt');
  });
});
