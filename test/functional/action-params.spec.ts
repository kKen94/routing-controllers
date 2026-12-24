import {
  IsArray,
  IsBoolean,
  IsDate,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from '@kken94/class-validator';
import { Transform, Type } from '@kken94/class-transformer';
import cors from 'cors';
import express from 'express';
import { ServerResponse } from 'node:http';
import multer from 'multer';
import { Body } from '../../src/decorators/body.decorator';
import { BodyParam } from '../../src/decorators/body-param.decorator';
import { Controller } from '../../src/decorators/controller.decorator';
import { CookieParam } from '../../src/decorators/cookie-param.decorator';
import { Get } from '../../src/decorators/get.decorator';
import { HeaderParam } from '../../src/decorators/header-param.decorator';
import { JsonController } from '../../src/decorators/json-controller.decorator';
import { Param } from '../../src/decorators/param.decorator';
import { Post } from '../../src/decorators/post.decorator';
import { QueryParam } from '../../src/decorators/query-param.decorator';
import { QueryParams } from '../../src/decorators/query-params.decorator';
import { Req } from '../../src/decorators/req.decorator';
import { Res } from '../../src/decorators/res.decorator';
import { Session } from '../../src/decorators/session.decorator';
import { SessionParam } from '../../src/decorators/session-param.decorator';
import { UploadedFile } from '../../src/decorators/uploaded-file.decorator';
import { UploadedFiles } from '../../src/decorators/uploaded-files.decorator';
import { UseBefore } from '../../src/decorators/use-before.decorator';
import { createExpressServer } from '../../src/express';
import { SessionMiddleware } from '../fakes/global-options/session-middleware';
import { defined } from '../utilities/defined';
import { serve } from '../utilities/listen';
import { jsonRequest, sampleFile } from '../utilities/requests';

/**
 * A multipart form with the sample text file under each of the given fields, and the given text fields.
 */
function formWithFiles(fileFields: string[], textFields: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const field of fileFields) form.append(field, sampleFile(), 'sample-text-file.txt');
  for (const [name, value] of Object.entries(textFields)) form.append(name, value);
  return form;
}

