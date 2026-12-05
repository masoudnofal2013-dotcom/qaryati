import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { VillageVersionsController } from './village-versions.controller';
import { VillageVersionsService } from './village-versions.service';

// Check the actual generated OpenAPI document, not only decorator metadata.
describe('Village versions OpenAPI', () => {
  it('documents all four endpoints, JWT and concrete response schemas', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [VillageVersionsController],
      providers: [{ provide: VillageVersionsService, useValue: {} }],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    try {
      await app.init();
      const doc = SwaggerModule.createDocument(app, new DocumentBuilder()
        .setTitle('Qaryati versions test')
        .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'JWT')
        .build());
      const base = '/api/v1/villages/{id}/versions';
      const operations = [
        [base, 'get', 'VillageVersionsPageDto'],
        [`${base}/compare`, 'get', 'VillageVersionsComparisonDto'],
        [`${base}/{versionId}`, 'get', 'VillageVersionDetailDto'],
        [`${base}/{versionId}/restore`, 'post', 'VillageVersionRestoreResultDto'],
      ] as const;
      for (const [path, method, schema] of operations) {
        const operation = doc.paths[path]?.[method];
        expect(operation).toBeDefined();
        expect(operation?.security).toContainEqual({ JWT: [] });
        expect(operation?.responses['200']).toMatchObject({
          content: { 'application/json': { schema: { $ref: `#/components/schemas/${schema}` } } },
        });
        expect(doc.components?.schemas?.[schema]).toBeDefined();
      }
      expect(doc.components?.schemas?.RestoreVillageVersionDto).toMatchObject({
        required: expect.arrayContaining(['reason', 'expectedUpdatedAt']),
      });
      expect(doc.paths[`${base}/{versionId}/restore`]?.post?.responses).toHaveProperty('409');
      expect(doc.components?.schemas?.VillageSnapshotDto).toMatchObject({
        properties: { latitude: { nullable: true }, nameAr: { type: 'string' } },
      });
    } finally {
      await app.close();
    }
  });
});
