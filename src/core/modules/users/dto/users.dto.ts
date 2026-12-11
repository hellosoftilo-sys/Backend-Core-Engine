import { Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Role, UserStatus } from '../../../../generated/prisma/client.js';

export class InviteUserDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  name!: string;

  @IsEmail()
  email!: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(Role)
  role?: Role;
}

export class UpdateMeDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  name?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  phone?: string | null;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  avatar?: string | null;
}

export class UpdateUserRoleDto {
  @IsEnum(Role)
  role!: Role;
}

export class UpdateUserStatusDto {
  @IsEnum(UserStatus)
  status!: UserStatus;
}

export class UpdateUserDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  name?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  phone?: string | null;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  avatar?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(Role)
  role?: Role;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(UserStatus)
  status?: UserStatus;
}

export class QueryUsersDto {
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  searchTerm?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  search?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(Role)
  role?: Role;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(UserStatus)
  status?: UserStatus;
}
