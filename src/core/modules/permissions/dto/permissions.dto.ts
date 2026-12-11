import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PermissionEffect } from '../../../../generated/prisma/client.js';

export class QueryPermissionsDto {
  @IsOptional()
  @IsString()
  module?: string;

  @IsOptional()
  @IsString()
  search?: string;
}

export class CreateCustomRoleDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(64)
  name!: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase alphanumeric with single hyphens',
  })
  @MaxLength(64)
  slug?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  permissionKeys?: string[];
}

export class UpdateCustomRoleDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(64)
  name?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase alphanumeric with single hyphens',
  })
  @MaxLength(64)
  slug?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(255)
  description?: string | null;
}

export class SetRolePermissionsDto {
  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  permissionKeys!: string[];
}

export class AssignUserRoleDto {
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  customRoleId!: string | null;
}

export class PermissionOverrideItemDto {
  @IsString()
  @IsNotEmpty()
  permissionKey!: string;

  @IsEnum(PermissionEffect)
  effect!: PermissionEffect;
}

export class SetUserOverridesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermissionOverrideItemDto)
  overrides!: PermissionOverrideItemDto[];
}
