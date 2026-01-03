import { UserRole } from "@prisma/client";

export type IAuthUser = {

    userId: string;
  role: UserRole;
  email?: string;
} | null;