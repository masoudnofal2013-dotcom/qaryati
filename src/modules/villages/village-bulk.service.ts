import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../../database/prisma.service';
import { AuditAction } from '../../generated/prisma/client';
import { writeAuditMany } from '../audit/audit.service';
import { CreateVillageDto } from './dto/create-village.dto';
import { LIST_INCLUDE } from './village.include';

export interface BulkRowError {
  /** Position in the `villages` array, starting at 0 (as in the validation messages). */
  index: number;
  field: string;
  message: string;
}

/**
 * Creates many villages at once, all or nothing.
 *
 * Costs a fixed number of queries whatever the batch size: one lookup per kind of reference,
 * one INSERT for the villages and one for their audit entries. Creating the same villages one
 * by one repeats the lookups and the transaction for every village.
 */
@Injectable()
export class VillageBulkService {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(items: CreateVillageDto[], actorId: string) {
    const errors = await this.findErrors(items);
    if (errors.length > 0) {
      const invalid = new Set(errors.map((error) => error.index)).size;
      throw new UnprocessableEntityException({
        code: 'BULK_VALIDATION_FAILED',
        message: `Nothing was created: ${invalid} of ${items.length} villages are invalid`,
        error: 'Unprocessable Entity',
        details: errors,
      });
    }

    // Ids are chosen here so the response can keep the order of the request:
    // the database does not promise to return inserted rows in that order.
    const rows = items.map((item) => Object.assign({ id: randomUUID() }, item));

    return this.prisma.$transaction(async (tx) => {
      const inserted = await tx.village.createManyAndReturn({ data: rows, include: LIST_INCLUDE });
      const byId = new Map(inserted.map((village) => [village.id, village]));
      const villages = rows.map((row) => byId.get(row.id)!);

      await writeAuditMany(
        tx,
        villages.map((village) => ({
          actorId,
          action: AuditAction.CREATE,
          entityType: 'Village',
          entityId: village.id,
          after: village,
        })),
      );
      return { count: villages.length, data: villages };
    });
  }

  /** The same rules as POST /villages, checked for every row so all problems are reported at once. */
  private async findErrors(items: CreateVillageDto[]): Promise<BulkRowError[]> {
    const ids = (pick: (item: CreateVillageDto) => string | null | undefined) => [
      ...new Set(items.map(pick).filter((id): id is string => Boolean(id))),
    ];

    const [governorates, authorities, sources] = await Promise.all([
      this.prisma.governorate.findMany({
        where: { id: { in: ids((item) => item.governorateId) } },
        select: { id: true },
      }),
      this.prisma.localAuthority.findMany({
        where: { id: { in: ids((item) => item.localAuthorityId) } },
        select: { id: true, governorateId: true },
      }),
      this.prisma.source.findMany({
        where: { id: { in: ids((item) => item.historySourceId) } },
        select: { id: true },
      }),
    ]);

    const governorateIds = new Set(governorates.map((g) => g.id));
    const authorityGovernorate = new Map(authorities.map((a) => [a.id, a.governorateId]));
    const sourceIds = new Set(sources.map((s) => s.id));

    return items.flatMap((item, index) => {
      const errors: BulkRowError[] = [];
      const fail = (field: string, message: string) => errors.push({ index, field, message });

      if (!governorateIds.has(item.governorateId)) {
        fail('governorateId', `Governorate ${item.governorateId} not found`);
      }
      if (item.localAuthorityId) {
        const governorateId = authorityGovernorate.get(item.localAuthorityId);
        if (!governorateId) {
          fail('localAuthorityId', `Local authority ${item.localAuthorityId} not found`);
        } else if (governorateId !== item.governorateId) {
          fail('localAuthorityId', 'Local authority does not belong to the selected governorate');
        }
      }
      if (item.historySourceId && !sourceIds.has(item.historySourceId)) {
        fail('historySourceId', `Source ${item.historySourceId} not found`);
      }
      if ((item.latitude == null) !== (item.longitude == null)) {
        fail('latitude', 'latitude and longitude must be provided together');
      }
      return errors;
    });
  }
}
