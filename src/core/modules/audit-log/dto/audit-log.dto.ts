import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

export class QueryAuditLogsDto {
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
  @IsUUID()
  actorId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  entity?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  action?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  searchTerm?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  from?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  to?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  startDate?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  endDate?: string;
}
