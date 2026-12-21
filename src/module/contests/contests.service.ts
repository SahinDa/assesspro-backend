import { 
    Injectable,
    BadRequestException,
    NotFoundException,

 } from '@nestjs/common';
import { ContestsRepository } from './contests.repository';
import { OrganizationsService } from 'src/module/organizations/organizations.service';
import {CreateContestDto} from './dto/create-contest.dto'
import { IOrganization } from 'src/interfaces/organization.interfaces';
import { UpdateContestDto } from './dto/update-contest.dto';

@Injectable()
export class ContestsService {
  constructor(
    private readonly contestsRepository: ContestsRepository,
    private readonly organizationsService: OrganizationsService,
  ) {}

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
  
    return await this.contestsRepository.createContest(
      organization.org_id,
      input,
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
  
    return await this.contestsRepository.updateContest(
      contestId,
      existingContest,
      input,
      startTime,
      endTime,
    );
  }
}