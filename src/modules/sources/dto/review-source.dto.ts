import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class VerifySourceDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectSourceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}
