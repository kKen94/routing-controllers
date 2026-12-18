import { Type } from '@kken94/class-transformer';
import { IsEmail, IsOptional, IsString, ValidateNested } from '@kken94/class-validator';
import {
  Body,
  BodyParam,
  ContentType,
  Controller,
  Delete,
  Get,
  HeaderParam,
  HeaderParams,
  HttpCode,
  JsonController,
  Param,
  Patch,
  Post,
  Put,
  QueryParam,
  QueryParams,
  UploadedFile,
  UploadedFiles,
} from '../../../src';
import { OpenAPI, ResponseSchema } from '../../../src/openapi';
import { ModelDto } from './models';

// The controllers of routing-controllers-openapi 5.0.1's tests, with the routes in the syntax of path-to-regexp 8 and
// distinct paths: '/:userId?' is now '/:userId{/:version}', the pattern of '/:version(v?\d{1}|all)' is gone, and the
// two PUT actions on /users no longer answer the same requests. The parameters with an empty name and the
// Authorization header, which the generator rejects or leaves out, have their own tests.

export class CreateUserBody {
  @IsEmail()
  email: string;
}

export class CreateNestedBody {
  @ValidateNested({ each: true })
  @Type(() => CreateUserBody)
  users: CreateUserBody[];
}

export class CreatePostBody {
  @IsString({ each: true })
  content: string[];
}

export class CreateUserPostImagesBody {
  @IsString()
  description: string;
}

export class ListUsersQueryParams {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsString({ each: true })
  types: string[];
}

export class ListUsersHeaderParams {
  @IsString()
  'X-Api-Key': string;

  @IsOptional()
  @IsString()
  'X-Correlation-ID': string;
}

export class UserQuery {
  @IsString()
  name: string;
}

@JsonController('/users')
export class UsersController {
  @Get('/')
  @ContentType('text/cvs')
  @OpenAPI({ description: 'List all users' })
  @ResponseSchema(ModelDto, { isArray: true })
  listUsers(@QueryParams() query?: ListUsersQueryParams, @HeaderParams() header?: ListUsersHeaderParams) {
    return [query, header];
  }

  @Get('/:from-:to')
  @OpenAPI({ responses: { '400': { description: 'Bad request' } } })
  listUsersInRange(@Param('to') to: number, @QueryParam('userId', { required: true }) userId: number) {
    return [to, userId];
  }

  @Get('/:userId{/:version}')
  getUser(@Param('userId') userId: number, @HeaderParam('X-Requested-With') xRequestedWith: string) {
    return [userId, xRequestedWith];
  }

  @HttpCode(201)
  @Post('/')
  @ResponseSchema(ModelDto, {
    description: 'Created user object',
    statusCode: 201,
  })
  createUser(@Body() body: CreateUserBody) {
    return body;
  }

  @HttpCode(201)
  @Post('/withType')
  @ResponseSchema(ModelDto, {
    description: 'Created user object',
    statusCode: 201,
  })
  createUserWithType(@QueryParam('user', { type: CreateUserBody }) user: string) {
    return user;
  }

  @Put('/many')
  createManyUsers(@Body({ required: true, type: CreateUserBody }) body: CreateUserBody[]) {
    return body;
  }

  @Post('/nested')
  createNestedUsers(@Body({ required: true }) body: CreateNestedBody) {
    return body;
  }

  @Post('/:userId/posts')
  createUserPost(@Body({ required: true }) body: CreatePostBody, @BodyParam('token') token: string) {
    return [body, token];
  }

  @Delete('/versions/:version')
  deleteUsersByVersion() {
    return;
  }

  @OpenAPI({
    deprecated: true,
    description: 'Insert or update a user object - DEPRECATED in v1.0.1',
    summary: '',
  })
  @Put()
  putUserDefault(
    @BodyParam('limit') limit: number,
    @BodyParam('query') query: UserQuery,
    @BodyParam('token', { required: true }) token: string,
  ) {
    return [limit, query, token];
  }

  @Put('/:userId/avatar')
  putUserAvatar(@UploadedFile('image') image: unknown) {
    return image;
  }
}

@Controller('/users/:userId/posts')
export class UserPostsController {
  @Get('/:postId')
  getUserPost(@Param('userId') userId: number, @Param('postId') postId: string) {
    return [userId, postId];
  }

  @Patch('/:postId')
  patchUserPost(@BodyParam('token') token: string) {
    return token;
  }

  @Post('/:postId/images')
  createUserPostImages(
    @Body({ required: true }) body: CreateUserPostImagesBody,
    @BodyParam('token') token: string,
    @UploadedFiles('images') images: unknown[],
  ) {
    return [body, token, images];
  }
}

@Controller()
@OpenAPI({
  description: 'Common description for all RootController operations',
  security: [{ basicAuth: [] }],
})
export class RootController {
  @Get()
  getDefaultPath() {
    return;
  }

  @OpenAPI(operation => ({ ...operation, security: [] }))
  @Get('/stringPath')
  getStringPath() {
    return;
  }
}
