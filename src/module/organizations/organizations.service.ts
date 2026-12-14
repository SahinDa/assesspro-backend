import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { OrganizationsRepository } from './organizations.repository';
import {
  HandleJoinRequestDto,
  OrganizationInputDTO,
  UpdateOrgStatusDto,
} from './dto/Organization.dto';
import { IAuthenticatedUser } from 'src/interfaces/user.interfaces';
import { IOrganization } from 'src/interfaces/organization.interfaces';
import { UsersService } from '../users/users.service';
import {
  JoinRequestStatus,
  PlatformSubscriptionFeatureKey,
  UserRole,
} from 'src/config/enum';
import { SubscriptionService } from '../subscriptions/subscription.service';
import {
  SearchOrgUsersQueryDto
} from './dto/search-org-users.dto';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly organizationsrepository: OrganizationsRepository,
    @Inject(forwardRef(() => UsersService))
    private readonly usersservice: UsersService,
    @Inject(forwardRef(() => SubscriptionService))
    private readonly subscriptionservice: SubscriptionService,
  ) {}
  async createOrganizations(
    user: IAuthenticatedUser,
    input: OrganizationInputDTO,
  ) {
    try {
      const isTaken = await this.organizationsrepository.checkExisting(
        user.user_id,
        input.name,
      );

      if (isTaken) {
        throw new ConflictException(
          `The name ${input.name} is already taken by another organization.`,
        );
      }

      const organization =
        await this.organizationsrepository.createOrganization(
          user.user_id,
          input.name,
        );
      return organization;
    } catch (err) {
      throw err;
    }
  }

  async updateOrganizations(
    organization: IOrganization,
    input: OrganizationInputDTO,
  ) {
    try {
      const isTaken = await this.organizationsrepository.checkExisting(
        organization.user_id,
        input.name,
      );

      if (isTaken) {
        throw new ConflictException(
          `The name ${input.name} is already taken by another organization.`,
        );
      }

      const response = await this.organizationsrepository.updateOrganization(
        organization.user_id,
        input.name,
      );
      if (!response.success) {
        throw new BadRequestException(response.error);
      }

      return response.data;
    } catch (err) {
      throw err;
    }
  }
  async findOrganizationDetailsByUserId(userId: string) {
    try {
      return await this.organizationsrepository.findOrganizationDetailsByUserId(
        userId,
      );
    } catch (err) {
      return null;
    }
  }
async getAllOrganizations(
  limit: number = 10,
  offset: number = 0,
  search?: string,
  status?: number,
) {
  return  await this.organizationsrepository.getAllOrganizations(
    limit,
    offset,
    search,
    status,
  );
}
async getAdminOverview(){
  return await this.organizationsrepository.getAdminOverview();
}
  
async getOrgOverview(organization: IOrganization, orgId?: string) {
    const targetOrgId =
      organization?.role === UserRole.ORGANIZATION
        ? organization.org_id
        : orgId;

    if (!targetOrgId) {
      throw new BadRequestException('Organization ID is required');
    }

    return await this.organizationsrepository.getOrgOverview(targetOrgId);
  }
  
  async getOrganizations(organization: IOrganization, id?: string) {
    try {
      const orgId = id ?? organization.org_id;

      if (!orgId) {
        throw new BadRequestException('Unable to fetch organization details');
      }

      const organizationDetails =
        await this.organizationsrepository.getOrganizationDetails(orgId);

      if (!organizationDetails) {
        throw new NotFoundException('Organization not found');
      }

      return organizationDetails;
    } catch (err) {
      throw err;
    }
  }
  async updateOrganizationStatus(input: UpdateOrgStatusDto) {
    try {
      const isUpdated =
        await this.organizationsrepository.updateOrganizationStatus(input);
      if (!isUpdated) {
        throw new BadRequestException(
          'Failed to update organization status. Please verify the ID.',
        );
      }
      return {
        message: 'Organization status updated successfully',
      };
    } catch (err) {
      throw err;
    }
  }
  async deleteOrganization(organization: IOrganization) {
    try {
      await this.usersservice.deletedAccount(organization.user_id);

      return {
        message: 'Organization deleted successfully',
      };
    } catch (err) {
      throw new BadRequestException(
        'Failed to terminate organization account.',
      );
    }
  }
  async newJoinOrganizationList(userId: string) {
    try {
      return await this.organizationsrepository.newJoinOrganizationList(userId);
    } catch (err) {
      throw err;
    }
  }
  
   async getAllOrgUsersList(
    organization: IOrganization,
    orgId?: string,
    limit:number= 20,
    offset:number = 0,
  ) {
    try {
      let targetOrgId: string | undefined;
      if (organization.role === UserRole.ORGANIZATION) {
        targetOrgId = organization.org_id;
      } else if (organization.role === UserRole.ADMIN) {
        targetOrgId = orgId;
      } else {
        throw new UnauthorizedException('Access Denied');
      }

      if (!targetOrgId) {
        throw new BadRequestException('Invalid organization ');
      }
      return await this.organizationsrepository.getAllOrgUsersList(
        targetOrgId,
        limit,
        offset,
      );
    } catch (err) {
      throw err;
    }
  }

  async getAllOrgUsersCount(organization: IOrganization, orgId?: string) {
    try {
      let targetOrgId: string | undefined;
      if (organization.role === UserRole.ORGANIZATION) {
        targetOrgId = organization.org_id;
      } else if (organization.role === UserRole.ADMIN) {
        targetOrgId = orgId;
      } else {
        throw new UnauthorizedException('Access Denied');
      }

      if (!targetOrgId) {
        throw new BadRequestException('Invalid organization ');
      }
      return await this.organizationsrepository.getAllOrgUsersCount(targetOrgId);
    } catch (err) {
      throw err;
    }
  }
  
  async getPendingJoinRequests(
    organization: IOrganization,
    orgId?:string,
    limit:number = 10,
    offset:number = 0,
  ) {
    try {
         let targetOrgId: string | undefined;
      if (organization.role === UserRole.ORGANIZATION) {
        targetOrgId = organization.org_id;
      } else if (organization.role === UserRole.ADMIN) {
        targetOrgId = orgId;
      }

      if (!targetOrgId) {
        throw new BadRequestException('Invalid organization ');
      }
      return await this.organizationsrepository.getPendingJoinRequests(
        targetOrgId,
        limit,
        offset,
      );
    } catch (err) {
      throw err;
    }
  }
