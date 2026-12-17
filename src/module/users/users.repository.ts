import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { Auth } from '../auth/entities/auth.entity';
import { UserOrganization } from './entities/userorganization.entity';
import { UserDTO } from './dto/user.dto';
import { JoinRequest } from 'src/module/organizations/entities/join-request.entity';
import { Test } from 'src/module/tests/entities/test.entity';
import { TestSet } from 'src/module/tests/entities/testset.entity';
import { TestAttempt } from 'src/module/attempts/entities/testattempt.entity';
import { UserSubscription } from 'src/module/subscriptions/entities/subscriptionsuser.entity'
import { 
  UserStatus,
  UserRole,
  OrganizationStatus,
  JoinRequestStatus,
  OwnerType,
  TestStatus,
  TestSetStatus,
  UserSubscriptionStatus,
 } from 'src/config/enum';
import {
  ActiveTestProgress,
  RecentResultSummary,
  RecommendedTestSet,
  StudentOverviewData,
  TestAccuracyStat,
} from './interface/student-overview.interface';

@Injectable()
export class UsersRepository {
  constructor(
    @InjectRepository(User)
    private readonly repo: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  async findByEmail(email: string) {
    const user = await this.repo.findOne({
    where: { email, is_deleted: false },
    select: [
      'user_id',
      'firstname',
      'lastname',
      'email',
      'role',
      'status',
      'is_deleted',
      'oauth_provider',
      'oauth_id',
      'email_verified',
      'profile_pic',
      'active_org_id',
      'created_at',
      'updated_at',
    ],
  });

  if (!user) return null;
  if (user.role === UserRole.ADMIN) {
    return {
      ...user,
      org_id: null,
      org_name: null,
      org_status:null,
      activeOrganization: null,
    };
  }

    if (user.role === UserRole.ORGANIZATION){
      const userOrg = await this.dataSource
      .getRepository(UserOrganization)
      .createQueryBuilder('uo')
      .innerJoinAndSelect('uo.organization', 'org')
      .where('uo.user_id = :userId', { userId: user.user_id })
      .andWhere('uo.is_deleted = false')
      .andWhere('org.status = :status', { status: OrganizationStatus.ACTIVE })
      .getOne();

      return {
      ...user,
      org_id: userOrg?.org_id ?? null,
      org_name: userOrg?.organization?.name ?? null,
      org_status:OrganizationStatus.ACTIVE,  
      activeOrganization: null,
    };
    }

    if (user.role === UserRole.STUDENT){
      let verifiedMembership: UserOrganization | null = null;

    if (user.active_org_id) {
       verifiedMembership = await this.dataSource
        .getRepository(UserOrganization)
        .createQueryBuilder('uo')
        .innerJoinAndSelect('uo.organization', 'org')
        .where('uo.user_id = :userId', { userId: user.user_id })
        .andWhere('uo.org_id = :orgId', { orgId: user.active_org_id })
        .andWhere('uo.is_deleted = false')
        .andWhere('org.status = :status', { status: OrganizationStatus.ACTIVE })
        .getOne();
    }

    const org = verifiedMembership?.organization;
    const resolvedOrgId = org?.id ?? user.active_org_id ?? null;
    const resolvedOrgName = org?.name ?? null;

    return {
      ...user,
      active_org_id: resolvedOrgId,
      org_id: resolvedOrgId,
      org_name: resolvedOrgName,
      org_status: org ? OrganizationStatus.ACTIVE : null,
      activeOrganization: org
        ? {
            id: org.id,
            name: org.name,
          }
        : null,
    };
    }
  return {
    ...user,
    org_id: null,
    org_name: null,
    org_status:null,
    activeOrganization: null,
  };
  }
   

  async createWithAuth(
    userData: Partial<User>,
    passwordHash: string,
    otp: string,
    otpExpiresAt: Date,
  ) {
    return await this.dataSource.transaction(async (manager) => {
      // A. Save the Profile to the 'users' table
      const user = manager.create(User, userData);
      const savedUser = await manager.save(user);

      // B. Save the Credentials to the 'auth' table
      const auth = manager.create(Auth, {
        user: savedUser, // TypeORM links the user_id automatically here
        password_hash: passwordHash,
        otp: otp,
        otp_expires_at: otpExpiresAt,
      });
      await manager.save(auth);

      return savedUser;
    });
  }

  async updateUserStatus(
    userId: string,
    status: UserStatus,
    isemailVarified: boolean,
  ) {
    try {
      return await this.repo.update(
        { user_id: userId },
        { status, email_verified: isemailVarified },
      );
    } catch (err) {
      console.log('Fail to update user status in repository');
      throw err;
    }
  }

  async getStudentOverview(
    userId: string,
    orgId: string,
  ): Promise<StudentOverviewData> {
    const testRepo = this.dataSource.getRepository(Test);
    const userOrgRepo = this.dataSource.getRepository(UserOrganization);
    const attemptRepo = this.dataSource.getRepository(TestAttempt);
    const subscriptionRepo = this.dataSource.getRepository(UserSubscription);

      const dateFormatter = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    
    // 1. Fetch active tests & active sets belonging to this organization
    const orgTests = await testRepo
      .createQueryBuilder('t')
      .leftJoinAndSelect(
        't.sets',
        's',
        's.status = :activeSetStatus',
        { activeSetStatus: TestSetStatus.ACTIVE },
      )
      .where('t.owner_type = :ownerType', { ownerType: OwnerType.ORGANIZATION })
      .andWhere('t.owner_id = :orgId', { orgId })
      .andWhere('t.status = :activeTestStatus', {
        activeTestStatus: TestStatus.ACTIVE,
      })
      .orderBy('t.created_at', 'DESC')
      .addOrderBy('s.set_number', 'ASC')
      .getMany();

    const testMap = new Map<string, Test>();
    const setMap = new Map<string, TestSet & { testTitle: string }>();
    let totalAvailableSets = 0;

    for (const test of orgTests) {
      testMap.set(test.test_id, test);
      const sets = test.sets ?? [];
      totalAvailableSets += sets.length;
      for (const set of sets) {
        setMap.set(set.set_id, { ...set, testTitle: test.name });
      }
    }

    const orgTestIds = Array.from(testMap.keys());

    // 2. Count active students in this organization (checked against UserRole.STUDENT)
    const totalStudents = await userOrgRepo
      .createQueryBuilder('uo')
      .innerJoin(
        'uo.user',
        'u',
        'u.role = :studentRole AND u.is_deleted = false',
        { studentRole: UserRole.STUDENT },
      )
      .where('uo.org_id = :orgId', { orgId })
      .andWhere('uo.is_deleted = false')
      .getCount();

    // 3. Subscription Plan 
    const activeSubscription = await subscriptionRepo
  .createQueryBuilder('sub')
  .where('sub.user_id = :userId', { userId })
  .andWhere('sub.organization_id = :orgId', { orgId })
  .andWhere('sub.status = :activeStatus', {
    activeStatus: UserSubscriptionStatus.Active,
  })
  .andWhere('sub.end_date > :now', { now: new Date() })
  .orderBy('sub.end_date', 'DESC')
  .getOne();

const planName = activeSubscription?.plan_name ?? 'Free Tier';
const planValidTill = activeSubscription?.end_date
  ? dateFormatter.format(new Date(activeSubscription.end_date))
  : null;
    
    if (orgTestIds.length === 0) {
      return {
        liveTest: null,
        kpis: {
          orgRank: null,
          totalStudents,
          topPercentile: 0,
          avgAccuracy: 0,
          accuracyDelta: 0,
          completedSets: 0,
          totalAvailableSets: 0,
          activeTestsCount: 0,
          planName,
          planValidTill,  
        },
        tests: [],
        recommendedSets: [],
        testAccuracies: [],
        recentResults: [],
      };
    }

    // 4. Fetch all completed attempts by this student across org tests (newest first)
    const userAttempts = await attemptRepo
      .createQueryBuilder('a')
      .where('a.user_id = :userId', { userId })
      .andWhere('a.test_id IN (:...orgTestIds)', { orgTestIds })
      .andWhere('a.submitted_via IS NOT NULL')
      .orderBy('a.end_time', 'DESC')
      .getMany();

    const calcMetrics = (attempt: TestAttempt) => {
      const set = setMap.get(attempt.set_id);
      const score = Number(attempt.score ?? 0);
      const maxScore = set
        ? set.total_questions * set.positive_marking_value
        : 0;
      const accuracy =
        maxScore > 0
          ? Math.max(0, Math.min(100, Math.round((score / maxScore) * 100)))
          : 0;
      return { score, maxScore, accuracy };
    };

    const completedSetIds = new Set<string>();
    const firstAttemptBySet = new Map<string, TestAttempt>();

    for (const attempt of userAttempts) {
      if (!setMap.has(attempt.set_id)) continue;
      completedSetIds.add(attempt.set_id);

      const existing = firstAttemptBySet.get(attempt.set_id);
      if (!existing || attempt.attempt_number < existing.attempt_number) {
        firstAttemptBySet.set(attempt.set_id, attempt);
      }
    }

    const firstAttempts = Array.from(firstAttemptBySet.values());

    // 5. Compute Avg Accuracy & 7-Day Accuracy Delta (across 1st attempts)
    const avgAccuracy =
      firstAttempts.length > 0
        ? Number(
            (
              firstAttempts.reduce((sum, a) => sum + calcMetrics(a).accuracy, 0) /
              firstAttempts.length
            ).toFixed(1),
          )
        : 0;

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const priorFirstAttempts = firstAttempts.filter(
      (a) => new Date(a.end_time) < sevenDaysAgo,
    );
    const priorAvgAccuracy =
      priorFirstAttempts.length > 0
        ? Number(
            (
              priorFirstAttempts.reduce(
                (sum, a) => sum + calcMetrics(a).accuracy,
                0,
              ) / priorFirstAttempts.length
            ).toFixed(1),
          )
        : avgAccuracy;

    const accuracyDelta =
      priorFirstAttempts.length > 0
        ? Number((avgAccuracy - priorAvgAccuracy).toFixed(1))
        : 0;

    // 6. Compute Org Rank among active students in this organization
    let orgRank: number | null = null;
    let topPercentile = 0;

    if (firstAttempts.length > 0 && totalStudents > 0) {
      const leaderboardRows = await attemptRepo
        .createQueryBuilder('a')
        .innerJoin(
          UserOrganization,
          'uo',
          'uo.user_id = a.user_id AND uo.org_id = :orgId AND uo.is_deleted = false',
          { orgId },
        )
        .innerJoin(
          User,
          'u',
          'u.user_id = a.user_id AND u.role = :studentRole AND u.is_deleted = false',
          { studentRole: UserRole.STUDENT },
        )
        .innerJoin(TestSet, 'ts', 'ts.set_id = a.set_id')
        .select('a.user_id', 'userId')
        .addSelect(
          'AVG(LEAST(100, GREATEST(0, (a.score / NULLIF(ts.total_questions * ts.positive_marking_value, 0)) * 100)))',
          'avgAcc',
        )
        .where('a.test_id IN (:...orgTestIds)', { orgTestIds })
        .andWhere('a.submitted_via IS NOT NULL')
        .andWhere('a.attempt_number = 1')
        .groupBy('a.user_id')
        .orderBy('"avgAcc"', 'DESC')
        .getRawMany<{ userId: string; avgAcc: string }>();

      const rankIndex = leaderboardRows.findIndex((r) => r.userId === userId);
      if (rankIndex !== -1) {
        orgRank = rankIndex + 1;
        topPercentile = Math.max(
          1,
          Number(((orgRank / totalStudents) * 100).toFixed(1)),
        );
      }
    }

    // 7. Build Active Tests Progress, Weakest Tests & Recommended Unattempted Sets
    const testsProgress: ActiveTestProgress[] = [];
    const testAccuracies: TestAccuracyStat[] = [];
    const recommendedSets: RecommendedTestSet[] = [];

    for (const test of orgTests) {
      const sets = test.sets ?? [];
      if (sets.length === 0) continue;

      const completedInTest = sets.filter((s) => completedSetIds.has(s.set_id));
      const nextUnattempted = sets.find((s) => !completedSetIds.has(s.set_id));

      const testFirstAttempts = sets
        .map((s) => firstAttemptBySet.get(s.set_id))
        .filter((a): a is TestAttempt => Boolean(a));

      const testAvgAcc =
        testFirstAttempts.length > 0
          ? Math.round(
              testFirstAttempts.reduce(
                (sum, a) => sum + calcMetrics(a).accuracy,
                0,
              ) / testFirstAttempts.length,
            )
          : undefined;

      testsProgress.push({
        testId: test.test_id,
        testTitle: test.name,
        completedSets: completedInTest.length,
        totalSets: sets.length,
        avgAccuracy: testAvgAcc,
        nextSetTitle: nextUnattempted?.name,
      });

      if (testFirstAttempts.length > 0 && testAvgAcc !== undefined && testAvgAcc < 75 ) {
        testAccuracies.push({
          testId: test.test_id,
          testTitle: test.name,
          accuracy: testAvgAcc,
          attemptsCount: testFirstAttempts.length,
        });
      }

      if (nextUnattempted) {
        recommendedSets.push({
          testId: test.test_id,
          testTitle: test.name,
          setId: nextUnattempted.set_id,
          setName: nextUnattempted.name,
          durationMinutes: nextUnattempted.timer_minutes,
          totalQuestions: nextUnattempted.total_questions,
        });
      }
    }

    // Sort Weakest Tests ascending by accuracy (lowest first)
    testAccuracies.sort((a, b) => a.accuracy - b.accuracy);


    const recentResults: RecentResultSummary[] = userAttempts
      .filter((a) => setMap.has(a.set_id))
      .slice(0, 3)
      .map((attempt) => {
        const set = setMap.get(attempt.set_id)!;
        const { score, maxScore, accuracy } = calcMetrics(attempt);
        return {
          attemptId: attempt.attempt_id,
          testId: attempt.test_id,
          testTitle: set.testTitle,
          setId: attempt.set_id,
          setName: set.name,
          mode: 'PRACTICE',
          score,
          maxScore,
          accuracy,
          attemptNumber: attempt.attempt_number,
          officialRank: null,
          date: dateFormatter.format(new Date(attempt.end_time)),
        };
      });
  const sortedTests = [...testsProgress].sort((a, b) => {
      const aDone = a.totalSets > 0 && a.completedSets >= a.totalSets ? 1 : 0;
      const bDone = b.totalSets > 0 && b.completedSets >= b.totalSets ? 1 : 0;
      return aDone - bDone;
    });
    
    return {
      liveTest: null,
      kpis: {
        orgRank,
        totalStudents,
        topPercentile,
        avgAccuracy,
        accuracyDelta,
        completedSets: completedSetIds.size,
        totalAvailableSets,
        activeTestsCount: testsProgress.length,
        planName,
        planValidTill,
      },
      tests: sortedTests.slice(0, 3),
      recommendedSets: recommendedSets.slice(0, 3),
      testAccuracies: testAccuracies.slice(0, 4),
      recentResults,
    };
  }

  async registerAsUser(userId: string, roleId: number): Promise<User> {
    await this.repo.update({ user_id: userId }, { role: roleId });

    const updatedUser = await this.findByEmailById(userId);
    if (!updatedUser) {
      throw new Error('User not found after update');
    }

    return updatedUser;
  }

  async findByEmailById(userId: string) {
    return await this.repo.findOne({
      where: { user_id: userId, is_deleted: false },
      select: [
        'user_id',
        'firstname',
        'lastname',
        'email',
        'oauth_provider',
        'oauth_id',
        'email_verified',
        'role',
        'status',
        'profile_pic',
        'created_at',
        'updated_at',
      ],
    });
  }

  async deActivateAccount(
    userId: string,
    status: number,
  ): Promise<{ success: boolean }> {
    const result = await this.repo.update(
      { user_id: userId },
      {
        status: status,
        is_deleted: true,
      },
    );

    if (result.affected === 0) {
      throw new NotFoundException(
        'User account not found or already deactivated',
      );
    }

    return { success: true };
  }

  async deletedAccount(user_id: string) {
    try {
      const result = await this.dataSource
        .getRepository(User)
        .update({ user_id: user_id }, { status: UserStatus.DELETED });
      return (result?.affected ?? 0) > 0;
    } catch (err) {
      throw err;
    }
  }

  async getMyOrganizations(userId: string): Promise<UserOrganization[]> {
    return await this.dataSource
      .getRepository(UserOrganization)
      .createQueryBuilder('uo')
      .innerJoinAndSelect('uo.organization', 'org')
      .where('uo.user_id = :userId', { userId })
      .andWhere('uo.is_deleted = false')
      .getMany();
  }
  async removeAvatar(userId: string) {
    try {
      const result = await this.dataSource
        .getRepository(User)
        .update({ user_id: userId }, { profile_pic: null });
      return (result?.affected ?? 0) > 0;
    } catch (err) {
      throw err;
    }
  }
  async updateProfile(userId: string, input: UserDTO): Promise<boolean> {
    try {
      const updatePayload: Partial<User> = {};
      if (input.firstname !== undefined)
        updatePayload.firstname = input.firstname;
      if (input.lastname !== undefined) updatePayload.lastname = input.lastname;

      const result = await this.dataSource
        .getRepository(User)
        .update({ user_id: userId }, updatePayload);

      return (result?.affected ?? 0) > 0;
    } catch (err) {
      throw new InternalServerErrorException(
        'Failed to update user profile in database.',
      );
    }
  }

}
