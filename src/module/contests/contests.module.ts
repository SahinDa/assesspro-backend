import { Module } from '@nestjs/common';
import { ContestsController } from './contests.controller';
import { ContestsService } from './contests.service';
import { ContestsRepository } from './contests.repository';
import { OrganizationsModule } from '../organizations/organizations.module';
import {SubscriptionModule } from '../subscriptions/subscription.module'
import { TypeOrmModule } from '@nestjs/typeorm';
import { Contest } from './entities/contest.entity';

@Module({
  imports :[
  TypeOrmModule.forFeature([Contest]),
    OrganizationsModule,
    SubscriptionModule,
  ],
  controllers: [ContestsController],
  providers: [ContestsService, ContestsRepository],
  exports:[ContestsService],
})
export class ContestsModule {}
