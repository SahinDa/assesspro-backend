import {
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    OneToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
  } from 'typeorm';
  import {
    IsDate,
    IsEnum,
    IsNotEmpty,
    IsOptional,
    IsString,
    IsUUID,
    Length,
  } from 'class-validator';
  import { ContestStatus } from 'src/config/enum';
  import { TestSet } from '../../tests/entities/testset.entity';
  
  @Entity('contest')
  @Index(['organization_id', 'status'])
  @Index(['organization_id', 'start_time', 'end_time'])
  export class Contest {
    @PrimaryGeneratedColumn('uuid')
    contest_id: string;
  
    @Column({ type: 'uuid' })
    @IsUUID()
    @IsNotEmpty()
    organization_id: string;
  
    @Column({ type: 'uuid', unique: true })
    @IsUUID()
    @IsNotEmpty()
    set_id: string;
  
    @OneToOne(() => TestSet)
    @JoinColumn({ name: 'set_id' })
    set: TestSet;
  
    @Column({ type: 'varchar', length: 120 })
    @IsString()
    @IsNotEmpty()
    @Length(3, 120)
    title: string;
  
    @Column({ type: 'text', nullable: true })
    @IsOptional()
    @IsString()
    description?: string | null;
  
    @Column({ type: 'timestamptz' })
    @IsDate()
    start_time: Date;
  
    @Column({ type: 'timestamptz' })
    @IsDate()
    end_time: Date;
  
    @Column({ type: 'smallint', default: ContestStatus.DRAFT })
    @IsEnum(ContestStatus)
    status: ContestStatus;
  
    @CreateDateColumn({ type: 'timestamptz' })
    created_at: Date;
  
    @UpdateDateColumn({ type: 'timestamptz', nullable: true })
    updated_at?: Date;
  }