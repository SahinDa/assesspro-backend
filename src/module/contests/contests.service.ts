import { Injectable } from '@nestjs/common';
import { ContestsRepository } from './contests.repository';

@Injectable()
export class ContestsService {
  constructor(
    private readonly contestsrepository: ContestsRepository,
  ) {}
}