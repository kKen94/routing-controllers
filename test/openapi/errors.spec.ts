import { IsString } from '@kken94/class-validator';
import { Controller, Get, getMetadataArgsStorage, JsonController, Post, UploadedFile, UploadedFiles } from '../../src';
import { OpenAPI, ResponseSchema } from '../../src/openapi';
import {
  classSchemasOf,
  documentOf,
  JSON_ERROR_RESPONSES,
  operationsById,
  requestBodyOf,
  TEXT_ERROR_RESPONSES,
} from '../utilities/openapi';

// The document describes the error responses as the default error handler sends them: the problem details of RFC
// 9457 for the JSON actions, in the ProblemDetails, ValidationError and SchemaIssue component schemas, and text for
// the others.

const PROBLEM_DETAILS = {
  type: 'object',
  description: 'A problem details object of RFC 9457, the body of the JSON error responses.',
  properties: {
    type: {
      type: 'string',
      format: 'uri-reference',
      description:
        'A URI that identifies the type of the problem: about:blank, the problem that the status describes, ' +
        'unless the error declares another.',
    },
    title: { type: 'string', description: 'The reason phrase of the status, such as Not Found.' },
    status: { type: 'integer', minimum: 400, maximum: 599, description: 'The status of the response.' },
    detail: { type: 'string', description: 'What went wrong, for the client.' },
    name: { type: 'string', description: 'The name of the error, such as NotFoundError.' },
    paramName: { type: 'string', description: 'The name of the parameter whose value is not valid.' },
    errors: {
      type: 'array',
      description:
        'The errors of the validation of a parameter: those of class-validator, or the issues of the Standard ' +
        'Schema validator of its schema option, as the name of the error tells.',
      items: {
        anyOf: [{ $ref: '#/components/schemas/ValidationError' }, { $ref: '#/components/schemas/SchemaIssue' }],
      },
    },
  },
  required: ['type', 'status', 'name'],
};

const SCHEMA_ISSUE = {
  type: 'object',
  description: 'An issue of the Standard Schema validator of a parameter.',
  properties: {
    path: {
      type: 'array',
      items: { type: ['string', 'integer'] },
      description: 'The keys from the value of the parameter to the part with the issue: empty for the value itself.',
    },
    message: { type: 'string', description: 'The message of the validator.' },
  },
  required: ['path', 'message'],
};

const VALIDATION_ERROR = {
  type: 'object',
  description: 'An error of class-validator, for a property of the value of a parameter.',
  properties: {
    property: {
      type: 'string',
      description:
        'The name of the property in the request, or the position of an item of a list; empty for an error about an ' +
        'object as a whole.',
    },
    value: { description: 'The value that the request gave it, unless the validationError option leaves it out.' },
    constraints: {
      type: 'object',
      additionalProperties: { type: 'string' },
      description: 'The message of each constraint that the value fails, by the name of the constraint.',
    },
    constraintValues: {
      type: 'object',
      additionalProperties: { type: 'array', items: {} },
      description:
        'The values of each constraint that the value fails, such as the limits of a length, by the name of the ' +
        'constraint: only when the validationError option asks for them.',
    },
    contexts: { type: 'object', description: 'The context of each constraint that the value fails and that has one.' },
    children: {
      type: 'array',
      description: 'The errors inside the value: those of a nested object, or of the items of a list.',
      items: { $ref: '#/components/schemas/ValidationError' },
    },
  },
  required: ['property'],
};

class ErrorDto {
  @IsString()
  message: string;
}

