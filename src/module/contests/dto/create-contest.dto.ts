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
  } from 'class-validator';
  import { NegativeMarkingOption } from 'src/config/enum';
  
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
  }