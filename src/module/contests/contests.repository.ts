import {
    Injectable,
    InternalServerErrorException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TestSet } from '../tests/entities/testset.entity';
import { Question } from '../tests/entities/question.entity';
import { Contest } from './entities/contest.entity';
import { CreateContestDto } from './dto/create-contest.dto'
import { ContestStatus, TestSetStatus } from 'src/config/enum';
import { UpdateContestDto } from './dto/update-contest.dto';

@Injectable()
export class ContestsRepository {
    constructor(private readonly dataSource: DataSource) { }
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
                    allowed_plan_ids:input.allowed_plan_ids ?? [],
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

    async findByIdAndOrg(
        contestId: string,
        orgId: string,
    ): Promise<Contest | null> {
        return await this.dataSource.getRepository(Contest).findOne({
            where: { contest_id: contestId, organization_id: orgId },
            relations: ['set'],
        });
    }

    async updateContest(
        contestId: string,
        existingContest: Contest,
        input: UpdateContestDto,
        startTime: Date,
        endTime: Date,
    ) {
        try {
            return await this.dataSource.transaction(async (manager) => {
                const existingSet = existingContest.set;

                // 1. Update linked TestSet
                await manager.update(
                    TestSet,
                    { set_id: existingContest.set_id },
                    {
                        name: input.name ?? existingSet.name,
                        description:
                            input.description !== undefined
                                ? input.description
                                : existingSet.description,
                        total_questions:
                            input.total_questions ?? existingSet.total_questions,
                        timer_minutes: input.timer_minutes ?? existingSet.timer_minutes,
                        positive_marking_value:
                            input.positive_marking_value ??
                            existingSet.positive_marking_value,
                        is_negative_marking:
                            input.is_negative_marking ?? existingSet.is_negative_marking,
                        negative_score_value:
                            input.negative_score_value ?? existingSet.negative_score_value,
                    },
                );

                // 2. Overwrite questions only if provided
                if (input.questions && input.questions.length > 0) {
                    await manager.delete(Question, { set_id: existingContest.set_id });

                    const questionInstances = input.questions.map((q) =>
                        manager.create(Question, {
                            ...q,
                            set_id: existingContest.set_id,
                        }),
                    );
                    await manager.save(Question, questionInstances);
                }

                // 3. Update Contest schedule / status
                await manager.update(
                    Contest,
                    { contest_id: contestId },
                    {
                        start_time: startTime,
                        end_time: endTime,
                        status: input.status ?? existingContest.status,
                        allowed_plan_ids: input.allowed_plan_ids ?? existingContest.allowed_plan_ids,
                    },
                );

                return {
                    success: true,
                    message: 'Contest updated successfully.',
                };
            });
        } catch (error) {
            throw new InternalServerErrorException(
                'Failed to safely execute transactional update of contest.',
                error.message,
            );
        }
    }

    async getAllContestList(
        orgId: string,
        statusList: ContestStatus[],
        offset: number,
        limit: number,
        studentPlanId?: string | null,
    ) {
        try {
            const qb = this.dataSource
                .getRepository(Contest)
                .createQueryBuilder('contest')
                .leftJoinAndSelect('contest.set', 'testset')
                .select([
                    'contest.contest_id',
                    'contest.organization_id',
                    'contest.set_id',
                    'contest.start_time',
                    'contest.end_time',
                    'contest.status',
                    'contest.allowed_plan_ids',
                    'contest.created_at',
                    'contest.updated_at',
                    'testset.set_id',
                    'testset.name',
                    'testset.description',
                    'testset.total_questions',
                    'testset.timer_minutes',
                    'testset.positive_marking_value',
                    'testset.is_negative_marking',
                    'testset.negative_score_value',
                ])
                .where('contest.organization_id = :orgId', { orgId })
                .andWhere('contest.status IN (:...statusList)', { statusList })
                .andWhere('contest.end_time >= :now', { now: new Date() });

            if (studentPlanId === null) {
                qb.andWhere('CARDINALITY(contest.allowed_plan_ids) = 0');
            } else if (typeof studentPlanId === 'string') {
                qb.andWhere(
                    '(CARDINALITY(contest.allowed_plan_ids) = 0 OR :studentPlanId = ANY(contest.allowed_plan_ids))',
                    { studentPlanId },
                );
            }

            return await qb
                .orderBy('contest.start_time', 'DESC')
                .skip(offset)
                .take(limit)
                .getMany();
        } catch (error) {
            throw new InternalServerErrorException(
                'Failed to fetch contest list.',
                error.message,
            );
        }
    }
    
    async getContestDetails(
        contestId: string,
        includeAnswer: boolean = false,
    ) {
        try {
            const questionSelects = [
                'question.question_id',
                'question.set_id',
                'question.question_text',
                'question.option_a',
                'question.option_b',
                'question.option_c',
                'question.option_d',
                'question.source',
                'question.created_at',
                'question.updated_at',
            ];

            if (includeAnswer) {
                questionSelects.push('question.correct_answer');
            }

            return await this.dataSource
                .getRepository(Contest)
                .createQueryBuilder('contest')
                .leftJoin('contest.set', 'testset')
                .leftJoin('testset.questions', 'question')
                .select([
                    'contest.contest_id',
                    'contest.organization_id',
                    'contest.set_id',
                    'contest.start_time',
                    'contest.end_time',
                    'contest.status',
                    'contest.allowed_plan_ids',
                    'contest.created_at',
                    'contest.updated_at',
                    'testset.set_id',
                    'testset.test_id',
                    'testset.name',
                    'testset.description',
                    'testset.set_number',
                    'testset.total_questions',
                    'testset.timer_minutes',
                    'testset.positive_marking_value',
                    'testset.is_negative_marking',
                    'testset.negative_score_value',
                    'testset.status',
                    'testset.created_at',
                    'testset.updated_at',
                ])
                .addSelect(questionSelects)
                .where('contest.contest_id = :contestId', { contestId })
                .getOne();
        } catch (error) {
            throw new InternalServerErrorException(
                'Failed to fetch contest details.',
                error.message,
            );
        }
    }

    async deleteContest(contestId: string, setId: string) {
        try {
            return await this.dataSource.transaction(async (manager) => {
                // 1. Mark Contest as CANCELLED
                await manager.update(
                    Contest,
                    { contest_id: contestId },
                    { status: ContestStatus.CANCELLED },
                );

                // 2. Soft-delete the linked TestSet
                await manager.update(
                    TestSet,
                    { set_id: setId },
                    { status: TestSetStatus.DELETED },
                );

                return {
                    success: true,
                    message: 'Contest deleted successfully.',
                };
            });
        } catch (error) {
            throw new InternalServerErrorException(
                'Database operation failed during contest deletion.',
                error.message,
            );
        }
    }
}
