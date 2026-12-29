import { Injectable } from '@nestjs/common';
import { StartAttemptDto, HistoryFilterDto } from './dto/attempt.dto';
import { DataSource } from 'typeorm';
import { TestAttempt } from './entities/testattempt.entity';
import { TestSet } from '../tests/entities/testset.entity';
import { Question } from '../tests/entities/question.entity';
import { AttemptAnswer } from './entities/attemptanswer.entity';
import { Test } from '../tests/entities/test.entity';
import { AttemptSortBy, AttemptType } from 'src/config/enum';

@Injectable()
export class AttemptsRepository {
  constructor(private readonly dataSource: DataSource) { }
  async isActiveSessionRunning(userId: string, input: StartAttemptDto) {
    try {
      const testId = input.test_id;
      const testSetId = input.testset_id;
      const activeAttempt = await this.dataSource
        .getRepository(TestAttempt)
        .createQueryBuilder('ta')
        .where('ta.user_id = :userId', { userId })
        .andWhere('ta.test_id = :testId', { testId })
        .andWhere('ta.set_id = :testSetId', { testSetId })
        .andWhere('ta.submitted_via IS NULL')
        .select(['ta.attempt_id'])
        .getOne();

      // Returns true if an active session row is found, false otherwise
      return !!activeAttempt;
    } catch (err) {
      throw err;
    }
  }

  async getAttemptCount(userId: string, testSetId: string): Promise<number> {
    return await this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .where('ta.user_id = :userId', { userId })
      .andWhere('ta.set_id = :testSetId', { testSetId })
      .getCount();
  }

  async createNewAttempt(
    attemptData: Partial<TestAttempt>,
  ): Promise<TestAttempt> {
    const repo = this.dataSource.getRepository(TestAttempt);
    const newAttempt = repo.create(attemptData);
    return await repo.save(newAttempt);
  }

  async hasAttemptedContest(
    userId: string,
    contestId: string
  ) {
    return await this.dataSource.getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .where('ta.contest_id =:contestId', { contestId })
      .andWhere('ta.user_id =:userId', { userId })
      .getExists();
  }

  async getAttemptWithScoringRules(
    attemptId: string,
    userId: string,
  ): Promise<any> {
    return await this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .innerJoin(TestSet, 'ts', 'ts.set_id = ta.set_id')
      .select([
        'ta.attempt_id AS attempt_id',
        'ta.user_id AS user_id',
        'ta.set_id AS set_id',
        'ta.end_time AS end_time',
        'ta.submitted_via AS submitted_via',
        'ts.positive_marking_value AS positive_value',
        'ts.is_negative_marking AS is_negative_marking',
        'ts.negative_score_value AS negative_value',
      ])
      .where('ta.attempt_id = :attemptId', { attemptId })
      .andWhere('ta.user_id = :userId', { userId })
      .getRawOne();
  }

  async getTestSetQuestionKeys(setId: string): Promise<Question[]> {
    return await this.dataSource
      .getRepository(Question)
      .createQueryBuilder('q')
      .select(['q.question_id', 'q.correct_answer'])
      .where('q.set_id = :setId', { setId })
      .getMany();
  }

  async saveFinalGradingTransaction(
    attemptId: string,
    finalScore: number,
    answerRows: any[],
    submissionMethod: number,
  ) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // 1. Lock the parent attempt row with the score and submission type
      await queryRunner.manager.update(
        TestAttempt,
        { attempt_id: attemptId },
        {
          score: finalScore,
          submitted_via: submissionMethod, // 1 = Manual Click, 2 = Frontend Auto-Submit
        },
      );

      // 2. Clear out any previous partial saves and bulk-insert final graded answers
      await queryRunner.manager.delete(AttemptAnswer, {
        attempt_id: attemptId,
      });
      await queryRunner.manager.insert(AttemptAnswer, answerRows);

      await queryRunner.commitTransaction();
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async isValidAttempt(attemptId: string, userId: string) {
    try {
      const currentTime = new Date();
      return await this.dataSource
        .getRepository(TestAttempt)
        .createQueryBuilder('ta')
        .where('ta.user_id = :userId', { userId })
        .andWhere('ta.attempt_id = :attemptId', { attemptId })
        .andWhere('ta.submitted_via IS NULL')
        .andWhere(`ta.end_time + INTERVAL '2 minutes' > :currentTime`, { currentTime })
        .select(['ta.end_time'])
        .getOne();
    } catch (err) {
      throw err;
    }
  }

