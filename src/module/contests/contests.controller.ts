import { 
    Controller,
    Body,
    Post, 
    UseGuards,
 } from '@nestjs/common';
import { ContestsService } from './contests.service';
import { RoleGuard } from 'src/guards/role.guard';
import { UserRole } from 'src/config/enum';
import { Roles } from 'src/decorators/role.decorator';
import {CreateContestDto} from './dto/create-contest.dto'
import { Organization } from 'src/decorators/organization.decorator';
import { IOrganization } from 'src/interfaces/organization.interfaces';

@Controller('contests')
@UseGuards(RoleGuard)
export class ContestsController {
  constructor(
    private readonly contestsService: ContestsService,
  ) {}

@Post()
@Roles(UserRole.ORGANIZATION)
async createContest(
  @Organization() organization: IOrganization,
  @Body() input: CreateContestDto,
) {
  return await this.contestsService.createContest(organization, input);
}
}