async getRejectedRequests(
    organization: IOrganization,
    orgId?:string,
    limit:number = 10,
    offset:number = 0,
  ) {
    try {
         let targetOrgId: string | undefined;
      if (organization.role === UserRole.ORGANIZATION) {
        targetOrgId = organization.org_id;
      } else if (organization.role === UserRole.ADMIN) {
        targetOrgId = orgId;
      }

      if (!targetOrgId) {
        throw new BadRequestException('Invalid organization ');
      }
      return await this.organizationsrepository.getRejectedRequests(
        targetOrgId,
        limit,
        offset,
      );
    } catch (err) {
      throw err;
    }
  }
  async handleJoinRequestStatus(
    organization: IOrganization,
    requestId: string,
    input: HandleJoinRequestDto,
  ) {
    try {
      const orgId = organization.org_id;
      const isValid =
        await this.organizationsrepository.validateRequestOwnership(
          orgId,
          requestId,
        );

      if (!isValid) {
        throw new UnauthorizedException(
          'You are not authorized to modify this resource.',
        );
      }

      if (input.action === JoinRequestStatus.APPROVED) {
        const subscriptionData =
          await this.subscriptionservice.getOrganizationUsage(organization);

        const limits = subscriptionData.limits as Record<
          string,
          number | boolean
        >;
        const maxAllowedUser =
          Number(limits[PlatformSubscriptionFeatureKey.MAX_USERS]) || 0;
        const currentUserCount = subscriptionData.usage.currentUserCount || 0;

        // BLOCK if limit is reached or exceeded
        if (currentUserCount >= maxAllowedUser) {
          throw new ForbiddenException(
            `Plan limit reached. Your current plan allows a maximum of ${maxAllowedUser} users.`,
          );
        }
      }

      if (input.action === JoinRequestStatus.REJECTED) {
        await this.organizationsrepository.rejectJoinRequest(requestId);
      } else if (input.action === JoinRequestStatus.APPROVED) {
        await this.organizationsrepository.approveJoinRequestAndCreateMembership(
          requestId,
        );
      }

      return {
        success: true,
        message: 'Status update processed successfully.',
      };
    } catch (err) {
      throw err;
    }
  }
  
async removeUser(organization: IOrganization, userId: string) {
  const orgId = organization.org_id;
  if (!orgId) {
    throw new BadRequestException('Invalid organization');
  }

 if(!userId ){
    throw new BadRequestException('UserId is required');
 }
  if (organization.user_id === userId) {
    throw new BadRequestException('Cannot remove yourself from the organization');
  }
  
  const isValidRelation = await this.isValidUserOrganizationRelation(userId,orgId);
  if(!isValidRelation){
    throw new NotFoundException('User is not an active member of this organization');
  }

  await this.organizationsrepository.removeUserFromOrg(orgId, userId);
  
  return {
    success: true,
    message: 'Student removed from organization successfully.',
  };
}
async searchOrgUsers(
  organization: IOrganization,
  searchDto: SearchOrgUsersQueryDto,
) {
     let targetOrgId: string | undefined;
      if (organization.role === UserRole.ORGANIZATION) {
        targetOrgId = organization.org_id;
      } else if (organization.role === UserRole.ADMIN) {
        targetOrgId = searchDto.orgId;
      }
   if(!targetOrgId){
     throw new BadRequestException('Invalid organization');
   }
  
  return await this.organizationsrepository.searchOrgUsersByType(
    targetOrgId,
    searchDto.query,
    Number(searchDto.type),
    searchDto.limit ?? 10,
    searchDto.offset ?? 0,
  );
}
  
  async isValid(organizationId: string) {
    try {
      return this.organizationsrepository.isValid(organizationId);
    } catch (err) {
      throw err;
    }
  }

  async checkExistingRequest(userId: string, organizationId: string) {
    try {
      return this.organizationsrepository.checkExistingRequest(
        userId,
        organizationId,
      );
    } catch (err) {
      throw err;
    }
  }

  async enterJoinOrganizationRequest(userId: string, organizationId: string) {
    try {
      return this.organizationsrepository.enterJoinOrganizationRequest(
        userId,
        organizationId,
      );
    } catch (err) {
      throw err;
    }
  }

  async isValidUserOrganization(userId: string, orgId: string) {
    try {
      return await this.organizationsrepository.isValidUserOrganization(
        userId,
        orgId,
      );
    } catch (err) {
      throw err;
    }
  }

  async isValidUserOrganizationRelation(userId: string, orgId: string) {
    try {
      const isValidOrganization = await this.isValid(orgId);

      if (!isValidOrganization) {
        return false;
      }

      const isValid = await this.isValidUserOrganization(userId, orgId);
      if (!isValid) {
        return false;
      }
      return true;
    } catch (err) {
      return false;
    }
  }
}
