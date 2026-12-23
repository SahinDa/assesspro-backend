import {
    Controller,
    Body,
    Post,
    Get,
    Query,
    Patch,
    Param,
    Delete,
    UseGuards,
    ParseUUIDPipe,
    DefaultValuePipe,
    ParseIntPipe,
} from '@nestjs/common';
import { ContestsService } from './contests.service';
import { RoleGuard } from 'src/guards/role.guard';
import { UserRole, ContestStatus } from 'src/config/enum';
import { Roles } from 'src/decorators/role.decorator';
import { CreateContestDto } from './dto/create-contest.dto'
import { Organization } from 'src/decorators/organization.decorator';
import { IOrganization } from 'src/interfaces/organization.interfaces';
import { UpdateContestDto } from './dto/update-contest.dto'
@Controller('contests')
@UseGuards(RoleGuard)
export class ContestsController {
    constructor(
        private readonly contestsService: ContestsService,
    ) { }

    @Post()
    @Roles(UserRole.ORGANIZATION)
    async createContest(
        @Organization() organization: IOrganization,
        @Body() input: CreateContestDto,
    ) {
        return await this.contestsService.createContest(organization, input);
    }
    @Patch(':contestId')
    @Roles(UserRole.ORGANIZATION)
    async updateContest(
        @Organization() organization: IOrganization,
        @Param('contestId', ParseUUIDPipe) contestId: string,
        @Body() input: UpdateContestDto,
    ) {
        return await this.contestsService.updateContest(
            organization,
            contestId,
            input,
        );
    }

    @Get('/list')
    @Roles(UserRole.ADMIN, UserRole.ORGANIZATION, UserRole.STUDENT)
    async getAllContestList(
        @Organization() organization: IOrganization,
        @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number = 0,
        @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
        @Query('orgId', new ParseUUIDPipe({ version: '4', optional: true }))
        orgId?: string,
        @Query('status', new ParseIntPipe({ optional: true }))
        status?: ContestStatus,
    ) {
        return await this.contestsService.getAllContestList(
            organization,
            offset,
            limit,
            orgId,
            status,
        );
    }
    @Get(':contestId')
    @Roles(UserRole.ADMIN, UserRole.ORGANIZATION, UserRole.STUDENT)
    async getContest(
        @Organization() organization: IOrganization,
        @Param('contestId', ParseUUIDPipe) contestId: string,
        @Query('orgId', new ParseUUIDPipe({ version: '4', optional: true }))
        orgId?: string,
    ) {
        return await this.contestsService.getContest(organization, contestId, orgId);
    }
    @Delete(':contestId')
    @Roles(UserRole.ORGANIZATION)
    async deleteContest(
        @Organization() organization: IOrganization,
        @Param('contestId', ParseUUIDPipe) contestId: string,
    ) {
        return await this.contestsService.deleteContest(organization, contestId);
    }
}
