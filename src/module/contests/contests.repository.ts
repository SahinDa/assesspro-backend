import { 
    Injectable,
    InternalServerErrorException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {TestSet} from '../tests/entities/testset.entity';
import {Question} from '../tests/entities/question.entity';
import {Contest} from './entities/contest.entity';
import {CreateContestDto} from './dto/create-contest.dto'
import { ContestStatus } from 'src/config/enum';


@Injectable()
export class ContestsRepository {
    constructor(private readonly dataSource: DataSource) {}
  async createContest(
    orgId: string,
    input: CreateContestDto,
    startTime: Date,
    endTime: Date,
  ) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        // 1. Create TestSet (test_id = null)
        const testSetInstance = manager.create(TestSet, {
          test_id: null,
          name: input.name,
          description: input.description,
          set_number: 1,
          total_questions: input.total_questions,
          timer_minutes: input.timer_minutes,
          positive_marking_value: input.positive_marking_value ?? 1,
          is_negative_marking: input.is_negative_marking ?? false,
          negative_score_value: input.negative_score_value,
        });
        const savedTestSet = await manager.save(testSetInstance);
  
        // 2. Optionally bulk-save questions if provided in the same request
        if (input.questions?.length) {
          const questionInstances = input.questions.map((q) =>
            manager.create(Question, {
              ...q,
              set_id: savedTestSet.set_id,
            }),
          );
          savedTestSet.questions = await manager.save(Question, questionInstances);
        }
  
        // 3. Create Contest referencing savedTestSet.set_id
        const contestInstance = manager.create(Contest, {
          organization_id: orgId,
          set_id: savedTestSet.set_id,
          start_time: startTime,
          end_time: endTime,
          status: ContestStatus.DRAFT,
        });
        const savedContest = await manager.save(contestInstance);
  
        return {
          ...savedContest,
          set: savedTestSet,
        };
      });
    } catch (error) {
      throw new InternalServerErrorException(
        'Failed to safely execute transactional creation of contest.',
        error.message,
      );
    }
  }
}