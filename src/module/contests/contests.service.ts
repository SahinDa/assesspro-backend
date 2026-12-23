import {
    Injectable,
    BadRequestException,
    NotFoundException,
    ForbiddenException,
} from '@nestjs/common';
import { ContestsRepository } from './contests.repository';
import { OrganizationsService } from 'src/module/organizations/organizations.service';
import { SubscriptionService } from '../subscriptions/subscription.service';
import { CreateContestDto } from './dto/create-contest.dto'
import { IOrganization } from 'src/interfaces/organization.interfaces';
import { UpdateContestDto } from './dto/update-contest.dto';
import { UserRole, ContestStatus, } from 'src/config/enum';
import { Contest } from './entities/contest.entity';

export interface AllowedPlanSummary {
    plan_id: string;
    name: string;
    is_active: boolean;
}

@Injectable()
export class ContestsService {
    constructor(
        private readonly contestsRepository: ContestsRepository,
        private readonly organizationsService: OrganizationsService,
        private readonly subscriptionService: SubscriptionService,
    ) { }

    private async validateAllowedPlanIds(
        orgId: string,
        planIds: string[] | undefined,
        onlyActive: boolean,
    ): Promise<string[]> {
        if (!planIds || planIds.length === 0) return [];

        const uniquePlanIds = [...new Set(planIds)];
        const validPlanIds =
            await this.subscriptionService.getAllOrganizationPlanIds(
                orgId,
                onlyActive,
            );

        const validSet = new Set(validPlanIds);
        const invalidPlanIds = uniquePlanIds.filter((id) => !validSet.has(id));

        if (invalidPlanIds.length > 0) {
            throw new BadRequestException(
                `Invalid or unauthorized plan ID(s): ${invalidPlanIds.join(', ')}`,
            );
        }

        return uniquePlanIds;
    }

    async createContest(organization: IOrganization, input: CreateContestDto) {
        const isValidOrganization = await this.organizationsService.isValid(
            organization.org_id,
        );
        if (!isValidOrganization) {
            throw new NotFoundException(
                'The provided organization ID is invalid or inactive.',
            );
        }

        const startTime = new Date(input.start_time);
        const endTime = new Date(input.end_time);
        if (endTime <= startTime) {
            throw new BadRequestException('end_time must be after start_time.');
        }

        if (input.questions && input.total_questions !== input.questions.length) {
            throw new BadRequestException(
                'Number of questions should be exactly the same as total_questions.',
            );
        }

        const allowedPlanIds = await this.validateAllowedPlanIds(
            organization.org_id,
            input.allowed_plan_ids,
            true,
        );

        return await this.contestsRepository.createContest(
            organization.org_id,
            {
                ...input,
                allowed_plan_ids: allowedPlanIds,
            },
            startTime,
            endTime,
        );
    }

    async updateContest(
        organization: IOrganization,
        contestId: string,
        input: UpdateContestDto,
    ) {
        const isValidOrganization = await this.organizationsService.isValid(
            organization.org_id,
        );
        if (!isValidOrganization) {
            throw new NotFoundException(
                'The provided organization ID is invalid or inactive.',
            );
        }

        const existingContest = await this.contestsRepository.findByIdAndOrg(
            contestId,
            organization.org_id,
        );
        if (!existingContest) {
            throw new NotFoundException(`Contest not found matching ID: ${contestId}`);
        }

        const startTime = input.start_time
            ? new Date(input.start_time)
            : existingContest.start_time;
        const endTime = input.end_time
            ? new Date(input.end_time)
            : existingContest.end_time;

        if (endTime <= startTime) {
            throw new BadRequestException('end_time must be after start_time.');
        }

        const expectedQuestions =
            input.total_questions ?? existingContest.set.total_questions;
        if (input.questions && input.questions.length !== expectedQuestions) {
            throw new BadRequestException(
                'Number of questions should be exactly the same as total_questions.',
            );
        }

        const allowedPlanIds =
            input.allowed_plan_ids !== undefined
                ? await this.validateAllowedPlanIds(
                    organization.org_id,
                    input.allowed_plan_ids,
                    false,
                )
                : undefined;

        return await this.contestsRepository.updateContest(
            contestId,
            existingContest,
            {
                ...input,
                ...(allowedPlanIds !== undefined && { allowed_plan_ids: allowedPlanIds }),
            },
            startTime,
            endTime,
        );
    }
     
      private async attachAllowedPlanDetails(
        orgId: string,
        contests: Contest[],
      ): Promise<(Contest & { allowed_plans: AllowedPlanSummary[] })[]> {
        if (contests.length === 0) {
          return [];
        }
      
        // Collect all unique plan IDs across the fetched contests
        const uniquePlanIds = Array.from(
          new Set(
            contests.flatMap((contest) => contest.allowed_plan_ids ?? []),
          ),
        );
      
        // Skip the DB query if no contest is restricted to a plan
        if (uniquePlanIds.length === 0) {
          return contests.map((contest) => ({
            ...contest,
            allowed_plans: [],
          }));
        }
      
        const plans = await this.subscriptionService.getPlansByIds(
          orgId,
          uniquePlanIds,
        );
      
        const planLookup = new Map<string, AllowedPlanSummary>(
          plans.map((plan) => [
            plan.plan_id,
            {
              plan_id: plan.plan_id,
              name: plan.name,
              is_active: plan.is_active,
            },
          ]),
        );
      
        return contests.map((contest) => {
          const allowedPlans: AllowedPlanSummary[] = [];
      
          for (const planId of contest.allowed_plan_ids ?? []) {
            const matchedPlan = planLookup.get(planId);
            if (matchedPlan) {
              allowedPlans.push(matchedPlan);
            }
          }
      
          return {
            ...contest,
            allowed_plans: allowedPlans,
          };
        });
      }

