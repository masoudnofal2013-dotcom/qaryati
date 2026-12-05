import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { AuditAction, Prisma, Role, VerificationStatus } from '../../../generated/prisma/client';
import { writeAudit } from '../../audit/audit.service';
import { RestoreVillageVersionDto } from './dto/restore-version.dto';
import { QueryVersionsDto } from './dto/query-versions.dto';
import { compareVillageSnapshots, readVillageSnapshot } from './village-snapshot';

const VERSION_SELECT = {
  id: true, entityId: true, actorId: true, action: true,
  createdAt: true, requestId: true, after: true,
} satisfies Prisma.AuditLogSelect;

type VersionRow = Prisma.AuditLogGetPayload<{ select: typeof VERSION_SELECT }>;

function versionInfo(row: VersionRow) {
  const after = row.after && typeof row.after === 'object' && !Array.isArray(row.after) ? row.after : null;
  return {
    versionId: row.id,
    villageId: row.entityId,
    actorId: row.actorId,
    action: row.action,
    createdAt: row.createdAt,
    requestId: row.requestId,
    hasFullSnapshot: row.action !== AuditAction.DELETE && readVillageSnapshot(row.after, row.entityId) !== null,
    restoredFromVersionId: typeof after?.restoredFromVersionId === 'string' ? after.restoredFromVersionId : null,
    restoreReason: typeof after?.restoreReason === 'string' ? after.restoreReason : null,
  };
}

@Injectable()
export class VillageVersionsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(villageId: string, query: QueryVersionsDto) {
    await this.ensureVillageExists(villageId);
    const where = { entityType: 'Village', entityId: villageId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where, select: VERSION_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit, take: query.limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return {
      data: rows.map(versionInfo),
      meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
    };
  }

  async findOne(villageId: string, versionId: string) {
    await this.ensureVillageExists(villageId);
    const row = await this.getVersion(villageId, versionId);
    return { ...versionInfo(row), snapshot: readVillageSnapshot(row.after, villageId) };
  }

  async compare(villageId: string, fromVersionId: string, toVersionId: string) {
    await this.ensureVillageExists(villageId);
    const [from, to] = await Promise.all([
      this.getVersion(villageId, fromVersionId), this.getVersion(villageId, toVersionId),
    ]);
    const before = readVillageSnapshot(from.after, villageId);
    const after = readVillageSnapshot(to.after, villageId);
    if (!before || !after) throw new ConflictException('Both versions must have complete snapshots');
    return { villageId, fromVersionId, toVersionId, changes: compareVillageSnapshots(before, after) };
  }

  async restore(villageId: string, versionId: string, dto: RestoreVillageVersionDto, actorId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Recheck the actor inside the transaction, not only in the HTTP guard.
        const actor = await tx.user.findUnique({ where: { id: actorId }, select: { role: true, isActive: true } });
        if (!actor?.isActive || actor.role !== Role.ADMIN) {
          throw new ForbiddenException('Only active admins can restore village versions');
        }
        const current = await tx.village.findUnique({ where: { id: villageId } });
        if (!current) throw new NotFoundException('Village not found');
        if (current.updatedAt.toISOString() !== dto.expectedUpdatedAt) {
          throw new ConflictException('Village changed since it was loaded; reload before restoring');
        }
        const row = await this.getVersion(villageId, versionId, tx);
        const snapshot = readVillageSnapshot(row.after, villageId);
        if (!snapshot || row.action === AuditAction.DELETE) {
          throw new ConflictException('This version does not have a restorable snapshot');
        }

        // Historical references must still be valid in the current database.
        const governorate = await tx.governorate.findUnique({ where: { id: snapshot.governorateId }, select: { id: true } });
        if (!governorate) throw new UnprocessableEntityException('Historical governorate no longer exists');
        if (snapshot.localAuthorityId !== null) {
          const authority = await tx.localAuthority.findUnique({
            where: { id: snapshot.localAuthorityId }, select: { governorateId: true },
          });
          if (!authority || authority.governorateId !== snapshot.governorateId) {
            throw new UnprocessableEntityException('Historical local authority is missing or belongs to another governorate');
          }
        }
        if (snapshot.historySourceId !== null) {
          const source = await tx.source.findUnique({ where: { id: snapshot.historySourceId }, select: { id: true } });
          if (!source) throw new UnprocessableEntityException('Historical source no longer exists');
        }

        // Never restore system fields or a previous approval. A restore is a new edit.
        const changed = await tx.village.updateMany({
          where: { id: villageId, updatedAt: current.updatedAt },
          data: {
            ...snapshot,
            status: VerificationStatus.PENDING,
            updatedAt: new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1)),
          },
        });
        if (changed.count !== 1) throw new ConflictException('Village changed during restore; reload and try again');
        const updated = await tx.village.findUniqueOrThrow({ where: { id: villageId } });
        // UPDATE keeps the existing audit-based four-eyes rule applicable to restores.
        const audit = await writeAudit(tx, {
          actorId, action: AuditAction.UPDATE, entityType: 'Village', entityId: villageId,
          before: current,
          after: { ...updated, restoredFromVersionId: versionId, restoreReason: dto.reason.trim() },
        });
        return { village: updated, versionId: audit.id, restoredFromVersionId: versionId };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2034') throw new ConflictException('Concurrent change; reload before restoring');
        if (error.code === 'P2003') throw new UnprocessableEntityException('A historical reference is no longer valid');
      }
      throw error;
    }
  }

  private async ensureVillageExists(villageId: string) {
    const village = await this.prisma.village.findUnique({ where: { id: villageId }, select: { id: true } });
    if (!village) throw new NotFoundException('Village not found');
  }

  private async getVersion(villageId: string, versionId: string, db: Prisma.TransactionClient = this.prisma) {
    // A version ID alone is not sufficient: it must belong to the requested village.
    const row = await db.auditLog.findFirst({
      where: { id: versionId, entityType: 'Village', entityId: villageId },
      select: VERSION_SELECT,
    });
    if (!row) throw new NotFoundException('Village version not found');
    return row;
  }
}
