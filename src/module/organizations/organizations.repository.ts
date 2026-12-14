import { BadRequestException, Injectable } from '@nestjs/common';
import { Organization } from './entities/organization.entity';
import { UserOrganization } from '../users/entities/userorganization.entity';
import {OrganizationTransaction } from '../payments/entities/organizationtransaction.entity';
import { TestAttempt } from '../attempts/entities/testattempt.entity';
import { Test } from '../tests/entities/test.entity';
import { TestSet } from '../tests/entities/testset.entity';
import { OrgSubscription} from '../subscriptions/entities/subscriptionsorganization.entity'
import {
  JoinRequestStatus,
  OrganizationRole,
  OrganizationStatus,
  OrgTransactionStatus,
  UserRole,
  OrgUserSearchType ,
  PlatformSubscriptionFeatureKey,
  OwnerType,
  TestStatus,
  TestSetStatus,
} from 'src/config/enum';
import { User } from '../users/entities/user.entity';
import { DataSource } from 'typeorm';
import { UpdateOrgStatusDto } from './dto/Organization.dto';
import { JoinRequest } from './entities/join-request.entity';
import { IsNull } from 'typeorm';

@Injectable()
export class OrganizationsRepository {
  constructor(private readonly dataSource: DataSource) {}

  async checkExisting(userId: string, orgName: string): Promise<boolean> {
    const name = orgName.trim();
    const isTaken = await this.dataSource
      .getRepository(Organization)
      .createQueryBuilder('org')
      .where('LOWER(org.name) = LOWER(:name)', { name })
      .getExists();

    return isTaken;
  }
  async createOrganization(
    userId: string,
    orgName: string,
  ): Promise<Organization> {
    return await this.dataSource.transaction(async (manager) => {
      await manager.update(
        User,
        { user_id: userId },
        { role: UserRole.ORGANIZATION },
      );
      const newOrg = manager.create(Organization, {
        name: orgName,
        status: OrganizationStatus.ACTIVE,
      });
      const savedOrg = await manager.save(newOrg);

      //  Step Three: Create and save the link row connecting this user to the fresh organization
      const userOrgLink = manager.create(UserOrganization, {
        user_id: userId,
        org_id: savedOrg.id,
        role: OrganizationRole.ADMIN,
        joined_date: new Date(),
        is_deleted: false,
      });
      await manager.save(userOrgLink);

      return savedOrg;
    });
  }