  async updateLastAwayTime(attemptId: string) {
    try {
      const currentTime = new Date();
      return await this.dataSource
        .getRepository(TestAttempt)
        .update({ attempt_id: attemptId }, { last_away_at: currentTime });
    } catch (err) {
      throw err;
    }
  }
  async submitViolationScore(attemptId: string, penalty: number) {
    try {
      const result = await this.dataSource
        .getRepository(TestAttempt)
        .createQueryBuilder()
        .update(TestAttempt)
        .set({
          violation_score: () => `violation_score + ${penalty}`,
          last_away_at: null,
        })
        .where('attempt_id = :attemptId', { attemptId })
        .returning(['violation_score'])
        .execute();
      const updatedRow = result.raw[0];

      return Number(updatedRow.violation_score);
    } catch (err) {
      throw err;
    }
  }

  async getExpiredAndAbandonedAttempts(
    limit: number,
  ): Promise<{ attempt_id: string; user_id: string }[]> {
    const currentTime = new Date();
    const cutoffTime = new Date(currentTime.getTime() - 4 * 60 * 1000);

    return await this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .select(['ta.attempt_id AS attempt_id', 'ta.user_id AS user_id'])
      .where('ta.submitted_via IS NULL')
      .andWhere('ta.end_time <= :cutoffTime', { cutoffTime })
      .limit(limit)
      .getRawMany();
  }

  async getAttemptDetailedReview(
    attemptId: string,
  ): Promise<any[]> {
    return await this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .leftJoin('test', 't', 't.test_id = ta.test_id')
      .innerJoin('test_set', 'ts', 'ts.set_id = ta.set_id')
      .innerJoin('question', 'q', 'q.set_id = ta.set_id')
      .leftJoin(
        'attempt_answers',
        'aa',
        'aa.attempt_id = ta.attempt_id AND aa.question_id = q.question_id',
      )
      .select([
        'ta.test_id AS test_id',
        'ta.contest_id AS contest_id',
        't.name AS test_name',
        'ta.set_id AS set_id',
        'ts.name AS set_name',
        'ta.score AS final_score',
        'ta.submitted_via AS submitted_via',
        'ta.end_time AS completed_at',

        // Question context fields
        'q.question_id AS question_id',
        'q.question_text AS question_text',
        'q.option_a AS option_a',
        'q.option_b AS option_b',
        'q.option_c AS option_c',
        'q.option_d AS option_d',
        'q.correct_answer AS correct_answer',

        // Student result properties (evaluates to null if skipped)
        'aa.selected_option AS selected_option',
        'aa.is_correct_status AS is_correct_status',
        'aa.marks_awarded AS marks_awarded',
      ])
      .where('ta.attempt_id = :attemptId', {
        attemptId
      })
      .orderBy('q.question_id', 'ASC')
      .getRawMany();
  }

  async getAttemptHistory(
    orgId: string,
    userId: string | null,
    filter: HistoryFilterDto
  ): Promise<{ data: any[]; total: number }> {

    let limit = filter?.limit ?? 10;
    let offset = filter?.offset ?? 0;
    const sortBy = filter?.sort_by ?? AttemptSortBy.LATEST;
    const isContest = filter?.type === AttemptType.CONTEST;

    const baseQb = this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .leftJoin('test', 't', 't.test_id = ta.test_id')
      .leftJoin('contest', 'c', 'c.contest_id = ta.contest_id')
      .innerJoin('test_set', 'ts', 'ts.set_id = ta.set_id')
      .where('ta.submitted_via IS NOT NULL');

    if (isContest) {
     baseQb.andWhere('c.organization_id = :orgId', { orgId });
       if(filter?.contest_id){
        baseQb.andWhere('ta.contest_id = :contestId', { contestId: filter.contest_id });
       }
        
    } else {
        baseQb.andWhere('t.owner_id = :orgId', { orgId });
      if (filter?.test_id) {
        baseQb.andWhere('ta.test_id = :testId', { testId: filter.test_id });
      }
     }

    if (filter?.testset_id) {
      baseQb.andWhere('ts.set_id =:testSetId', { testSetId: filter.testset_id });
    }

    if (userId) {
      baseQb.andWhere('ta.user_id = :userId', { userId });
    }

    const total = await baseQb.getCount();

    if (total === 0) {
      return { data: [], total: 0 };
    }
    const sortMap: Record<AttemptSortBy, { column: string; order: 'ASC' | 'DESC' }> = {
      [AttemptSortBy.LATEST]: { column: 'ta.end_time', order: 'DESC' },
      [AttemptSortBy.OLDEST]: { column: 'ta.end_time', order: 'ASC' },
      [AttemptSortBy.TOP_SCORE]: { column: 'ta.score', order: 'DESC' },
      [AttemptSortBy.LOWEST_SCORE]: { column: 'ta.score', order: 'ASC' },
    };
    const selectedSort = sortMap[sortBy] || sortMap[AttemptSortBy.LATEST];
    const data = await baseQb
      .leftJoin('users', 'u', 'u.user_id = ta.user_id')
      .select([
        'ta.attempt_id AS attempt_id',
        'ta.user_id AS user_id',
        "CONCAT_WS(' ', u.firstname, u.lastname) AS student_name",
        'ta.test_id AS test_id',
        'ta.contest_id AS contest_id',
        't.name AS test_name',
        'ta.set_id AS set_id',
        'ts.name AS set_name',
        'ta.score AS final_score',
        'ta.submitted_via AS submitted_via',
        'ta.start_time AS start_time',
        'ta.attempt_number AS attempt_number',
      ])
      .orderBy(selectedSort.column, selectedSort.order)
      .addOrderBy('ta.attempt_id', 'DESC')
      .offset(offset)
      .limit(limit)
      .getRawMany();


    return { data, total };
  }

