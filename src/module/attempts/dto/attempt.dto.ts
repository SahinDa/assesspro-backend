import { Type } from 'class-transformer';
import {
  IsUUID,
  IsNotEmpty,
  IsEnum,
  IsArray,
  ValidateNested,
  IsOptional,
  IsNumber,
  ValidateIf,
  IsInt,
  Min,
} from 'class-validator';
import { AnswerOption, SubmissionType, ViolationType, AttemptSortBy, AttemptType,} from 'src/config/enum';

export class StartAttemptDto {
  @IsUUID()
  @IsNotEmpty()
  test_id: string;

  @IsUUID()
  @IsNotEmpty()
  testset_id: string;

  @IsUUID()
  @IsNotEmpty()
  orgId: string;
}

export class StartContestAttemptDto {
  @IsUUID()
  @IsNotEmpty()
  contest_id: string;

  @IsUUID()
  @IsNotEmpty()
  orgId: string;
}

export class SingleAnswerDto {
  @IsUUID()
  question_id: string;

  @ValidateIf((_, value) => value !== null)
  @IsEnum(AnswerOption)
  selected_option: AnswerOption | null; // 1=A, 2=B, 3=C, 4=D, 0=Skipped
}

export class SubmitTestDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SingleAnswerDto)
  answers: SingleAnswerDto[];
}

export class SaveProgressBulkDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SingleAnswerDto)
  answers: SingleAnswerDto[]; // 🚀 Cleanly validates the array
}

export class FinalSubmitDto {
  @IsEnum(SubmissionType)
  @IsOptional()
  @IsNumber()
  submitted_via?: SubmissionType;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SingleAnswerDto)
  answers?: SingleAnswerDto[]; // The last 1-59 seconds of answers
}

export class ReportViolationDto {
  @IsEnum(ViolationType)
  @IsNotEmpty()
  violation_type: ViolationType;

  @IsUUID()
  @IsNotEmpty()
  orgId: string;
}
export class HistoryFilterDto {
  @IsOptional()
  @Type(() => Number)
  @IsEnum(AttemptType)
  type?: AttemptType = AttemptType.MOCK;
  
  @IsOptional()
  @IsUUID()
  test_id?: string;

  @IsOptional()
  @IsUUID()
  contest_id?: string;

  @IsOptional()
  @IsUUID()
  testset_id?: string;

  @IsOptional()
  @IsUUID()
  orgId?: string;
  
  @IsOptional()
  @IsEnum(AttemptSortBy)
  sort_by?: AttemptSortBy = AttemptSortBy.LATEST;
  
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit: number = 10;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset: number = 0;
}
