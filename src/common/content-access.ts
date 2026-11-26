import { Role } from '../generated/prisma/client';

export interface ContentRequest {
  user?: {
    id: string;
    role: Role;
  };
}

export function canReadUnverified(
  user?: ContentRequest['user'],
): boolean {
  return (
    user?.role === Role.ADMIN ||
    user?.role === Role.EDITOR
  );
}