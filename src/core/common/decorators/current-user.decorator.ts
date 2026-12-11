import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Role, UserStatus } from '../../../generated/prisma/client.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  customRoleId?: string | null;
  status: UserStatus;
  mustChangePassword: boolean;
}

export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) return undefined;
    return data ? user[data] : user;
  },
);
