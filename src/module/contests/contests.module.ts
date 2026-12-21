import { Module } from '@nestjs/common';
import { ContestsController } from './contests.controller';
import { ContestsService } from './contests.service';
import { ContestsRepository } from './contests.repository';
import { OrganizationsModule } from '../organizations/organizations.module';

@Module({
  imports :[
    OrganizationsModule,
  ],
  controllers: [ContestsController],
  providers: [ContestsService, ContestsRepository],
  exports:[],
})
export class ContestsModule {}