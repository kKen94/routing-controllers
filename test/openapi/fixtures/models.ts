import { IsEmail, IsInt, IsOptional, IsString } from '@kken94/class-validator';

export class ModelDto {
  @IsEmail()
  email: string;
  @IsString()
  username: string;
  @IsOptional()
  @IsInt()
  age: number;
}