  async findAllAttemptsBySetId(
    setId: string,
    limit: number,
    offset: number,
  ): Promise<{ data: any[]; total: number }> {
    // 1. Core total slice count tracking
    const total = await this.dataSource
      .getRepository(TestAttempt)
      .count({ where: { set_id: setId } });

    if (total === 0) {
      return { data: [], total: 0 };
    }

    const data = await this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .innerJoin('tests', 't', 't.test_id = ta.test_id')
      // Left join users table to display real student names on the history page
      .leftJoin('users', 'u', 'u.user_id = ta.user_id')
      .select([
        'ta.attempt_id AS attempt_id',
        'ta.user_id AS user_id',
        'u.name AS student_name',
        'ta.test_id AS test_id',
        't.name AS test_name',
        'ta.final_score AS final_score',
        'ta.submitted_via AS submitted_via',
        'ta.created_at AS created_at',
      ])
      .where('ta.set_id = :setId', { setId })
      .orderBy('ta.created_at', 'DESC')
      .offset(offset)
      .limit(limit)
      .getRawMany();

    return { data, total };
  }

  async findUserAttemptsBySetId(
    userId: string,
    setId: string,
    limit: number,
    offset: number,
  ): Promise<{ data: any[]; total: number }> {
    // 1. Run a fast, optimized COUNT command across the compound index
    const total = await this.dataSource.getRepository(TestAttempt).count({
      where: {
        user_id: userId,
        set_id: setId,
      },
    });

    if (total === 0) {
      return { data: [], total: 0 };
    }

    // 2. Query the individual session milestones, ordered from newest to oldest
    const data = await this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .innerJoin('tests', 't', 't.test_id = ta.test_id')
      .innerJoin('test_sets', 'ts', 'ts.set_id = ta.set_id')
      .select([
        'ta.attempt_id AS attempt_id',
        'ta.test_id AS test_id',
        't.name AS test_name',
        'ts.name AS set_name',
        'ta.final_score AS final_score',
        'ta.submitted_via AS submitted_via',
        'ta.created_at AS created_at',
      ])
      .where('ta.user_id = :userId AND ta.set_id = :setId', { userId, setId })
      .orderBy('ta.created_at', 'DESC') // Most recent take shows up first
      .offset(offset)
      .limit(limit)
      .getRawMany();

    return { data, total };
  }

  async getTotalUniqueTestSetsCountByUser(
    userId: string,
    orgId: string,
  ): Promise<number> {
    try {
      const result = await this.dataSource
        .getRepository(TestAttempt)
        .createQueryBuilder('attempt')
        .innerJoin(Test, 'test', 'test.test_id = attempt.test_id')
        .where('attempt.user_id = :userId', { userId })
        .andWhere('test.owner_id = :orgId', { orgId })
        .select('COUNT(DISTINCT attempt.set_id)', 'uniqueCount')
        .getRawOne();

      return result ? parseInt(result.uniqueCount, 10) || 0 : 0;
    } catch (err) {
      throw err;
    }
  }
  async isValidUserAttempt(userId: string, attemptId: string): Promise<boolean> {
    return await this.dataSource
      .getRepository(TestAttempt)
      .createQueryBuilder('ta')
      .where('ta.user_id = :userId', { userId })
      .andWhere('ta.attempt_id = :attemptId', { attemptId })
      .getExists();
  }
  async isValidOrganizationAttempt(orgId: string, attemptId: string): Promise<boolean> {
    return await this.dataSource
    .getRepository(TestAttempt)
    .createQueryBuilder('attempt')
    .leftJoin(Test, 'test', 'test.test_id = attempt.test_id')
    .leftJoin('contest', 'contest', 'contest.contest_id = attempt.contest_id')
    .where('attempt.attempt_id = :attemptId', { attemptId })
    .andWhere('(test.owner_id = :orgId OR contest.organization_id = :orgId)', { orgId })
    .getExists();

  }
}
