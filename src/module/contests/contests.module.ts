import { Module } from '@nestjs/common';
import { ContestsController } from './contests.controller';
import { ContestsService } from './contests.service';
import { ContestsRepository } from './contests.repository';
import { OrganizationsModule } from '../organizations/organizations.module';
import {SubscriptionModule } from '../subscriptions/subscription.module'

@Module({
  imports :[
    OrganizationsModule,
    SubscriptionModule,
  ],
  controllers: [ContestsController],
  providers: [ContestsService, ContestsRepository],
  exports:[],
})
export class ContestsModule {}