describe('the error responses of the document', () => {
  beforeEach(() => {
    getMetadataArgsStorage().reset();
  });

  it('describe the errors of a JSON action as problem details, and those of a text action as text', async () => {
    @JsonController('/json')
    class JsonActions {
      @Get('/')
      get() {
        return;
      }
    }

    @Controller('/text')
    class TextActions {
      @Get('/')
      get() {
        return;
      }
    }

    const document = await documentOf({ controllers: [JsonActions, TextActions] });
    const operations = operationsById(document);

    expect(operations['JsonActions.get']?.responses).toEqual({
      '200': { description: 'OK', content: { 'application/json': {} } },
      ...JSON_ERROR_RESPONSES,
    });
    expect(operations['TextActions.get']?.responses).toEqual({
      '200': { description: 'OK', content: { 'text/html; charset=utf-8': {} } },
      ...TEXT_ERROR_RESPONSES,
    });
    expect(document.components?.schemas?.ProblemDetails).toEqual(PROBLEM_DETAILS);
    expect(document.components?.schemas?.ValidationError).toEqual(VALIDATION_ERROR);
    expect(document.components?.schemas?.SchemaIssue).toEqual(SCHEMA_ISSUE);
  });

  it('add no schema of the error bodies to a document without a JSON action', async () => {
    @Controller('/text')
    class TextActions {
      @Get('/')
      get() {
        return;
      }
    }

    expect((await documentOf({ controllers: [TextActions] })).components).toEqual({ schemas: {} });
  });

  it('leave a range that the action describes, and both when it describes a default response', async () => {
    @JsonController('/described')
    class DescribedActions {
      @Get('/range')
      @ResponseSchema(ErrorDto, { statusCode: '4XX' })
      range() {
        return;
      }

      @Get('/code')
      @ResponseSchema(ErrorDto, { statusCode: 404 })
      code() {
        return;
      }

      @Get('/default')
      @ResponseSchema(ErrorDto, { statusCode: 'default' })
      described() {
        return;
      }
    }

    const operations = operationsById(await documentOf({ controllers: [DescribedActions] }));
    const errorDto = { 'application/json': { schema: { $ref: '#/components/schemas/ErrorDto' } } };

    expect(operations['DescribedActions.range']?.responses).toEqual({
      '4XX': { description: 'Status 4XX', content: errorDto },
      '200': { description: 'OK', content: { 'application/json': {} } },
      '5XX': JSON_ERROR_RESPONSES['5XX'],
    });
    expect(operations['DescribedActions.code']?.responses).toEqual({
      '404': { description: 'Not Found', content: errorDto },
      '200': { description: 'OK', content: { 'application/json': {} } },
      ...JSON_ERROR_RESPONSES,
    });
    expect(operations['DescribedActions.described']?.responses).toEqual({
      default: { description: 'Default response', content: errorDto },
      '200': { description: 'OK', content: { 'application/json': {} } },
    });
  });

  it('take the schema of the document option, or of a class of the same name, for the error bodies', async () => {
    @JsonController('/items')
    class ItemActions {
      @Get('/')
      get() {
        return;
      }
    }

    const own = { type: 'object', properties: { code: { type: 'string' } } } as const;
    const given = await documentOf(
      { controllers: [ItemActions] },
      { document: { components: { schemas: { ProblemDetails: own } } } },
    );
    expect(given.components?.schemas?.ProblemDetails).toEqual(own);

    class ProblemDetails {
      @IsString()
      code: string;
    }

    @JsonController('/classes')
    class ClassActions {
      @Get('/')
      @ResponseSchema(ProblemDetails, { statusCode: 409 })
      get() {
        return;
      }
    }

    const named = await documentOf({ controllers: [ClassActions] });
    expect(named.components?.schemas?.ProblemDetails).toEqual({
      type: 'object',
      properties: { code: { type: 'string' } },
      required: ['code'],
    });
    expect(named.components?.schemas?.ValidationError).toEqual(VALIDATION_ERROR);
  });

  it('add no schema of the error bodies when the patches remove the error responses', async () => {
    @JsonController('/items')
    class ItemActions {
      @Get('/')
      @OpenAPI(operation => {
        const { '4XX': client, '5XX': server, ...responses } = operation.responses ?? {};
        void client;
        void server;
        return { ...operation, responses };
      })
      get() {
        return;
      }
    }

    const document = await documentOf({ controllers: [ItemActions] });

    expect(operationsById(document)['ItemActions.get']?.responses).toEqual({
      '200': { description: 'OK', content: { 'application/json': {} } },
    });
    expect(classSchemasOf(document)).toEqual({});
    expect(document.components?.schemas).toEqual({});
  });
});

describe('the uploads of the document', () => {
  beforeEach(() => {
    getMetadataArgsStorage().reset();
  });

  it('describe the bytes of each file part, with the encoding of its part', async () => {
    @JsonController('/uploads')
    class UploadActions {
      @Post('/')
      upload(@UploadedFile('avatar') avatar: unknown, @UploadedFiles('photos') photos: unknown[]) {
        return { avatar, photos };
      }
    }

    const binary = { type: 'string', format: 'binary', contentMediaType: 'application/octet-stream' };
    const operation = operationsById(await documentOf({ controllers: [UploadActions] }))['UploadActions.upload'];

    expect(requestBodyOf(operation)).toEqual({
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            properties: { avatar: binary, photos: { type: 'array', items: binary } },
          },
          encoding: {
            avatar: { contentType: 'application/octet-stream' },
            photos: { contentType: 'application/octet-stream' },
          },
        },
      },
      required: false,
    });
  });
});