    async getAllContestList(
        organization: IOrganization,
        offset: number,
        limit: number,
        org_Id?: string,
        status?: ContestStatus,
    ) {
        let orgId = org_Id;
        let studentPlanId: string | null | undefined = undefined;
        if (organization.role === UserRole.ORGANIZATION) {
            orgId = organization.org_id;
        }
        if (!orgId) {
            throw new BadRequestException('Organization ID is required.');
        }

        const isValidOrganization = await this.organizationsService.isValid(orgId);
        if (!isValidOrganization) {
            throw new NotFoundException(
                'The provided organization ID is invalid or inactive.',
            );
        }

        if (organization.role === UserRole.STUDENT) {
            const partOfOrganization =
                await this.organizationsService.checkExistingRequest(
                    organization.user_id,
                    orgId,
                );
            if (!partOfOrganization) {
                throw new ForbiddenException(
                    'Access Denied: You are not an active member of this organization and cannot view its contests.',
                );
            }
            studentPlanId = await this.subscriptionService.getActiveStudentPlanId(
                organization.user_id,
                orgId,
              ); 
        }

        if (status !== undefined && !Object.values(ContestStatus).includes(status)) {
            throw new BadRequestException('Invalid status value provided.');
        }

        let statusList: ContestStatus[] = [];
        if (organization.role === UserRole.STUDENT) {
            // Students only see PUBLISHED contests
            statusList = [ContestStatus.PUBLISHED];
        } else if (
            organization.role === UserRole.ORGANIZATION ||
            organization.role === UserRole.ADMIN
        ) {
            statusList =
                status !== undefined
                    ? [status]
                    : [
                        ContestStatus.DRAFT,
                        ContestStatus.PUBLISHED,
                        ContestStatus.CANCELLED,
                    ];
        } else {
            throw new ForbiddenException(
                'Your account tier does not have permission to view contests.',
            );
        }

        const contests =  await this.contestsRepository.getAllContestList(
            orgId,
            statusList,
            offset,
            limit,
            studentPlanId,
        );
        return await this.attachAllowedPlanDetails(orgId, contests);
    }

    async getContest(
        organization: IOrganization,
        contestId: string,
        org_Id?: string,
    ) {
        let orgId = org_Id;
        if (organization.role === UserRole.ORGANIZATION) {
            orgId = organization.org_id;
        }
        if (!orgId) {
            throw new BadRequestException('Organization ID is required.');
        }

        const isValidOrganization = await this.organizationsService.isValid(orgId);
        if (!isValidOrganization) {
            throw new NotFoundException(
                'The provided organization ID is invalid or inactive.',
            );
        }

        if (organization.role === UserRole.STUDENT) {
            const partOfOrganization =
                await this.organizationsService.checkExistingRequest(
                    organization.user_id,
                    orgId,
                );
            if (!partOfOrganization) {
                throw new ForbiddenException(
                    'Access Denied: You are not an active member of this organization and cannot view this contest.',
                );
            }
        }

        const canViewAnswers =
            organization.role === UserRole.ADMIN ||
            organization.role === UserRole.ORGANIZATION;

        const contestDetails = await this.contestsRepository.getContestDetails(
            contestId,
            canViewAnswers,
        );

        if (!contestDetails) {
            throw new NotFoundException(`Contest not found matching ID: ${contestId}`);
        }

        if (contestDetails.organization_id !== orgId) {
            throw new ForbiddenException(
                'Access Denied: This contest does not belong to the specified organization.',
            );
        }

        if (organization.role === UserRole.STUDENT) {
            if (contestDetails.status !== ContestStatus.PUBLISHED) {
                throw new ForbiddenException(
                    'Students are not authorized to view unpublished or cancelled contests.',
                );
            }

            const allowedIds = contestDetails.allowed_plan_ids ?? [];
            if (allowedIds.length > 0) {
                const studentPlanId =
                    await this.subscriptionService.getActiveStudentPlanId(
                        organization.user_id,
                        orgId,
                    );

                if (!studentPlanId || !allowedIds.includes(studentPlanId)) {
                    throw new ForbiddenException(
                        'Access Denied: Your current subscription plan does not include access to this contest.',
                    );
                }
            }

            if (new Date() < new Date(contestDetails.start_time)) {
                throw new ForbiddenException(
                    'This contest has not started yet. Please check back when it goes live.',
                );
            }
        }

        const [enrichedContest] = await this.attachAllowedPlanDetails(orgId, [
            contestDetails,
        ]);
        return enrichedContest;
    }
    async deleteContest(organization: IOrganization, contestId: string) {
        // 1. Core tenant check
        const isValidOrganization = await this.organizationsService.isValid(
            organization.org_id,
        );
        if (!isValidOrganization) {
            throw new NotFoundException(
                'The provided organization ID is invalid or inactive.',
            );
        }

        // 2. Ownership check
        const existingContest = await this.contestsRepository.findByIdAndOrg(
            contestId,
            organization.org_id,
        );
        if (!existingContest) {
            throw new NotFoundException(`Contest not found matching ID: ${contestId}`);
        }

        // 3. State validation: Is it already cancelled/deleted?
        if (existingContest.status === ContestStatus.CANCELLED) {
            throw new BadRequestException('This contest has already been deleted.');
        }

        // 4. Execute transactional soft delete
        return await this.contestsRepository.deleteContest(
            contestId,
            existingContest.set_id,
        );
    }
}
