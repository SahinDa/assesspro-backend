import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { NegativeMarkingOption } from 'src/config/enum';
import { CreateQuestionNestedDto } from 'src/module/tests/dto/testset.dto';

export class CreateContestDto {
  @IsUUID()
  @IsNotEmpty()
  organization_id: string;

  // TestSet fields (single source of truth for paper details)
  @IsString()
  @IsNotEmpty()
  @Length(3, 255)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsInt()
  @Min(10)
  @Max(100)
  total_questions: number;

  @IsInt()
  @Min(1)
  timer_minutes: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  positive_marking_value?: number;

  @IsOptional()
  @IsBoolean()
  is_negative_marking?: boolean;

  @IsOptional()
  @IsEnum(NegativeMarkingOption)
  negative_score_value?: NegativeMarkingOption;

  // Contest schedule fields
  @IsDateString()
  start_time: string;

  @IsDateString()
  end_time: string;

  @IsOptional()
  @IsArray({ message: 'Questions must be supplied as an array list.' })
  @ValidateNested({ each: true })
  @Type(() => CreateQuestionNestedDto)
  questions?: CreateQuestionNestedDto[];

@IsOptional()
@IsArray({ message: 'allowed_plan_ids must be an array of plan UUIDs.' })
@IsUUID('4', { each: true, message: 'Each plan ID must be a valid UUID v4.' })
allowed_plan_ids?: string[];
}
