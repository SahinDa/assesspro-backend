import { Module } from '@nestjs/common';
import { ContestsController } from './contests.controller';
import { ContestsService } from './contests.service';
import { ContestsRepository } from './contests.repository';

@Module({
  import :[],
  controllers: [ContestsController],
  providers: [ContestsService, ContestsRepository],
  export:[],
})
export class ContestsModule {}