describe('action parameters', () => {
  let paramUserId: number | undefined, paramFirstId: number | undefined, paramSecondId: number | undefined;
  let sessionTestElement: string | undefined;
  let queryParamSortBy: string | undefined,
    queryParamCount: string | undefined,
    queryParamLimit: number | undefined,
    queryParamValues: any[] | undefined,
    queryParamShowAll: boolean | undefined,
    queryParamFilter: Record<string, any> | undefined;
  let queryParams1: Record<string, any> | undefined,
    queryParams2: Record<string, any> | undefined,
    queryParams3: Record<string, any> | undefined;
  let headerParamToken: string | undefined,
    headerParamCount: number | undefined,
    headerParamLimit: number | undefined,
    headerParamShowAll: boolean | undefined,
    headerParamFilter: Record<string, any> | undefined;
  let cookieParamToken: string | undefined,
    cookieParamCount: number | undefined,
    cookieParamLimit: number | undefined,
    cookieParamShowAll: boolean | undefined,
    cookieParamFilter: Record<string, any> | undefined;
  let body: string | undefined;
  let bodyParamName: string | undefined, bodyParamAge: number | undefined, bodyParamIsActive: boolean | undefined;
  let expressRequest: express.Request | undefined, expressResponse: express.Response | undefined;
  const urlencodedParser = express.urlencoded({ extended: true });

  beforeEach(() => {
    paramUserId = undefined;
    paramFirstId = undefined;
    paramSecondId = undefined;
    sessionTestElement = undefined;
    queryParamSortBy = undefined;
    queryParamCount = undefined;
    queryParamLimit = undefined;
    queryParamValues = undefined;
    queryParamShowAll = undefined;
    queryParamFilter = undefined;
    queryParams1 = undefined;
    queryParams2 = undefined;
    queryParams3 = undefined;
    headerParamToken = undefined;
    headerParamCount = undefined;
    headerParamShowAll = undefined;
    headerParamLimit = undefined;
    headerParamFilter = undefined;
    cookieParamToken = undefined;
    cookieParamCount = undefined;
    cookieParamShowAll = undefined;
    cookieParamLimit = undefined;
    cookieParamFilter = undefined;
    body = undefined;
    bodyParamName = undefined;
    bodyParamAge = undefined;
    bodyParamIsActive = undefined;
    expressRequest = undefined;
    expressResponse = undefined;
  });

  class NestedQueryClass {
    @Min(5)
    num: number;

    @IsString()
    str: string;

    @IsBoolean()
    isFive: boolean;
  }

  class QueryClass {
    @MaxLength(5)
    sortBy?: string;

    @IsString()
    count?: string;

    @Min(5)
    limit?: number;

    @IsBoolean()
    showAll: boolean = true;

    @IsOptional()
    @ValidateNested()
    @Type(() => NestedQueryClass)
    myObject: NestedQueryClass;

    @IsArray()
    @IsString({ each: true })
    multipleStringValues?: string[];

    @IsArray()
    @IsNumber(undefined, { each: true })
    @Type(() => Number)
    multipleNumberValues?: number[];

    @IsArray()
    @IsBoolean({ each: true })
    @Transform(({ value }) => (Array.isArray(value) ? value.map(v => v !== 'false') : value !== 'false'))
    multipleBooleanValues?: boolean[];

    @IsArray()
    @IsDate({ each: true })
    @Type(() => Date)
    multipleDateValues?: Date[];
  }

  class QueryWhitelistClass {
    @IsArray()
    @IsBoolean({ each: true })
    @Transform(({ value }) => (Array.isArray(value) ? value.map(v => v !== 'false') : value !== 'false'))
    multipleBooleanValues?: boolean[];
  }

  @Controller()
  class UserActionParamsController {
    @Get('/users')
    getUsers(@Req() request: express.Request, @Res() response: express.Response): string {
      expressRequest = request;
      expressResponse = response;
      return '<html><body>hello</body></html>';
    }

    @Get('/users-direct')
    getUsersDirect(@Res() response: express.Response): express.Response {
      return response.status(201).contentType('custom/x-sample').send('hi, I was written directly to the response');
    }

    @Get('/users/:userId')
    getUser(@Param('userId') userId: number): string {
      paramUserId = userId;
      return `<html><body>${userId}</body></html>`;
    }

    @Get('/albums{/:albumId}')
    getAlbum(@Param('albumId') albumId: number): string {
      return `<html><body>${albumId}</body></html>`;
    }

    @Get('/users/:firstId/photos/:secondId')
    getUserPhoto(@Param('firstId') firstId: number, @Param('secondId') secondId: number): string {
      paramFirstId = firstId;
      paramSecondId = secondId;
      return `<html><body>${firstId},${secondId}</body></html>`;
    }

    @Post('/session/')
    @UseBefore(SessionMiddleware)
    addToSession(@Session() session: any): string {
      session['testElement'] = '@Session test';
      session['fakeObject'] = {
        name: 'fake',
        fake: true,
        value: 666,
      };
      return '<html><body>@Session</body></html>';
    }

    @Get('/session/')
    @UseBefore(SessionMiddleware)
    loadFromSession(@SessionParam('testElement') testElement: string): string {
      sessionTestElement = testElement;
      return `<html><body>${testElement}</body></html>`;
    }

    @Get('/not-use-session/')
    notUseSession(@SessionParam('testElement') testElement: string): string {
      sessionTestElement = testElement;
      return `<html><body>${testElement}</body></html>`;
    }

    @Get('/session-param-empty/')
    @UseBefore(SessionMiddleware)
    loadEmptyParamFromSession(@SessionParam('empty', { required: false }) emptyElement: string): string {
      sessionTestElement = emptyElement;
      return `<html><body>${emptyElement === undefined}</body></html>`;
    }

    @Get('/session-param-empty-error/')
    @UseBefore(SessionMiddleware)
    errorOnLoadEmptyParamFromSession(@SessionParam('empty', { required: true }) emptyElement: string): string {
      sessionTestElement = emptyElement;
      return `<html><body>${emptyElement === undefined}</body></html>`;
    }

    @Get('/photos')
    getPhotos(
      @QueryParam('sortBy') sortBy: string,
      @QueryParam('count') count: string,
      @QueryParam('limit') limit: number,
      @QueryParam('showAll') showAll: boolean,
    ): string {
      queryParamSortBy = sortBy;
      queryParamCount = count;
      queryParamLimit = limit;
      queryParamShowAll = showAll;
      return `<html><body>hello</body></html>`;
    }

    @Get('/photos-params')
    getPhotosWithQuery(@QueryParams() query: QueryClass): string {
      queryParams1 = query;
      return `<html><body>hello</body></html>`;
    }

    @Get('/photos-params-no-validate')
    getPhotosWithQueryAndNoValidation(@QueryParams({ validate: false }) query: QueryClass): string {
      queryParams2 = query;
      return `<html><body>hello</body></html>`;
    }

    @Get('/photos-params-optional')
    getPhotosWithOptionalQuery(@QueryParams({ validate: { skipMissingProperties: true } }) query: QueryClass): string {
      queryParams3 = query;
      return `<html><body>hello</body></html>`;
    }

    @Get('/photos-params-whitelist')
    getPhotosWithWhitelistQuery(
      @QueryParams({ validate: { whitelist: true, forbidNonWhitelisted: true } }) query: QueryWhitelistClass,
    ): string {
      queryParams3 = query;
      return `<html><body>hello</body></html>`;
    }

    @Get('/photos-with-required')
    getPhotosWithIdRequired(@QueryParam('limit', { required: true }) limit: number): string {
      queryParamLimit = limit;
      return `<html><body>${limit}</body></html>`;
    }

    @Get('/photos-query-param-string-array')
    getPhotosWithMultipleStringValuesRequired(
      @QueryParam('multipleStringValues', { required: true }) values: string[],
    ): string {
      queryParamValues = values;
      return `<html><body>${values.join(',')}</body></html>`;
    }

    @Get('/photos-query-param-number-array')
    getPhotosWithMultipleNumberValuesRequired(
      @QueryParam('multipleNumberValues', { required: true, type: Number, isArray: true }) values: number[],
    ): string {
      queryParamValues = values;
      return `<html><body>${values.join(',')}</body></html>`;
    }

    @Get('/photos-query-param-date-array')
    getPhotosWithMultipleDateValuesRequired(
      @QueryParam('multipleDateValues', { required: true, type: Date, isArray: true }) values: Date[],
    ): string {
      queryParamValues = values;
      return `<html><body>${values.join(',')}</body></html>`;
    }

    @Get('/photos-with-json')
    getPhotosWithJsonParam(@QueryParam('filter', { parse: true }) filter: { keyword: string; limit: number }): string {
      queryParamFilter = filter;
      return `<html><body>hello</body></html>`;
    }

    @Get('/posts')
    getPosts(
      @HeaderParam('token') token: string,
      @HeaderParam('count') count: number,
      @HeaderParam('showAll') showAll: boolean,
    ): string {
      headerParamToken = token;
      headerParamCount = count;
      headerParamShowAll = showAll;
      return `<html><body>hello</body></html>`;
    }

    @Get('/posts-with-required')
    getPostsWithIdRequired(@HeaderParam('limit', { required: true }) limit: number): string {
      headerParamLimit = limit;
      return `<html><body>${limit}</body></html>`;
    }

    @Get('/posts-with-json')
    getPostsWithJsonParam(@HeaderParam('filter', { parse: true }) filter: { keyword: string; limit: number }): string {
      headerParamFilter = filter;
      return `<html><body>hello</body></html>`;
    }

    @Get('/questions')
    getQuestions(
      @CookieParam('token') token: string,
      @CookieParam('count') count: number,
      @CookieParam('showAll') showAll: boolean,
    ): string {
      cookieParamToken = token;
      cookieParamCount = count;
      cookieParamShowAll = showAll;
      return `<html><body>hello</body></html>`;
    }

    @Get('/questions-with-required')
    getQuestionsWithIdRequired(@CookieParam('limit', { required: true }) limit: number): string {
      cookieParamLimit = limit;
      return `<html><body>hello</body></html>`;
    }

    @Get('/questions-with-json')
    getQuestionsWithJsonParam(
      @CookieParam('filter', { parse: true }) filter: { keyword: string; limit: number },
    ): string {
      cookieParamFilter = filter;
      return `<html><body>hello</body></html>`;
    }

    @Post('/questions')
    postQuestion(@Body() question: string): string {
      body = question;
      return `<html><body>hello</body></html>`;
    }

    @Post('/questions-with-required')
    postRequiredQuestion(@Body({ required: true }) question: string): string {
      body = question;
      return `<html><body>hello</body></html>`;
    }

    @Post('/form-data-body')
    @UseBefore(urlencodedParser)
    postFormDataBody(@Body() body: any): string {
      return body.testObject.testNested.testString;
    }

    @Post('/file')
    postFile(@UploadedFile('myFile') file: Express.Multer.File): string {
      return `<html><body>${file.originalname}</body></html>`;
    }

    @Post('/file-with-body')
    postFileWithBody(@UploadedFile('myFile') file: Express.Multer.File, @Body() body: any): string {
      return `<html><body>${file.originalname} - ${JSON.stringify(body)}</body></html>`;
    }

    @Post('/file-with-body-param')
    postFileWithBodyParam(
      @UploadedFile('myFile') file: Express.Multer.File,
      @BodyParam('testParam') testParam: string,
    ): string {
      return `<html><body>${file.originalname} - ${testParam}</body></html>`;
    }

    @Post('/file-with-limit')
    postFileWithLimit(
      @UploadedFile('myFile', { options: { limits: { fileSize: 2 } } }) file: Express.Multer.File,
    ): string {
      return `<html><body>${file.originalname}</body></html>`;
    }

    @Post('/file-with-required')
    postFileWithRequired(@UploadedFile('myFile', { required: true }) file: Express.Multer.File): string {
      return `<html><body>${file.originalname}</body></html>`;
    }

    @Post('/photos')
    postPhotos(@UploadedFiles('photos') files: Express.Multer.File[]): string {
      return `<html><body>${files[0]?.originalname} ${files[1]?.originalname}</body></html>`;
    }

    @Post('/photos-with-limit')
    postPhotosWithLimit(@UploadedFiles('photos', { options: { limits: { files: 1 } } }) files: any): string {
      return `<html><body>${files[0].originalname}</body></html>`;
    }

    @Post('/photos-with-required')
    postPhotosWithRequired(@UploadedFiles('photos', { required: true }) files: any): string {
      return `<html><body>${files[0].originalname}</body></html>`;
    }
  }

  @JsonController()
  class SecondUserActionParamsController {
    @Post('/posts')
    postPost(@Body() question: any): any {
      body = question;
      return body;
    }

    @Post('/posts-with-required')
    postRequiredPost(@Body({ required: true }) post: string): any {
      body = post;
      return body;
    }

    @Get('/posts-after')
    getPostsAfter(@QueryParam('from', { required: true }) from: Date): string {
      return from.toISOString();
    }

    @Post('/users')
    postUser(
      @BodyParam('name') name: string,
      @BodyParam('age') age: number,
      @BodyParam('isActive') isActive: boolean,
    ): null {
      bodyParamName = name;
      bodyParamAge = age;
      bodyParamIsActive = isActive;
      return null;
    }

    @Post('/users-with-required')
    postUserWithRequired(
      @BodyParam('name', { required: true }) name: string,
      @BodyParam('age', { required: true }) age: number,
      @BodyParam('isActive', { required: true }) isActive: boolean,
    ): null {
      bodyParamName = name;
      bodyParamAge = age;
      bodyParamIsActive = isActive;
      return null;
    }
  }

  const server = serve(() =>
    createExpressServer({
      controllers: [UserActionParamsController, SecondUserActionParamsController],
      cors: cors({ origin: 'http://localhost', credentials: true }),
      multer,
    }),
  );

  it('@Req and @Res should be provided as Request and Response objects', async () => {
    const response = await fetch(`${server.url}/users`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>hello</body></html>');
    expect(expressRequest?.url).toBe('/users');
    expect(expressResponse).toBeInstanceOf(ServerResponse);
  });

  it('@Res writing directly to the response should work', async () => {
    const response = await fetch(`${server.url}/users-direct`);
    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('custom/x-sample; charset=utf-8');
    expect(await response.text()).toBe('hi, I was written directly to the response');
  });

  it('@Param should give a param from route', async () => {
    const response = await fetch(`${server.url}/users/1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(paramUserId).toBe(1);
    expect(await response.text()).toBe('<html><body>1</body></html>');
  });

  it('@Param multiple params should give a proper values from route', async () => {
    const response = await fetch(`${server.url}/users/23/photos/32`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(paramFirstId).toBe(23);
    expect(paramSecondId).toBe(32);
    expect(await response.text()).toBe('<html><body>23,32</body></html>');
  });

  it('@Param should fail when an optional part of the route that has it is missing', async () => {
    expect(await (await fetch(`${server.url}/albums/7`)).text()).toBe('<html><body>7</body></html>');
    const response = await fetch(`${server.url}/albums`);
    expect(response.status).toBe(400);
    expect(await response.text()).toBe('Parameter "albumId" is required.');
  });

  it('@SessionParam without middleware', async () => {
    expect((await fetch(`${server.url}/not-use-session`)).status).toBe(500);
  });

  it('@Session should return a value from session', async () => {
    const response = await fetch(`${server.url}/session`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>@Session</body></html>');

    const sessionCookie = defined(response.headers.getSetCookie()[0]?.split(';')[0], 'The session cookie');
    const response1 = await fetch(`${server.url}/session`, { headers: { cookie: sessionCookie } });
    expect(response1.status).toBe(200);
    expect(response1.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response1.text()).toBe('<html><body>@Session test</body></html>');
    expect(sessionTestElement).toBe('@Session test');
  });

  it('@Session(param) should allow to inject empty property', async () => {
    const response = await fetch(`${server.url}/session-param-empty`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>true</body></html>');
    expect(sessionTestElement).toBeUndefined();
  });

  // This test failed with ECONNRESET in earlier versions (typestack/routing-controllers#243).
  it('@Session(param) should throw required error when param is empty', async () => {
    const response = await fetch(`${server.url}/session-param-empty-error`);
    expect(response.status).toBe(400);
    expect(await response.text()).toBe('Session property "empty" is required.');
    expect(sessionTestElement).toBeUndefined();
  });

  it("@QueryParams should give a proper values from request's query parameters", async () => {
    const response = await fetch(
      `${server.url}/photos-params?` +
        'sortBy=name&' +
        'count=2&' +
        'limit=10&' +
        'showAll&' +
        'multipleStringValues=a&' +
        'multipleStringValues=b&' +
        'multipleNumberValues=1&' +
        'multipleNumberValues=2.3&' +
        'multipleBooleanValues=false&' +
        'multipleBooleanValues=true&' +
        'multipleDateValues=2017-02-01T00:00:00Z&' +
        'multipleDateValues=2017-03-01T00:00:00Z',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParams1?.sortBy).toBe('name');
    expect(queryParams1?.count).toBe('2');
    expect(queryParams1?.limit).toBe(10);
    expect(queryParams1?.showAll).toBe(true);
    expect(queryParams1?.multipleStringValues).toEqual(['a', 'b']);
    expect(queryParams1?.multipleNumberValues).toEqual([1, 2.3]);
    expect(queryParams1?.multipleBooleanValues).toEqual([false, true]);
    expect(queryParams1?.multipleDateValues).toEqual([
      new Date('2017-02-01T00:00:00Z'),
      new Date('2017-03-01T00:00:00Z'),
    ]);
  });

  it("@QueryParams should give a proper values from request's query parameters and one multiple value", async () => {
    const response = await fetch(
      `${server.url}/photos-params?` +
        'sortBy=name&' +
        'count=2&' +
        'limit=10&' +
        'showAll&' +
        'multipleStringValues=a&' +
        'multipleNumberValues=1&' +
        'multipleBooleanValues=true&' +
        'multipleDateValues=2017-02-01T01:00:00Z',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParams1?.sortBy).toBe('name');
    expect(queryParams1?.count).toBe('2');
    expect(queryParams1?.limit).toBe(10);
    expect(queryParams1?.showAll).toBe(true);
    expect(queryParams1?.multipleStringValues).toEqual(['a']);
    expect(queryParams1?.multipleNumberValues).toEqual([1]);
    expect(queryParams1?.multipleBooleanValues).toEqual([true]);
    expect(queryParams1?.multipleDateValues).toEqual([new Date('2017-02-01T01:00:00Z')]);
  });

  it("@QueryParams should give a proper values from request's query with validate whitelist option on", async () => {
    const response = await fetch(`${server.url}/photos-params-whitelist?multipleBooleanValues=false`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParams3?.multipleBooleanValues).toEqual([false]);
  });

  it("@QueryParams should give a proper values from request's query parameters with nested json", async () => {
    const response = await fetch(
      `${server.url}/photos-params?` +
        'sortBy=name&' +
        'count=2&' +
        'limit=10&' +
        'showAll&' +
        'myObject=%7B%22num%22%3A%205,%20%22str%22%3A%20%22five%22,%20%22isFive%22%3A%20true%7D&' +
        'multipleStringValues=a&' +
        'multipleStringValues=b&' +
        'multipleNumberValues=1&' +
        'multipleNumberValues=2.3&' +
        'multipleBooleanValues=false&' +
        'multipleBooleanValues=true&' +
        'multipleDateValues=2017-02-01T00:00:00Z',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParams1?.sortBy).toBe('name');
    expect(queryParams1?.count).toBe('2');
    expect(queryParams1?.limit).toBe(10);
    expect(queryParams1?.showAll).toBe(true);
    expect(queryParams1?.myObject.num).toBe(5);
    expect(queryParams1?.myObject.str).toBe('five');
    expect(queryParams1?.myObject.isFive).toBe(true);
    expect(queryParams1?.multipleStringValues).toEqual(['a', 'b']);
    expect(queryParams1?.multipleNumberValues).toEqual([1, 2.3]);
    expect(queryParams1?.multipleBooleanValues).toEqual([false, true]);
    expect(queryParams1?.multipleDateValues).toEqual([new Date('2017-02-01T00:00:00Z')]);
  });

  it("@QueryParams should not validate request query parameters when it's turned off in validator options", async () => {
    const response = await fetch(
      `${server.url}/photos-params-no-validate?sortBy=verylongtext&count=2&limit=1&showAll=true`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParams2?.sortBy).toBe('verylongtext');
    expect(queryParams2?.count).toBe('2');
    expect(queryParams2?.limit).toBe(1);
    expect(queryParams2?.showAll).toBe(true);
  });

  it("@QueryParams should give a proper values from request's optional query parameters", async () => {
    const response = await fetch(`${server.url}/photos-params-optional?sortBy=name&limit=10`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParams3?.sortBy).toBe('name');
    expect(queryParams3?.count).toBeUndefined();
    expect(queryParams3?.limit).toBe(10);
    expect(queryParams3?.showAll).toBe(true);
  });

  it('@QueryParam should give a proper values from request query parameters', async () => {
    const response = await fetch(`${server.url}/photos?sortBy=name&count=2&limit=10&showAll=true`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamSortBy).toBe('name');
    expect(queryParamCount).toBe('2');
    expect(queryParamLimit).toBe(10);
    expect(queryParamShowAll).toBe(true);
  });

  it('@QueryParam should give an array of string with only one query parameter', async () => {
    const response = await fetch(`${server.url}/photos-query-param-string-array?multipleStringValues=a`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamValues).toEqual(['a']);
  });

  it('@QueryParam should give an array of string with multiple query parameters', async () => {
    const response = await fetch(
      `${server.url}/photos-query-param-string-array?multipleStringValues=a&multipleStringValues=b&multipleStringValues=b`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamValues).toEqual(['a', 'b', 'b']);
  });

  it('@QueryParam should give an array of number with only one query parameter', async () => {
    const response = await fetch(`${server.url}/photos-query-param-number-array?multipleNumberValues=1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamValues).toEqual([1]);
  });

  it('@QueryParam should give an array of number with multiple query parameters', async () => {
    const response = await fetch(
      `${server.url}/photos-query-param-number-array?multipleNumberValues=1&multipleNumberValues=2&multipleNumberValues=2`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamValues).toEqual([1, 2, 2]);
  });

  it('@QueryParam should give an array of date with only one query parameter', async () => {
    const response = await fetch(`${server.url}/photos-query-param-date-array?multipleDateValues=2021-01-01T00:00:00Z`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamValues).toEqual([new Date('2021-01-01T00:00:00Z')]);
  });

  it('@QueryParam should give an array of date with multiple query parameters', async () => {
    const response = await fetch(
      `${server.url}/photos-query-param-date-array?multipleDateValues=2021-01-01T00:00:00Z` +
        '&multipleDateValues=2020-01-01T12:30:00%2B01:00&multipleDateValues=2021-05-01T00:00:00.500-03:30',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamValues).toEqual([
      new Date('2021-01-01T00:00:00Z'),
      new Date('2020-01-01T11:30:00Z'),
      new Date('2021-05-01T03:30:00.500Z'),
    ]);
  });

  it('@QueryParam when required params must be provided and they should not be empty', async () => {
    const response = await fetch(`${server.url}/photos-with-required?limit=0`);
    expect(queryParamLimit).toBe(0);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>0</body></html>');

    expect((await fetch(`${server.url}/photos-with-required?`)).status).toBe(400);
    expect((await fetch(`${server.url}/photos-with-required?limit`)).status).toBe(400);
  });

  it('@QueryParam when the type is Date then it should be parsed', async () => {
    const response = await fetch(`${server.url}/posts-after/?from=2017-01-01T00:00:00Z`);
    expect(response.status).toBe(200);
    expect(await response.json()).toBe('2017-01-01T00:00:00.000Z');
  });

  it('@QueryParam when the type is Date and it is invalid then the response should be a BadRequest error', async () => {
    const response = await fetch(`${server.url}/posts-after/?from=InvalidDate`);
    expect(response.status).toBe(400);
    expect(await response.json()).toHaveProperty('name', 'ParamNormalizationError');
  });

  it('@QueryParam when parseJson flag is used query param must be converted to object', async () => {
    const response = await fetch(`${server.url}/photos-with-json/?filter={"keyword": "name", "limit": 5}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(queryParamFilter).toEqual({ keyword: 'name', limit: 5 });
  });

  it('@HeaderParam should give a proper values from request headers', async () => {
    const response = await fetch(`${server.url}/posts`, {
      headers: {
        token: '31ds31das231sad12',
        count: '20',
        showAll: 'false',
      },
    });
    expect(headerParamToken).toBe('31ds31das231sad12');
    expect(headerParamCount).toBe(20);
    expect(headerParamShowAll).toBe(false);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
  });

  it('@HeaderParam when required is params must be provided and they should not be empty', async () => {
    const response = await fetch(`${server.url}/posts-with-required`, { headers: { limit: '0' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(headerParamLimit).toBe(0);
  });

  it('@HeaderParam should fail with invalid request options', async () => {
    const response = await fetch(`${server.url}/posts-with-required`, { headers: { filter: '' } });
    expect(response.status).toBe(400);
  });

  it('@HeaderParam should fail with missing required params', async () => {
    expect((await fetch(`${server.url}/posts-with-required`)).status).toBe(400);
  });

  it('for @HeaderParam when parseJson flag is used query param must be converted to object', async () => {
    const response = await fetch(`${server.url}/posts-with-json`, {
      headers: {
        filter: '{"keyword": "name", "limit": 5}',
      },
    });
    expect(headerParamFilter).toEqual({ keyword: 'name', limit: 5 });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
  });

  it('@CookieParam should give a proper values from request headers', async () => {
    const response = await fetch(`${server.url}/questions`, {
      headers: {
        cookie: 'token=31ds31das231sad12; count=20; showAll=false',
      },
    });
    expect(cookieParamToken).toBe('31ds31das231sad12');
    expect(cookieParamCount).toBe(20);
    expect(cookieParamShowAll).toBe(false);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
  });

  it('@CookieParam when required is params must be provided and they should not be empty', async () => {
    const response = await fetch(`${server.url}/questions-with-required`, { headers: { cookie: 'limit=20' } });
    expect(cookieParamLimit).toBe(20);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');

    expect((await fetch(`${server.url}/questions-with-required`)).status).toBe(400);
  });

  it('@CookieParam when parseJson flag is used query param must be converted to object', async () => {
    const response = await fetch(`${server.url}/questions-with-json`, {
      headers: {
        cookie: 'filter={"keyword": "name", "limit": 5}',
      },
    });
    expect(cookieParamFilter).toEqual({ keyword: 'name', limit: 5 });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
  });

  it('@Body should provide a request body', async () => {
    const response = await fetch(`${server.url}/questions`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hello',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>hello</body></html>');
    expect(body).toBe('hello');
  });

  it('@Body should fail if required body was not provided', async () => {
    const response = await fetch(`${server.url}/questions-with-required`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '0',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(body).toBe('0');

    const empty = await fetch(`${server.url}/questions-with-required`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '',
    });
    expect(empty.status).toBe(400);

    expect((await fetch(`${server.url}/questions-with-required`, { method: 'POST' })).status).toBe(400);
  });

  it('@Body should provide a json object for json-typed controllers and actions', async () => {
    const response = await fetch(`${server.url}/posts`, jsonRequest({ hello: 'world' }));
    expect(body).toEqual({ hello: 'world' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual(body);
  });

  it('@Body should fail if required body was not provided for json-typed controllers and actions', async () => {
    expect((await fetch(`${server.url}/posts-with-required`, jsonRequest({ hello: '' }))).status).toBe(200);
    expect((await fetch(`${server.url}/posts-with-required`, { method: 'POST' })).status).toBe(400);
  });

  it('@BodyParam should provide a json object for json-typed controllers and actions', async () => {
    const response = await fetch(`${server.url}/users`, jsonRequest({ name: 'johny', age: 27, isActive: true }));
    expect(response.status).toBe(204);
    expect(bodyParamName).toBe('johny');
    expect(bodyParamAge).toBe(27);
    expect(bodyParamIsActive).toBe(true);
  });

  it('@BodyParam should fail if required body was not provided for json-typed controllers and actions', async () => {
    const post = async (payload?: unknown): Promise<number> =>
      (
        await fetch(
          `${server.url}/users-with-required`,
          payload === undefined ? { method: 'POST' } : jsonRequest(payload),
        )
      ).status;

    expect(await post({ name: 'johny', age: 27, isActive: true })).toBe(204);
    expect(await post()).toBe(400);
    expect(await post({ name: '', age: 27, isActive: false })).toBe(400);
    expect(await post({ name: 'Johny', age: 0, isActive: false })).toBe(204);
    expect(await post({ name: 'Johny', age: undefined, isActive: false })).toBe(400);
    expect(await post({ name: 'Johny', age: 27, isActive: undefined })).toBe(400);
    expect(await post({ name: 'Johny', age: 27, isActive: false })).toBe(204);
    expect(await post({ name: 'Johny', age: 27, isActive: true })).toBe(204);
  });

  it('@Body using application/x-www-form-urlencoded should handle url encoded form data', async () => {
    const response = await fetch(`${server.url}/form-data-body`, {
      method: 'POST',
      body: new URLSearchParams({
        'testObject[testNested][testString]': 'this is a urlencoded form-data test',
        'testObject[testNested][testNumber]': '5',
      }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('this is a urlencoded form-data test');
  });

  it('@UploadedFile using multipart/form-data should provide uploaded file with the given name', async () => {
    const response = await fetch(`${server.url}/file`, { method: 'POST', body: formWithFiles(['myFile']) });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>sample-text-file.txt</body></html>');
  });

  it('@UploadedFile with @Body should return both the file and the body', async () => {
    const response = await fetch(`${server.url}/file-with-body`, {
      method: 'POST',
      body: formWithFiles(['myFile'], { anotherField: 'hello', andAnother: 'world' }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe(
      `<html><body>sample-text-file.txt - {"anotherField":"hello","andAnother":"world"}</body></html>`,
    );
  });

  it('@UploadedFile with @BodyParam should return both the file and the body param', async () => {
    const response = await fetch(`${server.url}/file-with-body-param`, {
      method: 'POST',
      body: formWithFiles(['myFile'], { testParam: 'testParamOne' }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe(`<html><body>sample-text-file.txt - testParamOne</body></html>`);
  });

  it('@UploadedFile with passed uploading options (limit) should throw an error', async () => {
    const response = await fetch(`${server.url}/file-with-limit`, {
      method: 'POST',
      body: formWithFiles(['myFile']),
    });
    expect(response.status).toBe(413);
  });

  it('@UploadedFile when required is used files must be provided', async () => {
    const response = await fetch(`${server.url}/file-with-required`, {
      method: 'POST',
      body: formWithFiles(['myFile']),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>sample-text-file.txt</body></html>');

    expect((await fetch(`${server.url}/file-with-required`, { method: 'POST' })).status).toBe(400);
  });

  it('@UploadedFiles should provide uploaded files with the given name', async () => {
    const response = await fetch(`${server.url}/photos`, {
      method: 'POST',
      body: formWithFiles(['photos', 'photos']),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<html><body>sample-text-file.txt sample-text-file.txt</body></html>');
  });

  it('@UploadedFiles with passed uploading options (limit) should throw an error', async () => {
    const response = await fetch(`${server.url}/photos-with-limit`, {
      method: 'POST',
      body: formWithFiles(['photos', 'photos']),
    });
    expect(response.status).toBe(413);
  });

  it('@UploadedFiles when required is used files must be provided', async () => {
    // A multipart request whose body ends before its first part cannot be read: busboy fails with "Unexpected end of
    // form", a fault of the client.
    const response = await fetch(`${server.url}/photos-with-required`, {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=----no-parts' },
    });
    expect(response.status).toBe(400);
  });

  // From #1557 by Suresh Kumar Saini (https://github.com/suresh-saini).
  it('@UploadedFiles when required is used a multipart request with other fields but no file is a bad request', async () => {
    const form = new FormData();
    form.append('caption', 'no photos attached');

    const response = await fetch(`${server.url}/photos-with-required`, { method: 'POST', body: form });

    expect(response.status).toBe(400);
  });

  it('@UploadedFiles when required is used accepts the files of the request', async () => {
    const form = new FormData();
    form.append('photos', new Blob(['first']), 'first.png');
    form.append('photos', new Blob(['second']), 'second.png');

    const response = await fetch(`${server.url}/photos-with-required`, { method: 'POST', body: form });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<html><body>first.png</body></html>');
  });
});