  async updateOrganization(
    userId: string,
    newName: string,
  ): Promise<{ success: boolean; data?: Organization; error?: string }> {
    try {
      const result = await this.dataSource
        .getRepository(Organization)
        .createQueryBuilder('org')
        .update(Organization)
        .set({ name: newName.trim() })
        .where(
          `id = (
        SELECT userOrg.org_id 
        FROM user_organization userOrg 
        WHERE userOrg.user_id = :userId 
          AND userOrg.is_deleted = false
        LIMIT 1
      )`,
          { userId },
        )
        .returning('*')
        .execute();

      if (result.affected === 0) {
        return {
          success: false,
          error: 'No active organization found linked to your user profile.',
        };
      }

      return {
        success: true,
        data: result.raw[0] as Organization,
      };
    } catch (dbError: any) {
      throw dbError.message || 'A database error occurred.';
    }
  }
  async findOrganizationDetailsByUserId(userId: string) {
    try {
      // Queries the mapping table and joins the actual organization entity records
      const userOrgMapping = await this.dataSource
        .getRepository(UserOrganization)
        .createQueryBuilder('userOrg')
        .innerJoinAndSelect('userOrg.organization', 'org')
        .where('userOrg.user_id = :userId', { userId })
        .andWhere('userOrg.is_deleted = :isDeleted', { isDeleted: false })
        .getOne();

      // If no active row matches or the relationship doesn't exist, return null gracefully
      if (!userOrgMapping || !userOrgMapping.organization) {
        return null;
      }

      // Return just the embedded Organization details object out of the junction record
      return userOrgMapping.organization as Organization;
    } catch (dbError: any) {
      // Log the internal error safely for infrastructure tracking
      console.error(
        'Failed to resolve organization properties context:',
        dbError,
      );
      return null;
    }
  }
 async getAdminOverview() {
  try {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const [
      activeOrgs,
      onHoldOrgs,
      totalStudents,
      newStudentsThisMonth,
      revenueStats,
      completedAttempts,
      attemptsThisMonth,
      recentOrgsRaw,
      recentTxRaw,
    ] = await Promise.all([
      // 1. Get all active organiztion count
      this.dataSource
      .getRepository(Organization)
      .createQueryBuilder('org')
      .where('org.status =:status', {status: OrganizationStatus.ACTIVE})
      .getCount(),

      // 2. Get all on Hold Organizaiton Count 
       this.dataSource
      .getRepository(Organization)
      .createQueryBuilder('org')
      .where('org.status =:status', {status: OrganizationStatus.ON_HOLD})
      .getCount(),

      // 3. Total Student 
      this.dataSource
      .getRepository(User)
      .createQueryBuilder('us')
      .where('us.role =:role',{role: UserRole.STUDENT })
      .andWhere('us.is_deleted = :isDeleted', { isDeleted: false })
      .getCount(),

      // 4. New students this month
      this.dataSource
        .getRepository(User)
        .createQueryBuilder('us')
        .where('us.role = :role', { role: UserRole.STUDENT })
        .andWhere('us.is_deleted = :isDeleted', { isDeleted: false })
        .andWhere('us.created_at >= :startOfMonth', { startOfMonth })
        .getCount(),
      
      // 5. Monthly Revenue (OrgTransactionStatus.Success = 2 only)
       this.dataSource
      .getRepository(OrganizationTransaction)
      .createQueryBuilder('tx')
      .select('COALESCE(SUM(tx.amount), 0)', 'totalRevenue')
      .addSelect('COUNT(tx.transaction_id)', 'paidCount')
      .where('tx.status = :status', { status: OrgTransactionStatus.Success })
      .andWhere('tx.created_at >= :startOfMonth', { startOfMonth })
      .getRawOne<{ totalRevenue: string; paidCount: string }>(),

      // 6. Total completed attempts
       this.dataSource
       .getRepository(TestAttempt)
       .createQueryBuilder('att')
       .where('att.submitted_via IS NOT NULL')
       .getCount(),

     // 7. Completed attempts this month
       this.dataSource
       .getRepository(TestAttempt)
       .createQueryBuilder('att')
       .where('att.submitted_via IS NOT NULL')
       .andWhere('att.end_time >= :startOfMonth', { startOfMonth })
       .getCount(),

     // 8. Latest 5 non-deleted organizations (sorted newest-first in SQL without duplicates)
      this.dataSource
        .getRepository(Organization)
        .createQueryBuilder('org')
        .leftJoin('org.userOrganizations', 'uo', 'uo.is_deleted = false')
        .leftJoin('uo.user', 'us', 'us.is_deleted = false')
        .where('org.status != :deletedStatus', {
          deletedStatus: OrganizationStatus.DELETED,
        })
        .select([
          'org.id AS "orgId"',
          'org.name AS "name"',
          'org.status AS "status"',
          'org.created_at AS "createdAt"',
          'MIN(us.email) AS "email"',
        ])
        .groupBy('org.id')
        .orderBy('org.created_at', 'DESC')
        .limit(5)
        .getRawMany<{
          orgId: string;
          name: string;
          status: OrganizationStatus;
          createdAt: Date;
          email: string | null;
        }>(),

      // 9. Latest 5 transactions across all 4 statuses
      this.dataSource
        .getRepository(OrganizationTransaction)
        .createQueryBuilder('tx')
        .leftJoin(Organization, 'org', 'org.id = tx.organization_id')
        .select([
          'tx.transaction_id AS "id"',
          'org.name AS "payerName"',
          'tx.plan_name AS "planName"',
          'tx.amount AS "amount"',
          'tx.status AS "status"',
          'tx.created_at AS "createdAt"',
        ])
        .orderBy('tx.created_at', 'DESC')
        .limit(5)
        .getRawMany<{
          id: string;
          payerName: string | null;
          planName: string;
          amount: string | number;
          status: OrgTransactionStatus;
          createdAt: Date;
        }>(),
    ]);

    return {
      kpis: {
        activeOrgs,
        onHoldOrgs,
        totalStudents,
        newStudentsThisMonth,
        monthlyRevenue: Number(revenueStats?.totalRevenue ?? 0),
        paidTransactionsCount: Number(revenueStats?.paidCount ?? 0),
        completedAttempts,
        attemptsThisMonth,
      },
    recentOrgs: recentOrgsRaw.map((org) => ({
        orgId: org.orgId,
        name: org.name,
        email: org.email ?? 'No email linked',
        planName: 'Active Plan', // swap once joined with your active subscription table
        status: org.status === OrganizationStatus.ON_HOLD ? 'ON_HOLD' : 'ACTIVE',
      })),
      recentTransactions: recentTxRaw.map((tx) => ({
        id: tx.id,
        payerName: tx.payerName ?? 'Unknown Org',
        planName: tx.planName,
        amount: Number(tx.amount),
        status: tx.status,
        createdAt: new Date(tx.createdAt).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
      })),
    };   

  }catch(err){
    throw err;
  }
 } 

async getOrgOverview(orgId: string) {
  try {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    const [
      usedSeats,
      subscription,
      publishedTestSets,
      activeModulesCount,
      cohortStatsRaw,
      activeModulesRaw,
      atRiskStudentsRaw,
      liveAttemptsRaw,
    ] = await Promise.all([
      // 1. Active student seats used in this organization
      this.dataSource
        .getRepository(UserOrganization)
        .createQueryBuilder('uo')
        .innerJoin(
          'uo.user',
          'us',
          'us.is_deleted = :isDeleted AND us.role = :studentRole',
          { isDeleted: false, studentRole: UserRole.STUDENT },
        )
        .where('uo.org_id = :orgId', { orgId })
        .andWhere('uo.is_deleted = :uoDeleted', { uoDeleted: false })
        .getCount(),

      // 2. Active subscription for totalSeats (max_users), planName, and renewal days
      this.dataSource
        .getRepository(OrgSubscription)
        .createQueryBuilder('sub')
        .where('sub.organization_id = :orgId', { orgId })
        .getOne(),

      // 3. Total published TestSets across this organization's active tests
      this.dataSource
        .getRepository(TestSet)
        .createQueryBuilder('ts')
        .innerJoin(Test, 't', 't.test_id = ts.test_id')
        .where('t.owner_type = :ownerType', { ownerType: OwnerType.ORGANIZATION })
        .andWhere('t.owner_id = :orgId', { orgId })
        .andWhere('t.status = :testStatus', { testStatus: TestStatus.ACTIVE })
        .andWhere('ts.status = :setStatus', { setStatus: TestSetStatus.ACTIVE })
        .getCount(),

      // 4. Active modules (Tests) owned by this organization
      this.dataSource
        .getRepository(Test)
        .createQueryBuilder('t')
        .where('t.owner_type = :ownerType', { ownerType: OwnerType.ORGANIZATION })
        .andWhere('t.owner_id = :orgId', { orgId })
        .andWhere('t.status = :testStatus', { testStatus: TestStatus.ACTIVE })
        .getCount(),

      // 5. Cohort Avg Score % (overall + last 30 days vs previous 30 days for delta)
      this.dataSource
        .getRepository(TestAttempt)
        .createQueryBuilder('att')
        .innerJoin(Test, 't', 't.test_id = att.test_id')
        .innerJoin(TestSet, 'ts', 'ts.set_id = att.set_id')
        .where('t.owner_type = :ownerType', { ownerType: OwnerType.ORGANIZATION })
        .andWhere('t.owner_id = :orgId', { orgId })
        .andWhere('att.submitted_via IS NOT NULL')
        .andWhere('(ts.total_questions * ts.positive_marking_value) > 0')
        .select(
          'AVG((att.score * 100.0) / (ts.total_questions * ts.positive_marking_value))',
          'overallAvg',
        )
        .addSelect(
          'AVG(CASE WHEN att.end_time >= :thirtyDaysAgo THEN (att.score * 100.0) / (ts.total_questions * ts.positive_marking_value) END)',
          'currentAvg',
        )
        .addSelect(
          'AVG(CASE WHEN att.end_time >= :sixtyDaysAgo AND att.end_time < :thirtyDaysAgo THEN (att.score * 100.0) / (ts.total_questions * ts.positive_marking_value) END)',
          'previousAvg',
        )
        .setParameter('thirtyDaysAgo', thirtyDaysAgo)
        .setParameter('sixtyDaysAgo', sixtyDaysAgo)
        .getRawOne<{
          overallAvg: string | null;
          currentAvg: string | null;
          previousAvg: string | null;
        }>(),
       

      // 6. Active Modules & Engagement (top 5 by submission count)
      this.dataSource
        .getRepository(Test)
        .createQueryBuilder('t')
        .leftJoin(
          TestSet,
          'ts',
          'ts.test_id = t.test_id AND ts.status = :setStatus',
          { setStatus: TestSetStatus.ACTIVE },
        )
        .leftJoin(
          TestAttempt,
          'att',
          'att.set_id = ts.set_id AND att.submitted_via IS NOT NULL',
        )
        .leftJoin(
          UserOrganization,
          'uo',
          'uo.user_id = att.user_id AND uo.org_id = :orgId AND uo.is_deleted = false',
          { orgId },
        )
        .where('t.status = :testStatus', { testStatus: TestStatus.ACTIVE })
        .andWhere(
          '(t.owner_type = :adminOwner OR (t.owner_type = :orgOwner AND t.owner_id = :orgId))',
          { adminOwner: OwnerType.ADMIN, orgOwner: OwnerType.ORGANIZATION, orgId },
        )
        .select([
          't.test_id AS "id"',
          't.name AS "title"',
          'COUNT(DISTINCT ts.set_id) AS "testSetsCount"',
          'COUNT(DISTINCT CASE WHEN uo.id IS NOT NULL THEN att.attempt_id END) AS "submissionsCount"',
          'COALESCE(AVG(CASE WHEN uo.id IS NOT NULL AND (ts.total_questions * ts.positive_marking_value) > 0 THEN (att.score * 100.0) / (ts.total_questions * ts.positive_marking_value) END), 0) AS "avgScorePercent"',
        ])
        .groupBy('t.test_id')
        .addGroupBy('t.name')
        .orderBy(
          'COUNT(DISTINCT CASE WHEN uo.id IS NOT NULL THEN att.attempt_id END)',
          'DESC',
        )
        .limit(5)
        .getRawMany<{
          id: string;
          title: string;
          testSetsCount: string;
          submissionsCount: string;
          avgScorePercent: string;
        }>(),

      // 7. At-Risk Outliers: latest 4 submitted attempts by orgId students scoring < 40%
      this.dataSource
        .getRepository(TestAttempt)
        .createQueryBuilder('att')
        .innerJoin(
          UserOrganization,
          'uo',
          'uo.user_id = att.user_id AND uo.org_id = :orgId AND uo.is_deleted = false',
          { orgId },
        )
        .innerJoin(Test, 't', 't.test_id = att.test_id')
        .innerJoin(TestSet, 'ts', 'ts.set_id = att.set_id')
        .innerJoin(User, 'us', 'us.user_id = att.user_id')
        .where('att.submitted_via IS NOT NULL')
        .andWhere('(ts.total_questions * ts.positive_marking_value) > 0')
        .andWhere(
          '(t.owner_type = :adminOwner OR (t.owner_type = :orgOwner AND t.owner_id = :orgId))',
          { adminOwner: OwnerType.ADMIN, orgOwner: OwnerType.ORGANIZATION, orgId },
        )
        .andWhere('((att.score * 100.0) / (ts.total_questions * ts.positive_marking_value)) < 40')
        .select([
          'att.attempt_id AS "id"',
          'us.user_id AS "studentId"',
          'us.firstname AS "firstname"',
          'us.lastname AS "lastname"',
          'ts.name AS "testTitle"',
          'ROUND((att.score * 100.0) / (ts.total_questions * ts.positive_marking_value)) AS "scorePercent"',
        ])
        .orderBy('att.end_time', 'DESC')
        .limit(4)
        .getRawMany<{
          id: string;
          studentId: string;
          firstname: string;
          lastname: string | null;
          testTitle: string;
          scorePercent: string;
        }>(),

      // 8. Live Attempt Stream: latest 6 submitted attempts by orgId students
      this.dataSource
        .getRepository(TestAttempt)
        .createQueryBuilder('att')
        .innerJoin(
          UserOrganization,
          'uo',
          'uo.user_id = att.user_id AND uo.org_id = :orgId AND uo.is_deleted = false',
          { orgId },
        )
        .innerJoin(Test, 't', 't.test_id = att.test_id')
        .innerJoin(TestSet, 'ts', 'ts.set_id = att.set_id')
        .innerJoin(User, 'us', 'us.user_id = att.user_id')
        .where('att.submitted_via IS NOT NULL')
        .andWhere(
          '(t.owner_type = :adminOwner OR (t.owner_type = :orgOwner AND t.owner_id = :orgId))',
          { adminOwner: OwnerType.ADMIN, orgOwner: OwnerType.ORGANIZATION, orgId },
        )
        .select([
          'att.attempt_id AS "id"',
          'us.firstname AS "firstname"',
          'us.lastname AS "lastname"',
          'ts.name AS "testTitle"',
          'att.attempt_number AS "attemptNumber"',
          'att.score AS "score"',
          '(ts.total_questions * ts.positive_marking_value) AS "maxScore"',
          'att.end_time AS "endTime"',
        ])
        .orderBy('att.end_time', 'DESC')
        .limit(6)
        .getRawMany<{
          id: string;
          firstname: string;
          lastname: string | null;
          testTitle: string;
          attemptNumber: number;
          score: string | number;
          maxScore: string | number;
          endTime: Date;
        }>(),
    ]);

    const totalSeats = Number(
      subscription?.features?.[PlatformSubscriptionFeatureKey.MAX_USERS] ?? 0,
    );

    const renewsInDays = subscription?.end_date
      ? Math.max(
          0,
          Math.ceil(
            (new Date(subscription.end_date).getTime() - now.getTime()) /
              (1000 * 60 * 60 * 24),
          ),
        )
      : 0;

    const overallAvg =
      cohortStatsRaw?.overallAvg !== null && cohortStatsRaw?.overallAvg !== undefined
        ? Math.max(0, Number(cohortStatsRaw.overallAvg))
        : 0;
    const currentAvg =
      cohortStatsRaw?.currentAvg !== null && cohortStatsRaw?.currentAvg !== undefined
        ? Math.max(0, Number(cohortStatsRaw.currentAvg))
        : null;
    const previousAvg =
      cohortStatsRaw?.previousAvg !== null && cohortStatsRaw?.previousAvg !== undefined
        ? Math.max(0, Number(cohortStatsRaw.previousAvg))
        : null;

    const cohortAvgScore = Number(overallAvg.toFixed(1));
    const cohortScoreDelta =
      currentAvg !== null && previousAvg !== null
        ? Number((currentAvg - previousAvg).toFixed(1))
        : 0;

    return {
      kpis: {
        usedSeats,
        totalSeats,
        publishedTestSets,
        activeModulesCount,
        cohortAvgScore,
        cohortScoreDelta,
        planName: subscription?.plan_name ?? 'Free Tier',
        renewsInDays,
      },
      activeModules: activeModulesRaw.map((mod) => ({
        id: mod.id,
        title: mod.title,
        testSetsCount: Number(mod.testSetsCount),
        submissionsCount: Number(mod.submissionsCount),
        avgScorePercent: Number(Number(mod.avgScorePercent).toFixed(1)),
      })),
      atRiskStudents: atRiskStudentsRaw.map((st) => ({
        id: st.id,
        studentId: st.studentId,
        name: [st.firstname, st.lastname].filter(Boolean).join(' '),
        testTitle: st.testTitle,
        scorePercent: Number(st.scorePercent),
      })),
      liveAttempts: liveAttemptsRaw.map((att) => ({
        id: att.id,
        studentName: [att.firstname, att.lastname].filter(Boolean).join(' '),
        testTitle: att.testTitle,
        isFirstAttempt: Number(att.attemptNumber) === 1,
        attemptNumber: Number(att.attemptNumber),
        score: Number(att.score),
        maxScore: Number(att.maxScore),
        submittedAgo: this.formatTimeAgo(att.endTime),
      })),
    };
  } catch (err) {
    throw err;
  }
}

private formatTimeAgo(date: Date): string {
  const diffSeconds = Math.max(
    1,
    Math.floor((Date.now() - new Date(date).getTime()) / 1000),
  );
  if (diffSeconds < 60) return `${diffSeconds}s ago`;
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} min${diffMinutes === 1 ? '' : 's'} ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr${diffHours === 1 ? '' : 's'} ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
}
     
  async getAllOrganizations(
  limit: number = 10,
  offset: number = 0,
  search?: string,
  status?: number,
  ) {
    try {

      const query = this.dataSource
      .getRepository(UserOrganization)
      .createQueryBuilder('userOrg')
      .innerJoin('userOrg.organization', 'org')
      .innerJoin(User, 'user', 'user.user_id = userOrg.user_id')
      .where('user.role = :orgUserRole', {
        orgUserRole: UserRole.ORGANIZATION,
      });

      if (status !== undefined && status in OrganizationStatus) {
      query.andWhere('org.status = :status', { status });
    } else {
      query.andWhere('org.status != :deletedStatus', {
        deletedStatus: OrganizationStatus.DELETED,
      });
    }

      if (search && search.trim() !== '') {
      query.andWhere(
        '(org.name ILIKE :search OR user.email ILIKE :search)',
        { search: `%${search.trim()}%` },
      );
    }
      const total = await query.getCount();
      const data = await query
      .select([
        'org.id AS id',
        'org.name AS name',
        'org.status AS status',
        'org.created_at AS created_at',
        'org.updated_at AS updated_at',
        'user.user_id AS owner_id',
        'user.email AS owner_email',
        "TRIM(CONCAT(user.firstname, ' ', COALESCE(user.lastname, ''))) AS owner_name",
        'user.profile_pic AS profile_pic',
      ])
      .orderBy('org.created_at', 'DESC')
      .limit(limit)
      .offset(offset)
      .getRawMany();
      
    return {
      data,
      total,
      limit,
      offset,
    };
      
    } catch (dbError: any) {
      console.error(
        'Failed to resolve all administrative organization records:',
        dbError,
      );
     throw dbError;
    }
  }

  async getOrganizationDetails(id: string) {
    try {
      const res = await this.dataSource
        .getRepository(UserOrganization)
        .createQueryBuilder('userorg')
        .innerJoin('userorg.organization', 'org')
        .innerJoin(User, 'user', 'user.user_id = userorg.user_id')
        .select([
          'org.id AS id',
          'org.name AS name',
          'org.status AS status',
          'org.created_at AS created_at',
          'org.updated_at AS updated_at',
          'user.user_id AS user_id',
          'user.email AS email',
          'user.firstname AS firstname',
          'user.lastname AS lastname',
          'user.profile_pic AS profile_pic',
        ])
        .where('userorg.org_id = :id', { id })
        .andWhere('userorg.is_deleted = :isDeleted', { isDeleted: false })
        .getRawOne();

      return res;
    } catch (err) {
      console.error('Error fetching organization details:', err);
      throw err;
    }
  }
  async updateOrganizationStatus(input: UpdateOrgStatusDto): Promise<boolean> {
    try {
      const result = await this.dataSource
        .getRepository(Organization)
        .update({ id: input.orgId }, { status: input.status });
      return (result?.affected ?? 0) > 0;
    } catch (err) {
      console.error(
        'Database failure during organization status transition:',
        err,
      );
      return false;
    }
  }
  async newJoinOrganizationList(userId: string) {
    try {
      const orgstatus = OrganizationStatus.ACTIVE;
      const organizations = await this.dataSource
        .getRepository(UserOrganization)
        .createQueryBuilder('userOrg')
        .innerJoin('userOrg.organization', 'org')
        .innerJoin(User, 'user', 'user.user_id = userOrg.user_id')
        .select([
          'org.id AS id',
          'org.name AS name',
          'user.profile_pic AS profile_pic',
        ])
        .where('userOrg.is_deleted = false')
        .andWhere('org.status = :orgstatus', { orgstatus })
        .andWhere(
          `NOT EXISTS (
        SELECT 1 
        FROM join_requests jr 
        WHERE jr.organization_id = org.id 
        AND jr.user_id = :userId 
      )`,
          {
            userId,
          },
        )
        .getRawMany();

      return organizations;
    } catch (err) {
      console.error(
        'CRITICAL: Database failure during new-join organization lookup:',
        err,
      );
      throw err;
    }
  }
  async getAllOrgUsersList(
    targetOrgId: string,
    limit:number = 10,
    offset:number = 0,
  ) {
    return await this.dataSource
      .getRepository(UserOrganization)
      .createQueryBuilder('uo')
      .innerJoin(User, 'user', 'user.user_id = uo.user_id AND user.is_deleted = false')
      .select([
      'uo.id AS "membershipId"',
      'user.user_id AS "userId"',
      'user.firstname AS "firstName"',
      'user.lastname AS "lastName"',
      'user.email AS "email"',
      'user.profile_pic AS "profilePic"',
      'uo.role AS "role"',
      'uo.joined_date AS "joinedDate"',
    ])
      .where('uo.org_id = :targetOrgId', { targetOrgId })
      .andWhere('user.role !=:role ',{role:UserRole.ORGANIZATION})
      .andWhere('uo.is_deleted = :status', { status: false })
      .orderBy('uo.joined_date', 'DESC')
      .take(limit)
      .skip(offset)
      .getRawMany();
  }

  async getAllOrgUsersCount(targetOrgId: string) {
    const [activeCount, joinRequestStats] = await Promise.all([
     this.dataSource
      .getRepository(UserOrganization)
      .createQueryBuilder('uo')
      .innerJoin(User, 'user', 'user.user_id = uo.user_id AND user.is_deleted = false')
      .where('uo.org_id = :targetOrgId', { targetOrgId })
      .andWhere('uo.is_deleted = :status', { status: false })
      .getCount(),

    this.dataSource
      .getRepository(JoinRequest)
      .createQueryBuilder('jr')
      .innerJoin(User, 'user', 'user.user_id = jr.user_id AND user.is_deleted = false')
      .select([
        'COUNT(*) FILTER (WHERE jr.status = :pending)::int AS "pendingCount"',
        'COUNT(*) FILTER (WHERE jr.status = :rejected)::int AS "rejectedCount"',
      ])
      .where('jr.organization_id = :targetOrgId', { targetOrgId })
      .setParameters({
        pending: JoinRequestStatus.PENDING,
        rejected: JoinRequestStatus.REJECTED,
      })
      .getRawOne(),
      ]);
  return {
    activeCount: Number(activeCount || 0),
    pendingCount: Number(joinRequestStats?.pendingCount || 0),
    rejectedCount: Number(joinRequestStats?.rejectedCount || 0),
  };
  }
  async getPendingJoinRequests(
    orgId: string,
    limit: number = 10,
    offset : number = 0,
  ) {
    try {
      const organizationList = await this.dataSource
        .getRepository(JoinRequest)
        .createQueryBuilder('jr')
        .innerJoin(User, 'user', 'user.user_id = jr.user_id AND user.is_deleted = false')
        .select([
          'jr.id AS "requestId"',
          'user.user_id AS "userId"',
          'user.firstname AS "firstName"',
          'user.lastname AS "lastName"',
          'user.email AS "email"',
          'user.profile_pic AS "profilePic"',
          'jr.created_at AS "requestedAt"',
        ])
        .where('jr.organization_id = :orgId', { orgId })
        .andWhere('jr.status = :status', { status: JoinRequestStatus.PENDING })
        .orderBy('jr.created_at', 'DESC')
        .take(limit)
        .skip(offset)
        .getRawMany();

      return organizationList;
    } catch (err) {
      throw err;
    }
  }
  
