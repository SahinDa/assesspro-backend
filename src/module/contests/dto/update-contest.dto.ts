import { PartialType } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { ContestStatus } from 'src/config/enum';
import { CreateContestDto } from './create-contest.dto';

export class UpdateContestDto extends PartialType(CreateContestDto) {
  @IsOptional()
  @IsEnum(ContestStatus)
  status?: ContestStatus;
}