import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  ParseIntPipe,
  DefaultValuePipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { OrganizationsService } from './organizations.service';
import { RoleGuard } from 'src/guards/role.guard';
import { UserRole } from 'src/config/enum';
import { Roles } from 'src/decorators/role.decorator';
import {
  HandleJoinRequestDto,
  OrganizationInputDTO,
  UpdateOrgStatusDto,
} from './dto/Organization.dto';
import {
  SearchOrgUsersQueryDto
} from './dto/search-org-users.dto';
import { User } from 'src/decorators/user.decorator';
import { IAuthenticatedUser } from 'src/interfaces/user.interfaces';
import { Organization } from 'src/decorators/organization.decorator';
import { IOrganization } from 'src/interfaces/organization.interfaces';

@Controller('organizations')
@UseGuards(RoleGuard)
export class OrganizationsController {
  constructor(private readonly organizationsservice: OrganizationsService) {}

  @Post()
  @Roles(UserRole.OTHER)
  async createOrganizations(
    @User() user: IAuthenticatedUser,
    @Body() input: OrganizationInputDTO,
  ) {
    return this.organizationsservice.createOrganizations(user, input);
  }

  @Patch()
  @Roles(UserRole.ORGANIZATION)
  async updateOrganizations(
    @Organization() organization: IOrganization,
    @Body() input: OrganizationInputDTO,
  ) {
    return this.organizationsservice.updateOrganizations(organization, input);
  }

  @Get('/admin/list')
  @Roles(UserRole.ADMIN)
  async getAllOrganizations(
  @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit = 10,
  @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset = 0,
  @Query('search') search?: string,
  @Query('status', new ParseIntPipe({ optional: true })) status?: number,
  ) {
    return this.organizationsservice.getAllOrganizations(
    Math.min(Math.max(limit, 1), 100),
    Math.max(offset, 0),
    search,
    status,
  );
  }

  @Get('/admin/overview')
  @Roles(UserRole.ADMIN) 
  async getAdminOverview() {
    return this.organizationsservice.getAdminOverview()
  }

  @Get('overview')
  @Roles(UserRole.ADMIN, UserRole.ORGANIZATION)
  async getOrgOverview(
     @Organization() organization: IOrganization,
    @Query('orgId', new ParseUUIDPipe({ optional: true })) orgId?: string,
  ) {
    return this.organizationsservice.getOrgOverview(organization,orgId);
  }
  
  @Get('')
  @Roles(UserRole.ADMIN, UserRole.ORGANIZATION)
  async getOranizations(
    @Organization() organization: IOrganization,
    @Query('id', ParseUUIDPipe) id?: string,
  ) {
    return this.organizationsservice.getOrganizations(organization, id);
  }

  @Patch('/admin/status')
  @Roles(UserRole.ADMIN)
  async updateOrganizationStatus(@Body() input: UpdateOrgStatusDto) {
    return this.organizationsservice.updateOrganizationStatus(input);
  }

  @Delete(':id')
  @Roles(UserRole.ORGANIZATION)
  async deleteOrganizations(@Organization() organization: IOrganization) {
    return this.organizationsservice.deleteOrganization(organization);
  }

  @Get('new-join-list')
  @Roles(UserRole.STUDENT)
  async newJoinOrganizationList(@User() user: IAuthenticatedUser) {
    return this.organizationsservice.newJoinOrganizationList(user.user_id);
  }
  // Get Total Count of Users
  @Get('/list')
  @UseGuards(RoleGuard)
  @Roles(UserRole.ORGANIZATION, UserRole.ADMIN)
  async getAllOrgUsers(
    @Organization() organization: IOrganization,
    @Query('orgId') orgId?: string,
    @Query('limit') limit?: string,
   @Query('offset') offset?: string,
  ) {
    const parsedLimit = limit ? Math.max(1, parseInt(limit, 10)) : 10;
    const parsedOffset = offset ? Math.max(0, parseInt(offset, 10)) : 0;
    return this.organizationsservice.getAllOrgUsersList(
    organization,
    orgId,
    parsedLimit,
    parsedOffset,
  );
    
  }

  // Get Total Count of Users
  @Get('/count')
  @UseGuards(RoleGuard)
  @Roles(UserRole.ORGANIZATION, UserRole.ADMIN)
  async getUserCount(
    @Organization() organization: IOrganization,
    @Query('orgId') orgId?: string,
  ) {
    return await this.organizationsservice.getAllOrgUsersCount(organization, orgId);
  }
  
  // 1. Fetch all applications waiting for review
  @Get('join-requests/pending')
  @Roles(UserRole.ORGANIZATION,UserRole.ADMIN)
  async getPendingJoinRequests(
    @Organization() organization: IOrganization,
    @Query('orgId') orgId?: string,
    @Query('limit') limit?: string,
   @Query('offset') offset?: string,
  ) {
    const parsedLimit = limit ? Math.max(1, parseInt(limit, 10)) : 10;
    const parsedOffset = offset ? Math.max(0, parseInt(offset, 10)) : 0;
    return this.organizationsservice.getPendingJoinRequests(
      organization,
      orgId,
      parsedLimit,
      parsedOffset,
    );
  }

  // 2. Process a single application (Approve/Reject)
  @Patch('join-requests/:requestId/status')
  @Roles(UserRole.ORGANIZATION)
  async handleJoinRequestStatus(
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() input: HandleJoinRequestDto,
    @Organization() organization: IOrganization,
  ) {
    return this.organizationsservice.handleJoinRequestStatus(
      organization,
      requestId,
      input,
    );
  }
   @Get('join-requests/rejected')
  @Roles(UserRole.ORGANIZATION,UserRole.ADMIN)
  async getRejectedRequests(
    @Organization() organization: IOrganization,
    @Query('orgId') orgId?: string,
    @Query('limit') limit?: string,
   @Query('offset') offset?: string,
  ) {
    const parsedLimit = limit ? Math.max(1, parseInt(limit, 10)) : 10;
    const parsedOffset = offset ? Math.max(0, parseInt(offset, 10)) : 0;
    return this.organizationsservice.getRejectedRequests(
      organization,
      orgId,
      parsedLimit,
      parsedOffset,
    );
  }
  @Delete('users/:userId')
   @Roles(UserRole.ORGANIZATION)
  async removeUser(
     @Param('userId', ParseUUIDPipe) userId: string,
     @Organization() organization: IOrganization,
    ){
    return this.organizationsservice.removeUser(organization,userId);
  }
  @Get('users/search')
   @Roles(UserRole.ORGANIZATION,UserRole.ADMIN)
 async searchOrgUsers(
  @Organization() organization: IOrganization,
  @Query() queryDto: SearchOrgUsersQueryDto,
) {
  return await this.organizationsservice.searchOrgUsers(organization, queryDto);
}
  
}