async getRejectedRequests(
    orgId: string,
    limit: number = 10,
    offset : number = 0,
  ) {
    try {
      const organizationList = await this.dataSource
        .getRepository(JoinRequest)
        .createQueryBuilder('jr')
        .innerJoin(User, 'user', 'user.user_id = jr.user_id AND user.is_deleted = false')
        .select([
          'jr.id AS "requestId"',
          'user.user_id AS "userId"',
          'user.firstname AS "firstName"',
          'user.lastname AS "lastName"',
          'user.email AS "email"',
          'user.profile_pic AS "profilePic"',
          'jr.created_at AS "requestedAt"',
        ])
        .where('jr.organization_id = :orgId', { orgId })
        .andWhere('jr.status = :status', { status: JoinRequestStatus.REJECTED })
        .orderBy('jr.created_at', 'DESC')
        .take(limit)
        .skip(offset)
        .getRawMany();

      return organizationList;
    } catch (err) {
      throw err;
    }
  }
  
  // 🎯 1. Enforce ownership validation
  async validateRequestOwnership(
    orgId: string,
    requestId: string,
  ): Promise<boolean> {
    try {
      const result = await this.dataSource
        .getRepository(JoinRequest)
        .createQueryBuilder('jr')
        .select(['jr.organization_id as "organizationId"'])
        // FIXED syntax: changed ':=' to '= :'
        .where('jr.id = :requestId', { requestId })
        .getRawOne<{ organizationId: string }>();

      if (!result || result.organizationId !== orgId) {
        return false;
      }
      return true;
    } catch (err) {
      throw err;
    }
  }
  async rejectJoinRequest(requestId: string): Promise<boolean> {
    try {
      const result = await this.dataSource
        .getRepository(JoinRequest)
        .update({ id: requestId }, { status: JoinRequestStatus.REJECTED });
      return (result?.affected ?? 0) > 0;
    } catch (err) {
      throw err;
    }
  }
  async approveJoinRequestAndCreateMembership(
    requestId: string,
  ): Promise<boolean> {
    return await this.dataSource.transaction(async (manager) => {
      const requestData = await manager.getRepository(JoinRequest).findOne({
        where: { id: requestId },
      });

      if (!requestData) {
        throw new BadRequestException(
          'Target join request records no longer exist.',
        );
      }

      requestData.status = JoinRequestStatus.APPROVED;
      await manager.getRepository(JoinRequest).save(requestData);

      const userOrgLink = manager.create(UserOrganization, {
        user_id: requestData.user_id,
        org_id: requestData.organization_id,
        role: OrganizationRole.MEMBER,
        joined_date: new Date(),
        is_deleted: false,
      });

      await manager.save(userOrgLink);
      await manager
      .createQueryBuilder()
      .update(User)
      .set({ active_org_id: requestData.organization_id })
      .where('user_id = :userId', { userId: requestData.user_id })
      .andWhere('active_org_id IS NULL')
      .execute();
      
      return true;
    });
  }
  
async removeUserFromOrg(orgId: string, userId: string): Promise<boolean> {
  const result = await this.dataSource
    .getRepository(UserOrganization)
    .createQueryBuilder()
    .update(UserOrganization)
    .set({ is_deleted: true })
    .where('org_id = :orgId', { orgId })
    .andWhere('user_id = :userId', { userId })
    .andWhere('is_deleted = :isDeleted', { isDeleted: false })
    .execute();

  return (result.affected ?? 0) > 0;
}

async searchOrgUsersByType(
  targetOrgId: string,
  searchQuery: string,
  type: OrgUserSearchType,
  limit: number = 10,
  offset: number = 0,
) {
  const searchPattern = `%${searchQuery.trim()}%`;

  if (type === OrgUserSearchType.ACTIVE) {
    return await this.dataSource
      .getRepository(UserOrganization)
      .createQueryBuilder('uo')
      .innerJoin(User, 'user', 'user.user_id = uo.user_id AND user.is_deleted = false')
      .select([
        'uo.id AS "membershipId"',
        'user.user_id AS "userId"',
        'user.firstname AS "firstName"',
        'user.lastname AS "lastName"',
        'user.email AS "email"',
        'user.profile_pic AS "profilePic"',
        'uo.role AS "role"',
        'uo.joined_date AS "joinedDate"',
      ])
      .where('uo.org_id = :targetOrgId', { targetOrgId })
      .andWhere('uo.is_deleted = :isDeleted', { isDeleted: false })
      .andWhere(
        `(user.firstname ILIKE :search OR user.lastname ILIKE :search OR CONCAT(user.firstname, ' ', COALESCE(user.lastname, '')) ILIKE :search OR user.email ILIKE :search)`,
        { search: searchPattern },
      )
      .orderBy('uo.joined_date', 'DESC')
      .limit(limit)
      .offset(offset)
      .getRawMany();
  }

  const targetStatus =
    type === OrgUserSearchType.PENDING
      ? JoinRequestStatus.PENDING
      : JoinRequestStatus.REJECTED;

  return await this.dataSource
    .getRepository(JoinRequest)
    .createQueryBuilder('jr')
    .innerJoin(User, 'user', 'user.user_id = jr.user_id AND user.is_deleted = false')
    .select([
      'jr.id AS "requestId"',
      'user.user_id AS "userId"',
      'user.firstname AS "firstName"',
      'user.lastname AS "lastName"',
      'user.email AS "email"',
      'user.profile_pic AS "profilePic"',
      'jr.created_at AS "requestedAt"',
    ])
    .where('jr.organization_id = :targetOrgId', { targetOrgId })
    .andWhere('jr.status = :status', { status: targetStatus })
    .andWhere(
      `(user.firstname ILIKE :search OR user.lastname ILIKE :search OR CONCAT(user.firstname, ' ', COALESCE(user.lastname, '')) ILIKE :search OR user.email ILIKE :search)`,
      { search: searchPattern },
    )
    .orderBy('jr.created_at', 'DESC')
    .limit(limit)
    .offset(offset)
    .getRawMany();
}  
  
  
  
  async isValid(organizationId: string): Promise<boolean> {
    const org = await this.dataSource.getRepository(Organization).findOne({
      where: {
        id: organizationId,
        status: OrganizationStatus.ACTIVE,
      },
    });
    return !!org;
  }

  async checkExistingRequest(
    userId: string,
    organizationId: string,
  ): Promise<boolean> {
    const existing = await this.dataSource.getRepository(JoinRequest).findOne({
      where: {
        user_id: userId,
        organization_id: organizationId,
      },
    });
    return !!existing;
  }

  async enterJoinOrganizationRequest(
    userId: string,
    organizationId: string,
  ): Promise<JoinRequest> {
    const requestRepo = this.dataSource.getRepository(JoinRequest);

    const newRequest = requestRepo.create({
      user_id: userId,
      organization_id: organizationId,
      status: JoinRequestStatus.PENDING,
      created_at: new Date(),
    });

    return await requestRepo.save(newRequest);
  }

  async isValidUserOrganization(userId: string, orgId: string):Promise<boolean> {
      if (!userId || !orgId) {
       return false;
      }
      return await this.dataSource
        .getRepository(UserOrganization)
        .createQueryBuilder('uo')
        .where('uo.user_id =:userId', { userId })
        .andWhere('uo.org_id =:orgId', { orgId })
        .andWhere('uo.is_deleted = :isDeleted', { isDeleted: false })
        .getExists();
  }
}
